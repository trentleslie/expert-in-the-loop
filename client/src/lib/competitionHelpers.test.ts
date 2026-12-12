import { describe, it, expect } from "vitest";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import {
  formatVoteValue,
  formatDraftVote,
  formatInitialVoteSummary,
  initialVoteToDraft,
  isClientRejectionVote,
  formatCleanValue,
  formatResolutionCertificate,
  formatMetricWithCI,
  formatPercent,
  formatExpectedReference,
} from "./competitionHelpers";

describe("competitionHelpers", () => {
  describe("formatVoteValue across all 7 scoring modes", () => {
    it("decodes binary votes using campaign labels", () => {
      const scoring: CampaignConfig["scoring"] = {
        mode: "binary",
        binary: { labels: { positive: "Equivalent", negative: "Distinct", neutral: "Uncertain" } },
      };
      expect(formatVoteValue(scoring, { scoreBinary: "match" })).toBe("Equivalent");
      expect(formatVoteValue(scoring, { scoreBinary: "no_match" })).toBe("Distinct");
      expect(formatVoteValue(scoring, { scoreBinary: "unsure" })).toBe("Uncertain");
    });

    it("decodes numeric votes with optional label", () => {
      const scoring: CampaignConfig["scoring"] = {
        mode: "numeric",
        numeric: { min: 1, max: 5, labels: { "5": "Exact" } },
      };
      expect(formatVoteValue(scoring, { scoreNumeric: 5 })).toBe("5 (Exact)");
      expect(formatVoteValue(scoring, { scoreNumeric: 3 })).toBe("3");
    });

    it("decodes partition and exclusion votes without em dashes", () => {
      expect(formatVoteValue(undefined, { scorePartition: { groups: [["a", "b"]] } })).toBe("One concept");
      expect(formatVoteValue(undefined, { scorePartition: { groups: [["a"], ["b"]] } })).toBe(
        "Over-merge (2 concepts)",
      );
      expect(formatVoteValue(undefined, { scoreExclusion: { excluded: [] } })).toBe("One concept");
      expect(formatVoteValue(undefined, { scoreExclusion: { excluded: ["m1", "m2"] } })).toBe(
        "Over-merge (2 flagged)",
      );
    });

    it("decodes candidate_selection, sssom_relation, and certificate_review votes", () => {
      expect(
        formatVoteValue(undefined, {
          scoreCandidate: { selectedId: "CHEBI:17761", disposition: "selected" },
        }),
      ).toBe("Selected: CHEBI:17761");
      expect(
        formatVoteValue(undefined, {
          scoreCandidate: { selectedId: null, disposition: "none_match" },
        }),
      ).toBe("None match");
      expect(formatVoteValue(undefined, { scoreSssom: "exactMatch" })).toBe("Exact match");
      expect(formatVoteValue(undefined, { scoreSssom: "no_match" })).toBe("No match");
      expect(
        formatVoteValue(undefined, {
          scoreCertificate: { verdict: "wrong_node", suggestedId: "CHEBI:1234" },
        }),
      ).toBe("Wrong node (suggested: CHEBI:1234)");
      expect(
        formatVoteValue(undefined, {
          scoreCertificate: { verdict: "correct_refusal" },
        }),
      ).toBe("Correct refusal");
    });
  });

  describe("initialVoteToDraft & formatInitialVoteSummary", () => {
    it("round-trips Stage 1 reveal payloads cleanly", () => {
      const draft = initialVoteToDraft("certificate_review", {
        scoreCertificate: { verdict: "confirmed" },
      });
      expect(draft).toEqual({ mode: "certificate_review", value: { verdict: "confirmed" } });
      expect(formatDraftVote({ mode: "certificate_review" }, draft)).toBe("Confirmed");
      expect(
        formatInitialVoteSummary({ mode: "certificate_review" }, { scoreCertificate: { verdict: "confirmed" } }),
      ).toBe("Confirmed");
    });
  });

  describe("isClientRejectionVote", () => {
    it("mirrors server rejection rules across all 7 scoring modes", () => {
      const numConfig: CampaignConfig = {
        ...DEFAULT_CAMPAIGN_CONFIG,
        scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
        consensus: { ...DEFAULT_CAMPAIGN_CONFIG.consensus, numericConfirmThreshold: 4, numericRejectThreshold: 2 },
      };

      expect(isClientRejectionVote({ mode: "binary", value: "no_match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
      expect(isClientRejectionVote({ mode: "binary", value: "match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
      expect(isClientRejectionVote({ mode: "numeric", value: 2 }, numConfig)).toBe(true);
      expect(isClientRejectionVote({ mode: "numeric", value: 4 }, numConfig)).toBe(false);
      expect(isClientRejectionVote({ mode: "partition", value: [["a"], ["b"]] }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
      expect(isClientRejectionVote({ mode: "partition", value: [["a", "b"]] }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
      expect(isClientRejectionVote({ mode: "exclusion", value: ["a"] }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
      expect(isClientRejectionVote({ mode: "exclusion", value: [] }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
      expect(
        isClientRejectionVote(
          { mode: "candidate_selection", value: { selectedId: null, disposition: "none_match" } },
          DEFAULT_CAMPAIGN_CONFIG,
        ),
      ).toBe(true);
      expect(
        isClientRejectionVote(
          { mode: "candidate_selection", value: { selectedId: "CHEBI:1", disposition: "selected" } },
          DEFAULT_CAMPAIGN_CONFIG,
        ),
      ).toBe(false);
      expect(isClientRejectionVote({ mode: "sssom_relation", value: "no_match" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(true);
      expect(isClientRejectionVote({ mode: "sssom_relation", value: "broadMatch" }, DEFAULT_CAMPAIGN_CONFIG)).toBe(false);
      expect(
        isClientRejectionVote(
          { mode: "certificate_review", value: { verdict: "wrong_node" } },
          DEFAULT_CAMPAIGN_CONFIG,
        ),
      ).toBe(true);
      expect(
        isClientRejectionVote(
          { mode: "certificate_review", value: { verdict: "confirmed" } },
          DEFAULT_CAMPAIGN_CONFIG,
        ),
      ).toBe(false);
    });
  });

  describe("formatCleanValue & formatResolutionCertificate", () => {
    it("formats nested values without raw JSON or null artifacts", () => {
      expect(formatCleanValue(null)).toBe("Not provided");
      expect(formatCleanValue(Number.NaN)).toBe("N/A");
      expect(formatCleanValue(["CHEBI:1", "HMDB:2"])).toBe("CHEBI:1, HMDB:2");
      expect(formatCleanValue({ score: 0.92, source: "kestrel" })).toBe("Score: 0.92 | Source: kestrel");

      const fields = formatResolutionCertificate({
        status: "resolved",
        refusal_reason: null,
        evidence_sources: ["CHEBI", "HMDB"],
      });
      expect(fields).toEqual([
        { key: "status", label: "Status", value: "resolved" },
        { key: "evidence_sources", label: "Evidence sources", value: "CHEBI, HMDB" },
      ]);
    });
  });

  describe("formatMetricWithCI, formatPercent, formatExpectedReference", () => {
    it("formats metrics safely without NaN", () => {
      expect(formatMetricWithCI(0.81234, [0.701, 0.921])).toEqual({
        headline: "0.812",
        ciLabel: "95% CI: 0.701 to 0.921",
      });
      expect(formatMetricWithCI(null, null)).toEqual({ headline: "N/A", ciLabel: null });
      expect(formatPercent(0.875, 1)).toBe("87.5%");
      expect(formatPercent(null)).toBe("N/A");
      expect(formatExpectedReference({ mode: "certificate_review" }, { verdict: "correct_refusal" })).toBe(
        "Correct refusal",
      );
    });
  });
});
