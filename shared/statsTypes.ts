import type { EvidenceStatus, ScoringMode } from "./campaignConfig";

/** Generic point estimate plus 95% confidence interval. */
export type MetricWithCI = {
  value: number | null;
  ci95: [number, number] | null;
  note?: string;
};

/** Chance-corrected Gwet agreement metric (AC1 for nominal, AC2 for interval numeric). */
export type GwetACMetric = {
  coefficient: "AC1" | "AC2";
  value: number | null;
  ci95: [number, number] | null;
  note?: string;
};

/** Positive and negative specific agreement (Dice-style conditional agreement). */
export type SpecificAgreement = {
  positive: number | null;
  negative: number | null;
};

/** Dawid-Skene item-level latent truth posterior distribution. */
export type ItemPosterior = {
  itemId: string;
  posteriors: Record<string, number>;
  mapCategory: string;
  confidence: number;
  voteCount: number;
};

/** Per-rater diagnostic metrics estimated by Dawid-Skene EM. */
export type RaterDiagnostic = {
  userId: string;
  email?: string;
  displayName?: string | null;
  accuracy: number | null;
  sensitivity: number | null;
  specificity: number | null;
  voteCount: number;
  confusionMatrix: Record<string, Record<string, number>>;
};

/** Full Dawid-Skene EM estimation summary for a campaign. */
export type DawidSkeneSummary = {
  converged: boolean;
  iterations: number;
  note?: string;
  itemPosteriors: ItemPosterior[];
  raters: RaterDiagnostic[];
};

/** Cognitive-forcing (human-first reveal) anchoring diagnostics. */
export type AnchoringSummary = {
  revealCount: number;
  changedCount: number;
  shiftRate: number | null;
  towardAiRate: number | null;
};

/** Per-rater accuracy on hidden gold-standard sentinel items. */
export type SentinelRaterSummary = {
  userId: string;
  email?: string;
  displayName?: string | null;
  totalSentinels: number;
  correctSentinels: number;
  accuracy: number | null;
};

/** AI confidence calibration bucket compared against expert consensus. */
export type AiVsExpertBucket = {
  bucket: string;
  totalItems: number;
  agreedCount: number;
  agreementRate: number | null;
};

/** Override reason code frequency summary. */
export type ReasonCount = {
  code: string;
  label: string;
  semapv?: string;
  count: number;
  pct: number;
};

/** Full statistical verification bundle served by GET /api/campaigns/:id/stats. */
export type CampaignStatsBundle = {
  campaignId: string;
  campaignName?: string;
  scoringMode: ScoringMode;
  raterCount: number;
  itemCount: number;
  voteCount: number;
  krippendorffAlpha: MetricWithCI;
  gwetAC: GwetACMetric;
  specificAgreement: SpecificAgreement;
  dawidSkene: DawidSkeneSummary;
  anchoring: AnchoringSummary;
  sentinelSummary: SentinelRaterSummary[];
  aiVsExpert: AiVsExpertBucket[];
  reasonBreakdown: ReasonCount[];
  generatedAt: string;
};

/** Input parameters for Rotondi-Donner CI-width sample size planning. */
export type SampleSizeRequest = {
  targetRaters: number;
  expectedAgreement: number;
  expectedPrevalence: number;
  desiredCiWidth: number;
};

/** Output sample size requirement from POST /api/stats/sample-size. */
export type SampleSizeResponse = {
  requiredItems: number;
  totalReviews: number;
  method: "rotondi_donner_ci";
  notes?: string;
};

/** Flagged non-transitive triangle (A confirmed B, B confirmed C, A-C unconfirmed). */
export type TransitiveChainFlag = {
  a: string;
  b: string;
  c: string;
  aText?: string | null;
  bText?: string | null;
  cText?: string | null;
  edgeABPairId: string;
  edgeBCPairId: string;
  edgeACPairId: string | null;
  edgeACStatus: "absent" | "unreviewed" | "in_review" | "disputed" | "expert_rejected";
};

/** Disputed or adjudicated item summary for GET /api/campaigns/:id/adjudications. */
export type AdjudicationItem = {
  pairId: string;
  sourceId: string;
  sourceText: string;
  sourceDataset: string;
  targetId: string | null;
  targetText: string | null;
  targetDataset: string | null;
  itemShape: string;
  evidenceStatus: EvidenceStatus;
  resolutionLayer: string;
  adjudicationStatus: string | null;
  adjudicationReason: string | null;
  adjudicatedBy: string | null;
  adjudicatedAt: string | null;
  deprecatedReason: string | null;
  replacedByPairId: string | null;
  voteSummary: {
    totalVotes: number;
    voteCounts: Record<string, number>;
    reasonCodes: string[];
  };
};

/** Payload returned by GET /api/campaigns/:id/adjudications. */
export type AdjudicationQueueResponse = {
  disputedItems: AdjudicationItem[];
  transitiveChains: TransitiveChainFlag[];
  history: AdjudicationItem[];
};

/** Single GRRAS / DECIDE-AI reporting checklist item. */
export type GrrasChecklistEntry = {
  section: "GRRAS" | "DECIDE-AI";
  item: string;
  status: "met" | "partial" | "not_applicable" | "missing";
  detail: string;
};

/** Stakeholder verification bundle returned by GET /api/campaigns/:id/report. */
export type VerificationReportBundle = {
  campaign: {
    id: string;
    name: string;
    campaignType: string;
    status: string;
    scoringMode: ScoringMode;
    consensusMethod: string;
    aiVisibility: string;
    totalItems: number;
    reviewedItems: number;
    deprecatedItems: number;
    disputedItems: number;
    evidenceTiers: Record<EvidenceStatus, number>;
  };
  stats: CampaignStatsBundle;
  studyPlanCheck?: {
    targetRaters?: number;
    observedRaters: number;
    targetItems?: number;
    observedItems: number;
    targetMet: boolean;
  };
  checklist: GrrasChecklistEntry[];
  generatedAt: string;
};

/** Immediate feedback payload returned after voting on a calibration warmup item. */
export type WarmupFeedback = {
  expected: unknown;
  isCorrect: boolean;
  explanation: string | null;
};
