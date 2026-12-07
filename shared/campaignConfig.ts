import { z } from "zod";

/**
 * Shared campaign-configuration contract used by both client and server.
 *
 * A campaign's behavior (scoring mode + labels, consensus thresholds, which
 * review-UI elements show, import filtering) is data, not code. This module is
 * the single source of truth for that shape and its validation.
 *
 * multi-criteria scoring is intentionally NOT here yet — deferred to
 * trentleslie/expert-in-the-loop#5. The schema is written so a third scoring
 * mode is additive (extend the discriminated union) rather than a restructure.
 */

// --- Evidence status (stored on pairs) -------------------------------------
export const EVIDENCE_STATUS_VALUES = [
  "unreviewed",
  "in_review",
  "expert_confirmed",
  "expert_rejected",
  "disputed",
  "deprecated",
] as const;
export const evidenceStatusSchema = z.enum(EVIDENCE_STATUS_VALUES);
export type EvidenceStatus = (typeof EVIDENCE_STATUS_VALUES)[number];

// --- Scoring modes, consensus, cognitive forcing, queue strategies ---------
export const SCORING_MODE_VALUES = [
  "binary",
  "numeric",
  "partition",
  "exclusion",
  "candidate_selection",
  "sssom_relation",
  "certificate_review",
] as const;
export type ScoringMode = (typeof SCORING_MODE_VALUES)[number];

export const CONSENSUS_METHOD_VALUES = ["threshold", "dawid_skene"] as const;
export type ConsensusMethod = (typeof CONSENSUS_METHOD_VALUES)[number];

export const AI_VISIBILITY_VALUES = [
  "always_show",
  "blind_ai",
  "human_first_reveal",
] as const;
export type AiVisibility = (typeof AI_VISIBILITY_VALUES)[number];

export const QUEUE_STRATEGY_VALUES = [
  "sequential",
  "balanced_n_rater",
  "uncertainty_first",
  "disputed_first",
] as const;
export type QueueStrategy = (typeof QUEUE_STRATEGY_VALUES)[number];

export type ReasonCodeItem = {
  code: string;
  label: string;
  semapv?: string;
};

export const DEFAULT_BIOMAPPER_REASON_CODES: ReasonCodeItem[] = [
  {
    code: "granularity_mismatch",
    label: "Granularity mismatch (broader/narrower concept)",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "wrong_entity_type",
    label: "Wrong entity or semantic type",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "mixture_or_composite",
    label: "Mixture or composite entry",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "obsolete_or_deprecated_term",
    label: "Obsolete or deprecated term",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "wrong_identifier",
    label: "Wrong identifier or curation error",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "insufficient_context",
    label: "Insufficient context or metadata",
    semapv: "semapv:ManualMappingCuration",
  },
  {
    code: "other",
    label: "Other (see reviewer notes)",
    semapv: "semapv:ManualMappingCuration",
  },
];

// --- Resolution layer (provenance, stored on pairs) ------------------------
export const RESOLUTION_LAYER_VALUES = [
  "authoritative_xref",
  "ai_assisted",
  "manual",
  "unspecified",
] as const;
export const resolutionLayerSchema = z.enum(RESOLUTION_LAYER_VALUES);
export type ResolutionLayer = (typeof RESOLUTION_LAYER_VALUES)[number];

// --- Bulk-recompute status (stored on campaigns) ---------------------------
export const RECOMPUTE_STATUS_VALUES = ["idle", "running", "done", "failed"] as const;
export const recomputeStatusSchema = z.enum(RECOMPUTE_STATUS_VALUES);
export type RecomputeStatus = (typeof RECOMPUTE_STATUS_VALUES)[number];

// --- Campaign config -------------------------------------------------------
const labelSchema = z.string().min(1).max(80);

// linkTemplate is admin-authored and rendered as an external link in the review
// UI. Constrain it to https:// (reject javascript:/data:/relative — XSS/redirect)
// and require the {targetId} placeholder so the rendered link is meaningful.
const linkTemplateSchema = z
  .string()
  .max(2048)
  .refine((s) => /^https:\/\//i.test(s), {
    message: "linkTemplate must start with https://",
  })
  .refine((s) => s.includes("{targetId}"), {
    message: "linkTemplate must contain the {targetId} placeholder",
  });

const binaryScoringSchema = z.object({
  mode: z.literal("binary"),
  binary: z.object({
    labels: z.object({
      positive: labelSchema,
      negative: labelSchema,
      neutral: labelSchema,
    }),
  }),
});

const numericScoringSchema = z.object({
  mode: z.literal("numeric"),
  numeric: z
    .object({
      min: z.number().int(),
      max: z.number().int(),
      labels: z.record(z.string(), labelSchema).optional(),
    })
    .refine((n) => n.min < n.max, {
      message: "numeric.min must be less than numeric.max",
    }),
});

