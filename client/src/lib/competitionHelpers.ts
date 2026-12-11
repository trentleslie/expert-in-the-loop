import type { CampaignConfig, ScoringMode } from "@shared/campaignConfig";
import type {
  CandidateVotePayload,
  CertificateVotePayload,
  SssomVoteValue,
} from "@shared/schema";
import {
  binaryVoteLabel,
  exclusionVoteLabel,
  numericVoteLabel,
  partitionVoteLabel,
  type BinaryChoice,
} from "@/lib/scoringLabels";

export type DraftVote =
  | { type: "binary"; value: BinaryChoice }
  | { type: "numeric"; value: number }
  | { type: "partition"; value: string[][] }
  | { type: "exclusion"; value: string[] }
  | { type: "candidate_selection"; value: CandidateVotePayload }
  | { type: "sssom_relation"; value: SssomVoteValue }
  | { type: "certificate_review"; value: CertificateVotePayload };

export type VoteShapeLike = {
  scoringMode?: ScoringMode | string | null;
  scoreBinary?: BinaryChoice | null;
  scoreNumeric?: number | null;
  scorePartition?: { groups: string[][] } | null;
  scoreExclusion?: { excluded: string[] } | null;
  scoreCandidate?: CandidateVotePayload | null;
  scoreSssom?: SssomVoteValue | string | null;
  scoreCertificate?: CertificateVotePayload | null;
};

const DISPOSITION_LABELS: Record<string, string> = {
  selected: "Selected candidate",
  none_match: "No candidate matches",
  mixture: "Mixture or composite",
  unmappable: "Unmappable",
  unsure: "Unsure",
};

const SSSOM_LABELS: Record<string, string> = {
  exactMatch: "Exact match",
  closeMatch: "Close match",
  broadMatch: "Broad match",
  narrowMatch: "Narrow match",
  relatedMatch: "Related match",
  no_match: "No match",
  unsure: "Unsure",
};

const CERTIFICATE_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  wrong_node: "Wrong node",
  correct_refusal: "Correct refusal",
  missing_evidence: "Missing evidence",
  unsure: "Unsure",
};

export function formatDispositionLabel(disposition: string): string {
  return DISPOSITION_LABELS[disposition] ?? disposition.replace(/_/g, " ");
}

export function formatSssomLabel(value: string): string {
  return SSSOM_LABELS[value] ?? value.replace(/_/g, " ");
}

export function formatCertificateVerdictLabel(verdict: string): string {
  return CERTIFICATE_LABELS[verdict] ?? verdict.replace(/_/g, " ");
}

/**
 * Mirrors the server's `isRejectionVote` check so the UI highlights and
 * focuses the reason-code picker before submission when `requireReasonOnReject`
 * is active.
 */
export function isClientRejectionVote(
  scoringMode: ScoringMode,
  draft: DraftVote | null,
  config: CampaignConfig,
): boolean {
  if (!draft) return false;
  switch (scoringMode) {
    case "binary":
      return draft.type === "binary" && draft.value === "no_match";
    case "numeric":
      return (
        draft.type === "numeric" &&
        config.consensus.numericRejectThreshold != null &&
        draft.value <= config.consensus.numericRejectThreshold
      );
    case "partition":
      return draft.type === "partition" && draft.value.length > 1;
    case "exclusion":
      return draft.type === "exclusion" && draft.value.length > 0;
    case "candidate_selection":
      return (
        draft.type === "candidate_selection" &&
        (draft.value.disposition === "none_match" ||
          draft.value.disposition === "mixture" ||
          draft.value.disposition === "unmappable")
      );
    case "sssom_relation":
      return draft.type === "sssom_relation" && draft.value === "no_match";
    case "certificate_review":
      return (
        draft.type === "certificate_review" &&
        (draft.value.verdict === "wrong_node" ||
          draft.value.verdict === "missing_evidence")
      );
    default:
      return false;
  }
}

/**
 * Converts a DraftVote into the exact initialVote object expected by
 * POST /api/pairs/:id/reveal.
 */
