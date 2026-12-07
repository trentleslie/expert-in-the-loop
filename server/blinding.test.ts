import { describe, expect, it } from "vitest";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import type { Pair } from "@shared/schema";
import {
  evaluateExpectedVote,
  isRejectionVote,
  stripAiFieldsForClient,
} from "./blinding";

function samplePair(): Pair {
  return {
    id: "pair-123",
    campaignId: "camp-1",
    pairType: "biomapper_entity",
    evidenceStatus: "unreviewed",
    resolutionLayer: "ai_assisted",
    sourceText: "Ceramide (d18:1/16:0)",
    sourceDataset: "metabolon_demo",
    sourceId: "cer_16_0",
    sourceMetadata: {
      sample_matrix: "plasma",
      chosen_kg_id: "CHEBI:17761",
      chosen_kg_id_review: "auto_high",
      chosen_kg_id_lipid_hint: "Exact match",
      lipid_resolution: "species",
    },
    targetText: "Ceramide d18:1/16:0",
    targetDataset: "CHEBI",
    targetId: "CHEBI:17761",
    targetMetadata: null,
    itemShape: "single_entity",
    candidates: [
      { id: "CHEBI:17761", label: "Ceramide d18:1/16:0", score: 0.94, isChosen: true },
      { id: "CHEBI:52639", label: "Glucosylceramide", score: 0.41, isChosen: false },
      { id: "CHEBI:11111", label: "Sphingomyelin", score: 0.22, isChosen: false },
    ],
    resolutionCertificate: { state: "resolved", structure_status: "verified" },
    isSentinel: true,
    sentinelExpected: { mode: "binary", expectedValue: "match" },
    isWarmup: false,
    warmupExplanation: null,
    adjudicationStatus: null,
    adjudicationPayload: null,
    adjudicatedBy: null,
    adjudicatedAt: null,
    adjudicationReason: null,
    deprecatedReason: null,
    replacedByPairId: null,
    llmConfidence: 0.94,
    llmModel: "biomapper-v2",
    llmReasoning: "Exact chemical identity from structure match",
    createdAt: new Date("2026-12-01T00:00:00Z"),
  };
}

describe("stripAiFieldsForClient", () => {
  it("keeps AI fields when always_show, while still hiding sentinel identity", () => {
    const cfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      blinding: { aiVisibility: "always_show", randomizeCandidateOrder: false },
    };
    const out = stripAiFieldsForClient(samplePair(), cfg, "u1", false);
    expect(out.llmConfidence).toBe(0.94);
    expect(out.llmModel).toBe("biomapper-v2");
    expect(out.resolutionCertificate).toEqual({ state: "resolved", structure_status: "verified" });
    expect(out.isSentinel).toBe(false);
    expect(out.sentinelExpected).toBeNull();
  });

  it("strips all AI hints and candidate scores/isChosen when blind_ai or pre-reveal human_first_reveal", () => {
    const cfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      blinding: { aiVisibility: "human_first_reveal", randomizeCandidateOrder: true },
    };
    const preReveal = stripAiFieldsForClient(samplePair(), cfg, "u1", false);
    expect(preReveal.llmConfidence).toBeNull();
    expect(preReveal.llmModel).toBeNull();
    expect(preReveal.llmReasoning).toBeNull();
    expect(preReveal.resolutionLayer).toBe("unspecified");
    expect(preReveal.resolutionCertificate).toBeNull();
    expect(preReveal.sourceMetadata).toEqual({ sample_matrix: "plasma" });
    expect(preReveal.candidates?.every((c) => c.score === null && c.isChosen === false)).toBe(true);

    // Post-reveal restores AI evidence while preserving the same user-seeded candidate ordering
    const postReveal = stripAiFieldsForClient(samplePair(), cfg, "u1", true);
    expect(postReveal.llmConfidence).toBe(0.94);
    expect(postReveal.resolutionCertificate).toEqual({ state: "resolved", structure_status: "verified" });
    expect(postReveal.candidates?.map((c) => c.id)).toEqual(preReveal.candidates?.map((c) => c.id));
  });

  it("strips BioMapper harmonize_cohorts and harmonize_many automated fields in blind_ai and pre-reveal modes", () => {
    const blindCfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      blinding: { aiVisibility: "blind_ai", randomizeCandidateOrder: false },
    };
    const reportPair: Pair = {
      ...samplePair(),
      sourceMetadata: {
        members: [{ id: "c1:k1", text: "[c1] Synthetic Compound" }],
        a_chosen_kg_id: "CHEBI:999",
        b_chosen_kg_id: "CHEBI:999",
        shared_identifiers: ["CHEBI:999"],
        basis: "shared_curie",
        bases: ["shared_curie"],
        arm: "identifier",
        one_to_one: true,
        ambiguous: false,
        needs_review: true,
        name_only: false,
        node: "CHEBI:999",
        clean: false,
        multiplicity: true,
        broad: false,
      },
    };
    const hidden = stripAiFieldsForClient(reportPair, blindCfg, "u1", false);
    expect(hidden.sourceMetadata).toEqual({
      members: [{ id: "c1:k1", text: "[c1] Synthetic Compound" }],
    });
    const shown = stripAiFieldsForClient(reportPair, blindCfg, "u1", true);
    expect(shown.sourceMetadata).toEqual({
      members: [{ id: "c1:k1", text: "[c1] Synthetic Compound" }],
    });
  });
});

