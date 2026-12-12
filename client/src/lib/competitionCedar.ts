import {
  DEFAULT_BIOMAPPER_REASON_CODES,
  DEFAULT_CAMPAIGN_CONFIG,
  resolveCampaignConfig,
  type CampaignConfig,
  type ResolvedCampaignConfig,
  type ScoringMode,
} from "@shared/campaignConfig";
import {
  normalizeBiomapperPayload,
  type BiomapperFormat,
  type NormalizedIngestPair,
} from "@shared/biomapperIngest";
import type {
  CandidateVotePayload,
  CertificateVotePayload,
  SssomVoteValue,
} from "@shared/schema";

export type CedarPresetId =
  | "certificate_audit"
  | "cohort_harmonization"
  | "overmerge_partition";

export type CedarCampaignPreset = {
  id: CedarPresetId;
  title: string;
  subtitle: string;
  campaignType: string;
  defaultInstructions: string;
  badges: string[];
  config: CampaignConfig;
};

/**
 * One-click organizer presets for the Cedar Preset Launcher.
 * Each preset pre-populates scoring, blinding, reason taxonomy, calibration,
 * queue strategy, and consensus defaults.
 */
export const CEDAR_CAMPAIGN_PRESETS: CedarCampaignPreset[] = [
  {
    id: "certificate_audit",
    title: "Single-Entity Certificate Audit",
    subtitle:
      "Blind human-first verification of entity resolution certificates with calibration warmups and required override reasons.",
    campaignType: "certificate_audit",
    defaultInstructions:
      "Review the source entity independently in Stage 1 before unlocking AI reasoning and certificate evidence in Stage 2. Select an override reason code whenever you reject or flag a wrong node.",
    badges: [
      "Certificate Review",
      "Human-First Reveal",
      "Warmups: 3",
      "Reason Required",
    ],
    config: {
      scoring: { mode: "certificate_review" },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        method: "dawid_skene",
        includeUnsureInAlpha: true,
      },
      display: {
        showExternalLinks: false,
        showAlternatives: true,
        showMetadataPanel: true,
      },
      import: { sourcePrefixFilter: false },
      blinding: {
        aiVisibility: "human_first_reveal",
        randomizeCandidateOrder: false,
      },
      reasonTaxonomy: {
        enabled: true,
        requireReasonOnReject: true,
        codes: DEFAULT_BIOMAPPER_REASON_CODES,
      },
      queueStrategy: "uncertainty_first",
      calibration: { enabled: true, warmupCount: 3 },
    },
  },
  {
    id: "cohort_harmonization",
    title: "2-Cohort Harmonization Review",
    subtitle:
      "SSSOM relation grading for cross-cohort entity links with Stage 1 blinding and SEMAPV-ready reason codes.",
    campaignType: "cohort_harmonization",
    defaultInstructions:
      "Assess whether the two cohort variables represent an exact, close, broad, narrow, or related match. Commit your independent relation first, then verify against AI context.",
    badges: [
      "SSSOM Relation",
      "Human-First Reveal",
      "Warmups: 2",
      "Reason Required",
    ],
    config: {
      scoring: { mode: "sssom_relation", sssom: { exactOnly: false } },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        method: "threshold",
        includeUnsureInAlpha: true,
      },
      display: {
        showExternalLinks: false,
        showAlternatives: true,
        showMetadataPanel: true,
      },
      import: { sourcePrefixFilter: false },
      blinding: {
        aiVisibility: "human_first_reveal",
        randomizeCandidateOrder: false,
      },
      reasonTaxonomy: {
        enabled: true,
        requireReasonOnReject: true,
        codes: DEFAULT_BIOMAPPER_REASON_CODES,
      },
      queueStrategy: "balanced_n_rater",
      calibration: { enabled: true, warmupCount: 2 },
    },
  },
  {
    id: "overmerge_partition",
    title: "N-Cohort Over-Merge Partition",
    subtitle:
      "Split multi-cohort concept clusters into coherent subgroups when automated harmonization merges distinct concepts.",
    campaignType: "cohort_partition",
    defaultInstructions:
      "Inspect all member variables in the cluster. Keep them in Group A if they measure one coherent concept, or split distinct concepts into Groups B, C, and beyond.",
    badges: [
      "Partition (Max 8)",
      "Always Show AI",
      "Reason Optional",
      "Sequential Queue",
    ],
    config: {
      scoring: { mode: "partition", partition: { maxGroups: 8 } },
      consensus: {
        minVotes: 2,
        confirmPct: 70,
        rejectPct: 70,
        method: "threshold",
        includeUnsureInAlpha: true,
      },
      display: {
        showExternalLinks: false,
        showAlternatives: false,
        showMetadataPanel: true,
      },
      import: { sourcePrefixFilter: false },
      blinding: {
        aiVisibility: "always_show",
        randomizeCandidateOrder: false,
      },
      reasonTaxonomy: {
        enabled: true,
        requireReasonOnReject: false,
        codes: DEFAULT_BIOMAPPER_REASON_CODES,
      },
      queueStrategy: "sequential",
      calibration: { enabled: false, warmupCount: 0 },
    },
  },
];

