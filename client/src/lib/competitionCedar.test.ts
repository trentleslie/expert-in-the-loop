import { describe, expect, it } from "vitest";
import { campaignConfigSchema, resolveCampaignConfig } from "@shared/campaignConfig";
import {
  CEDAR_CAMPAIGN_PRESETS,
  analyzeUploadedContent,
  formatInitialVote,
  formatMetricWithCI,
  formatPendingVoteChoice,
  formatStructuredEntries,
  formatVoteSummary,
  voteRequiresReason,
} from "./competitionCedar";

describe("CEDAR_CAMPAIGN_PRESETS", () => {
  it("all presets validate cleanly against campaignConfigSchema", () => {
    expect(CEDAR_CAMPAIGN_PRESETS).toHaveLength(3);
    for (const preset of CEDAR_CAMPAIGN_PRESETS) {
      const parsed = campaignConfigSchema.safeParse(preset.config);
      expect(parsed.success, `preset ${preset.id} should be valid`).toBe(true);
    }
  });

  it("populates expected scoring, blinding, reasonTaxonomy, and calibration defaults", () => {
    const cert = CEDAR_CAMPAIGN_PRESETS.find((p) => p.id === "certificate_audit")!;
    expect(cert.config.scoring.mode).toBe("certificate_review");
    expect(cert.config.blinding?.aiVisibility).toBe("human_first_reveal");
    expect(cert.config.reasonTaxonomy?.enabled).toBe(true);
    expect(cert.config.reasonTaxonomy?.requireReasonOnReject).toBe(true);
    expect(cert.config.calibration?.enabled).toBe(true);

    const cohort = CEDAR_CAMPAIGN_PRESETS.find((p) => p.id === "cohort_harmonization")!;
    expect(cohort.config.scoring.mode).toBe("sssom_relation");
    expect(cohort.config.blinding?.aiVisibility).toBe("human_first_reveal");

    const part = CEDAR_CAMPAIGN_PRESETS.find((p) => p.id === "overmerge_partition")!;
    expect(part.config.scoring.mode).toBe("partition");
  });
});

describe("formatVoteSummary & formatInitialVote", () => {
  it("decodes all 7 scoring modes without raw JSON or em dashes", () => {
    expect(
      formatVoteSummary(
        { mode: "binary", binary: { labels: { positive: "Same", negative: "Different", neutral: "Unsure" } } },
        { scoreBinary: "match" },
      ),
    ).toBe("Same");

    expect(
      formatVoteSummary(
        { mode: "numeric", numeric: { min: 1, max: 5, labels: { "5": "Exact" } } },
        { scoreNumeric: 5 },
      ),
    ).toBe("5 - Exact");

    expect(
      formatVoteSummary(
        { mode: "partition", partition: { maxGroups: 8 } },
        { scorePartition: { groups: [["a", "b"], ["c"]] } },
      ),
    ).toBe("Over-merge (2 concepts)");

    expect(
      formatVoteSummary({ mode: "exclusion" }, { scoreExclusion: { excluded: ["m1"] } }),
    ).toBe("Over-merge (1 flagged)");

    expect(
      formatVoteSummary(
        { mode: "candidate_selection" },
        { scoreCandidate: { selectedId: "CHEBI:17761", disposition: "selected" } },
      ),
    ).toBe("Selected: CHEBI:17761");

    expect(
      formatVoteSummary(
        { mode: "candidate_selection" },
        { scoreCandidate: { selectedId: null, disposition: "none_match" } },
      ),
    ).toBe("None Match");

    expect(
      formatVoteSummary(
        { mode: "sssom_relation", sssom: { exactOnly: false } },
        { scoreSssom: "closeMatch" },
      ),
    ).toBe("closeMatch");

    expect(
      formatVoteSummary(
        { mode: "certificate_review" },
        { scoreCertificate: { verdict: "wrong_node", suggestedId: "HMDB:00001" } },
      ),
    ).toBe("Wrong Node (HMDB:00001)");
  });

  it("decodes human_first_reveal initialVote payloads cleanly", () => {
    const label = formatInitialVote(
      { mode: "certificate_review" },
      { scoreCertificate: { verdict: "confirmed" } },
    );
    expect(label).toBe("Confirmed");
    expect(label).not.toContain("{");
  });

  it("formats pending choices cleanly", () => {
    expect(
      formatPendingVoteChoice(
        { mode: "sssom_relation", sssom: { exactOnly: false } },
        { type: "sssom_relation", value: "exactMatch" },
      ),
    ).toBe("exactMatch");
  });
});