export function buildInitialVoteBody(draft: DraftVote): Record<string, unknown> {
  switch (draft.type) {
    case "binary":
      return { scoreBinary: draft.value };
    case "numeric":
      return { scoreNumeric: draft.value };
    case "partition":
      return { scorePartition: { groups: draft.value } };
    case "exclusion":
      return { scoreExclusion: { excluded: draft.value } };
    case "candidate_selection":
      return { scoreCandidate: draft.value };
    case "sssom_relation":
      return { scoreSssom: draft.value };
    case "certificate_review":
      return { scoreCertificate: draft.value };
  }
}

/**
 * Parses a persisted server `initialVote` object back into a DraftVote so Stage 2
 * of `human_first_reveal` pre-populates the reviewer's Stage 1 choice after reload.
 */
export function parseInitialVoteToDraft(
  scoringMode: ScoringMode,
  initialVote: Record<string, unknown> | null | undefined,
): DraftVote | null {
  if (!initialVote || typeof initialVote !== "object") return null;

  if (
    scoringMode === "binary" &&
    (initialVote.scoreBinary === "match" ||
      initialVote.scoreBinary === "no_match" ||
      initialVote.scoreBinary === "unsure")
  ) {
    return { type: "binary", value: initialVote.scoreBinary };
  }
  if (
    scoringMode === "numeric" &&
    typeof initialVote.scoreNumeric === "number" &&
    Number.isFinite(initialVote.scoreNumeric)
  ) {
    return { type: "numeric", value: initialVote.scoreNumeric };
  }
  if (scoringMode === "partition") {
    const sp = initialVote.scorePartition as { groups?: unknown } | undefined;
    if (sp && Array.isArray(sp.groups)) {
      return { type: "partition", value: sp.groups as string[][] };
    }
  }
  if (scoringMode === "exclusion") {
    const se = initialVote.scoreExclusion as { excluded?: unknown } | undefined;
    if (se && Array.isArray(se.excluded)) {
      return { type: "exclusion", value: se.excluded as string[] };
    }
  }
  if (scoringMode === "candidate_selection") {
    const sc = initialVote.scoreCandidate as CandidateVotePayload | undefined;
    if (sc && typeof sc === "object" && typeof sc.disposition === "string") {
      return { type: "candidate_selection", value: sc };
    }
  }
  if (scoringMode === "sssom_relation" && typeof initialVote.scoreSssom === "string") {
    return { type: "sssom_relation", value: initialVote.scoreSssom as SssomVoteValue };
  }
  if (scoringMode === "certificate_review") {
    const cert = initialVote.scoreCertificate as CertificateVotePayload | undefined;
    if (cert && typeof cert === "object" && typeof cert.verdict === "string") {
      return { type: "certificate_review", value: cert };
    }
  }
  return null;
}

/**
 * Formats any stored vote (or initialVote record) across all 7 scoring modes
 * into clean human-readable text without raw JSON or blank strings.
 */
export function formatVotePayloadSummary(
  scoring: CampaignConfig["scoring"] | undefined,
  vote: VoteShapeLike | null | undefined,
): string {
  if (!vote) return "No vote";

  if (vote.scoreCandidate != null) {
    if (vote.scoreCandidate.disposition === "selected" && vote.scoreCandidate.selectedId) {
      return vote.scoreCandidate.selectedId;
    }
    return formatDispositionLabel(vote.scoreCandidate.disposition);
  }
  if (vote.scoreSssom) {
    return formatSssomLabel(vote.scoreSssom);
  }
  if (vote.scoreCertificate != null) {
    const base = formatCertificateVerdictLabel(vote.scoreCertificate.verdict);
    return vote.scoreCertificate.suggestedId
      ? `${base} (${vote.scoreCertificate.suggestedId})`
      : base;
  }
  if (vote.scorePartition?.groups) {
    return partitionVoteLabel(vote.scorePartition.groups).replace(/\u2014/g, "-");
  }
  if (vote.scoreExclusion != null) {
    return exclusionVoteLabel(vote.scoreExclusion.excluded).replace(/\u2014/g, "-");
  }
  if (vote.scoreNumeric != null) {
    const lbl = numericVoteLabel(scoring, vote.scoreNumeric);
    return lbl !== String(vote.scoreNumeric) ? `${vote.scoreNumeric} (${lbl})` : String(vote.scoreNumeric);
  }
  if (vote.scoreBinary) {
    return binaryVoteLabel(scoring, vote.scoreBinary);
  }
  return "Recorded";
}