export function cloneCampaignConfig(cfg: CampaignConfig): CampaignConfig {
  return JSON.parse(JSON.stringify(cfg)) as CampaignConfig;
}

export function getScoringModeLabel(mode: ScoringMode): string {
  switch (mode) {
    case "binary":
      return "Binary";
    case "numeric":
      return "Numeric Scale";
    case "partition":
      return "Concept Partition";
    case "exclusion":
      return "Member Exclusion";
    case "candidate_selection":
      return "Candidate Selection";
    case "sssom_relation":
      return "SSSOM Relation";
    case "certificate_review":
      return "Certificate Review";
  }
}

export function getAiVisibilityLabel(
  visibility: ResolvedCampaignConfig["blinding"]["aiVisibility"],
): string {
  switch (visibility) {
    case "always_show":
      return "Always Show AI";
    case "blind_ai":
      return "Blind AI";
    case "human_first_reveal":
      return "Human-First Reveal";
  }
}

export function getItemShapeLabel(shape: string | null | undefined): string {
  switch (shape) {
    case "single_entity":
      return "Single Entity";
    case "cohort_group":
      return "Cohort Group";
    case "unmapped":
      return "Unmapped (1-Sided)";
    case "pair":
    default:
      return "Entity Pair";
  }
}

export function formatTokenLabel(raw: string): string {
  return raw
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export type GenericVoteLike = {
  scoringMode?: ScoringMode | string | null;
  scoreBinary?: "match" | "no_match" | "unsure" | null;
  scoreNumeric?: number | null;
  scorePartition?: { groups: string[][] } | null;
  scoreExclusion?: { excluded: string[] } | null;
  scoreCandidate?: CandidateVotePayload | null;
  scoreSssom?: SssomVoteValue | string | null;
  scoreCertificate?: CertificateVotePayload | null;
};

/**
 * Human-readable single-line label for any vote across all 7 scoring modes.
 * Never returns raw JSON, "undefined", "null", "NaN", or em dashes.
 */
export function formatVoteSummary(
  scoring: CampaignConfig["scoring"] | undefined,
  vote: GenericVoteLike | null | undefined,
): string {
  if (!vote) return "-";

  if (vote.scoreCandidate != null) {
    if (
      vote.scoreCandidate.disposition === "selected" &&
      vote.scoreCandidate.selectedId
    ) {
      return `Selected: ${vote.scoreCandidate.selectedId}`;
    }
    return formatTokenLabel(vote.scoreCandidate.disposition);
  }

  if (vote.scoreSssom) {
    return String(vote.scoreSssom);
  }

  if (vote.scoreCertificate != null) {
    const base = formatTokenLabel(vote.scoreCertificate.verdict);
    return vote.scoreCertificate.suggestedId
      ? `${base} (${vote.scoreCertificate.suggestedId})`
      : base;
  }

  if (vote.scorePartition?.groups) {
    const count = vote.scorePartition.groups.length;
    if (count === 0) return "-";
    return count === 1 ? "One concept" : `Over-merge (${count} concepts)`;
  }

  if (vote.scoreExclusion != null) {
    const flagged = vote.scoreExclusion.excluded?.length ?? 0;
    return flagged === 0 ? "One concept" : `Over-merge (${flagged} flagged)`;
  }

  if (vote.scoreNumeric != null && Number.isFinite(vote.scoreNumeric)) {
    if (scoring?.mode === "numeric") {
      const lbl = scoring.numeric.labels?.[String(vote.scoreNumeric)];
      if (lbl) return `${vote.scoreNumeric} - ${lbl}`;
    }
    return String(vote.scoreNumeric);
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

  return "-";
}

/**
 * Decode a Stage 1 `initialVote` object from `human_first_reveal` into clean UI text.
 */
export function formatInitialVote(
  scoring: CampaignConfig["scoring"] | undefined,
  initialVote: Record<string, unknown> | null | undefined,
): string {
  if (!initialVote || typeof initialVote !== "object") return "Locked";
  return formatVoteSummary(scoring, initialVote as GenericVoteLike);
}

export type PendingVoteChoice =
  | { type: "binary"; value: "match" | "no_match" | "unsure" }
  | { type: "numeric"; value: number }
  | { type: "partition"; value: string[][] }
  | { type: "exclusion"; value: string[] }
  | { type: "candidate_selection"; value: CandidateVotePayload }
  | { type: "sssom_relation"; value: SssomVoteValue }
  | { type: "certificate_review"; value: CertificateVotePayload };

/**
 * Mirrors server-side `requireReasonOnReject` semantics so the UI can warn,
 * highlight, and focus the reason selector before submission.
 */
export function voteRequiresReason(
  choice: PendingVoteChoice,
  config: ResolvedCampaignConfig,
): boolean {
  if (!config.reasonTaxonomy.enabled || !config.reasonTaxonomy.requireReasonOnReject) {
    return false;
  }

  switch (choice.type) {
    case "binary":
      return choice.value === "no_match";
    case "numeric": {
      const rejectThreshold = config.consensus.numericRejectThreshold;
      return rejectThreshold != null && choice.value <= rejectThreshold;
    }
    case "partition":
      return choice.value.length > 1;
    case "exclusion":
      return choice.value.length > 0;
    case "candidate_selection":
      return (
        choice.value.disposition === "none_match" ||
        choice.value.disposition === "mixture" ||
        choice.value.disposition === "unmappable"
      );
    case "sssom_relation":
      return choice.value === "no_match";
    case "certificate_review":
      return (
        choice.value.verdict === "wrong_node" ||
        choice.value.verdict === "missing_evidence"
      );
  }
}

export function formatPendingVoteChoice(
  scoring: CampaignConfig["scoring"] | undefined,
  choice: PendingVoteChoice | null,
): string {
  if (!choice) return "";
  switch (choice.type) {
    case "binary":
      return formatVoteSummary(scoring, { scoreBinary: choice.value });
    case "numeric":
      return formatVoteSummary(scoring, { scoreNumeric: choice.value });
    case "partition":
      return formatVoteSummary(scoring, { scorePartition: { groups: choice.value } });
    case "exclusion":
      return formatVoteSummary(scoring, { scoreExclusion: { excluded: choice.value } });
    case "candidate_selection":
      return formatVoteSummary(scoring, { scoreCandidate: choice.value });
    case "sssom_relation":
      return formatVoteSummary(scoring, { scoreSssom: choice.value });
    case "certificate_review":
      return formatVoteSummary(scoring, { scoreCertificate: choice.value });
  }
}

export type StructuredEntry = {
  key: string;
  label: string;
  value: string;
  isUrl: boolean;
};

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * Convert an arbitrary metadata or certificate record into clean, display-safe
 * key/value entries without raw JSON blobs, "[object Object]", "null", or "undefined".
 */
export function formatStructuredEntries(
  record: Record<string, unknown> | null | undefined,
  options?: { excludeKeys?: string[]; maxEntries?: number },
): StructuredEntry[] {
  if (!record || typeof record !== "object") return [];
  const excluded = new Set(options?.excludeKeys ?? ["members"]);
  const entries: StructuredEntry[] = [];

  for (const [key, rawVal] of Object.entries(record)) {
    if (excluded.has(key) || rawVal === null || rawVal === undefined) continue;
    let formatted = "";
    if (typeof rawVal === "string") {
      formatted = rawVal.trim();
    } else if (typeof rawVal === "number") {
      if (!Number.isFinite(rawVal)) continue;
      formatted = Number.isInteger(rawVal) ? String(rawVal) : rawVal.toFixed(3);
    } else if (typeof rawVal === "boolean") {
      formatted = rawVal ? "Yes" : "No";
    } else if (Array.isArray(rawVal)) {
      const items = rawVal
        .map((item) => {
          if (item === null || item === undefined) return "";
          if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
            return String(item);
          }
          if (typeof item === "object") {
            const obj = item as Record<string, unknown>;
            const name = obj.label ?? obj.name ?? obj.text ?? obj.id ?? obj.key;
            return name != null ? String(name) : "";
          }
          return "";
        })
        .filter((s) => s.length > 0);
      if (items.length === 0) continue;
      formatted = items.length <= 4 ? items.join(", ") : `${items.slice(0, 4).join(", ")} (+${items.length - 4} more)`;
    } else if (typeof rawVal === "object") {
      const nestedPairs = Object.entries(rawVal as Record<string, unknown>)
        .filter(([, nv]) => nv !== null && nv !== undefined && typeof nv !== "object")
        .slice(0, 4)
        .map(([nk, nv]) => `${formatTokenLabel(nk)}: ${String(nv)}`);
      if (nestedPairs.length === 0) continue;
      formatted = nestedPairs.join("; ");
    }

    if (!formatted) continue;
    entries.push({
      key,
      label: formatTokenLabel(key),
      value: formatted,
      isUrl: isHttpUrl(formatted),
    });
    if (options?.maxEntries && entries.length >= options.maxEntries) break;
  }

  return entries;
}

export function formatMetricWithCI(
  value: number | null | undefined,
  ci95: [number, number] | null | undefined,
): { primary: string; range: string | null } {
  if (value == null || !Number.isFinite(value)) {
    return { primary: "N/A", range: null };
  }
  const primary = value.toFixed(3);
  if (!ci95 || !Number.isFinite(ci95[0]) || !Number.isFinite(ci95[1])) {
    return { primary, range: null };
  }
  return {
    primary,
    range: `95% CI: ${ci95[0].toFixed(3)} to ${ci95[1].toFixed(3)}`,
  };
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "N/A";
  return `${Math.round(value * 100)}%`;
}

export type UploadAnalysis = {
  kind: "json" | "delimited";
  delimiter?: "," | "\t";
  detectedFormat: BiomapperFormat;
  canDirectImport: boolean;
  pairs: NormalizedIngestPair[];
  shapeCounts: Record<string, number>;
  warmupCount: number;
  sentinelCount: number;
  certificateCount: number;
  candidateItemCount: number;
  columns: string[];
  rows: Record<string, string>[];
  error?: string;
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
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          fields.push(current.trim());
          current = "";
        } else {
          current += ch;
        }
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

function summarizeNormalizedPairs(pairs: NormalizedIngestPair[]) {
  const shapeCounts: Record<string, number> = {};
  let warmupCount = 0;
  let sentinelCount = 0;
  let certificateCount = 0;
  let candidateItemCount = 0;

  for (const p of pairs) {
    const shape = String(p.itemShape ?? "pair");
    shapeCounts[shape] = (shapeCounts[shape] ?? 0) + 1;
    if (p.isWarmup) warmupCount++;
    if (p.isSentinel) sentinelCount++;
    if (p.resolutionCertificate) certificateCount++;
    if (p.candidates && p.candidates.length > 0) candidateItemCount++;
  }

  return {
    shapeCounts,
    warmupCount,
    sentinelCount,
    certificateCount,
    candidateItemCount,
  };
}

/**
 * Analyze a .json, .tsv, or .csv upload client-side using the shared BioMapper
 * normalizer so organizers get immediate format detection, shape counts, and
 * 1-click auto-mapped upload when fields are recognized.
 */
export function analyzeUploadedContent(
  fileName: string,
  text: string,
  campaignId: string,
  defaultPairType: string,
): UploadAnalysis {
  const trimmed = text.trim();
  const isJson =
    fileName.toLowerCase().endsWith(".json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");

  if (isJson) {
    try {
      const parsed = JSON.parse(text) as unknown;
      const normalized = normalizeBiomapperPayload(parsed, {
        campaignId,
        defaultPairType,
      });
      if (normalized.pairs.length === 0) {
        return {
          kind: "json",
          detectedFormat: normalized.format,
          canDirectImport: false,
          pairs: [],
          shapeCounts: {},
          warmupCount: 0,
          sentinelCount: 0,
          certificateCount: 0,
          candidateItemCount: 0,
          columns: [],
          rows: [],
          error: "JSON payload contains no valid items (missing sourceText/sourceId).",
        };
      }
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
      return {
        kind: "json",
        detectedFormat: normalized.format,
        canDirectImport: normalized.invalidIndices.length === 0,
        pairs: normalized.pairs,
        ...summarizeNormalizedPairs(normalized.pairs),
        columns,
        rows,
      };
    } catch (err) {
      return {
        kind: "json",
        detectedFormat: "generic",
        canDirectImport: false,
        pairs: [],
        shapeCounts: {},
        warmupCount: 0,
        sentinelCount: 0,
        certificateCount: 0,
        candidateItemCount: 0,
        columns: [],
        rows: [],
        error: err instanceof Error ? err.message : "Failed to parse JSON file.",
      };
    }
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

  const canDirectImport =
    normalized.pairs.length > 0 &&
    normalized.invalidIndices.length === 0 &&
    normalized.pairs.length === rows.length;

  return {
    kind: "delimited",
    delimiter,
    detectedFormat: normalized.format,
    canDirectImport,
    pairs: normalized.pairs,
    ...summarizeNormalizedPairs(normalized.pairs),
    columns,
    rows,
  };
}

export function getResolvedConfigSafe(
  raw?: Partial<CampaignConfig> | null,
): ResolvedCampaignConfig {
  return resolveCampaignConfig(raw ?? DEFAULT_CAMPAIGN_CONFIG);
}
