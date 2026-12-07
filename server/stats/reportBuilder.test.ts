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

  it("checks sufficiently reviewed items for studyPlan, resolves winning candidate, respects owner adjudication in SSSOM, and keeps cohort groups distinct from unmapped", () => {
    const baseCfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      studyPlan: {
        targetRaters: 2,
        expectedAgreement: 0.8,
        expectedPrevalence: 0.5,
        desiredCiWidth: 0.5,
      },
    };
    const p1 = makePair("r1", { evidenceStatus: "expert_confirmed" });
    const p2 = makePair("r2", { evidenceStatus: "unreviewed" });
    const pDep = makePair("dep", { evidenceStatus: "deprecated" });
    // Only p1 has >= 2 distinct raters; p2 has 0, pDep is deprecated
    const report = buildVerificationReportBundle({
      campaign: makeCampaign(baseCfg),
      config: baseCfg,
      pairs: [p1, p2, pDep],
      activeVotes: [
        makeVote("r1", "u1", { scoreBinary: "match" }),
        makeVote("r1", "u2", { scoreBinary: "match" }),
      ],
      reveals: [],
      usersById: new Map(),
    });
    expect(report.studyPlanCheck?.observedItems).toBe(1);
    expect(report.studyPlanCheck?.targetMet).toBe(false);

    // #12: winning candidate B overrides imported target A
    const candPair = makePair("cand1", {
      itemShape: "single_entity",
      targetId: "CHEBI:A",
      targetText: "Candidate A",
      targetDataset: "CHEBI",
      candidates: [
        { id: "CHEBI:A", label: "Candidate A", dataset: "CHEBI", score: 0.9 },
        { id: "LIPIDMAPS:B", label: "Candidate B", dataset: "LIPIDMAPS", score: 0.85 },
      ],
      evidenceStatus: "expert_confirmed",
    });
    const candSssom = serializeSssomTsv({
      campaignName: "Candidate SSSOM",
      campaignId: "camp-cand",
      config: { ...DEFAULT_CAMPAIGN_CONFIG, scoring: { mode: "candidate_selection" } },
      items: [
        {
          pair: candPair,
          votes: [
            makeVote("cand1", "u1", {
              scoringMode: "candidate_selection",
              scoreBinary: null,
              scoreCandidate: { selectedId: "LIPIDMAPS:B", disposition: "selected" },
            }),
            makeVote("cand1", "u2", {
              scoringMode: "candidate_selection",
              scoreBinary: null,
              scoreCandidate: { selectedId: "LIPIDMAPS:B", disposition: "selected" },
            }),
          ],
          positiveRate: 1,
        },
      ],
    });
    expect(candSssom).toContain("LIPIDMAPS:B\tCandidate B\tLIPIDMAPS");
    expect(candSssom).not.toContain("CHEBI:A");

    // #13: owner adjudicated_rejected overrides raw exactMatch SSSOM votes
    const adjRejPair = makePair("adj1", {
      adjudicationStatus: "adjudicated_rejected",
      evidenceStatus: "expert_rejected",
    });
    const adjSssom = serializeSssomTsv({
      campaignName: "SSSOM Adj",
      campaignId: "camp-adj",
      config: {
        ...DEFAULT_CAMPAIGN_CONFIG,
        scoring: { mode: "sssom_relation", sssom: { exactOnly: false } },
      },
      items: [
        {
          pair: adjRejPair,
          votes: [
            makeVote("adj1", "u1", {
              scoringMode: "sssom_relation",
              scoreBinary: null,
              scoreSssom: "exactMatch",
            }),
            makeVote("adj1", "u2", {
              scoringMode: "sssom_relation",
              scoreBinary: null,
              scoreSssom: "exactMatch",
            }),
          ],
          positiveRate: 1,
        },
      ],
    });
    expect(adjSssom).toContain("sssom:NoMatch\t");
    expect(adjSssom).not.toContain("skos:exactMatch");

    // #14: confirmed cohort_group exports skos:exactMatch instead of semapv:Unmapped
    const grpPair = makePair("grp1", {
      itemShape: "cohort_group",
      sourceId: "CHEBI:GRP1",
      sourceText: "Coherent Group",
      targetId: null,
      targetText: null,
      targetDataset: null,
      sourceMetadata: {
        members: [
          { id: "c1:k1", text: "[c1] Member One" },
          { id: "c2:k2", text: "[c2] Member Two" },
        ],
      },
      evidenceStatus: "expert_confirmed",
    });
    const grpSssom = serializeSssomTsv({
      campaignName: "Group SSSOM",
      campaignId: "camp-grp",
      config: { ...DEFAULT_CAMPAIGN_CONFIG, scoring: { mode: "partition", partition: { maxGroups: 8 } } },
      items: [{ pair: grpPair, votes: [], positiveRate: 1 }],
    });
    expect(grpSssom).toContain("c1:k1\t[c1] Member One\tMetaboSynth\tskos:exactMatch\tCHEBI:GRP1");
    expect(grpSssom).not.toContain("semapv:Unmapped");

    // #4832195513: Dissenting wrong_node suggestedId B must NOT override confirmed certificate target A
    const certPair = makePair("cert1", {
      itemShape: "single_entity",
      targetId: "CHEBI:CONFIRMED_A",
      targetText: "Confirmed Target A",
      targetDataset: "CHEBI",
      evidenceStatus: "expert_confirmed",
    });
    const certSssom = serializeSssomTsv({
      campaignName: "Certificate SSSOM",
      campaignId: "camp-cert",
      config: { ...DEFAULT_CAMPAIGN_CONFIG, scoring: { mode: "certificate_review" } },
      items: [
        {
          pair: certPair,
          votes: [
            makeVote("cert1", "u1", {
              scoringMode: "certificate_review",
              scoreBinary: null,
              scoreCertificate: { verdict: "confirmed" },
            }),
            makeVote("cert1", "u2", {
              scoringMode: "certificate_review",
              scoreBinary: null,
              scoreCertificate: { verdict: "confirmed" },
            }),
            makeVote("cert1", "u3", {
              scoringMode: "certificate_review",
              scoreBinary: null,
              scoreCertificate: { verdict: "confirmed" },
            }),
            makeVote("cert1", "u4", {
              scoringMode: "certificate_review",
              scoreBinary: null,
              scoreCertificate: { verdict: "wrong_node", suggestedId: "CHEBI:DISSENT_B" },
            }),
          ],
          positiveRate: 0.75,
        },
      ],
    });
    expect(certSssom).toContain("CHEBI:CONFIRMED_A\tConfirmed Target A\tCHEBI");
    expect(certSssom).not.toContain("CHEBI:DISSENT_B");
  });
});