export function formatDraftVoteSummary(
  scoring: CampaignConfig["scoring"],
  draft: DraftVote | null,
): string {
  if (!draft) return "No selection";
  switch (draft.type) {
    case "binary":
      return binaryVoteLabel(scoring, draft.value);
    case "numeric": {
      const lbl = numericVoteLabel(scoring, draft.value);
      return lbl !== String(draft.value) ? `${draft.value} (${lbl})` : String(draft.value);
    }
    case "partition":
      return draft.value.length === 1
        ? "One concept"
        : `Over-merge (${draft.value.length} concepts)`;
    case "exclusion":
      return draft.value.length === 0
        ? "One concept"
        : `Over-merge (${draft.value.length} flagged)`;
    case "candidate_selection":
      return draft.value.disposition === "selected" && draft.value.selectedId
        ? draft.value.selectedId
        : formatDispositionLabel(draft.value.disposition);
    case "sssom_relation":
      return formatSssomLabel(draft.value);
    case "certificate_review": {
      const base = formatCertificateVerdictLabel(draft.value.verdict);
      return draft.value.suggestedId ? `${base} (${draft.value.suggestedId})` : base;
    }
  }
}

export function formatInitialVoteSummary(
  scoring: CampaignConfig["scoring"],
  initialVote: Record<string, unknown> | null | undefined,
): string {
  if (!initialVote || typeof initialVote !== "object") return "Locked";
  return formatVotePayloadSummary(scoring, initialVote as VoteShapeLike);
}

/**
 * Formats an expected reference value from warmup feedback cleanly without raw JSON.
 */
export function formatWarmupExpected(
  scoring: CampaignConfig["scoring"],
  expected: unknown,
): string {
  if (expected == null) return "Reference available";
  if (typeof expected === "string") {
    if (scoring.mode === "binary" && (expected === "match" || expected === "no_match" || expected === "unsure")) {
      return binaryVoteLabel(scoring, expected);
    }
    if (scoring.mode === "sssom_relation") return formatSssomLabel(expected);
    if (scoring.mode === "certificate_review") return formatCertificateVerdictLabel(expected);
    if (scoring.mode === "candidate_selection") return formatDispositionLabel(expected);
    return expected;
  }
  if (typeof expected === "number") {
    return numericVoteLabel(scoring, expected);
  }
  if (typeof expected === "object") {
    const rec = expected as Record<string, unknown>;
    if (typeof rec.verdict === "string") {
      return formatCertificateVerdictLabel(rec.verdict);
    }
    if (typeof rec.disposition === "string") {
      return rec.disposition === "selected" && typeof rec.selectedId === "string"
        ? rec.selectedId
        : formatDispositionLabel(rec.disposition);
    }
    return formatVotePayloadSummary(scoring, rec as VoteShapeLike);
  }
  return String(expected);
}

/**
 * Formats arbitrary metadata or certificate values safely for UI display.
 * Never returns "[object Object]", "undefined", or "null".
 */
export function formatMetadataValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => formatMetadataValue(item))
      .filter((s) => s.length > 0);
    return parts.join(", ");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => {
        const formatted = formatMetadataValue(v);
        return formatted ? `${humanizeKey(k)}: ${formatted}` : "";
      })
      .filter(Boolean);
    return entries.join("; ");
  }
  return String(value);
}

export function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export type FormattedCertificateEntry = {
  key: string;
  label: string;
  value: string;
};

