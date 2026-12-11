import {
  normalizeBiomapperPayload,
  type BiomapperFormat,
  type NormalizedIngestPair,
} from "@shared/biomapperIngest";
import type { CampaignConfig, EvidenceStatus } from "@shared/campaignConfig";
import type {
  CandidateVotePayload,
  CertificateVotePayload,
  ItemShape,
  SssomVoteValue,
} from "@shared/schema";
import type { DawidSkeneSummary, SentinelRaterSummary } from "@shared/statsTypes";
import {
  binaryVoteLabel,
  exclusionVoteLabel,
  numericVoteLabel,
  partitionVoteLabel,
  type BinaryChoice,
} from "@/lib/scoringLabels";

export type PendingVotePayload =
  | { type: "binary"; value: BinaryChoice }
  | { type: "numeric"; value: number }
  | { type: "partition"; value: string[][] }
  | { type: "exclusion"; value: string[] }
  | { type: "candidate_selection"; value: CandidateVotePayload }
  | { type: "sssom_relation"; value: SssomVoteValue }
  | { type: "certificate_review"; value: CertificateVotePayload };

export type VoteLike = {
  scoringMode?: string | null;
  scoreBinary?: BinaryChoice | null;
  scoreNumeric?: number | null;
  scorePartition?: { groups: string[][] } | null;
  scoreExclusion?: { excluded: string[] } | null;
  scoreCandidate?: CandidateVotePayload | null;
  scoreSssom?: SssomVoteValue | null;
  scoreCertificate?: CertificateVotePayload | null;
};

