import { describe, expect, it } from "vitest";
import {
  computeDawidSkeneSummaryMetrics,
  computeSentinelOverall,
  formatCertificateEntries,
  formatInitialVoteSummary,
  formatMetadataEntries,
  formatMetricWithCI,
  formatPendingVoteLabel,
  formatStructuredValue,
  formatVoteValue,
  inspectUploadPayload,
  isRejectionOrOverrideVote,
} from "./competitionHelpers";
import type { CampaignConfig } from "@shared/campaignConfig";

const BINARY_SCORING: CampaignConfig["scoring"] = {
  mode: "binary",
  binary: { labels: { positive: "Equivalent", negative: "Different", neutral: "Unsure" } },
};

const NUMERIC_SCORING: CampaignConfig["scoring"] = {
  mode: "numeric",
  numeric: { min: 1, max: 5, labels: { "1": "Unrelated", "5": "Exact" } },
};

describe("formatVoteValue", () => {
  it("decodes all 7 scoring modes into readable labels without raw JSON", () => {
    expect(formatVoteValue(BINARY_SCORING, { scoreBinary: "match" })).toBe("Equivalent");
    expect(formatVoteValue(NUMERIC_SCORING, { scoreNumeric: 5 })).toBe("5 (Exact)");
    expect(formatVoteValue(NUMERIC_SCORING, { scoreNumeric: 3 })).toBe("Score 3");
    expect(formatVoteValue(undefined, { scorePartition: { groups: [["a", "b"]] } })).toBe(
      "One concept",
    );
    expect(formatVoteValue(undefined, { scorePartition: { groups: [["a"], ["b"]] } })).toBe(
      "Over-merge (2 concepts)",
    );
    expect(formatVoteValue(undefined, { scoreExclusion: { excluded: [] } })).toBe("One concept");
    expect(formatVoteValue(undefined, { scoreExclusion: { excluded: ["m1", "m2"] } })).toBe(
      "Over-merge (2 flagged)",
    );
    expect(
      formatVoteValue(undefined, {
        scoreCandidate: { selectedId: "CHEBI:17761", disposition: "selected" },
      }),
    ).toBe("Selected: CHEBI:17761");
    expect(
      formatVoteValue(undefined, {
        scoreCandidate: { selectedId: null, disposition: "none_match" },
      }),
    ).toBe("None Match");
    expect(formatVoteValue(undefined, { scoreSssom: "exactMatch" })).toBe("exactMatch");
    expect(formatVoteValue(undefined, { scoreSssom: "no_match" })).toBe("No Match");
    expect(
      formatVoteValue(undefined, {
        scoreCertificate: { verdict: "wrong_node", suggestedId: "MONDO:0005015" },
      }),
    ).toBe("Wrong Node (suggested: MONDO:0005015)");
  });

  it("handles null/empty votes safely", () => {
    expect(formatVoteValue(undefined, null)).toBe("No vote");
    expect(formatVoteValue(undefined, {})).toBe("Unscored");
  });
});

describe("formatInitialVoteSummary", () => {
  it("decodes Stage 1 reveal payloads cleanly instead of raw JSON", () => {
    expect(formatInitialVoteSummary(BINARY_SCORING, { scoreBinary: "no_match" })).toBe("Different");
    expect(
      formatInitialVoteSummary(undefined, {
        scoreCertificate: { verdict: "confirmed" },
      }),
    ).toBe("Confirmed");
    expect(
      formatInitialVoteSummary(undefined, {
        scoreCandidate: { selectedId: "HGNC:11998", disposition: "selected" },
      }),
    ).toBe("Selected: HGNC:11998");
    expect(formatInitialVoteSummary(undefined, null)).toBe("Recorded");
  });
});

describe("isRejectionOrOverrideVote", () => {
  it("identifies rejecting or overriding choices across modes", () => {
    expect(isRejectionOrOverrideVote({ type: "binary", value: "no_match" })).toBe(true);
    expect(isRejectionOrOverrideVote({ type: "binary", value: "match" })).toBe(false);
    expect(
      isRejectionOrOverrideVote(
        { type: "numeric", value: 2 },
        { minVotes: 2, confirmPct: 70, rejectPct: 70, numericRejectThreshold: 2, numericConfirmThreshold: 4 },
      ),
    ).toBe(true);
    expect(
      isRejectionOrOverrideVote(
        { type: "numeric", value: 4 },
        { minVotes: 2, confirmPct: 70, rejectPct: 70, numericRejectThreshold: 2, numericConfirmThreshold: 4 },
      ),
    ).toBe(false);
    expect(isRejectionOrOverrideVote({ type: "partition", value: [["a"], ["b"]] })).toBe(true);
    expect(isRejectionOrOverrideVote({ type: "partition", value: [["a", "b"]] })).toBe(false);
    expect(isRejectionOrOverrideVote({ type: "exclusion", value: ["m1"] })).toBe(true);
    expect(isRejectionOrOverrideVote({ type: "exclusion", value: [] })).toBe(false);
    expect(
      isRejectionOrOverrideVote({
        type: "candidate_selection",
        value: { selectedId: null, disposition: "none_match" },
      }),
    ).toBe(true);
    expect(
      isRejectionOrOverrideVote({
        type: "candidate_selection",
        value: { selectedId: "CHEBI:1", disposition: "selected" },
      }),
    ).toBe(false);
    expect(isRejectionOrOverrideVote({ type: "sssom_relation", value: "no_match" })).toBe(true);
    expect(isRejectionOrOverrideVote({ type: "sssom_relation", value: "exactMatch" })).toBe(false);
    expect(
      isRejectionOrOverrideVote({
        type: "certificate_review",
        value: { verdict: "wrong_node" },
      }),
    ).toBe(true);
    expect(
      isRejectionOrOverrideVote({
        type: "certificate_review",
        value: { verdict: "confirmed" },
      }),
    ).toBe(false);
  });
});

