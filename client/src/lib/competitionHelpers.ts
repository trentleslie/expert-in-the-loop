import type { CampaignConfig, ScoringMode } from "@shared/campaignConfig";
import type {
  CandidateVotePayload,
  CertificateVotePayload,
  SssomVoteValue,
} from "@shared/schema";

export type BinaryChoice = "match" | "no_match" | "unsure";

export type DraftVote =
  | { mode: "binary"; value: BinaryChoice }
  | { mode: "numeric"; value: number }
  | { mode: "partition"; value: string[][] }
  | { mode: "exclusion"; value: string[] }
  | { mode: "candidate_selection"; value: CandidateVotePayload }
  | { mode: "sssom_relation"; value: SssomVoteValue }
  | { mode: "certificate_review"; value: CertificateVotePayload };

export type StoredVoteLike = {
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
  none_match: "None match",
  mixture: "Mixture / composite",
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

const CERTIFICATE_VERDICT_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  wrong_node: "Wrong node",
  correct_refusal: "Correct refusal",
  missing_evidence: "Missing evidence",
  unsure: "Unsure",
};

const SCORING_MODE_LABELS: Record<ScoringMode, string> = {
  binary: "Binary Choice",
  numeric: "Numeric Scale",
  partition: "Concept Partition",
  exclusion: "Member Exclusion",
  candidate_selection: "Candidate Selection",
  sssom_relation: "SSSOM Relation",
  certificate_review: "Certificate Review",
};

const AI_VISIBILITY_LABELS: Record<string, string> = {
  always_show: "AI Always Visible",
  blind_ai: "AI Blinded",
  human_first_reveal: "Human-First Reveal",
};

const QUEUE_STRATEGY_LABELS: Record<string, string> = {
  sequential: "Sequential",
  balanced_n_rater: "Balanced N-Rater",
  uncertainty_first: "Uncertainty First",
  disputed_first: "Disputed First",
};

export function describeScoringMode(mode: string | null | undefined): string {
  if (!mode) return "Binary Choice";
  return SCORING_MODE_LABELS[mode as ScoringMode] ?? humanizeKey(mode);
}

export function describeAiVisibility(visibility: string | null | undefined): string {
  if (!visibility) return "AI Always Visible";
  return AI_VISIBILITY_LABELS[visibility] ?? humanizeKey(visibility);
}

export function describeQueueStrategy(strategy: string | null | undefined): string {
  if (!strategy) return "Sequential";
  return QUEUE_STRATEGY_LABELS[strategy] ?? humanizeKey(strategy);
}

