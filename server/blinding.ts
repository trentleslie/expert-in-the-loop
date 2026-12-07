import { resolveCampaignConfig, type CampaignConfig } from "@shared/campaignConfig";
import type { CandidateOption, Pair } from "@shared/schema";

const AI_SOURCE_METADATA_KEYS = new Set([
  "chosen_kg_id",
  "chosen_kg_id_review",
  "chosen_kg_id_lipid_hint",
  "lipid_resolution",
  "mapping_status",
  "kg_equivalent_ids",
  "a_chosen_kg_id",
  "b_chosen_kg_id",
  "shared_identifiers",
  "basis",
  "bases",
  "arm",
  "one_to_one",
  "ambiguous",
  "needs_review",
  "name_only",
  "node",
  "clean",
  "multiplicity",
  "broad",
]);

function hashPairUser(pairId: string, userId: string): number {
  const input = `${pairId}::${userId}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  let state = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const j = Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Strip AI metadata and hidden sentinel flags before returning a pair to a reviewer.
 *
 * When `aiVisibility === "blind_ai"` or `"human_first_reveal"` with `!isRevealed`, all
 * model scores, reasoning, resolution layer, resolution certificate, AI hints in
 * `sourceMetadata`, and candidate `score`/`isChosen` fields are stripped server-side.
 * Sentinel identity (`isSentinel`, `sentinelExpected`) is always masked from reviewer wire payloads.
 */
export function stripAiFieldsForClient<T extends Pair>(
  pair: T,
  config: CampaignConfig,
  userId: string,
  isRevealed: boolean,
): T {
  const resolved = resolveCampaignConfig(config);
  const { aiVisibility, randomizeCandidateOrder } = resolved.blinding;
  const hideAi =
    aiVisibility === "blind_ai" || (aiVisibility === "human_first_reveal" && !isRevealed);

  let candidates: CandidateOption[] | null = Array.isArray(pair.candidates)
    ? pair.candidates.map((c) => ({ ...c }))
    : null;

  if (candidates && randomizeCandidateOrder && candidates.length > 1) {
    candidates = deterministicShuffle(candidates, hashPairUser(pair.id, userId));
  }

  if (hideAi && candidates) {
    candidates = candidates.map((c) => ({
      ...c,
      score: null,
      isChosen: false,
    }));
  }

  let sourceMetadata = pair.sourceMetadata;
  if (hideAi && sourceMetadata && typeof sourceMetadata === "object" && !Array.isArray(sourceMetadata)) {
    const filtered: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(sourceMetadata as Record<string, unknown>)) {
      if (!AI_SOURCE_METADATA_KEYS.has(key)) {
        filtered[key] = val;
      }
    }
    sourceMetadata = Object.keys(filtered).length > 0 ? filtered : null;
  }

  return {
    ...pair,
    sourceMetadata,
    candidates,
    isSentinel: false,
    sentinelExpected: null,
    llmConfidence: hideAi ? null : pair.llmConfidence,
    llmModel: hideAi ? null : pair.llmModel,
    llmReasoning: hideAi ? null : pair.llmReasoning,
    resolutionLayer: hideAi ? "unspecified" : pair.resolutionLayer,
    resolutionCertificate: hideAi ? null : pair.resolutionCertificate,
  };
}

export type VoteShapeForCheck = {
  scoreBinary?: string | null;
  scoreNumeric?: number | null;
  scorePartition?: { groups: string[][] } | null;
  scoreExclusion?: { excluded: string[] } | null;
  scoreCandidate?: { selectedId: string | null; disposition: string } | null;
  scoreSssom?: string | null;
  scoreCertificate?: { verdict: string; suggestedId?: string | null } | null;
};

/**
 * Determine whether a submitted vote counts as a rejection under `requireReasonOnReject`.
 */
export function isRejectionVote(
  scoringMode: string,
  vote: VoteShapeForCheck,
  config: CampaignConfig,
): boolean {
  switch (scoringMode) {
    case "binary":
      return vote.scoreBinary === "no_match";
    case "numeric":
      return (
        vote.scoreNumeric != null &&
        config.consensus.numericRejectThreshold != null &&
        vote.scoreNumeric <= config.consensus.numericRejectThreshold
      );
    case "partition":
      return (vote.scorePartition?.groups?.length ?? 0) > 1;
    case "exclusion":
      return (vote.scoreExclusion?.excluded?.length ?? 0) > 0;
    case "candidate_selection": {
      const d = vote.scoreCandidate?.disposition;
      return d === "none_match" || d === "mixture" || d === "unmappable";
    }
    case "sssom_relation":
      return vote.scoreSssom === "no_match";
    case "certificate_review": {
      const v = vote.scoreCertificate?.verdict;
      return v === "wrong_node" || v === "missing_evidence";
    }
    default:
      return false;
  }
}

/**
 * Evaluate whether a vote matches a gold-standard warmup or sentinel expectation.
 */
export function evaluateExpectedVote(
  scoringMode: string,
  vote: VoteShapeForCheck,
  expectedValue: unknown,
  tolerance?: number,
): boolean {
  if (expectedValue === undefined || expectedValue === null) return false;

  switch (scoringMode) {
    case "binary":
      return vote.scoreBinary === expectedValue;
    case "numeric":
      return (
        typeof expectedValue === "number" &&
        typeof vote.scoreNumeric === "number" &&
        Math.abs(vote.scoreNumeric - expectedValue) <= (tolerance ?? 1)
      );
    case "partition": {
      const groups = vote.scorePartition?.groups ?? [];
      if (groups.length === 0) return false;
      if (expectedValue === "coherent" || expectedValue === true || expectedValue === 1) {
        return groups.length === 1;
      }
      if (expectedValue === "over_merge" || expectedValue === false || expectedValue === 2) {
        return groups.length > 1;
      }
      if (Array.isArray(expectedValue)) {
        const normalize = (arr: unknown[]) =>
          arr
            .filter((g): g is string[] => Array.isArray(g))
            .map((g) => [...g].sort().join("|"))
            .sort()
            .join(";");
        return normalize(groups) === normalize(expectedValue);
      }
      return false;
    }
    case "exclusion": {
      const excluded = vote.scoreExclusion?.excluded;
      if (!Array.isArray(excluded)) return false;
      if (expectedValue === "coherent" || expectedValue === true) {
        return excluded.length === 0;
      }
      if (expectedValue === "over_merge" || expectedValue === false) {
        return excluded.length > 0;
      }
      if (Array.isArray(expectedValue)) {
        const a = [...excluded].sort();
        const b = [...expectedValue].map(String).sort();
        return a.length === b.length && a.every((v, idx) => v === b[idx]);
      }
      return false;
    }
    case "candidate_selection": {
      const c = vote.scoreCandidate;
      if (!c) return false;
      if (typeof expectedValue === "string") {
        return c.disposition === "selected"
          ? c.selectedId === expectedValue
          : c.disposition === expectedValue;
      }
      if (typeof expectedValue === "object") {
        const rec = expectedValue as { disposition?: string; selectedId?: string | null };
        if (rec.disposition && c.disposition !== rec.disposition) return false;
        if ("selectedId" in rec && c.selectedId !== rec.selectedId) return false;
        return true;
      }
      return false;
    }
    case "sssom_relation":
      return vote.scoreSssom === expectedValue;
    case "certificate_review": {
      const cert = vote.scoreCertificate;
      if (!cert) return false;
      if (typeof expectedValue === "string") {
        return cert.verdict === expectedValue;
      }
      if (typeof expectedValue === "object") {
        const rec = expectedValue as { verdict?: string; suggestedId?: string | null };
        if (rec.verdict && cert.verdict !== rec.verdict) return false;
        if ("suggestedId" in rec && (cert.suggestedId ?? null) !== rec.suggestedId) return false;
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}