// Partition scoring: the reviewer groups a pair's member variables (source_metadata.members) into
// distinct concepts instead of casting one score. Each vote records the grouping; consensus reduces
// to the binary "is this ONE concept?" (exactly one group ⇒ coherent ⇒ confirmed; more than one ⇒
// an over-merge ⇒ rejected), so it reuses `consensus.confirmPct` / `rejectPct` — no extra thresholds.
// The full grouping is retained as the rich payload (which members formed which concept).
const partitionScoringSchema = z.object({
  mode: z.literal("partition"),
  partition: z
    .object({
      // UI guardrail on how many concept groups a reviewer may create. The consensus only cares
      // whether the members fall into ONE group (coherent) or MORE (over-merge); this just bounds the UI.
      maxGroups: z.number().int().min(2).max(26).default(8),
    })
    .default({ maxGroups: 8 }),
});

// Exclusion scoring: the reviewer flags a pair's member variables (source_metadata.members) that do
// NOT belong to the concept, instead of casting one score. Each vote records the flagged member ids;
// consensus reduces to the binary "is this ONE concept?" (nothing flagged ⇒ coherent ⇒ confirmed; any
// member flagged ⇒ an over-merge ⇒ rejected), so it reuses `consensus.confirmPct` / `rejectPct` — no
// extra thresholds and no config knobs. Which members were flagged is retained as the rich payload.
const exclusionScoringSchema = z.object({
  mode: z.literal("exclusion"),
});

const candidateSelectionScoringSchema = z.object({
  mode: z.literal("candidate_selection"),
});

const sssomRelationScoringSchema = z.object({
  mode: z.literal("sssom_relation"),
  sssom: z
    .object({
      exactOnly: z.boolean().default(false),
    })
    .default({ exactOnly: false }),
});

const certificateReviewScoringSchema = z.object({
  mode: z.literal("certificate_review"),
});

const reasonCodeSchema = z.object({
  code: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  semapv: z.string().max(120).optional(),
});

const blindingSchema = z.object({
  aiVisibility: z.enum(AI_VISIBILITY_VALUES).default("always_show"),
  randomizeCandidateOrder: z.boolean().default(false),
});

const reasonTaxonomySchema = z.object({
  enabled: z.boolean().default(false),
  requireReasonOnReject: z.boolean().default(false),
  codes: z.array(reasonCodeSchema).default(DEFAULT_BIOMAPPER_REASON_CODES),
});

const calibrationSchema = z.object({
  enabled: z.boolean().default(false),
  warmupCount: z.number().int().min(0).max(20).default(3),
});

const studyPlanSchema = z.object({
  targetRaters: z.number().int().min(2).max(50).optional(),
  expectedAgreement: z.number().min(0.01).max(0.99).optional(),
  expectedPrevalence: z.number().min(0.01).max(0.99).optional(),
  desiredCiWidth: z.number().min(0.02).max(0.8).optional(),
});

const campaignConfigBaseSchema = z.object({
  scoring: z.discriminatedUnion("mode", [
    binaryScoringSchema,
    numericScoringSchema,
    partitionScoringSchema,
    exclusionScoringSchema,
    candidateSelectionScoringSchema,
    sssomRelationScoringSchema,
    certificateReviewScoringSchema,
  ]),
  consensus: z.object({
    minVotes: z.number().int().min(1).default(2),
    confirmPct: z.number().min(0).max(100).default(70),
    rejectPct: z.number().min(0).max(100).default(70),
    // Required when scoring.mode === "numeric" (enforced in superRefine below).
    numericConfirmThreshold: z.number().optional(),
    numericRejectThreshold: z.number().optional(),
    method: z.enum(CONSENSUS_METHOD_VALUES).optional(),
    includeUnsureInAlpha: z.boolean().optional(),
  }),
  display: z.object({
    showExternalLinks: z.boolean().default(false),
    linkTemplate: linkTemplateSchema.optional(),
    showAlternatives: z.boolean().default(false),
    showMetadataPanel: z.boolean().default(true),
  }),
  import: z.object({
    sourcePrefixFilter: z.boolean().default(false),
    sourcePrefixes: z.array(z.string().max(64)).max(50).optional(),
  }),
  blinding: blindingSchema.optional(),
  reasonTaxonomy: reasonTaxonomySchema.optional(),
  queueStrategy: z.enum(QUEUE_STRATEGY_VALUES).optional(),
  calibration: calibrationSchema.optional(),
  studyPlan: studyPlanSchema.optional(),
});

/**
 * Numeric campaigns MUST supply both numeric thresholds, and confirm must be
 * strictly greater than reject. Validated at the top level (not on `consensus`)
 * because both `scoring.mode` and `consensus` must be in scope:
 *  - Missing thresholds on a numeric campaign would route every pair through the
 *    engine's observable fallback, leaving everything stuck at `in_review`.
 *  - Inverted thresholds make `disputed` unreachable (confirm check runs first).
 */
export const campaignConfigSchema = campaignConfigBaseSchema.superRefine((cfg, ctx) => {
  if (cfg.scoring.mode !== "numeric") return;
  const { numericConfirmThreshold, numericRejectThreshold } = cfg.consensus;
  if (numericConfirmThreshold == null || numericRejectThreshold == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "numeric scoring requires numericConfirmThreshold and numericRejectThreshold",
      path: ["consensus", "numericConfirmThreshold"],
    });
  } else if (numericConfirmThreshold <= numericRejectThreshold) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "numericConfirmThreshold must be greater than numericRejectThreshold",
      path: ["consensus", "numericConfirmThreshold"],
    });
  }
});

