import {
  RESOLUTION_LAYER_VALUES,
  type ResolutionLayer,
} from "./campaignConfig";
import { parseMembers, type PairMember } from "./members";
import type { CandidateOption, InsertPair, ItemShape, SentinelExpected } from "./schema";

export type BiomapperFormat =
  | "biomapper_entity"
  | "biomapper_ui_eitl"
  | "harmonize_cohorts"
  | "harmonize_many"
  | "generic";

export type NormalizedIngestPair = Omit<InsertPair, "evidenceStatus">;

const VALID_RESOLUTION_LAYERS = new Set<string>(RESOLUTION_LAYER_VALUES);

function asNonEmptyString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asBoolean(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    return val.trim().toLowerCase() === "true" || val.trim() === "1";
  }
  return false;
}

function parseJsonMaybe<T = unknown>(val: unknown): T | null {
  if (val == null) return null;
  if (typeof val === "object") return val as T;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeResolutionLayer(val: unknown, fallback: ResolutionLayer = "unspecified"): ResolutionLayer {
  const s = asNonEmptyString(val);
  if (s && VALID_RESOLUTION_LAYERS.has(s)) {
    return s as ResolutionLayer;
  }
  return fallback;
}

function extractCuriePrefix(id: string | null): string | null {
  if (!id || !id.includes(":")) return null;
  return id.split(":")[0] || null;
}

function extractCandidates(row: Record<string, unknown>, chosenId: string | null): CandidateOption[] | null {
  const byId = new Map<string, CandidateOption>();

  const addCandidate = (entry: {
    id: string;
    label?: string | null;
    dataset?: string | null;
    score?: number | null;
    curies?: string[];
    isChosen?: boolean;
    provenance?: Record<string, unknown>;
  }) => {
    const existing = byId.get(entry.id);
    const merged: CandidateOption = {
      id: entry.id,
      label: entry.label || existing?.label || entry.id,
      dataset: entry.dataset ?? existing?.dataset ?? extractCuriePrefix(entry.id),
      score: entry.score ?? existing?.score ?? null,
      curies: entry.curies ?? existing?.curies,
      isChosen: entry.isChosen ?? existing?.isChosen ?? (chosenId != null && entry.id === chosenId),
      provenance: entry.provenance ?? existing?.provenance,
    };
    byId.set(entry.id, merged);
  };

  const explicitCandidates = parseJsonMaybe<unknown[]>(row.candidates);
  if (Array.isArray(explicitCandidates)) {
    for (const item of explicitCandidates) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const id = asNonEmptyString(rec.id ?? rec.curie ?? rec.kg_id ?? rec.target_id);
        if (!id) continue;
        const label = asNonEmptyString(rec.label ?? rec.name ?? rec.text ?? rec.preferred_name);
        const dataset = asNonEmptyString(rec.dataset ?? rec.source);
        const score = asFiniteNumber(rec.score ?? rec.confidence);
        const curies = Array.isArray(rec.curies)
          ? rec.curies.filter((c): c is string => typeof c === "string")
          : undefined;
        addCandidate({
          id,
          label,
          dataset,
          score,
          curies,
          isChosen: typeof rec.isChosen === "boolean" ? rec.isChosen : undefined,
        });
      }
    }
  }

  const kestrelResults = parseJsonMaybe<unknown[]>(row.kestrel_results);
  if (Array.isArray(kestrelResults)) {
    for (const item of kestrelResults) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const id = asNonEmptyString(rec.id ?? rec.curie ?? rec.kg_id);
        if (!id) continue;
        addCandidate({
          id,
          label: asNonEmptyString(rec.name ?? rec.label ?? rec.preferred_label),
          dataset: asNonEmptyString(rec.category ?? rec.source ?? extractCuriePrefix(id)),
          score: asFiniteNumber(rec.score ?? rec.confidence),
          curies: Array.isArray(rec.curies)
            ? rec.curies.filter((c): c is string => typeof c === "string")
            : undefined,
        });
      }
    }
  }

  const kgIds = parseJsonMaybe<unknown[]>(row.kg_ids);
  if (Array.isArray(kgIds)) {
    for (const rawId of kgIds) {
      const id = asNonEmptyString(rawId);
      if (id) addCandidate({ id });
    }
  }

  if (chosenId && !byId.has(chosenId)) {
    addCandidate({
      id: chosenId,
      label: asNonEmptyString(row.chosen_kg_name ?? row.chosen_label) ?? chosenId,
      isChosen: true,
    });
  }

  return byId.size > 0 ? Array.from(byId.values()) : null;
}