export function formatCertificateEntries(
  certificate: Record<string, unknown> | null | undefined,
): FormattedCertificateEntry[] {
  if (!certificate || typeof certificate !== "object") return [];
  const rows: FormattedCertificateEntry[] = [];
  for (const [key, raw] of Object.entries(certificate)) {
    const value = formatMetadataValue(raw);
    if (!value) continue;
    rows.push({
      key,
      label: humanizeKey(key),
      value,
    });
  }
  return rows;
}

/**
 * Checks whether a tabular upload's columns already match standard EITL or
 * BioMapper harmonization columns so it can be uploaded directly via
 * multipart/form-data without manual column mapping.
 */
export function canDirectUploadTabular(columns: string[]): {
  directUpload: boolean;
  detectedSchema: "standard_eitl" | "harmonize_cohorts" | "custom";
} {
  const lower = new Set(columns.map((c) => c.trim().toLowerCase()));
  const hasStandardSource =
    (lower.has("source_text") || lower.has("sourcetext")) &&
    (lower.has("source_id") || lower.has("sourceid"));
  if (hasStandardSource) {
    return { directUpload: true, detectedSchema: "standard_eitl" };
  }
  const hasHarmonizePairs =
    (lower.has("left_key") || lower.has("a_key")) &&
    (lower.has("left_name") || lower.has("a_name") || lower.has("basis") || lower.has("arm"));
  if (hasHarmonizePairs) {
    return { directUpload: true, detectedSchema: "harmonize_cohorts" };
  }
  const keyCols = columns.filter((c) => c.trim().toLowerCase().endsWith("_key"));
  if (keyCols.length >= 2) {
    return { directUpload: true, detectedSchema: "harmonize_cohorts" };
  }
  return { directUpload: false, detectedSchema: "custom" };
}

/**
 * Formats a statistical metric with optional 95% CI cleanly (no NaN, no em dash).
 */
export function formatMetricWithCI(
  value: number | null | undefined,
  ci95: [number, number] | null | undefined,
  digits = 3,
): { primary: string; interval: string | null } {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { primary: "N/A", interval: null };
  }
  const primary = value.toFixed(digits);
  if (
    !ci95 ||
    !Number.isFinite(ci95[0]) ||
    !Number.isFinite(ci95[1])
  ) {
    return { primary, interval: null };
  }
  return {
    primary,
    interval: `95% CI: ${ci95[0].toFixed(digits)} to ${ci95[1].toFixed(digits)}`,
  };
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "N/A";
  }
  return `${(value * 100).toFixed(digits)}%`;
}

/**
 * Computes mean Dawid-Skene item posterior certainty and aggregate sentinel accuracy.
 */
export function summarizeVerificationScorecard(stats: {
  dawidSkene: { itemPosteriors: { confidence: number }[]; converged: boolean };
  sentinelSummary: { totalSentinels: number; correctSentinels: number }[];
}): {
  meanPosteriorConfidence: number | null;
  posteriorItemCount: number;
  sentinelAccuracy: number | null;
  sentinelCorrect: number;
  sentinelTotal: number;
} {
  const posteriors = stats.dawidSkene.itemPosteriors ?? [];
  const meanPosteriorConfidence =
    posteriors.length > 0
      ? posteriors.reduce((acc, item) => acc + item.confidence, 0) / posteriors.length
      : null;

  const sentinelTotal = (stats.sentinelSummary ?? []).reduce(
    (acc, r) => acc + (r.totalSentinels || 0),
    0,
  );
  const sentinelCorrect = (stats.sentinelSummary ?? []).reduce(
    (acc, r) => acc + (r.correctSentinels || 0),
    0,
  );
  const sentinelAccuracy = sentinelTotal > 0 ? sentinelCorrect / sentinelTotal : null;

  return {
    meanPosteriorConfidence,
    posteriorItemCount: posteriors.length,
    sentinelAccuracy,
    sentinelCorrect,
    sentinelTotal,
  };
}