describe("voteRequiresReason", () => {
  const strictConfig = resolveCampaignConfig({
    scoring: { mode: "binary", binary: { labels: { positive: "Yes", negative: "No", neutral: "Unsure" } } },
    consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70, numericConfirmThreshold: 4, numericRejectThreshold: 2 },
    display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
    import: { sourcePrefixFilter: false },
    reasonTaxonomy: { enabled: true, requireReasonOnReject: true, codes: [] },
  });

  it("flags rejecting choices across modes when requireReasonOnReject is enabled", () => {
    expect(voteRequiresReason({ type: "binary", value: "no_match" }, strictConfig)).toBe(true);
    expect(voteRequiresReason({ type: "binary", value: "match" }, strictConfig)).toBe(false);
    expect(voteRequiresReason({ type: "sssom_relation", value: "no_match" }, strictConfig)).toBe(true);
    expect(voteRequiresReason({ type: "sssom_relation", value: "exactMatch" }, strictConfig)).toBe(false);
    expect(
      voteRequiresReason({ type: "certificate_review", value: { verdict: "wrong_node" } }, strictConfig),
    ).toBe(true);
    expect(
      voteRequiresReason({ type: "certificate_review", value: { verdict: "confirmed" } }, strictConfig),
    ).toBe(false);
    expect(
      voteRequiresReason(
        { type: "candidate_selection", value: { selectedId: null, disposition: "mixture" } },
        strictConfig,
      ),
    ).toBe(true);
    expect(
      voteRequiresReason({ type: "partition", value: [["a"], ["b"]] }, strictConfig),
    ).toBe(true);
    expect(
      voteRequiresReason({ type: "exclusion", value: ["m1"] }, strictConfig),
    ).toBe(true);
  });
});

describe("formatStructuredEntries & formatMetricWithCI", () => {
  it("formats nested values safely without [object Object] or raw JSON", () => {
    const entries = formatStructuredEntries({
      status: "resolved",
      score: 0.91234,
      tags: ["lipid", "serum"],
      empty: null,
      members: [{ id: "1", text: "ignored" }],
      nested: { source: "kestrel", rank: 1 },
    });
    expect(entries.find((e) => e.key === "members")).toBeUndefined();
    expect(entries.find((e) => e.key === "empty")).toBeUndefined();
    expect(entries.find((e) => e.key === "score")?.value).toBe("0.912");
    expect(entries.find((e) => e.key === "tags")?.value).toBe("lipid, serum");
    expect(entries.find((e) => e.key === "nested")?.value).toBe("Source: kestrel; Rank: 1");
  });

  it("formats metric with 95% CI cleanly", () => {
    expect(formatMetricWithCI(0.8421, [0.71, 0.95])).toEqual({
      primary: "0.842",
      range: "95% CI: 0.710 to 0.950",
    });
    expect(formatMetricWithCI(null, null)).toEqual({ primary: "N/A", range: null });
  });
});

describe("analyzeUploadedContent", () => {
  it("auto-detects harmonize_cohorts TSV including 1-sided unresolved rows", () => {
    const tsv = [
      "cohort_a_key\tcohort_a_name\tcohort_b_key\tcohort_b_name\tarm\tbasis\tllm_confidence\tresolution_layer",
      "CA_1\tCreatine Kinase\tCB_1\tCK-MB\tmatched\tShared symbol\t0.95\tauthoritative_xref",
      "CA_2\tUnmatched Lipid\t\t\tunresolved\tNo counterpart\t0.0\tunspecified",
    ].join("\n");

    const analysis = analyzeUploadedContent("harmonize_cohorts_sample.tsv", tsv, "c1", "cohort_harmonization");
    expect(analysis.kind).toBe("delimited");
    expect(analysis.delimiter).toBe("\t");
    expect(analysis.detectedFormat).toBe("harmonize_cohorts");
    expect(analysis.canDirectImport).toBe(true);
    expect(analysis.pairs).toHaveLength(2);
    expect(analysis.shapeCounts.pair).toBe(1);
    expect(analysis.shapeCounts.unmapped).toBe(1);
  });

  it("auto-detects biomapper_entity JSON with warmups, sentinels, certificates, and unmapped items", () => {
    const payload = JSON.stringify({
      entities: [
        {
          id: "E1",
          name: "Glucose",
          chosen_kg_id: "CHEBI:17234",
          chosen_kg_name: "D-glucose",
          resolution_certificate: { method: "exact_synonym", verified: true },
          isWarmup: true,
          warmupExplanation: "Exact canonical match.",
        },
        {
          id: "E2",
          name: "Unknown Peak 99",
          chosen_kg_id: null,
          isSentinel: true,
        },
      ],
    });
    const analysis = analyzeUploadedContent("biomapper_entity_sample.json", payload, "c1", "certificate_audit");
    expect(analysis.detectedFormat).toBe("biomapper_entity");
    expect(analysis.canDirectImport).toBe(true);
    expect(analysis.warmupCount).toBe(1);
    expect(analysis.sentinelCount).toBe(1);
    expect(analysis.certificateCount).toBe(1);
    expect(analysis.shapeCounts.unmapped).toBe(1);
  });
});