describe("isRejectionVote", () => {
  it("flags rejection votes uniformly across all 7 scoring modes", () => {
    const numCfg: CampaignConfig = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70, numericConfirmThreshold: 4, numericRejectThreshold: 2 },
    };
    expect(isRejectionVote("binary", { scoreBinary: "no_match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("binary", { scoreBinary: "match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
    expect(isRejectionVote("numeric", { scoreNumeric: 2 }, numCfg)).toBe(true);
    expect(isRejectionVote("numeric", { scoreNumeric: 4 }, numCfg)).toBe(false);
    expect(isRejectionVote("partition", { scorePartition: { groups: [["a"], ["b"]] } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("exclusion", { scoreExclusion: { excluded: ["a"] } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("candidate_selection", { scoreCandidate: { selectedId: null, disposition: "none_match" } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("candidate_selection", { scoreCandidate: { selectedId: "CHEBI:1", disposition: "selected" } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
    expect(isRejectionVote("sssom_relation", { scoreSssom: "no_match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("sssom_relation", { scoreSssom: "broadMatch" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
    expect(isRejectionVote("certificate_review", { scoreCertificate: { verdict: "wrong_node" } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
    expect(isRejectionVote("certificate_review", { scoreCertificate: { verdict: "confirmed" } }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
  });
});

describe("evaluateExpectedVote", () => {
  it("evaluates warmup and sentinel answers across BioMapper modes", () => {
    expect(evaluateExpectedVote("binary", { scoreBinary: "match" }, "match")).toBe(true);
    expect(evaluateExpectedVote("numeric", { scoreNumeric: 4 }, 5, 1)).toBe(true);
    expect(evaluateExpectedVote("numeric", { scoreNumeric: 2 }, 5, 1)).toBe(false);
    expect(
      evaluateExpectedVote(
        "candidate_selection",
        { scoreCandidate: { selectedId: "CHEBI:17761", disposition: "selected" } },
        "CHEBI:17761",
      ),
    ).toBe(true);
    expect(
      evaluateExpectedVote(
        "certificate_review",
        { scoreCertificate: { verdict: "correct_refusal" } },
        "correct_refusal",
      ),
    ).toBe(true);
    expect(
      evaluateExpectedVote(
        "partition",
        { scorePartition: { groups: [["a", "b"], ["c"]] } },
        [["c"], ["b", "a"]],
      ),
    ).toBe(true);
  });
});