function attachWarmupAndSentinel(
  pair: NormalizedIngestPair,
  row: Record<string, unknown>,
): NormalizedIngestPair {
  const sentinelExpected = parseJsonMaybe<SentinelExpected>(
    row.sentinelExpected ?? row.sentinel_expected,
  );
  const isSentinel = asBoolean(row.isSentinel ?? row.is_sentinel) || sentinelExpected != null;
  const warmupExplanation = asNonEmptyString(
    row.warmupExplanation ?? row.warmup_explanation,
  );
  const isWarmup = asBoolean(row.isWarmup ?? row.is_warmup) || warmupExplanation != null;

  return {
    ...pair,
    isSentinel,
    sentinelExpected,
    isWarmup,
    warmupExplanation,
  };
}

function normalizeBiomapperEntityRow(
  row: Record<string, unknown>,
  campaignId: string,
  defaultPairType: string,
): NormalizedIngestPair | null {
  const sourceText =
    asNonEmptyString(row.name ?? row.source_text ?? row.sourceText ?? row.query_name ?? row.label) ??
    asNonEmptyString(row.source_id ?? row.sourceId);
  if (!sourceText) return null;

  const curies = parseJsonMaybe<string[]>(row.curies);
  const assignedIds = parseJsonMaybe<string[]>(row.assigned_ids);
  const sourceId =
    asNonEmptyString(row.source_id ?? row.sourceId ?? row.entity_id ?? row.id) ??
    (Array.isArray(curies) ? asNonEmptyString(curies[0]) : null) ??
    (Array.isArray(assignedIds) ? asNonEmptyString(assignedIds[0]) : null) ??
    sourceText;
  const sourceDataset =
    asNonEmptyString(row.dataset ?? row.source_dataset ?? row.sourceDataset) ?? "biomapper";

  const chosenKgId = asNonEmptyString(row.chosen_kg_id ?? row.chosenKgId ?? row.target_id ?? row.targetId);
  const candidates = extractCandidates(row, chosenKgId);
  const chosenCandidate = chosenKgId
    ? candidates?.find((c) => c.id === chosenKgId) ?? null
    : null;

  const targetId = chosenKgId;
  const targetText = chosenKgId
    ? asNonEmptyString(row.chosen_kg_name ?? row.target_text ?? row.targetText) ??
      chosenCandidate?.label ??
      chosenKgId
    : null;
  const targetDataset = chosenKgId
    ? asNonEmptyString(row.target_dataset ?? row.targetDataset) ??
      chosenCandidate?.dataset ??
      extractCuriePrefix(chosenKgId) ??
      "knowledge_graph"
    : null;

  const itemShape: ItemShape = chosenKgId ? "single_entity" : "unmapped";
  const resolutionCertificate = parseJsonMaybe<Record<string, unknown>>(
    row.resolution_certificate ?? row.resolutionCertificate,
  );

  const existingMeta = parseJsonMaybe<Record<string, unknown>>(
    row.source_metadata ?? row.sourceMetadata,
  ) ?? {};
  const extraFields: Record<string, unknown> = { ...existingMeta };
  for (const key of [
    "curies",
    "kg_equivalent_ids",
    "assigned_ids",
    "chosen_kg_id",
    "chosen_kg_id_review",
    "chosen_kg_id_lipid_hint",
    "lipid_resolution",
    "name_is_mixture",
    "refmet_availability",
    "refmet_source",
    "mapping_status",
  ]) {
    if (row[key] !== undefined && row[key] !== null) {
      extraFields[key] = row[key];
    }
  }

  const certRefusal =
    resolutionCertificate && typeof resolutionCertificate.refusal_reason === "string"
      ? resolutionCertificate.refusal_reason
      : null;

  const pair: NormalizedIngestPair = {
    campaignId,
    pairType: asNonEmptyString(row.pair_type ?? row.pairType) ?? defaultPairType,
    resolutionLayer: normalizeResolutionLayer(
      row.resolution_layer ?? row.resolutionLayer,
      "ai_assisted",
    ),
    sourceText,
    sourceDataset,
    sourceId,
    sourceMetadata: Object.keys(extraFields).length > 0 ? extraFields : null,
    targetText,
    targetDataset,
    targetId,
    targetMetadata: parseJsonMaybe<Record<string, unknown>>(row.target_metadata ?? row.targetMetadata),
    itemShape,
    candidates,
    resolutionCertificate,
    llmConfidence:
      asFiniteNumber(row.llm_confidence ?? row.llmConfidence ?? row.confidence) ??
      chosenCandidate?.score ??
      null,
    llmModel: asNonEmptyString(row.llm_model ?? row.llmModel ?? row.model),
    llmReasoning:
      asNonEmptyString(row.llm_reasoning ?? row.llmReasoning ?? row.reasoning) ?? certRefusal,
  };

  return attachWarmupAndSentinel(pair, row);
}