export function humanizeKey(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function formatSssomLabel(value: string): string {
  return SSSOM_LABELS[value] ?? humanizeKey(value);
}

export function formatCertificateVerdict(verdict: string): string {
  return CERTIFICATE_VERDICT_LABELS[verdict] ?? humanizeKey(verdict);
}

export function formatCandidateDisposition(disposition: string): string {
  return DISPOSITION_LABELS[disposition] ?? humanizeKey(disposition);
}

/**
 * Decode any stored vote across all 7 scoring modes into a clean human-readable label.
 * Never returns raw JSON, "undefined", "null", or blank text.
 */
export function formatVoteValue(
  scoring: CampaignConfig["scoring"] | undefined,
  vote: StoredVoteLike | null | undefined,
): string {
  if (!vote) return "No vote";

  if (vote.scoreCandidate != null) {
    if (vote.scoreCandidate.disposition === "selected" && vote.scoreCandidate.selectedId) {
      return `Selected: ${vote.scoreCandidate.selectedId}`;
    }
    return formatCandidateDisposition(vote.scoreCandidate.disposition);
  }

  if (vote.scoreSssom) {
    return formatSssomLabel(vote.scoreSssom);
  }

  if (vote.scoreCertificate != null) {
    const base = formatCertificateVerdict(vote.scoreCertificate.verdict);
    return vote.scoreCertificate.suggestedId
      ? `${base} (suggested: ${vote.scoreCertificate.suggestedId})`
      : base;
  }

  if (vote.scorePartition?.groups) {
    const count = vote.scorePartition.groups.length;
    if (count === 0) return "No groups";
    return count === 1 ? "One concept" : `Over-merge (${count} concepts)`;
  }

  if (vote.scoreExclusion != null) {
    const count = vote.scoreExclusion.excluded?.length ?? 0;
    return count === 0 ? "One concept" : `Over-merge (${count} flagged)`;
  }

  if (vote.scoreNumeric != null && Number.isFinite(vote.scoreNumeric)) {
    const label =
      scoring?.mode === "numeric" ? scoring.numeric.labels?.[String(vote.scoreNumeric)] : undefined;
    return label ? `${vote.scoreNumeric} (${label})` : String(vote.scoreNumeric);
  }

  if (vote.scoreBinary) {
    if (scoring?.mode === "binary") {
      if (vote.scoreBinary === "match") return scoring.binary.labels.positive;
      if (vote.scoreBinary === "no_match") return scoring.binary.labels.negative;
      return scoring.binary.labels.neutral;
    }
    if (vote.scoreBinary === "match") return "Match";
    if (vote.scoreBinary === "no_match") return "No Match";
    return "Unsure";
  }

  return "Recorded";
}

/**
 * Format an in-progress DraftVote into a clean human-readable label for confirmation dialogs and banners.
 */
export function formatDraftVote(
  scoring: CampaignConfig["scoring"] | undefined,
  draft: DraftVote | null | undefined,
): string {
  if (!draft) return "None selected";
  switch (draft.mode) {
    case "binary":
      return formatVoteValue(scoring, { scoreBinary: draft.value });
    case "numeric":
      return formatVoteValue(scoring, { scoreNumeric: draft.value });
    case "partition":
      return formatVoteValue(scoring, { scorePartition: { groups: draft.value } });
    case "exclusion":
      return formatVoteValue(scoring, { scoreExclusion: { excluded: draft.value } });
    case "candidate_selection":
      return formatVoteValue(scoring, { scoreCandidate: draft.value });
    case "sssom_relation":
      return formatVoteValue(scoring, { scoreSssom: draft.value });
    case "certificate_review":
      return formatVoteValue(scoring, { scoreCertificate: draft.value });
  }
}

/**
 * Convert a server-persisted Stage 1 `initialVote` record into a DraftVote (for pre-populating Stage 2)
 * or null if unrecognized.
 */
export function initialVoteToDraft(
  scoringMode: ScoringMode,
  initialVote: Record<string, unknown> | null | undefined,
): DraftVote | null {
  if (!initialVote || typeof initialVote !== "object") return null;

  switch (scoringMode) {
    case "binary": {
      const v = initialVote.scoreBinary;
      if (v === "match" || v === "no_match" || v === "unsure") {
        return { mode: "binary", value: v };
      }
      return null;
    }
    case "numeric": {
      const v = initialVote.scoreNumeric;
      if (typeof v === "number" && Number.isFinite(v)) {
        return { mode: "numeric", value: v };
      }
      return null;
    }
    case "partition": {
      const p = initialVote.scorePartition as { groups?: string[][] } | undefined;
      if (p && Array.isArray(p.groups)) {
        return { mode: "partition", value: p.groups };
      }
      return null;
    }
    case "exclusion": {
      const e = initialVote.scoreExclusion as { excluded?: string[] } | undefined;
      if (e && Array.isArray(e.excluded)) {
        return { mode: "exclusion", value: e.excluded };
      }
      return null;
    }
    case "candidate_selection": {
      const c = initialVote.scoreCandidate as CandidateVotePayload | undefined;
      if (c && typeof c === "object" && typeof c.disposition === "string") {
        return { mode: "candidate_selection", value: c };
      }
      return null;
    }
    case "sssom_relation": {
      const s = initialVote.scoreSssom;
      if (typeof s === "string") {
        return { mode: "sssom_relation", value: s as SssomVoteValue };
      }
      return null;
    }
    case "certificate_review": {
      const cert = initialVote.scoreCertificate as CertificateVotePayload | undefined;
      if (cert && typeof cert === "object" && typeof cert.verdict === "string") {
        return { mode: "certificate_review", value: cert };
      }
      return null;
    }
  }
}

/**
 * Format a server-persisted Stage 1 `initialVote` record into clean human-readable text.
 */
export function formatInitialVoteSummary(
  scoring: CampaignConfig["scoring"] | undefined,
  initialVote: Record<string, unknown> | null | undefined,
): string {
  if (!initialVote || typeof initialVote !== "object") return "Locked";
  return formatVoteValue(scoring, initialVote as StoredVoteLike);
}

/**
 * Exact client-side mirror of server `isRejectionVote` so the review UI can badge
 * required reason codes before submit and prevent avoidable 400 responses.
 */
export function isClientRejectionVote(
  draft: DraftVote | null | undefined,
  config: CampaignConfig,
): boolean {
  if (!draft) return false;
  switch (draft.mode) {
    case "binary":
      return draft.value === "no_match";
    case "numeric":
      return (
        config.consensus.numericRejectThreshold != null &&
        draft.value <= config.consensus.numericRejectThreshold
      );
    case "partition":
      return draft.value.length > 1;
    case "exclusion":
      return draft.value.length > 0;
    case "candidate_selection":
      return (
        draft.value.disposition === "none_match" ||
        draft.value.disposition === "mixture" ||
        draft.value.disposition === "unmappable"
      );
    case "sssom_relation":
      return draft.value === "no_match";
    case "certificate_review":
      return draft.value.verdict === "wrong_node" || draft.value.verdict === "missing_evidence";
  }
}

export type FormattedCertificateField = {
  key: string;
  label: string;
  value: string;
};

/**
 * Format a scalar or nested metadata/certificate value cleanly without raw JSON blobs or null/undefined strings.
 */
export function formatCleanValue(val: unknown): string {
  if (val === null || val === undefined) return "Not provided";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "N/A";
    return Number.isInteger(val) ? String(val) : val.toFixed(3).replace(/\.?0+$/, "");
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : "Not provided";
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "None";
    const scalars = val.filter((x) => x !== null && x !== undefined);
    if (scalars.length === 0) return "None";
    return scalars
      .map((item) => {
        if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
          return String(item);
        }
        if (typeof item === "object" && item !== null) {
          const rec = item as Record<string, unknown>;
          const summary =
            rec.label ?? rec.name ?? rec.text ?? rec.id ?? rec.curie ?? rec.key;
          if (typeof summary === "string" && summary.trim() !== "") return summary.trim();
          const parts = Object.entries(rec)
            .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
            .slice(0, 3)
            .map(([k, v]) => `${humanizeKey(k)}: ${String(v)}`);
          return parts.length > 0 ? parts.join(", ") : "Record";
        }
        return "";
      })
      .filter(Boolean)
      .join(", ");
  }
  if (typeof val === "object") {
    const entries = Object.entries(val as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined && v !== "",
    );
    if (entries.length === 0) return "None";
    return entries
      .slice(0, 4)
      .map(([k, v]) => `${humanizeKey(k)}: ${formatCleanValue(v)}`)
      .join(" | ");
  }
  return String(val);
}