export function humanizeIdentifier(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Decode any of the 7 scoring mode vote payloads into a clean human-readable label.
 * Never returns raw JSON, "undefined", "null", or em dashes.
 */
export function formatVoteValue(
  scoring: CampaignConfig["scoring"] | undefined,
  vote: VoteLike | null | undefined,
): string {
  if (!vote) return "No vote";

  if (vote.scoreCandidate != null) {
    if (vote.scoreCandidate.disposition === "selected" && vote.scoreCandidate.selectedId) {
      return `Selected: ${vote.scoreCandidate.selectedId}`;
    }
    return humanizeIdentifier(vote.scoreCandidate.disposition);
  }

  if (vote.scoreSssom) {
    return vote.scoreSssom === "no_match"
      ? "No Match"
      : vote.scoreSssom === "unsure"
        ? "Unsure"
        : vote.scoreSssom;
  }

  if (vote.scoreCertificate != null) {
    const verdictLabel = humanizeIdentifier(vote.scoreCertificate.verdict);
    return vote.scoreCertificate.suggestedId
      ? `${verdictLabel} (suggested: ${vote.scoreCertificate.suggestedId})`
      : verdictLabel;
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

  if (vote.scoreNumeric != null) {
    const label = numericVoteLabel(scoring, vote.scoreNumeric);
    return label === String(vote.scoreNumeric)
      ? `Score ${vote.scoreNumeric}`
      : `${vote.scoreNumeric} (${label})`;
  }

  if (vote.scoreBinary) {
    return binaryVoteLabel(scoring, vote.scoreBinary);
  }

  return "Unscored";
}

/**
 * Decode a Stage 1 `initialVote` JSON object persisted by POST /api/pairs/:id/reveal.
 */
export function formatInitialVoteSummary(
  scoring: CampaignConfig["scoring"] | undefined,
  initialVote: Record<string, unknown> | null | undefined,
): string {
  if (!initialVote || typeof initialVote !== "object") return "Recorded";
  const voteLike: VoteLike = {
    scoreBinary:
      typeof initialVote.scoreBinary === "string"
        ? (initialVote.scoreBinary as BinaryChoice)
        : null,
    scoreNumeric:
      typeof initialVote.scoreNumeric === "number" ? initialVote.scoreNumeric : null,
    scorePartition:
      initialVote.scorePartition &&
      typeof initialVote.scorePartition === "object" &&
      Array.isArray((initialVote.scorePartition as { groups?: unknown }).groups)
        ? (initialVote.scorePartition as { groups: string[][] })
        : null,
    scoreExclusion:
      initialVote.scoreExclusion &&
      typeof initialVote.scoreExclusion === "object" &&
      Array.isArray((initialVote.scoreExclusion as { excluded?: unknown }).excluded)
        ? (initialVote.scoreExclusion as { excluded: string[] })
        : null,
    scoreCandidate:
      initialVote.scoreCandidate && typeof initialVote.scoreCandidate === "object"
        ? (initialVote.scoreCandidate as CandidateVotePayload)
        : null,
    scoreSssom:
      typeof initialVote.scoreSssom === "string"
        ? (initialVote.scoreSssom as SssomVoteValue)
        : null,
    scoreCertificate:
      initialVote.scoreCertificate && typeof initialVote.scoreCertificate === "object"
        ? (initialVote.scoreCertificate as CertificateVotePayload)
        : null,
  };
  const label = formatVoteValue(scoring, voteLike);
  return label === "Unscored" ? "Recorded" : label;
}

/**
 * Format a pending vote payload for confirmation dialogs.
 */
export function formatPendingVoteLabel(
  scoring: CampaignConfig["scoring"],
  pending: PendingVotePayload,
): string {
  switch (pending.type) {
    case "binary":
      return binaryVoteLabel(scoring, pending.value);
    case "numeric": {
      const label = numericVoteLabel(scoring, pending.value);
      return label === String(pending.value)
        ? `Score ${pending.value}`
        : `${pending.value} - ${label}`;
    }
    case "partition":
      return partitionVoteLabel(pending.value).replace(/\u2014/g, "-");
    case "exclusion":
      return exclusionVoteLabel(pending.value).replace(/\u2014/g, "-");
    case "candidate_selection":
      return pending.value.disposition === "selected" && pending.value.selectedId
        ? `Selected: ${pending.value.selectedId}`
        : humanizeIdentifier(pending.value.disposition);
    case "sssom_relation":
      return pending.value === "no_match"
        ? "No Match"
        : pending.value === "unsure"
          ? "Unsure"
          : pending.value;
    case "certificate_review": {
      const base = humanizeIdentifier(pending.value.verdict);
      return pending.value.suggestedId
        ? `${base} (${pending.value.suggestedId})`
        : base;
    }
  }
}

/**
 * Determine whether a vote choice counts as a rejection/override that requires
 * at least one reason code when `reasonTaxonomy.requireReasonOnReject` is enabled.
 */
export function isRejectionOrOverrideVote(
  pending: PendingVotePayload,
  consensus?: CampaignConfig["consensus"],
): boolean {
  switch (pending.type) {
    case "binary":
      return pending.value === "no_match";
    case "numeric":
      return (
        consensus?.numericRejectThreshold != null &&
        pending.value <= consensus.numericRejectThreshold
      );
    case "partition":
      return pending.value.length > 1;
    case "exclusion":
      return pending.value.length > 0;
    case "candidate_selection":
      return (
        pending.value.disposition === "none_match" ||
        pending.value.disposition === "mixture" ||
        pending.value.disposition === "unmappable"
      );
    case "sssom_relation":
      return pending.value === "no_match";
    case "certificate_review":
      return (
        pending.value.verdict === "wrong_node" ||
        pending.value.verdict === "missing_evidence"
      );
  }
}

/**
 * Safely stringify a metadata or certificate scalar/array/object value without
 * producing "[object Object]" or raw JSON blobs.
 */
export function formatStructuredValue(val: unknown): string {
  if (val == null) return "None";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") {
    return Number.isFinite(val) ? String(val) : "N/A";
  }
  if (typeof val === "string") {
    return val.trim() === "" ? "None" : val;
  }
  if (Array.isArray(val)) {
    const items = val
      .map((item) => formatStructuredValue(item))
      .filter((s) => s !== "None");
    if (items.length === 0) return "None";
    return items.slice(0, 6).join(", ") + (items.length > 6 ? ` (+${items.length - 6} more)` : "");
  }
  if (typeof val === "object") {
    const entries = Object.entries(val as Record<string, unknown>)
      .filter(([, v]) => v != null && v !== "")
      .slice(0, 4)
      .map(([k, v]) => `${humanizeIdentifier(k)}: ${formatStructuredValue(v)}`);
    return entries.length > 0 ? entries.join("; ") : "None";
  }
  return String(val);
}

export function formatCertificateEntries(
  certificate: Record<string, unknown> | null | undefined,
): { key: string; label: string; value: string }[] {
  if (!certificate || typeof certificate !== "object") return [];
  return Object.entries(certificate)
    .filter(([, v]) => v != null && v !== "")
    .map(([key, value]) => ({
      key,
      label: humanizeIdentifier(key),
      value: formatStructuredValue(value),
    }));
}

export function formatMetadataEntries(
  metadata: unknown,
  maxItems = 8,
): { key: string; label: string; value: string; isUrl: boolean }[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
  return Object.entries(metadata as Record<string, unknown>)
    .filter(([key, val]) => key !== "members" && val != null && val !== "")
    .slice(0, maxItems)
    .map(([key, val]) => {
      const value = formatStructuredValue(val);
      let isUrl = false;
      if (typeof val === "string") {
        try {
          const u = new URL(val);
          isUrl = (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
        } catch {
          isUrl = false;
        }
      }
      return {
        key,
        label: humanizeIdentifier(key),
        value,
        isUrl,
      };
    });
}

export function formatMetricWithCI(
  value: number | null | undefined,
  ci95: [number, number] | null | undefined,
  digits = 3,
): { point: string; ci: string | null } {
  if (value == null || !Number.isFinite(value)) {
    return { point: "N/A", ci: null };
  }
  const point = value.toFixed(digits);
  if (!ci95 || !Number.isFinite(ci95[0]) || !Number.isFinite(ci95[1])) {
    return { point, ci: null };
  }
  return {
    point,
    ci: `95% CI: ${ci95[0].toFixed(digits)} to ${ci95[1].toFixed(digits)}`,
  };
}

export function computeSentinelOverall(
  sentinelSummary: SentinelRaterSummary[] | undefined,
): { total: number; correct: number; accuracyPct: string } {
  if (!sentinelSummary || sentinelSummary.length === 0) {
    return { total: 0, correct: 0, accuracyPct: "N/A" };
  }
  const total = sentinelSummary.reduce((sum, r) => sum + r.totalSentinels, 0);
  const correct = sentinelSummary.reduce((sum, r) => sum + r.correctSentinels, 0);
  if (total === 0) return { total: 0, correct: 0, accuracyPct: "N/A" };
  return {
    total,
    correct,
    accuracyPct: `${Math.round((correct / total) * 100)}%`,
  };
}

export function computeDawidSkeneSummaryMetrics(
  dawidSkene: DawidSkeneSummary | undefined,
): {
  meanCertaintyPct: string;
  highCertaintyCount: number;
  totalItems: number;
} {
  const items = dawidSkene?.itemPosteriors ?? [];
  if (items.length === 0) {
    return { meanCertaintyPct: "N/A", highCertaintyCount: 0, totalItems: 0 };
  }
  const sum = items.reduce((acc, item) => acc + (Number.isFinite(item.confidence) ? item.confidence : 0), 0);
  const highCertaintyCount = items.filter((item) => item.confidence >= 0.85).length;
  return {
    meanCertaintyPct: `${Math.round((sum / items.length) * 100)}%`,
    highCertaintyCount,
    totalItems: items.length,
  };
}

export type UploadPreviewSummary = {
  isJson: boolean;
  format: BiomapperFormat;
  canDirectIngest: boolean;
  pairs: NormalizedIngestPair[];
  invalidCount: number;
  shapeCounts: Record<ItemShape, number>;
  warmupCount: number;
  sentinelCount: number;
  candidateItemCount: number;
  certificateItemCount: number;
  columns: string[];
  rows: Record<string, string>[];
  delimiter: "," | "\t";
};

function parseDelimitedText(
  text: string,
  delimiter: "," | "\t",
): { columns: string[]; rows: Record<string, string>[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { columns: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const fields: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        fields.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    fields.push(current.trim());
    return fields;
  };

  const columns = parseLine(lines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const row: Record<string, string> = {};
    columns.forEach((col, idx) => {
      row[col] = values[idx] ?? "";
    });
    rows.push(row);
  }
  return { columns, rows };
}

/**
 * Inspect an uploaded JSON, CSV, or TSV file on the client using the shared
 * BioMapper normalizer so the Organizer Upload Studio can offer direct
 * auto-mapped ingestion for BioMapper formats and structured TSV/CSV files.
 */
export function inspectUploadPayload(
  text: string,
  fileName: string,
  campaignId: string,
  defaultPairType: string,
): UploadPreviewSummary {
  const trimmed = text.trim();
  const isJson =
    fileName.toLowerCase().endsWith(".json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");

  const emptyShapes: Record<ItemShape, number> = {
    pair: 0,
    single_entity: 0,
    cohort_group: 0,
    unmapped: 0,
  };

  const summarizePairs = (
    format: BiomapperFormat,
    pairs: NormalizedIngestPair[],
    invalidCount: number,
    columns: string[],
    rows: Record<string, string>[],
    delimiter: "," | "\t",
    canDirectIngest: boolean,
  ): UploadPreviewSummary => {
    const shapeCounts = { ...emptyShapes };
    let warmupCount = 0;
    let sentinelCount = 0;
    let candidateItemCount = 0;
    let certificateItemCount = 0;
    for (const p of pairs) {
      const shape = (p.itemShape ?? "pair") as ItemShape;
      shapeCounts[shape] = (shapeCounts[shape] ?? 0) + 1;
      if (p.isWarmup) warmupCount++;
      if (p.isSentinel) sentinelCount++;
      if (p.candidates && p.candidates.length > 0) candidateItemCount++;
      if (p.resolutionCertificate) certificateItemCount++;
    }
    return {
      isJson,
      format,
      canDirectIngest,
      pairs,
      invalidCount,
      shapeCounts,
      warmupCount,
      sentinelCount,
      candidateItemCount,
      certificateItemCount,
      columns,
      rows,
      delimiter,
    };
  };

  if (isJson) {
    const parsed = JSON.parse(text) as unknown;
    const normalized = normalizeBiomapperPayload(parsed, {
      campaignId,
      defaultPairType,
    });
    const columns = [
      "itemShape",
      "sourceText",
      "sourceId",
      "sourceDataset",
      "targetText",
      "targetId",
      "targetDataset",
    ];
    const rows = normalized.pairs.map((p) => ({
      itemShape: String(p.itemShape ?? "pair"),
      sourceText: p.sourceText,
      sourceId: p.sourceId,
      sourceDataset: p.sourceDataset,
      targetText: p.targetText ?? "",
      targetId: p.targetId ?? "",
      targetDataset: p.targetDataset ?? "",
    }));
    return summarizePairs(
      normalized.format,
      normalized.pairs,
      normalized.invalidIndices.length,
      columns,
      rows,
      ",",
      normalized.pairs.length > 0 && normalized.invalidIndices.length === 0,
    );
  }

  const firstLine = text.split(/\r?\n/)[0] || "";
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: "," | "\t" =
    fileName.toLowerCase().endsWith(".tsv") || tabCount > commaCount ? "\t" : ",";
  const { columns, rows } = parseDelimitedText(text, delimiter);
  const normalized = normalizeBiomapperPayload(rows, {
    campaignId,
    defaultPairType,
  });

  const canDirectIngest =
    normalized.pairs.length > 0 &&
    normalized.invalidIndices.length === 0 &&
    (normalized.format !== "generic" ||
      (columns.includes("source_text") && columns.includes("source_id")));

  return summarizePairs(
    normalized.format,
    normalized.pairs,
    normalized.invalidIndices.length,
    columns,
    rows,
    delimiter,
    canDirectIngest,
  );
}

export const EVIDENCE_STATUS_LABELS: Record<EvidenceStatus, string> = {
  unreviewed: "Unreviewed",
  in_review: "In Review",
  expert_confirmed: "Confirmed",
  expert_rejected: "Rejected",
  disputed: "Disputed",
  deprecated: "Deprecated",
};
