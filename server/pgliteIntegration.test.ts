import { describe, it, expect, beforeEach } from "vitest";
import { resolveCampaignConfig, DEFAULT_CAMPAIGN_CONFIG } from "@shared/campaignConfig";
import { normalizeBiomapperPayload, pairDedupKey } from "@shared/biomapperIngest";
import { initTestPgliteDb } from "./db";
import { storage } from "./storage";
import { stripAiFieldsForClient } from "./blinding";
import { buildExportRows, serializeExport } from "./exportSerializer";

async function seedUsers() {
  const admin = await storage.createUser({
    id: "admin-1",
    email: "organizer@synthetic.example",
    displayName: "Organizer Lead",
    role: "admin",
  });
  const r1 = await storage.createUser({
    id: "rater-1",
    email: "rater1@synthetic.example",
    displayName: "Curator One",
    role: "reviewer",
  });
  const r2 = await storage.createUser({
    id: "rater-2",
    email: "rater2@synthetic.example",
    displayName: "Curator Two",
    role: "reviewer",
  });
  return { admin, r1, r2 };
}

describe("PGlite storage and verification integration", () => {
  beforeEach(async () => {
    await initTestPgliteDb("memory");
  });

  it("initializes schema and idempotently seeds default BioMapper campaign templates", async () => {
    const first = await storage.ensureDefaultCampaignTemplates();
    const second = await storage.ensureDefaultCampaignTemplates();
    const listed = await storage.getCampaignTemplates();

    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(second.length).toBe(first.length);
    expect(listed.length).toBe(first.length);
  });

  it("ingests BioMapper entities including unmapped items and cohort groups with shape-aware dedup keys", async () => {
    await seedUsers();
    const campaign = await storage.createCampaign({
      name: "Synthetic BioMapper Ingestion",
      description: "Invented test campaign",
      instructions: "Review carefully",
      campaignType: "metabolomics",
      status: "active",
      createdBy: "admin-1",
      config: resolveCampaignConfig({
        ...DEFAULT_CAMPAIGN_CONFIG,
        scoring: { mode: "candidate_selection" },
      }),
    });

    const normalized = normalizeBiomapperPayload(
      {
        entities: [
          {
            source_id: "HMDB:SYN001",
            source_text: "Acetyl-D-Carnitine",
            source_dataset: "synth_metab_a",
            resolution_layer: "authoritative_xref",
            confidence: 0.91,
            reasoning: "Synthetic exact synonym alignment",
            chosen_kg_id: "CHEBI:SYN101",
            candidates: [
              { id: "CHEBI:SYN101", label: "O-acetyl-D-carnitine", dataset: "CHEBI", score: 0.91, isChosen: true },
              { id: "CHEBI:SYN102", label: "L-carnitine", dataset: "CHEBI", score: 0.42 },
            ],
            certificate: { status: "VERIFIED", tier: "A" },
          },
          {
            source_id: "HMDB:SYN_UNMAPPED",
            source_text: "Novel Isobaric Ester X",
            source_dataset: "synth_metab_a",
            resolution_layer: "unspecified",
            mapping_status: "UNMAPPED",
          },
        ],
      },
      { campaignId: campaign.id, defaultPairType: "metabolomics" },
    );

    const many = normalizeBiomapperPayload(
      {
        groups: [
          {
            concept_id: "GRP:SYN_LIPID_01",
            canonical_label: "Synthetic Ether Phospholipid Cluster",
            members: [
              { id: "M1", text: "PC O-34:1 (synth)" },
              { id: "M2", text: "PC O-34:2 (synth)" },
            ],
          },
        ],
      },
      { campaignId: campaign.id, defaultPairType: "metabolomics", formatHint: "harmonize_many" },
    );

    expect(normalized.pairs).toHaveLength(2);
    expect(normalized.pairs[0].itemShape).toBe("single_entity");
    expect(normalized.pairs[1].itemShape).toBe("unmapped");
    expect(normalized.pairs[1].targetId).toBeNull();
    expect(many.pairs[0].itemShape).toBe("cohort_group");

    const inserted = await storage.createPairs([
      ...normalized.pairs.map((p) => ({ ...p, evidenceStatus: "unreviewed" as const })),
      ...many.pairs.map((p) => ({ ...p, evidenceStatus: "unreviewed" as const })),
    ]);
    expect(inserted).toBe(3);

    const identifiers = await storage.getPairIdentifiers(campaign.id);
    const dedupKeys = new Set(identifiers.map((idRow) => pairDedupKey(idRow)));
    expect(dedupKeys.size).toBe(3);
  });

  it("enforces human_first_reveal wire blinding, persists reveals across reload, and computes stats bundle", async () => {
    await seedUsers();
    const config = resolveCampaignConfig({
      ...DEFAULT_CAMPAIGN_CONFIG,
      scoring: {
        mode: "binary",
        binary: { labels: { positive: "Match", negative: "No Match", neutral: "Unsure" } },
      },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        method: "dawid_skene",
        includeUnsureInAlpha: false,
      },
      blinding: {
        aiVisibility: "human_first_reveal",
        randomizeCandidateOrder: true,
      },
      calibration: {
        enabled: true,
        warmupCount: 1,
      },
    });

    const campaign = await storage.createCampaign({
      name: "Blinding & Stats Integration",
      description: "Invented campaign",
      instructions: "Score without AI first",
      campaignType: "metabolomics",
      status: "active",
      createdBy: "admin-1",
      config,
    });

    await storage.joinCampaign(campaign.id, "rater-1");
    await storage.joinCampaign(campaign.id, "rater-2");

    await storage.createPairs([
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Warmup Compound Alpha",
        sourceDataset: "synth_a",
        sourceId: "SYN:W1",
        targetText: "Warmup Reference Alpha",
        targetDataset: "synth_b",
        targetId: "SYN:W2",
        itemShape: "pair",
        isWarmup: true,
        warmupExplanation: "Practice alignment matches exact IUPAC stereochemistry.",
        evidenceStatus: "unreviewed",
        resolutionLayer: "authoritative_xref",
      },
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Sentinel Compound Beta",
        sourceDataset: "synth_a",
        sourceId: "SYN:S1",
        targetText: "Sentinel Target Beta",
        targetDataset: "synth_b",
        targetId: "SYN:S2",
        itemShape: "pair",
        isSentinel: true,
        sentinelExpected: { mode: "binary", expectedValue: "match" },
        evidenceStatus: "unreviewed",
        resolutionLayer: "authoritative_xref",
        llmConfidence: 0.96,
        llmModel: "synth-model-v1",
        llmReasoning: "Exact spectral match in synthetic fixture",
      },
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Live Compound Gamma",
        sourceDataset: "synth_a",
        sourceId: "SYN:L1",
        targetText: "Live Target Gamma",
        targetDataset: "synth_b",
        targetId: "SYN:L2",
        itemShape: "pair",
        evidenceStatus: "unreviewed",
        resolutionLayer: "ai_assisted",
        llmConfidence: 0.88,
        llmModel: "synth-model-v1",
        llmReasoning: "High vector similarity",
      },
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Live Compound Delta",
        sourceDataset: "synth_a",
        sourceId: "SYN:L3",
        targetText: "Live Target Delta",
        targetDataset: "synth_b",
        targetId: "SYN:L4",
        itemShape: "pair",
        evidenceStatus: "unreviewed",
        resolutionLayer: "ai_assisted",
        llmConfidence: 0.35,
        llmModel: "synth-model-v1",
        llmReasoning: "Distinct ring structure",
      },
    ]);

    // Warmup must be served first for rater-1
    const firstServed = await storage.getNextPairForUser(campaign.id, "rater-1", config);
    expect(firstServed).not.toBeNull();
    expect(firstServed!.isWarmup).toBe(true);

    // Cast warmup vote and verify warmup exclusion from live campaign progress & exports
    await storage.castVote(
      firstServed!.id,
      "rater-1",
      {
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
        isWarmup: true,
        scoringMode: "binary",
        expertSelectedCode: null,
        reviewerNotes: null,
      },
      config,
    );

    const progressAfterWarmup = await storage.getCampaignProgress(campaign.id);
    expect(progressAfterWarmup.total).toBe(3); // excludes warmup (1) while blending hidden sentinel (1) into queue total
    expect(progressAfterWarmup.reviewed).toBe(0);

    // Next item for rater-1: sentinel or live item; wire payload must strip AI & sentinel identity before reveal
    const secondServed = await storage.getNextPairForUser(campaign.id, "rater-1", config);
    expect(secondServed).not.toBeNull();
    const blinded = stripAiFieldsForClient(secondServed!, config, "rater-1", false);
    expect(blinded.isSentinel).toBe(false);
    expect(blinded.sentinelExpected).toBeNull();
    expect(blinded.llmReasoning).toBeNull();
    expect(blinded.llmConfidence).toBeNull();
    expect(blinded.llmModel).toBeNull();

    const unblinded = stripAiFieldsForClient(secondServed!, config, "rater-1", true);
    expect(unblinded.llmReasoning).toBeTruthy();
    expect(unblinded.isSentinel).toBe(false); // sentinel truth always stays hidden from client

    const allResults = await storage.getCampaignExportData(campaign.id);
    expect(allResults).toHaveLength(2); // warmup & sentinel excluded from export

    // Score all 3 non-warmup items for rater-1; persist Stage-1 reveal + shift deterministically on SYN:L1
    for (let step = 0; step < 3; step++) {
      const nextForR1 = await storage.getNextPairForUser(campaign.id, "rater-1", config);
      if (!nextForR1) break;
      const targetVote = nextForR1.sourceId === "SYN:L3" ? "no_match" : "match";
      let initialVote: Record<string, unknown> | null = null;
      let revealedAiAt: Date | null = null;
      if (nextForR1.sourceId === "SYN:L1") {
        const reveal = await storage.upsertVoteReveal(nextForR1.id, "rater-1", {
          scoreBinary: "no_match",
        });
        // Repeat reveal must never overwrite the locked initialVote or revealedAt (#8)
        const repeatReveal = await storage.upsertVoteReveal(nextForR1.id, "rater-1", {
          scoreBinary: "match",
        });
        expect(repeatReveal.initialVote).toEqual({ scoreBinary: "no_match" });
        expect(repeatReveal.revealedAt.getTime()).toBe(reveal.revealedAt.getTime());

        const reloadedReveal = await storage.getVoteReveal(nextForR1.id, "rater-1");
        expect(reloadedReveal?.initialVote).toEqual({ scoreBinary: "no_match" });
        initialVote = reloadedReveal!.initialVote;
        revealedAiAt = reveal.revealedAt;
      }
      await storage.castVote(
        nextForR1.id,
        "rater-1",
        {
          scoreBinary: targetVote,
          scoreNumeric: null,
          scorePartition: null,
          scoreExclusion: null,
          scoreCandidate: null,
          scoreSssom: null,
          scoreCertificate: null,
          reasonCodes: targetVote === "no_match" ? ["distinct_entity"] : null,
          initialVote,
          revealedAiAt,
          isWarmup: nextForR1.isWarmup,
          scoringMode: "binary",
          expertSelectedCode: null,
          reviewerNotes: nextForR1.sourceId === "SYN:L1" ? "Aligned after reviewing stereochemistry" : null,
        },
        config,
      );
    }

    for (let step = 0; step < 4; step++) {
      const nextForR2 = await storage.getNextPairForUser(campaign.id, "rater-2", config);
      if (!nextForR2) break;
      const targetVote = nextForR2.sourceId === "SYN:L3" ? "no_match" : "match";
      await storage.castVote(
        nextForR2.id,
        "rater-2",
        {
          scoreBinary: targetVote,
          scoreNumeric: null,
          scorePartition: null,
          scoreExclusion: null,
          scoreCandidate: null,
          scoreSssom: null,
          scoreCertificate: null,
          reasonCodes: targetVote === "no_match" ? ["distinct_entity"] : null,
          initialVote: null,
          revealedAiAt: null,
          isWarmup: nextForR2.isWarmup,
          scoringMode: "binary",
          expertSelectedCode: null,
          reviewerNotes: null,
        },
        config,
      );
    }

    const stats = await storage.getCampaignStatsBundle(campaign.id);
    expect(stats).not.toBeNull();
    expect(stats!.krippendorffAlpha).toHaveProperty("value");
    expect(stats!.krippendorffAlpha).toHaveProperty("ci95");
    expect(stats!.gwetAC.coefficient).toBe("AC1");
    expect(stats!.anchoring.revealCount).toBe(1);
    expect(stats!.anchoring.changedCount).toBe(1);
    expect(stats!.sentinelSummary).toHaveLength(2);
    expect(stats!.sentinelSummary.every((s) => s.totalSentinels === 1)).toBe(true);
    expect(stats!.dawidSkene.raters).toHaveLength(2);

    // #10: Bulk recompute under dawid_skene produces the exact same live pair tiers as castVote
    const beforeRecompute = await storage.getCampaignResults(campaign.id, { page: 1, limit: 20 });
    const statusMapBefore = new Map(beforeRecompute.pairs.map((r) => [r.pair.id, r.pair.evidenceStatus]));
    await storage.recomputeCampaignEvidenceStatus(campaign.id);
    const afterRecompute = await storage.getCampaignResults(campaign.id, { page: 1, limit: 20 });
    const statusMapAfter = new Map(afterRecompute.pairs.map((r) => [r.pair.id, r.pair.evidenceStatus]));
    expect(statusMapAfter).toEqual(statusMapBefore);

    // #7 & #9: hasUserVotedOnPair & masking sentinels in user vote history
    const raterVotes = await storage.getUserVotes("rater-1");
    expect(raterVotes.length).toBe(4);
    expect(await storage.hasUserVotedOnPair(raterVotes[0].pairId, "rater-1")).toBe(true);
    for (const v of raterVotes) {
      const sanitized = stripAiFieldsForClient(v.pair, config, "rater-1", v.revealedAiAt != null);
      expect(sanitized.isSentinel).toBe(false);
      expect(sanitized.sentinelExpected).toBeNull();
    }
  });

  it("preserves immutable votes during supersession & adjudication, detects non-transitive chains, deprecates pairs, restores archived campaigns, and exports 6 formats", async () => {
    await seedUsers();
    const config = resolveCampaignConfig({
      ...DEFAULT_CAMPAIGN_CONFIG,
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70, method: "threshold", includeUnsureInAlpha: false },
    });

    const campaign = await storage.createCampaign({
      name: "Adjudication & Export Verification",
      description: "Triangle & deprecation tests",
      instructions: "Review",
      campaignType: "metabolomics",
      status: "archived",
      createdBy: "admin-1",
      config,
    });

    // #24 Campaign Restore
    await storage.updateCampaignStatus(campaign.id, "active");
    const restored = await storage.getCampaign(campaign.id);
    expect(restored?.status).toBe("active");

    // Seed A-B confirmed, B-C confirmed, and A-C unreviewed to form an open triangle after adjudication
    await storage.createPairs([
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Node A",
        sourceDataset: "cohort_a",
        sourceId: "SYN:A",
        targetText: "Node B",
        targetDataset: "cohort_b",
        targetId: "SYN:B",
        itemShape: "pair",
        evidenceStatus: "expert_confirmed",
        resolutionLayer: "authoritative_xref",
      },
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Node B",
        sourceDataset: "cohort_b",
        sourceId: "SYN:B",
        targetText: "Node C",
        targetDataset: "cohort_c",
        targetId: "SYN:C",
        itemShape: "pair",
        evidenceStatus: "expert_confirmed",
        resolutionLayer: "authoritative_xref",
      },
      {
        campaignId: campaign.id,
        pairType: "metabolomics",
        sourceText: "Node A",
        sourceDataset: "cohort_a",
        sourceId: "SYN:A",
        targetText: "Node C",
        targetDataset: "cohort_c",
        targetId: "SYN:C",
        itemShape: "pair",
        evidenceStatus: "unreviewed",
        resolutionLayer: "ai_assisted",
      },
    ]);

    const resultsPage = await storage.getCampaignResults(campaign.id, { page: 1, limit: 10 });
    const acPair = resultsPage.pairs.find((r) => r.pair.sourceId === "SYN:A" && r.pair.targetId === "SYN:C")!.pair;
    const abPair = resultsPage.pairs.find((r) => r.pair.sourceId === "SYN:A" && r.pair.targetId === "SYN:B")!.pair;

    // Vote supersession: cast unsure -> update to no_match -> creates 2 vote rows preserving original
    await storage.castVote(
      acPair.id,
      "rater-1",
      {
        scoreBinary: "unsure",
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
        reviewerNotes: "First pass unsure",
      },
      config,
    );
    await storage.castVote(
      acPair.id,
      "rater-1",
      {
        scoreBinary: "no_match",
        scoreNumeric: null,
        scorePartition: null,
        scoreExclusion: null,
        scoreCandidate: null,
        scoreSssom: null,
        scoreCertificate: null,
        reasonCodes: ["distinct_entity"],
        initialVote: null,
        revealedAiAt: null,
        isWarmup: false,
        scoringMode: "binary",
        expertSelectedCode: null,
        reviewerNotes: "Updated to no_match",
      },
      config,
    );
    await storage.castVote(
      acPair.id,
      "rater-2",
      {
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
      },
      config,
    );

    const activeVotes = await storage.getVotesByPair(acPair.id);
    expect(activeVotes).toHaveLength(2);
    const detailsBefore = await storage.getPairDetails(acPair.id);
    expect(detailsBefore!.votes).toHaveLength(3);
    expect(detailsBefore!.votes.filter((v) => !v.isActive)).toHaveLength(1);

    const adjQueue = await storage.getCampaignAdjudications(campaign.id);
    expect(adjQueue).not.toBeNull();
    expect(adjQueue!.disputedItems.map((d) => d.pairId)).toContain(acPair.id);

    // Adjudicate disputed pair & verify raw votes remained untouched
    const adjudicated = await storage.adjudicatePair(campaign.id, acPair.id, {
      decision: "adjudicated_rejected",
      reason: "A-C isomer differs from B",
      userId: "admin-1",
    });
    expect(adjudicated?.evidenceStatus).toBe("expert_rejected");

    const detailsAfter = await storage.getPairDetails(acPair.id);
    expect(detailsAfter!.votes).toEqual(detailsBefore!.votes);

    const adjQueueAfter = await storage.getCampaignAdjudications(campaign.id);
    expect(adjQueueAfter!.transitiveChains.length).toBeGreaterThanOrEqual(1);
    expect(adjQueueAfter!.history.some((h) => h.pairId === acPair.id)).toBe(true);

    // Deprecate A-B pair
    const deprecated = await storage.deprecatePair(campaign.id, abPair.id, {
      reason: "Superseded by refined ontology release",
      userId: "admin-1",
      replacedByPairId: acPair.id,
    });
    expect(deprecated?.evidenceStatus).toBe("deprecated");
    expect(deprecated?.replacedByPairId).toBe(acPair.id);

    // Verification report & all 6 exports
    const report = await storage.getCampaignVerificationReport(campaign.id);
    expect(report).not.toBeNull();
    expect(report!.campaign.id).toBe(campaign.id);

    const exportItems = await storage.getCampaignExportData(campaign.id);
    const rows = buildExportRows(exportItems);
    const meta = {
      campaignId: campaign.id,
      campaignName: campaign.name,
      exportedAt: new Date().toISOString(),
      config,
      rawItems: exportItems,
      report: report!,
    };

    for (const fmt of ["csv", "tsv", "json", "sssom", "html", "md"] as const) {
      const out = serializeExport(rows, fmt, meta);
      expect(out.length).toBeGreaterThan(20);
      expect(out).not.toContain("\u2014");
    }
  });

  it("pins an unfinished human_first_reveal pair across reloads in getNextPairForUser", async () => {
    await seedUsers();
    const config = resolveCampaignConfig({
      ...DEFAULT_CAMPAIGN_CONFIG,
      blinding: { aiVisibility: "human_first_reveal", randomizeCandidateOrder: false },
      queueStrategy: "balanced_n_rater",
      calibration: { enabled: false, warmupCount: 0 },
    });

    const campaign = await storage.createCampaign({
      name: "Pinning Reload Check",
      description: "Verify Stage 1 revealed pair stays pinned until voted or skipped",
      instructions: "Commit Stage 1 before viewing AI reasoning",
      campaignType: "metabolomics",
      status: "active",
      createdBy: "admin-1",
      config,
    });
    await storage.joinCampaign(campaign.id, "rater-1");

    const rows = Array.from({ length: 5 }, (_, idx) => ({
      campaignId: campaign.id,
      pairType: "metabolomics",
      sourceText: `Pin Source ${idx}`,
      sourceDataset: "synth_a",
      sourceId: `PIN:S${idx}`,
      targetText: `Pin Target ${idx}`,
      targetDataset: "synth_b",
      targetId: `PIN:T${idx}`,
      itemShape: "pair" as const,
      evidenceStatus: "unreviewed" as const,
      resolutionLayer: "ai_assisted" as const,
      llmConfidence: 0.75,
      llmModel: "synth-v1",
      llmReasoning: `Reason ${idx}`,
    }));
    await storage.createPairs(rows);

    const resultsPage = await storage.getCampaignResults(campaign.id, { page: 1, limit: 10 });
    const pinnedPair = resultsPage.pairs[2].pair;
    const deprecatedPair = resultsPage.pairs[0].pair;

    // A deprecated revealed pair must NOT be pinned
    await storage.upsertVoteReveal(deprecatedPair.id, "rater-1", { scoreBinary: "no_match" });
    await storage.deprecatePair(campaign.id, deprecatedPair.id, {
      reason: "Superseded during test",
      userId: "admin-1",
    });

    // Reveal pinnedPair for rater-1 without submitting a final vote
    await storage.upsertVoteReveal(pinnedPair.id, "rater-1", { scoreBinary: "match" });

    for (let i = 0; i < 10; i++) {
      const next = await storage.getNextPairForUser(campaign.id, "rater-1", config);
      expect(next?.id).toBe(pinnedPair.id);
    }

    // Once voted on, pinnedPair leaves the queue and another unvoted pair is served
    await storage.castVote(
      pinnedPair.id,
      "rater-1",
      {
        scoreBinary: "match",
        scoreNumeric: null,
        scorePartition: null,
        scoreExclusion: null,
        scoreCandidate: null,
        scoreSssom: null,
        scoreCertificate: null,
        reasonCodes: null,
        initialVote: { scoreBinary: "match" },
        revealedAiAt: new Date(),
        isWarmup: false,
        scoringMode: "binary",
        expertSelectedCode: null,
        reviewerNotes: null,
      },
      config,
    );

    const afterVote = await storage.getNextPairForUser(campaign.id, "rater-1", config);
    expect(afterVote).not.toBeNull();
    expect(afterVote!.id).not.toBe(pinnedPair.id);
    expect(afterVote!.id).not.toBe(deprecatedPair.id);
  });
});