describe("formatPendingVoteLabel", () => {
  it("never emits U+2014 em dashes", () => {
    const label = formatPendingVoteLabel(
      { mode: "partition", partition: { maxGroups: 8 } },
      { type: "partition", value: [["a"], ["b"]] },
    );
    expect(label).not.toContain("\u2014");
  });
});

describe("formatStructuredValue, formatCertificateEntries, and formatMetadataEntries", () => {
  it("formats nested objects and arrays without [object Object] or raw JSON", () => {
    expect(formatStructuredValue(["CHEBI:1", "CHEBI:2"])).toBe("CHEBI:1, CHEBI:2");
    expect(formatStructuredValue({ status: "verified", score: 0.94 })).toBe(
      "Status: verified; Score: 0.94",
    );
    expect(formatStructuredValue(null)).toBe("None");

    const cert = formatCertificateEntries({
      resolution_status: "verified",
      evidence_ids: ["PMID:12345", "CHEBI:17761"],
      empty_field: null,
    });
    expect(cert).toHaveLength(2);
    expect(cert[0]).toEqual({
      key: "resolution_status",
      label: "Resolution Status",
      value: "verified",
    });

    const meta = formatMetadataEntries({
      members: [{ id: "a", text: "A" }],
      source_url: "https://example.org/item",
      curies: ["CHEBI:1"],
    });
    expect(meta.map((m) => m.key)).toEqual(["source_url", "curies"]);
    expect(meta[0].isUrl).toBe(true);
  });
});

describe("KPI formatting helpers", () => {
  it("formats metrics with CI, sentinel overall, and Dawid-Skene certainty", () => {
    expect(formatMetricWithCI(0.8123, [0.7012, 0.9234])).toEqual({
      point: "0.812",
      ci: "95% CI: 0.701 to 0.923",
    });
    expect(formatMetricWithCI(null, null)).toEqual({ point: "N/A", ci: null });

    expect(
      computeSentinelOverall([
        { userId: "u1", totalSentinels: 4, correctSentinels: 3, accuracy: 0.75 },
        { userId: "u2", totalSentinels: 4, correctSentinels: 4, accuracy: 1 },
      ]),
    ).toEqual({ total: 8, correct: 7, accuracyPct: "88%" });

    expect(
      computeDawidSkeneSummaryMetrics({
        converged: true,
        iterations: 12,
        raters: [],
        itemPosteriors: [
          { itemId: "p1", posteriors: { match: 0.95 }, mapCategory: "match", confidence: 0.95, voteCount: 2 },
          { itemId: "p2", posteriors: { match: 0.75 }, mapCategory: "match", confidence: 0.75, voteCount: 2 },
        ],
      }),
    ).toEqual({ meanCertaintyPct: "85%", highCertaintyCount: 1, totalItems: 2 });
  });
});

describe("inspectUploadPayload", () => {
  it("auto-detects harmonize_cohorts TSV including 1-sided unresolved rows", () => {
    const tsv = [
      "cohort_a_key\tcohort_a_name\tcohort_b_key\tcohort_b_name\tarm\tbasis\tllm_confidence\tresolution_layer",
      "CA_1\tCreatine Kinase\tCB_1\tCK-MB\tmatched\tShared HGNC\t0.95\tauthoritative_xref",
      "CA_2\tUnmatched Lipid\t\t\tunresolved\tNo counterpart\t0.0\tunspecified",
    ].join("\n");

    const preview = inspectUploadPayload(tsv, "harmonize_cohorts_sample.tsv", "camp-1", "custom");
    expect(preview.format).toBe("harmonize_cohorts");
    expect(preview.canDirectIngest).toBe(true);
    expect(preview.pairs).toHaveLength(2);
    expect(preview.shapeCounts.pair).toBe(1);
    expect(preview.shapeCounts.unmapped).toBe(1);
    expect(preview.pairs[1].targetId).toBeNull();
  });

  it("auto-detects biomapper_entity JSON with candidates, certificates, warmups, and sentinels", () => {
    const payload = JSON.stringify({
      entities: [
        {
          id: "E1",
          name: "Glucose",
          chosen_kg_id: "CHEBI:17234",
          chosen_kg_name: "D-glucose",
          candidates: [{ id: "CHEBI:17234", label: "D-glucose", score: 0.98 }],
          resolution_certificate: { status: "verified" },
          isWarmup: true,
          warmupExplanation: "Exact ChEBI match.",
        },
        {
          id: "E2",
          name: "Unknown peak",
          chosen_kg_id: null,
          isSentinel: true,
          sentinelExpected: { mode: "certificate_review", expectedValue: "correct_refusal" },
        },
      ],
    });

    const preview = inspectUploadPayload(payload, "biomapper_entity_sample.json", "camp-1", "custom");
    expect(preview.format).toBe("biomapper_entity");
    expect(preview.canDirectIngest).toBe(true);
    expect(preview.warmupCount).toBe(1);
    expect(preview.sentinelCount).toBe(1);
    expect(preview.candidateItemCount).toBe(1);
    expect(preview.certificateItemCount).toBe(1);
    expect(preview.shapeCounts.single_entity).toBe(1);
    expect(preview.shapeCounts.unmapped).toBe(1);
  });
});