export function formatResolutionCertificate(
  cert: Record<string, unknown> | null | undefined,
): FormattedCertificateField[] {
  if (!cert || typeof cert !== "object") return [];
  return Object.entries(cert)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([key, value]) => ({
      key,
      label: humanizeKey(key),
      value: formatCleanValue(value),
    }));
}

export function formatMetricWithCI(
  value: number | null | undefined,
  ci95: [number, number] | null | undefined,
): { headline: string; ciLabel: string | null } {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { headline: "N/A", ciLabel: null };
  }
  const headline = value.toFixed(3);
  if (
    !ci95 ||
    !Number.isFinite(ci95[0]) ||
    !Number.isFinite(ci95[1])
  ) {
    return { headline, ciLabel: null };
  }
  return {
    headline,
    ciLabel: `95% CI: ${ci95[0].toFixed(3)} to ${ci95[1].toFixed(3)}`,
  };
}

export function formatPercent(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "N/A";
  return `${(value * 100).toFixed(decimals)}%`;
}

export function formatExpectedReference(
  scoring: CampaignConfig["scoring"] | undefined,
  expected: unknown,
): string {
  if (expected === null || expected === undefined) return "Reference available";
  if (typeof expected === "string") {
    if (scoring?.mode === "binary" && (expected === "match" || expected === "no_match" || expected === "unsure")) {
      return formatVoteValue(scoring, { scoreBinary: expected });
    }
    if (scoring?.mode === "sssom_relation") {
      return formatSssomLabel(expected);
    }
    if (scoring?.mode === "certificate_review") {
      return formatCertificateVerdict(expected);
    }
    return expected;
  }
  if (typeof expected === "number" && Number.isFinite(expected)) {
    return formatVoteValue(scoring, { scoreNumeric: expected });
  }
  if (typeof expected === "object") {
    const rec = expected as Record<string, unknown>;
    if (typeof rec.verdict === "string") {
      return formatCertificateVerdict(rec.verdict);
    }
    if (typeof rec.disposition === "string") {
      return rec.disposition === "selected" && typeof rec.selectedId === "string"
        ? `Selected: ${rec.selectedId}`
        : formatCandidateDisposition(rec.disposition);
    }
    return formatCleanValue(expected);
  }
  return String(expected);
}