export type CampaignConfig = z.infer<typeof campaignConfigSchema>;

export type ResolvedCampaignConfig = Omit<
  CampaignConfig,
  "consensus" | "blinding" | "reasonTaxonomy" | "queueStrategy" | "calibration"
> & {
  consensus: CampaignConfig["consensus"] & {
    method: ConsensusMethod;
    includeUnsureInAlpha: boolean;
  };
  blinding: {
    aiVisibility: AiVisibility;
    randomizeCandidateOrder: boolean;
  };
  reasonTaxonomy: {
    enabled: boolean;
    requireReasonOnReject: boolean;
    codes: ReasonCodeItem[];
  };
  queueStrategy: QueueStrategy;
  calibration: {
    enabled: boolean;
    warmupCount: number;
  };
};

/**
 * Sensible default numeric consensus thresholds derived from the score range,
 * used to pre-fill the config editor when a campaign switches to numeric mode.
 * Guarantees the schema invariant `reject < confirm`, both within [min, max].
 */
export function defaultNumericThresholds(
  min: number,
  max: number,
): { numericConfirmThreshold: number; numericRejectThreshold: number } {
  const span = Math.max(0, max - min);
  const reject = Math.round(min + span * 0.3);
  let confirm = Math.round(min + span * 0.7);
  if (confirm <= reject) confirm = Math.min(max, reject + 1);
  return { numericConfirmThreshold: confirm, numericRejectThreshold: reject };
}

/**
 * Conservative default applied to new campaigns. minVotes:2 keeps a single
 * unanimous vote from auto-confirming a pair; 70/70 requires broad agreement.
 * Both are per-campaign tunable. Complete object so getCampaignConfig's
 * NULL-fallback is fully populated.
 */
export const DEFAULT_CAMPAIGN_CONFIG: ResolvedCampaignConfig = {
  scoring: {
    mode: "binary",
    binary: { labels: { positive: "Match", negative: "No Match", neutral: "Unsure" } },
  },
  consensus: {
    minVotes: 2,
    confirmPct: 70,
    rejectPct: 70,
    method: "threshold",
    includeUnsureInAlpha: true,
  },
  display: { showExternalLinks: false, showAlternatives: false, showMetadataPanel: true },
  import: { sourcePrefixFilter: false },
  blinding: { aiVisibility: "always_show", randomizeCandidateOrder: false },
  reasonTaxonomy: {
    enabled: false,
    requireReasonOnReject: false,
    codes: DEFAULT_BIOMAPPER_REASON_CODES,
  },
  queueStrategy: "sequential",
  calibration: { enabled: false, warmupCount: 3 },
};

/**
 * Normalize an arbitrary persisted or partial config onto full runtime defaults.
 */
export function resolveCampaignConfig(
  raw?: Partial<CampaignConfig> | null,
): ResolvedCampaignConfig {
  const parsed = raw ? campaignConfigSchema.safeParse(raw) : null;
  const base = parsed?.success ? parsed.data : DEFAULT_CAMPAIGN_CONFIG;
  return {
    ...DEFAULT_CAMPAIGN_CONFIG,
    ...base,
    consensus: {
      ...DEFAULT_CAMPAIGN_CONFIG.consensus,
      ...base.consensus,
      method: base.consensus.method ?? DEFAULT_CAMPAIGN_CONFIG.consensus.method,
      includeUnsureInAlpha:
        base.consensus.includeUnsureInAlpha ??
        DEFAULT_CAMPAIGN_CONFIG.consensus.includeUnsureInAlpha,
    },
    blinding: {
      aiVisibility: base.blinding?.aiVisibility ?? DEFAULT_CAMPAIGN_CONFIG.blinding.aiVisibility,
      randomizeCandidateOrder:
        base.blinding?.randomizeCandidateOrder ??
        DEFAULT_CAMPAIGN_CONFIG.blinding.randomizeCandidateOrder,
    },
    reasonTaxonomy: {
      enabled: base.reasonTaxonomy?.enabled ?? DEFAULT_CAMPAIGN_CONFIG.reasonTaxonomy.enabled,
      requireReasonOnReject:
        base.reasonTaxonomy?.requireReasonOnReject ??
        DEFAULT_CAMPAIGN_CONFIG.reasonTaxonomy.requireReasonOnReject,
      codes:
        base.reasonTaxonomy?.codes && base.reasonTaxonomy.codes.length > 0
          ? base.reasonTaxonomy.codes
          : DEFAULT_BIOMAPPER_REASON_CODES,
    },
    queueStrategy: base.queueStrategy ?? DEFAULT_CAMPAIGN_CONFIG.queueStrategy,
    calibration: {
      enabled: base.calibration?.enabled ?? DEFAULT_CAMPAIGN_CONFIG.calibration.enabled,
      warmupCount:
        base.calibration?.warmupCount ?? DEFAULT_CAMPAIGN_CONFIG.calibration.warmupCount,
    },
  };
}
