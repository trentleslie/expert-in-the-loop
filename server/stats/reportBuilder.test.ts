import { describe, expect, it } from "vitest";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import type { Campaign, Pair, Vote } from "@shared/schema";
import {
  buildCampaignStatsBundle,
  buildVerificationReportBundle,
  renderHtmlReport,
  renderMarkdownReport,
  serializeSssomTsv,
} from "./reportBuilder";

function makeCampaign(config: CampaignConfig): Campaign {
  return {
    id: "camp-rpt-1",
    name: "BioMapper Lipid Audit <script>test</script>",
    description: "Synthetic test campaign",
    campaignType: "biomapper_entity",
    instructions: null,
    config,
    recomputeStatus: "idle",
    createdBy: "org-1",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    status: "active",
  };
}

function makePair(id: string, overrides: Partial<Pair> = {}): Pair {
  return {
    id,
    campaignId: "camp-rpt-1",
    pairType: "biomapper_entity",
    evidenceStatus: "expert_confirmed",
    resolutionLayer: "ai_assisted",
    sourceText: `Metabolite ${id}`,
    sourceDataset: "MetaboSynth",
    sourceId: `src_${id}`,
    sourceMetadata: null,
    targetText: `Target ${id}`,
    targetDataset: "CHEBI",
    targetId: `CHEBI:${id}`,
    targetMetadata: null,
    itemShape: "pair",
    candidates: null,
    resolutionCertificate: null,
    isSentinel: false,
    sentinelExpected: null,
    isWarmup: false,
    warmupExplanation: null,
    adjudicationStatus: null,
    adjudicationPayload: null,
    adjudicatedBy: null,
    adjudicatedAt: null,
    adjudicationReason: null,
    deprecatedReason: null,
    replacedByPairId: null,
    llmConfidence: 0.92,
    llmModel: "biomapper-v2",
    llmReasoning: "Exact match",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

function makeVote(pairId: string, userId: string, overrides: Partial<Vote> = {}): Vote {
  return {
    id: `v_${pairId}_${userId}`,
    pairId,
    userId,
    scoreBinary: "match",
    scoreNumeric: null,
    scorePartition: null,
    scoreExclusion: null,
    scoreCandidate: null,
    scoreSssom: null,
    scoreCertificate: null,
    reasonCodes: null,
    initialVote: null,
    revealedAiAt: null,
    isWarmup: false,
    scoringMode: "binary",
    expertSelectedCode: null,
    reviewerNotes: null,
    supersededBy: null,
    isActive: true,
    createdAt: new Date("2026-12-02T00:00:00Z"),
    updatedAt: null,
    ...overrides,
  };
}

describe("reportBuilder & SSSOM serializer", () => {
  it("computes full stats bundle isolating warmups & sentinels, tracks anchoring & reasons, and escapes HTML", () => {
    const cfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      blinding: { aiVisibility: "human_first_reveal", randomizeCandidateOrder: false },
      reasonTaxonomy: {
        enabled: true,
        requireReasonOnReject: true,
        codes: [{ code: "wrong_identifier", label: "Wrong ID", semapv: "semapv:ManualMappingCuration" }],
      },
      studyPlan: {
        targetRaters: 2,
        expectedAgreement: 0.8,
        expectedPrevalence: 0.5,
        desiredCiWidth: 0.25,
      },
    };

    const pairs: Pair[] = [
      makePair("1", { evidenceStatus: "expert_confirmed" }),
      makePair("2", { evidenceStatus: "expert_rejected", llmConfidence: 0.65 }),
      makePair("3", { evidenceStatus: "expert_confirmed" }),
      makePair("warm", { isWarmup: true, evidenceStatus: "unreviewed" }),
      makePair("sent", {
        isSentinel: true,
        evidenceStatus: "unreviewed",
        sentinelExpected: { mode: "binary", expectedValue: "match" },
      }),
      makePair("unm", {
        itemShape: "unmapped",
        targetId: null,
        targetText: null,
        targetDataset: null,
        evidenceStatus: "expert_rejected",
      }),
    ];

    const activeVotes: Vote[] = [
      makeVote("1", "u1", { scoreBinary: "match" }),
      makeVote("1", "u2", { scoreBinary: "match" }),
      makeVote("2", "u1", { scoreBinary: "no_match", reasonCodes: ["wrong_identifier"] }),
      makeVote("2", "u2", { scoreBinary: "no_match", reasonCodes: ["wrong_identifier"] }),
      makeVote("3", "u1", { scoreBinary: "match" }),
      makeVote("3", "u2", { scoreBinary: "match" }),
      // Shift from initial no_match to final match on pair 1 by u1
      // Warmup vote must not enter stakeholder metrics
      makeVote("warm", "u1", { scoreBinary: "no_match", isWarmup: true }),
      // Sentinel votes feed sentinelSummary
      makeVote("sent", "u1", { scoreBinary: "match" }),
      makeVote("sent", "u2", { scoreBinary: "no_match" }),
    ];

    const reveals = [
      { pairId: "1", userId: "u1", initialVote: { scoreBinary: "no_match" } },
      { pairId: "2", userId: "u1", initialVote: { scoreBinary: "no_match" } },
    ];

    const usersById = new Map([
      ["u1", { id: "u1", email: "u1@example.org", displayName: "Expert One" }],
      ["u2", { id: "u2", email: "u2@example.org", displayName: "Expert Two" }],
    ]);

    const stats = buildCampaignStatsBundle({
      campaign: makeCampaign(cfg),
      config: cfg,
      pairs,
      activeVotes,
      reveals,
      usersById,
    });

    expect(stats.itemCount).toBe(4); // excludes warmup & sentinel
    expect(stats.raterCount).toBe(2);
    expect(stats.anchoring).toEqual({
      revealCount: 2,
      changedCount: 1,
      shiftRate: 0.5,
      towardAiRate: 1,
    });
    expect(stats.sentinelSummary.find((s) => s.userId === "u1")?.accuracy).toBe(1);
    expect(stats.sentinelSummary.find((s) => s.userId === "u2")?.accuracy).toBe(0);
    expect(stats.reasonBreakdown[0]).toMatchObject({
      code: "wrong_identifier",
      count: 2,
      pct: 100,
    });

    const report = buildVerificationReportBundle({
      campaign: makeCampaign(cfg),
      config: cfg,
      pairs,
      activeVotes,
      reveals,
      usersById,
    });
    expect(report.studyPlanCheck?.observedRaters).toBe(2);

    const html = renderHtmlReport(report);
    expect(html).toContain("&lt;script&gt;test&lt;/script&gt;");
    expect(html).not.toContain("<script>test</script>");
    expect(html).not.toContain("\u2014");

    const md = renderMarkdownReport(report);
    expect(md).toContain("Verification Report:");
    expect(md).not.toContain("\u2014");

    const sssom = serializeSssomTsv({
      campaignName: "BioMapper Lipid Audit",
      campaignId: "camp-rpt-1",
      config: cfg,
      items: [
        { pair: pairs[0], votes: [activeVotes[0], activeVotes[1]], positiveRate: 1 },
        { pair: pairs[3], votes: [activeVotes[6]], positiveRate: 0 }, // warmup -> excluded
        { pair: pairs[4], votes: [activeVotes[7]], positiveRate: 1 }, // sentinel -> excluded
        { pair: pairs[5], votes: [], positiveRate: null }, // unmapped
      ],
    });
    expect(sssom).toContain("# mapping_set_id: urn:eitl:campaign:camp-rpt-1");
    expect(sssom).toContain("skos:exactMatch");
    expect(sssom).toContain("semapv:Unmapped");
    expect(sssom).not.toContain("src_warm");
    expect(sssom).not.toContain("src_sent");
  });
});
