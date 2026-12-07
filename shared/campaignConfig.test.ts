import { describe, it, expect } from "vitest";
import {
  campaignConfigSchema,
  DEFAULT_CAMPAIGN_CONFIG,
  defaultNumericThresholds,
  EVIDENCE_STATUS_VALUES,
  resolveCampaignConfig,
} from "./campaignConfig";

describe("campaignConfigSchema", () => {
  it("accepts the default (binary) config", () => {
    expect(campaignConfigSchema.safeParse(DEFAULT_CAMPAIGN_CONFIG).success).toBe(true);
  });

  it("accepts an exclusion config (no extra thresholds required)", () => {
    const cfg = {
      scoring: { mode: "exclusion" },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70 },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    const parsed = campaignConfigSchema.safeParse(cfg);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.scoring.mode).toBe("exclusion");
  });

  it("accepts a partition config (maxGroups defaulted)", () => {
    const cfg = {
      scoring: { mode: "partition", partition: {} },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70 },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    const parsed = campaignConfigSchema.safeParse(cfg);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.scoring.mode === "partition") {
      expect(parsed.data.scoring.partition.maxGroups).toBe(8); // schema default
    }
  });

  it("rejects a partition config with maxGroups out of range", () => {
    const cfg = {
      scoring: { mode: "partition", partition: { maxGroups: 99 } },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70 },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(false);
  });

  it("accepts a numeric config with valid thresholds (confirm > reject)", () => {
    const cfg = {
      scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        numericConfirmThreshold: 3.5,
        numericRejectThreshold: 2.0,
      },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(true);
  });

  it("rejects a numeric config missing the numeric thresholds", () => {
    const cfg = {
      scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70 },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    const result = campaignConfigSchema.safeParse(cfg);
    expect(result.success).toBe(false);
  });

  it("rejects inverted numeric thresholds (confirm <= reject)", () => {
    const cfg = {
      scoring: { mode: "numeric", numeric: { min: 1, max: 5 } },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        numericConfirmThreshold: 2.0,
        numericRejectThreshold: 3.5,
      },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(false);
  });

  it("rejects a non-https linkTemplate", () => {
    const cfg = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      display: { ...DEFAULT_CAMPAIGN_CONFIG.display, showExternalLinks: true, linkTemplate: "javascript:alert({targetId})" },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(false);
  });

  it("accepts an https linkTemplate containing {targetId}", () => {
    const cfg = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      display: { ...DEFAULT_CAMPAIGN_CONFIG.display, showExternalLinks: true, linkTemplate: "https://loinc.org/{targetId}" },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(true);
  });
});

describe("defaultNumericThresholds", () => {
  it.each([
    [1, 5],
    [1, 10],
    [1, 100],
    [1, 3], // mid-span that would otherwise collide on rounding
    [1, 2],
    [0, 4],
  ])("returns reject < confirm within [%i, %i]", (min, max) => {
    const { numericConfirmThreshold: confirm, numericRejectThreshold: reject } =
      defaultNumericThresholds(min, max);
    expect(reject).toBeGreaterThanOrEqual(min);
    expect(confirm).toBeLessThanOrEqual(max);
    expect(confirm).toBeGreaterThan(reject);
  });

  it("produces a config the schema accepts for numeric scoring", () => {
    const thresholds = defaultNumericThresholds(1, 5);
    const cfg = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      scoring: { mode: "numeric" as const, numeric: { min: 1, max: 5 } },
      consensus: { ...DEFAULT_CAMPAIGN_CONFIG.consensus, ...thresholds },
    };
    expect(campaignConfigSchema.safeParse(cfg).success).toBe(true);
  });
});

describe("BioMapper v2 config extensions", () => {
  it("includes deprecated in EVIDENCE_STATUS_VALUES", () => {
    expect(EVIDENCE_STATUS_VALUES).toContain("deprecated");
  });

  it("accepts candidate_selection, sssom_relation (with sssom defaults), and certificate_review", () => {
    for (const scoring of [
      { mode: "candidate_selection" as const },
      { mode: "sssom_relation" as const },
      { mode: "certificate_review" as const },
    ]) {
      const parsed = campaignConfigSchema.safeParse({
        ...DEFAULT_CAMPAIGN_CONFIG,
        scoring,
      });
      expect(parsed.success).toBe(true);
      if (parsed.success && parsed.data.scoring.mode === "sssom_relation") {
        expect(parsed.data.scoring.sssom.exactOnly).toBe(false);
      }
    }
  });

  it("resolves legacy v1 configs cleanly with full BioMapper defaults", () => {
    const v1 = {
      scoring: {
        mode: "binary" as const,
        binary: { labels: { positive: "Yes", negative: "No", neutral: "Unsure" } },
      },
      consensus: { minVotes: 2, confirmPct: 70, rejectPct: 70 },
      display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
      import: { sourcePrefixFilter: false },
    };
    const resolved = resolveCampaignConfig(v1);
    expect(resolved.consensus.method).toBe("threshold");
    expect(resolved.consensus.includeUnsureInAlpha).toBe(true);
    expect(resolved.blinding.aiVisibility).toBe("always_show");
    expect(resolved.blinding.randomizeCandidateOrder).toBe(false);
    expect(resolved.reasonTaxonomy.enabled).toBe(false);
    expect(resolved.reasonTaxonomy.codes.length).toBe(7);
    expect(resolved.queueStrategy).toBe("sequential");
    expect(resolved.calibration).toEqual({ enabled: false, warmupCount: 3 });
  });

  it("accepts dawid_skene, human_first_reveal, reasonTaxonomy, calibration, and studyPlan", () => {
    const cfg = {
      ...DEFAULT_CAMPAIGN_CONFIG,
      scoring: { mode: "certificate_review" as const },
      consensus: {
        ...DEFAULT_CAMPAIGN_CONFIG.consensus,
        method: "dawid_skene" as const,
        includeUnsureInAlpha: false,
      },
      blinding: { aiVisibility: "human_first_reveal" as const, randomizeCandidateOrder: true },
      reasonTaxonomy: {
        enabled: true,
        requireReasonOnReject: true,
        codes: [{ code: "wrong_id", label: "Wrong ID", semapv: "semapv:ManualMappingCuration" }],
      },
      queueStrategy: "uncertainty_first" as const,
      calibration: { enabled: true, warmupCount: 5 },
      studyPlan: {
        targetRaters: 3,
        expectedAgreement: 0.85,
        expectedPrevalence: 0.5,
        desiredCiWidth: 0.15,
      },
    };
    const parsed = campaignConfigSchema.safeParse(cfg);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const resolved = resolveCampaignConfig(parsed.data);
      expect(resolved.consensus.method).toBe("dawid_skene");
      expect(resolved.blinding.aiVisibility).toBe("human_first_reveal");
      expect(resolved.reasonTaxonomy.requireReasonOnReject).toBe(true);
      expect(resolved.calibration.warmupCount).toBe(5);
    }
  });
});