function extractCohortMembers(row: Record<string, unknown>): PairMember[] {
  const existing = parseMembers(row.source_metadata ?? row.sourceMetadata);
  if (existing.length > 0) return existing;

  const directMembers = parseJsonMaybe<unknown[]>(row.members);
  if (Array.isArray(directMembers)) {
    const parsed: PairMember[] = [];
    const seen = new Set<string>();
    for (const m of directMembers) {
      if (!m || typeof m !== "object") continue;
      const rec = m as Record<string, unknown>;
      const rawId = asNonEmptyString(rec.id ?? rec.key ?? rec.member_id);
      const cohort = asNonEmptyString(rec.cohort ?? rec.dataset);
      const id = rawId ? (cohort && !rawId.includes(":") ? `${cohort}:${rawId}` : rawId) : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const name = asNonEmptyString(rec.text ?? rec.name ?? rec.label) ?? rawId ?? id;
      parsed.push({
        id,
        text: cohort && !name.startsWith(`[${cohort}]`) ? `[${cohort}] ${name}` : name,
      });
    }
    if (parsed.length > 0) return parsed;
  }

  // Fallback: detect paired `<cohort>_key` and `<cohort>_name` columns
  const members: PairMember[] = [];
  const seen = new Set<string>();
  for (const keyCol of Object.keys(row)) {
    if (!keyCol.endsWith("_key")) continue;
    const cohort = keyCol.slice(0, -4);
    const rawKey = asNonEmptyString(row[keyCol]);
    if (!rawKey) continue;
    const id = `${cohort}:${rawKey}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const rawName = asNonEmptyString(row[`${cohort}_name`]) ?? rawKey;
    members.push({ id, text: `[${cohort}] ${rawName}` });
  }
  return members;
}

function normalizeHarmonizeCohortsRow(
  row: Record<string, unknown>,
  campaignId: string,
  defaultPairType: string,
): NormalizedIngestPair | null {
  const sourceMetaBase =
    parseJsonMaybe<Record<string, unknown>>(row.source_metadata ?? row.sourceMetadata) ?? {};
  for (const k of [
    "arm",
    "basis",
    "detail",
    "queue",
    "cohort_status",
    "a_chosen_kg_id",
    "b_chosen_kg_id",
    "bases",
    "shared_identifiers",
    "a_partners",
    "b_partners",
    "one_to_one",
    "ambiguous",
    "needs_review",
    "mixture",
    "name_only",
  ]) {
    if (row[k] !== undefined && row[k] !== null) {
      sourceMetaBase[k] = row[k];
    }
  }

  const rawMembers = parseJsonMaybe<unknown[]>(row.members);
  if (Array.isArray(rawMembers) && rawMembers.length >= 1) {
    const first = (rawMembers[0] ?? {}) as Record<string, unknown>;
    const second = rawMembers.length >= 2 ? ((rawMembers[1] ?? {}) as Record<string, unknown>) : null;
    const sourceText = asNonEmptyString(first.name ?? first.text ?? first.label) ?? asNonEmptyString(first.key ?? first.id);
    const sourceId = asNonEmptyString(first.key ?? first.id) ?? sourceText;
    const sourceDataset = asNonEmptyString(first.cohort ?? first.dataset) ?? "cohort_a";
    if (!sourceText || !sourceId) return null;

    const targetText = second ? asNonEmptyString(second.name ?? second.text ?? second.label) : null;
    const targetId = second ? asNonEmptyString(second.key ?? second.id) : null;
    const targetDataset = second ? asNonEmptyString(second.cohort ?? second.dataset) ?? "cohort_b" : null;
    const hasTarget = targetText != null && targetId != null;

    const pair: NormalizedIngestPair = {
      campaignId,
      pairType: asNonEmptyString(row.pair_type ?? row.pairType) ?? defaultPairType,
      resolutionLayer: normalizeResolutionLayer(row.resolution_layer ?? row.resolutionLayer),
      sourceText,
      sourceDataset,
      sourceId,
      sourceMetadata: Object.keys(sourceMetaBase).length > 0 ? sourceMetaBase : null,
      targetText: hasTarget ? targetText : null,
      targetDataset: hasTarget ? targetDataset : null,
      targetId: hasTarget ? targetId : null,
      targetMetadata: parseJsonMaybe<Record<string, unknown>>(row.target_metadata ?? row.targetMetadata),
      itemShape: hasTarget ? "pair" : "unmapped",
      candidates: null,
      resolutionCertificate: null,
      llmConfidence: asFiniteNumber(row.llm_confidence ?? row.llmConfidence ?? row.confidence),
      llmModel: asNonEmptyString(row.llm_model ?? row.llmModel),
      llmReasoning: asNonEmptyString(row.llm_reasoning ?? row.llmReasoning ?? row.basis ?? row.detail),
    };
    return attachWarmupAndSentinel(pair, row);
  }

  // Columns format (source_* / target_* or left_* / right_* or a_*/b_* or <cohort>_key)
  const members = extractCohortMembers(row);
  const srcId =
    asNonEmptyString(row.source_id ?? row.sourceId ?? row.left_key ?? row.a_key) ??
    (members[0]?.id ?? null);
  const srcText =
    asNonEmptyString(row.source_text ?? row.sourceText ?? row.left_name ?? row.a_name) ??
    (members[0]?.text ?? null) ??
    srcId;
  if (!srcText || !srcId) return null;

  const srcDataset =
    asNonEmptyString(row.source_dataset ?? row.sourceDataset ?? row.left_cohort) ?? "harmonize_cohorts";
  const tgtId =
    asNonEmptyString(row.target_id ?? row.targetId ?? row.right_key ?? row.b_key) ??
    (members[1]?.id ?? null);
  const tgtText =
    asNonEmptyString(row.target_text ?? row.targetText ?? row.right_name ?? row.b_name) ??
    (members[1]?.text ?? null) ??
    tgtId;
  const tgtDataset =
    tgtText && tgtId
      ? asNonEmptyString(row.target_dataset ?? row.targetDataset ?? row.right_cohort) ?? "harmonize_cohorts"
      : null;

  const hasTarget = tgtText != null && tgtId != null;
  const pair: NormalizedIngestPair = {
    campaignId,
    pairType: asNonEmptyString(row.pair_type ?? row.pairType) ?? defaultPairType,
    resolutionLayer: normalizeResolutionLayer(row.resolution_layer ?? row.resolutionLayer),
    sourceText: srcText,
    sourceDataset: srcDataset,
    sourceId: srcId,
    sourceMetadata: Object.keys(sourceMetaBase).length > 0 ? sourceMetaBase : null,
    targetText: hasTarget ? tgtText : null,
    targetDataset: hasTarget ? tgtDataset : null,
    targetId: hasTarget ? tgtId : null,
    targetMetadata: parseJsonMaybe<Record<string, unknown>>(row.target_metadata ?? row.targetMetadata),
    itemShape: hasTarget ? "pair" : "unmapped",
    candidates: null,
    resolutionCertificate: null,
    llmConfidence: asFiniteNumber(row.llm_confidence ?? row.llmConfidence ?? row.confidence),
    llmModel: asNonEmptyString(row.llm_model ?? row.llmModel),
    llmReasoning: asNonEmptyString(row.llm_reasoning ?? row.llmReasoning ?? row.basis ?? row.detail),
  };

  return attachWarmupAndSentinel(pair, row);
}

function normalizeHarmonizeManyRow(
  row: Record<string, unknown>,
  campaignId: string,
  defaultPairType: string,
): NormalizedIngestPair | null {
  const members = extractCohortMembers(row);
  const sourceText =
    asNonEmptyString(row.concept_label ?? row.source_text ?? row.sourceText ?? row.label) ??
    (members.length > 0 ? members.map((m) => m.text).join(" | ") : asNonEmptyString(row.node));
  if (!sourceText) return null;

  const sourceId =
    asNonEmptyString(row.group_id ?? row.source_id ?? row.sourceId ?? row.concept_id ?? row.node) ??
    (members.length > 0 ? members.map((m) => m.id).join("+") : sourceText);
  const sourceDataset =
    asNonEmptyString(row.source_dataset ?? row.sourceDataset) ?? "harmonize_many";

  const existingMeta =
    parseJsonMaybe<Record<string, unknown>>(row.source_metadata ?? row.sourceMetadata) ?? {};
  const sourceMetadata: Record<string, unknown> = {
    ...existingMeta,
    members,
  };
  for (const k of [
    "arm",
    "basis",
    "detail",
    "concept_label",
    "node",
    "cohorts",
    "n_cohorts",
    "rows_per_cohort",
    "clean",
    "multiplicity",
    "broad",
  ]) {
    if (row[k] !== undefined && row[k] !== null) {
      sourceMetadata[k] = row[k];
    }
  }

  const targetText = asNonEmptyString(row.target_text ?? row.targetText);
  const targetId = asNonEmptyString(row.target_id ?? row.targetId);
  const targetDataset = targetId
    ? asNonEmptyString(row.target_dataset ?? row.targetDataset)
    : null;

  const itemShape: ItemShape = members.length >= 2 ? "cohort_group" : targetId ? "pair" : "unmapped";

  const pair: NormalizedIngestPair = {
    campaignId,
    pairType: asNonEmptyString(row.pair_type ?? row.pairType) ?? defaultPairType,
    resolutionLayer: normalizeResolutionLayer(row.resolution_layer ?? row.resolutionLayer),
    sourceText,
    sourceDataset,
    sourceId,
    sourceMetadata,
    targetText,
    targetDataset,
    targetId,
    targetMetadata: parseJsonMaybe<Record<string, unknown>>(row.target_metadata ?? row.targetMetadata),
    itemShape,
    candidates: null,
    resolutionCertificate: null,
    llmConfidence: asFiniteNumber(row.llm_confidence ?? row.llmConfidence),
    llmModel: asNonEmptyString(row.llm_model ?? row.llmModel),
    llmReasoning: asNonEmptyString(row.llm_reasoning ?? row.llmReasoning ?? row.basis),
  };

  return attachWarmupAndSentinel(pair, row);
}

function normalizeGenericOrEitlRow(
  row: Record<string, unknown>,
  campaignId: string,
  defaultPairType: string,
): NormalizedIngestPair | null {
  const sourceText = asNonEmptyString(row.source_text ?? row.sourceText);
  const sourceId = asNonEmptyString(row.source_id ?? row.sourceId);
  if (!sourceText || !sourceId) return null;

  const targetText = asNonEmptyString(row.target_text ?? row.targetText);
  const targetId = asNonEmptyString(row.target_id ?? row.targetId);
  const hasTarget = targetText != null && targetId != null;

  const explicitShape = asNonEmptyString(row.item_shape ?? row.itemShape);
  const itemShape: ItemShape =
    explicitShape && ["pair", "single_entity", "cohort_group", "unmapped"].includes(explicitShape)
      ? (explicitShape as ItemShape)
      : hasTarget
        ? "pair"
        : "unmapped";

  const candidates = extractCandidates(row, targetId);
  const resolutionCertificate = parseJsonMaybe<Record<string, unknown>>(
    row.resolution_certificate ?? row.resolutionCertificate,
  );

  const pair: NormalizedIngestPair = {
    campaignId,
    pairType: asNonEmptyString(row.pair_type ?? row.pairType) ?? defaultPairType,
    resolutionLayer: normalizeResolutionLayer(row.resolution_layer ?? row.resolutionLayer),
    sourceText,
    sourceDataset: asNonEmptyString(row.source_dataset ?? row.sourceDataset) ?? "Unknown",
    sourceId,
    sourceMetadata: parseJsonMaybe<Record<string, unknown>>(row.source_metadata ?? row.sourceMetadata),
    targetText: hasTarget ? targetText : targetText,
    targetDataset:
      hasTarget || targetId
        ? asNonEmptyString(row.target_dataset ?? row.targetDataset) ?? "Unknown"
        : null,
    targetId,
    targetMetadata: parseJsonMaybe<Record<string, unknown>>(row.target_metadata ?? row.targetMetadata),
    itemShape,
    candidates,
    resolutionCertificate,
    llmConfidence: asFiniteNumber(
      row.llm_confidence ?? row.llmConfidence ?? row.confidence_score,
    ),
    llmModel: asNonEmptyString(row.llm_model ?? row.llmModel),
    llmReasoning: asNonEmptyString(row.llm_reasoning ?? row.llmReasoning),
  };

  return attachWarmupAndSentinel(pair, row);
}

function selectReportArm(
  arms: Record<string, unknown>,
  preferredArm?: string,
): { armName: string; arm: Record<string, unknown> } | null {
  const order = [
    ...(preferredArm ? [preferredArm] : []),
    "identifier",
    "names_only",
    ...Object.keys(arms),
  ];
  for (const armName of order) {
    const val = arms[armName];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return { armName, arm: val as Record<string, unknown> };
    }
  }
  return null;
}

/**
 * Inspect a parsed JSON payload or array of row records and identify its BioMapper format.
 */
export function detectBiomapperFormat(input: unknown): BiomapperFormat {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;
    if (obj.kind === "harmonize_cohorts") return "harmonize_cohorts";
    if (obj.kind === "harmonize_many") return "harmonize_many";
    if (obj.arms && typeof obj.arms === "object" && !Array.isArray(obj.arms)) {
      const selected = selectReportArm(obj.arms as Record<string, unknown>);
      if (selected) {
        if (Array.isArray(selected.arm.groups)) return "harmonize_many";
        if (
          Array.isArray(selected.arm.links) ||
          (selected.arm.unresolved_rows != null && typeof selected.arm.unresolved_rows === "object")
        ) {
          return "harmonize_cohorts";
        }
      }
    }
    if (Array.isArray(obj.results) || Array.isArray(obj.entities) || Array.isArray(obj.mappings)) {
      return "biomapper_entity";
    }
    if (Array.isArray(obj.eitl_pairs)) return "biomapper_ui_eitl";
    if (Array.isArray(obj.groups)) return "harmonize_many";
    if (Array.isArray(obj.links) || Array.isArray(obj.review) || Array.isArray(obj.unresolved)) {
      return "harmonize_cohorts";
    }
    if (Array.isArray(obj.pairs)) {
      return detectBiomapperFormat(obj.pairs);
    }
  }

  const rows = Array.isArray(input) ? input : [];
  const first = rows.find((r): r is Record<string, unknown> => r != null && typeof r === "object");
  if (!first) return "generic";

  if (
    "chosen_kg_id" in first ||
    "chosenKgId" in first ||
    "kestrel_results" in first ||
    "kg_ids" in first ||
    "resolution_certificate" in first ||
    "resolutionCertificate" in first ||
    ("name" in first && !("source_text" in first) && !("sourceText" in first))
  ) {
    return "biomapper_entity";
  }

  if (Array.isArray(first.members)) {
    return first.members.length > 2 ? "harmonize_many" : "harmonize_cohorts";
  }
  const srcMeta = parseJsonMaybe<Record<string, unknown>>(first.source_metadata ?? first.sourceMetadata);
  if (srcMeta && Array.isArray(srcMeta.members)) {
    return "harmonize_many";
  }
  const keyCols = Object.keys(first).filter((k) => k.endsWith("_key"));
  if (keyCols.length >= 3) return "harmonize_many";
  if (keyCols.length === 2 || "arm" in first || "basis" in first || "left_key" in first) {
    return "harmonize_cohorts";
  }
  if (
    "source_dataset" in first ||
    "target_dataset" in first ||
    "resolution_layer" in first ||
    "pair_type" in first
  ) {
    return "biomapper_ui_eitl";
  }
  return "generic";
}

function collectRawRows(
  input: unknown,
  format: BiomapperFormat,
  preferredArm?: string,
): Record<string, unknown>[] {
  if (Array.isArray(input)) {
    return input.filter((r): r is Record<string, unknown> => r != null && typeof r === "object");
  }
  if (!input || typeof input !== "object") return [];
  const obj = input as Record<string, unknown>;
  const reportEntity = asNonEmptyString(obj.entity);

  if (format === "biomapper_entity") {
    const arr = obj.results ?? obj.entities ?? obj.mappings ?? obj.pairs;
    if (Array.isArray(arr)) return collectRawRows(arr, format, preferredArm);
  }
  if (format === "biomapper_ui_eitl") {
    const arr = obj.eitl_pairs ?? obj.pairs;
    if (Array.isArray(arr)) return collectRawRows(arr, format, preferredArm);
  }
  if (format === "harmonize_many") {
    if (obj.arms && typeof obj.arms === "object" && !Array.isArray(obj.arms)) {
      const selected = selectReportArm(obj.arms as Record<string, unknown>, preferredArm);
      if (selected && Array.isArray(selected.arm.groups)) {
        return selected.arm.groups
          .filter((g): g is Record<string, unknown> => g != null && typeof g === "object")
          .map((g) => ({
            arm: selected.armName,
            ...(reportEntity ? { pair_type: reportEntity } : {}),
            ...g,
          }));
      }
    }
    const arr = obj.groups ?? obj.pairs;
    if (Array.isArray(arr)) return collectRawRows(arr, format, preferredArm);
  }
  if (format === "harmonize_cohorts") {
    if (obj.arms && typeof obj.arms === "object" && !Array.isArray(obj.arms)) {
      const selected = selectReportArm(obj.arms as Record<string, unknown>, preferredArm);
      if (selected) {
        const merged: Record<string, unknown>[] = [];
        const labels =
          obj.labels && typeof obj.labels === "object" && !Array.isArray(obj.labels)
            ? (obj.labels as Record<string, unknown>)
            : null;
        const leftCohort = labels ? asNonEmptyString(labels.a) : null;
        const rightCohort = labels ? asNonEmptyString(labels.b) : null;
        if (Array.isArray(selected.arm.links)) {
          for (const item of selected.arm.links) {
            if (item && typeof item === "object") {
              merged.push({
                arm: selected.armName,
                queue: "links",
                ...(reportEntity ? { pair_type: reportEntity } : {}),
                ...(leftCohort ? { left_cohort: leftCohort } : {}),
                ...(rightCohort ? { right_cohort: rightCohort } : {}),
                ...(item as Record<string, unknown>),
              });
            }
          }
        }
        if (
          selected.arm.unresolved_rows &&
          typeof selected.arm.unresolved_rows === "object" &&
          !Array.isArray(selected.arm.unresolved_rows)
        ) {
          for (const [cohortLabel, list] of Object.entries(
            selected.arm.unresolved_rows as Record<string, unknown>,
          )) {
            if (!Array.isArray(list)) continue;
            for (const entry of list) {
              if (!entry || typeof entry !== "object") continue;
              const rec = entry as Record<string, unknown>;
              const key = asNonEmptyString(rec.key ?? rec.id ?? rec.source_id);
              if (!key) continue;
              const name = asNonEmptyString(rec.name ?? rec.text ?? rec.label) ?? key;
              merged.push({
                arm: selected.armName,
                queue: "unresolved",
                ...(reportEntity ? { pair_type: reportEntity } : {}),
                left_cohort: cohortLabel,
                left_key: key,
                left_name: name,
                basis: "unresolved",
              });
            }
          }
        }
        if (merged.length > 0) return merged;
      }
    }

    const merged: Record<string, unknown>[] = [];
    for (const [bucket, queue] of [
      ["links", "links"],
      ["review", "review"],
      ["unresolved", "unresolved"],
      ["pairs", "pairs"],
    ] as const) {
      const list = obj[bucket];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item === "object") {
            merged.push({ queue, ...(item as Record<string, unknown>) });
          }
        }
      }
    }
    if (merged.length > 0) return merged;
  }

  if (Array.isArray(obj.pairs)) return collectRawRows(obj.pairs, format, preferredArm);
  return [];
}

/**
 * Normalize an arbitrary BioMapper JSON/array payload into validated EITL pair insert records.
 */
export function normalizeBiomapperPayload(
  input: unknown,
  options: {
    campaignId: string;
    defaultPairType: string;
    formatHint?: BiomapperFormat;
    arm?: string;
  },
): {
  format: BiomapperFormat;
  pairs: NormalizedIngestPair[];
  invalidIndices: number[];
} {
  const format = options.formatHint ?? detectBiomapperFormat(input);
  const rawRows = collectRawRows(input, format, options.arm);
  const pairs: NormalizedIngestPair[] = [];
  const invalidIndices: number[] = [];

  rawRows.forEach((row, idx) => {
    let normalized: NormalizedIngestPair | null = null;
    switch (format) {
      case "biomapper_entity":
        normalized = normalizeBiomapperEntityRow(row, options.campaignId, options.defaultPairType);
        break;
      case "harmonize_cohorts":
        normalized = normalizeHarmonizeCohortsRow(row, options.campaignId, options.defaultPairType);
        break;
      case "harmonize_many":
        normalized = normalizeHarmonizeManyRow(row, options.campaignId, options.defaultPairType);
        break;
      case "biomapper_ui_eitl":
      case "generic":
        normalized = normalizeGenericOrEitlRow(row, options.campaignId, options.defaultPairType);
        break;
    }

    if (normalized) {
      pairs.push(normalized);
    } else {
      invalidIndices.push(idx);
    }
  });

  return { format, pairs, invalidIndices };
}

/**
 * Shape-aware deduplication key that prevents false collisions across datasets or one-sided items.
 */
export function pairDedupKey(pair: {
  sourceDataset: string;
  sourceId: string;
  targetDataset?: string | null;
  targetId?: string | null;
  itemShape?: string | null;
}): string {
  if (pair.targetId != null && pair.targetId !== "") {
    return `${pair.sourceDataset}::${pair.sourceId}::${pair.targetDataset ?? ""}::${pair.targetId}`;
  }
  return `${pair.itemShape ?? "unmapped"}::${pair.sourceDataset}::${pair.sourceId}`;
}

/**
 * Check whether a paired item has both sourceId and targetId sharing the same configured prefix.
 * One-sided items (without targetId) never qualify as self-pairs.
 */
export function isSelfPair(
  pair: { sourceId: string; targetId?: string | null },
  prefixes: readonly string[],
): boolean {
  if (!pair.targetId) return false;
  const prefixOf = (id: string) => prefixes.find((pre) => id.startsWith(pre)) ?? null;
  const sp = prefixOf(pair.sourceId);
  const tp = prefixOf(pair.targetId);
  return sp !== null && sp === tp;
}
