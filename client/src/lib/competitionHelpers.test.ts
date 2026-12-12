import { describe, it, expect } from "vitest";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import {
  buildInitialVoteBody,
  canDirectUploadTabular,
  extractFilenameFromDisposition,
  formatApiError,
  formatCertificateEntries,
  formatDraftVoteSummary,
  formatHumanToken,
  formatInitialVoteSummary,
  formatMetadataValue,
  formatMetricWithCI,
  formatPercent,
  formatScoringModeLabel,
  formatVotePayloadSummary,
  formatWarmupExpected,
  getCandidateDispositionForKey,
  getShortcutKeyForCandidateDisposition,
  isClientRejectionVote,
  parseDelimitedText,
  parseInitialVoteToDraft,
  readJsonOrThrow,
  summarizeDelimitedText,
  summarizeVerificationScorecard,
} from "./competitionHelpers";

describe("isClientRejectionVote", () => {
  const numericCfg: CampaignConfig = {
    ...DEFAULT_CAMPAIGN_CONFIG,
    scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
    consensus: {
      ...DEFAULT_CAMPAIGN_CONFIG.consensus,
      numericConfirmThreshold: 4,
      numericRejectThreshold: 2,
    },
  };

  it("identifies rejections across all 7 scoring modes", () => {
    expect(
      isClientRejectionVote("binary", { type: "binary", value: "no_match" }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(true);
    expect(
      isClientRejectionVote("binary", { type: "binary", value: "match" }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(false);

    expect(
      isClientRejectionVote("numeric", { type: "numeric", value: 2 }, numericCfg),
    ).toBe(true);
    expect(
      isClientRejectionVote("numeric", { type: "numeric", value: 4 }, numericCfg),
    ).toBe(false);

    expect(
      isClientRejectionVote("partition", { type: "partition", value: [["a"], ["b"]] }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(true);
    expect(
      isClientRejectionVote("partition", { type: "partition", value: [["a", "b"]] }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(false);

    expect(
      isClientRejectionVote("exclusion", { type: "exclusion", value: ["a"] }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(true);
    expect(
      isClientRejectionVote("exclusion", { type: "exclusion", value: [] }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(false);

    expect(
      isClientRejectionVote(
        "candidate_selection",
        { type: "candidate_selection", value: { selectedId: null, disposition: "none_match" } },
        DEFAULT_CAMPAIGN_CONFIG,
      ),
    ).toBe(true);
    expect(
      isClientRejectionVote(
        "candidate_selection",
        { type: "candidate_selection", value: { selectedId: "CHEBI:1", disposition: "selected" } },
        DEFAULT_CAMPAIGN_CONFIG,
      ),
    ).toBe(false);

    expect(
      isClientRejectionVote("sssom_relation", { type: "sssom_relation", value: "no_match" }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(true);
    expect(
      isClientRejectionVote("sssom_relation", { type: "sssom_relation", value: "exactMatch" }, DEFAULT_CAMPAIGN_CONFIG),
    ).toBe(false);

    expect(
      isClientRejectionVote(
        "certificate_review",
        { type: "certificate_review", value: { verdict: "wrong_node" } },
        DEFAULT_CAMPAIGN_CONFIG,
      ),
    ).toBe(true);
    expect(
      isClientRejectionVote(
        "certificate_review",
        { type: "certificate_review", value: { verdict: "confirmed" } },
        DEFAULT_CAMPAIGN_CONFIG,
      ),
    ).toBe(false);
  });
});

describe("Stage 1 initialVote round-trip and clean formatting", () => {
  it("round-trips certificate_review initialVote without raw JSON in display", () => {
    const body = buildInitialVoteBody({
      type: "certificate_review",
      value: { verdict: "wrong_node", suggestedId: "CHEBI:17761" },
    });
    expect(body).toEqual({
      scoreCertificate: { verdict: "wrong_node", suggestedId: "CHEBI:17761" },
    });

    const parsed = parseInitialVoteToDraft("certificate_review", body);
    expect(parsed).toEqual({
      type: "certificate_review",
      value: { verdict: "wrong_node", suggestedId: "CHEBI:17761" },
    });

    const summary = formatInitialVoteSummary({ mode: "certificate_review" }, body);
    expect(summary).toBe("Wrong node (CHEBI:17761)");
    expect(summary).not.toContain("{");
  });

  it("formats all 7 vote payload modes cleanly without em dashes", () => {
    const cases = [
      formatVotePayloadSummary(DEFAULT_CAMPAIGN_CONFIG.scoring, { scoreBinary: "match" }),
      formatVotePayloadSummary({ mode: "numeric", numeric: { min: 1, max: 5, labels: { "5": "Exact" } } }, { scoreNumeric: 5 }),
      formatVotePayloadSummary({ mode: "partition", partition: { maxGroups: 8 } }, { scorePartition: { groups: [["a"], ["b"]] } }),
      formatVotePayloadSummary({ mode: "exclusion" }, { scoreExclusion: { excluded: ["a"] } }),
      formatVotePayloadSummary({ mode: "candidate_selection" }, { scoreCandidate: { selectedId: null, disposition: "mixture" } }),
      formatVotePayloadSummary({ mode: "sssom_relation", sssom: { exactOnly: false } }, { scoreSssom: "closeMatch" }),
      formatVotePayloadSummary({ mode: "certificate_review" }, { scoreCertificate: { verdict: "correct_refusal" } }),
    ];
    expect(cases).toEqual([
      "Match",
      "5 (Exact)",
      "Over-merge (2 concepts)",
      "Over-merge (1 flagged)",
      "Mixture or composite",
      "Close match",
      "Correct refusal",
    ]);
    for (const label of cases) {
      expect(label).not.toContain("\u2014");
      expect(label).not.toContain("{");
    }
  });

  it("formats draft vote and warmup expected values cleanly", () => {
    expect(
      formatDraftVoteSummary(
        { mode: "sssom_relation", sssom: { exactOnly: true } },
        { type: "sssom_relation", value: "exactMatch" },
      ),
    ).toBe("Exact match");
    expect(
      formatWarmupExpected({ mode: "certificate_review" }, { verdict: "confirmed" }),
    ).toBe("Confirmed");
  });
});

describe("metadata, certificate, and tabular upload detection", () => {
  it("never outputs [object Object] or raw JSON for nested metadata or certificates", () => {
    expect(formatMetadataValue({ status: "verified", refs: ["A", "B"] })).toBe(
      "Status: verified; Refs: A, B",
    );
    expect(formatMetadataValue(null)).toBe("");
    expect(formatMetadataValue(undefined)).toBe("");

    const entries = formatCertificateEntries({
      certificate_status: "verified",
      evidence_sources: ["RefMet", "ChEBI"],
      empty_field: null,
    });
    expect(entries).toEqual([
      { key: "certificate_status", label: "Certificate status", value: "verified" },
      { key: "evidence_sources", label: "Evidence sources", value: "RefMet, ChEBI" },
    ]);
  });

  it("detects direct-uploadable standard EITL and harmonize_cohorts TSVs", () => {
    expect(canDirectUploadTabular(["source_text", "source_id", "target_text"])).toEqual({
      directUpload: true,
      detectedSchema: "standard_eitl",
    });
    expect(canDirectUploadTabular(["arm", "basis", "a_key", "a_name", "b_key", "b_name"])).toEqual({
      directUpload: true,
      detectedSchema: "harmonize_cohorts",
    });
    expect(canDirectUploadTabular(["col_1", "col_2"])).toEqual({
      directUpload: false,
      detectedSchema: "custom",
    });
  });
});

describe("scorecard metric helpers", () => {
  it("formats metrics with 95% CI and summarizes Dawid-Skene and sentinels", () => {
    expect(formatMetricWithCI(0.8123, [0.71, 0.91])).toEqual({
      primary: "0.812",
      interval: "95% CI: 0.710 to 0.910",
    });
    expect(formatMetricWithCI(null, null)).toEqual({ primary: "N/A", interval: null });
    expect(formatPercent(0.875)).toBe("87.5%");
    expect(formatPercent(null)).toBe("N/A");

    const summary = summarizeVerificationScorecard({
      dawidSkene: {
        converged: true,
        itemPosteriors: [{ confidence: 0.9 }, { confidence: 0.8 }],
      },
      sentinelSummary: [
        { totalSentinels: 4, correctSentinels: 3 },
        { totalSentinels: 2, correctSentinels: 2 },
      ],
    });
    expect(summary.meanPosteriorConfidence).toBeCloseTo(0.85, 5);
    expect(summary.sentinelCorrect).toBe(5);
    expect(summary.sentinelTotal).toBe(6);
    expect(summary.sentinelAccuracy).toBeCloseTo(5 / 6, 5);
  });
});

describe("formatApiError and readJsonOrThrow", () => {
  it("extracts JSON message/error without leaking braces or em dashes", () => {
    expect(
      formatApiError(new Error('400: {"message":"Reason code required for rejection"}')),
    ).toBe("Reason code required for rejection");
    expect(
      formatApiError(new Error('409: {"error":"Duplicate pair \u2014 skipped"}')),
    ).toBe("Duplicate pair - skipped");
  });

  it("maps HTML proxy error pages and 413/502/503/504 statuses to clean messages", () => {
    const html502 = formatApiError(
      new Error("502: <html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>"),
    );
    expect(html502).toContain("502");
    expect(html502).not.toContain("<html");

    const html504 = formatApiError(
      new Error("504: <!DOCTYPE html><html><body>Gateway Timeout</body></html>"),
    );
    expect(html504).toContain("504");
    expect(html504).not.toContain("<!DOCTYPE");

    const html413 = formatApiError(
      new Error("413: <html><body>413 Request Entity Too Large</body></html>"),
    );
    expect(html413.toLowerCase()).toContain("too large");
    expect(html413).not.toContain("<html");
  });

  it("handles plain text errors and SyntaxError cleanly", () => {
    expect(formatApiError(new Error("403: Campaign is archived"))).toBe("Campaign is archived");
    expect(formatApiError(new SyntaxError("Unexpected token < in JSON"))).toContain(
      "unexpected response format",
    );
  });

  it("reads valid JSON and rejects 200 HTML interstitials cleanly", async () => {
    const okRes = new Response(JSON.stringify({ count: 7 }), { status: 200 });
    await expect(readJsonOrThrow<{ count: number }>(okRes)).resolves.toEqual({ count: 7 });

    const htmlRes = new Response("<!doctype html><html><body>Sign in</body></html>", {
      status: 200,
    });
    await expect(readJsonOrThrow(htmlRes)).rejects.toThrow(/200:/);
  });

  it("extracts filenames from Content-Disposition headers safely", () => {
    expect(
      extractFilenameFromDisposition('attachment; filename="alpha-report.sssom.tsv"', "fallback.tsv"),
    ).toBe("alpha-report.sssom.tsv");
    expect(
      extractFilenameFromDisposition("attachment; filename*=UTF-8''my%20report.csv", "fallback.csv"),
    ).toBe("my report.csv");
    expect(extractFilenameFromDisposition(null, "fallback.csv")).toBe("fallback.csv");
  });
});

describe("quote-aware CSV/TSV parser and delimited summary", () => {
  it("parses quoted commas, escaped quotes, and sanitizes blank/duplicate headers", () => {
    const csv = [
      'source_text,,target_text,source_text',
      '"PC(16:0/18:1), cis",extra1,"Phosphatidylcholine ""cis""",dup1',
      '"Glucose, D",extra2,,dup2',
    ].join("\n");

    const parsed = parseDelimitedText(csv);
    expect(parsed.delimiter).toBe(",");
    expect(parsed.columns).toEqual(["source_text", "Column 2", "target_text", "source_text (2)"]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      source_text: "PC(16:0/18:1), cis",
      "Column 2": "extra1",
      target_text: 'Phosphatidylcholine "cis"',
      "source_text (2)": "dup1",
    });
    expect(parsed.rows[1].target_text).toBe("");
  });

  it("computes unmappedCount across ALL rows, not only the first 3 samples", () => {
    const tsv = [
      "source_text\ttarget_text",
      "Item 1\tTarget 1",
      "Item 2\tTarget 2",
      "Item 3\tTarget 3",
      "Item 4\t",
      "Item 5\t",
      "Item 6\tTarget 6",
    ].join("\n");

    const summary = summarizeDelimitedText(tsv);
    expect(summary.rowCount).toBe(6);
    expect(summary.samples).toHaveLength(3);
    expect(summary.unmappedCount).toBe(2);
  });
});

describe("candidate mnemonic shortcuts and label humanizers", () => {
  it("maps N/M/X/U to candidate dispositions case-insensitively", () => {
    expect(getCandidateDispositionForKey("n")).toBe("none_match");
    expect(getCandidateDispositionForKey("M")).toBe("mixture");
    expect(getCandidateDispositionForKey("x")).toBe("unmappable");
    expect(getCandidateDispositionForKey("U")).toBe("unsure");
    expect(getCandidateDispositionForKey("z")).toBeNull();

    expect(getShortcutKeyForCandidateDisposition("none_match")).toBe("N");
    expect(getShortcutKeyForCandidateDisposition("mixture")).toBe("M");
    expect(getShortcutKeyForCandidateDisposition("unmappable")).toBe("X");
    expect(getShortcutKeyForCandidateDisposition("unsure")).toBe("U");
  });

  it("humanizes scoring mode labels and snake_case tokens without altering CURIEs", () => {
    expect(formatScoringModeLabel("certificate_review")).toBe("Certificate Review");
    expect(formatScoringModeLabel("candidate_selection")).toBe("Candidate Selection");
    expect(formatScoringModeLabel("sssom_relation")).toBe("SSSOM Relation");
    expect(formatHumanToken("NEEDS_EXPERT_CHECK")).toBe("Needs expert check");
    expect(formatHumanToken("wrong_node")).toBe("Wrong node");
    expect(formatHumanToken("CHEBI:15377")).toBe("CHEBI:15377");
  });
});
