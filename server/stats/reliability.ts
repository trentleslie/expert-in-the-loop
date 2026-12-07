import type { CampaignConfig } from "@shared/campaignConfig";
import type { GwetACMetric, MetricWithCI, SpecificAgreement } from "@shared/statsTypes";

export type ReliabilityVoteRow = {
  pairId: string;
  userId: string;
  scoringMode: string;
  scoreBinary?: string | null;
  scoreNumeric?: number | null;
  scorePartition?: { groups: string[][] } | null;
  scoreExclusion?: { excluded: string[] } | null;
  scoreCandidate?: { selectedId: string | null; disposition: string } | null;
  scoreSssom?: string | null;
  scoreCertificate?: { verdict: string; suggestedId?: string | null } | null;
  isWarmup?: boolean;
};

type EncodedValue =
  | { kind: "nominal"; key: string }
  | { kind: "interval"; num: number; key: string }
  | { kind: "set"; items: Set<string>; key: string };

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clampAlpha(n: number): number {
  return Math.max(-1, Math.min(1, n));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function encodeVoteValue(
  vote: ReliabilityVoteRow,
  scoringMode: string,
  includeUnsureInAlpha: boolean,
): EncodedValue | null {
  switch (scoringMode) {
    case "binary": {
      const b = vote.scoreBinary;
      if (!b) return null;
      if (b === "unsure" && !includeUnsureInAlpha) return null;
      if (b !== "match" && b !== "no_match" && b !== "unsure") return null;
      return { kind: "nominal", key: b };
    }
    case "numeric": {
      const n = vote.scoreNumeric;
      if (typeof n !== "number" || !Number.isFinite(n)) return null;
      return { kind: "interval", num: n, key: String(n) };
    }
    case "partition": {
      const groups = vote.scorePartition?.groups;
      if (!Array.isArray(groups) || groups.length === 0) return null;
      const items = new Set<string>();
      for (const group of groups) {
        if (!Array.isArray(group) || group.length === 0) continue;
        const sorted = [...group].sort();
        if (sorted.length === 1) {
          items.add(`solo:${sorted[0]}`);
        } else {
          for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) {
              items.add(`${sorted[i]}|${sorted[j]}`);
            }
          }
        }
      }
      if (items.size === 0) return null;
      const key = Array.from(items).sort().join(";");
      return { kind: "set", items, key };
    }
    case "exclusion": {
      const excluded = vote.scoreExclusion?.excluded;
      if (!Array.isArray(excluded)) return null;
      const items = new Set<string>(excluded);
      const key = Array.from(items).sort().join("|");
      return { kind: "set", items, key };
    }
    case "candidate_selection": {
      const c = vote.scoreCandidate;
      if (!c) return null;
      if (c.disposition === "unsure" && !includeUnsureInAlpha) return null;
      const key =
        c.disposition === "selected" && c.selectedId
          ? `selected:${c.selectedId}`
          : c.disposition;
      return { kind: "nominal", key };
    }
    case "sssom_relation": {
      const s = vote.scoreSssom;
      if (!s) return null;
      if (s === "unsure" && !includeUnsureInAlpha) return null;
      return { kind: "nominal", key: s };
    }
    case "certificate_review": {
      const cert = vote.scoreCertificate;
      if (!cert) return null;
      if (cert.verdict === "unsure" && !includeUnsureInAlpha) return null;
      return { kind: "nominal", key: cert.verdict };
    }
    default:
      return null;
  }
}

function encodedDistance(a: EncodedValue, b: EncodedValue): number {
  if (a.key === b.key) return 0;
  if (a.kind === "interval" && b.kind === "interval") {
    const diff = a.num - b.num;
    return diff * diff;
  }
  if (a.kind === "set" && b.kind === "set") {
    if (a.items.size === 0 && b.items.size === 0) return 0;
    let intersection = 0;
    a.items.forEach((item) => {
      if (b.items.has(item)) intersection += 1;
    });
    const union = a.items.size + b.items.size - intersection;
    return union === 0 ? 0 : 1 - intersection / union;
  }
  return 1;
}

function computePointAlpha(units: EncodedValue[][]): number | null {
  const pairable = units.filter((u) => u.length >= 2);
  if (pairable.length === 0) return null;

  let totalN = 0;
  const distinctByKey = new Map<string, { val: EncodedValue; count: number }>();
  for (const scores of pairable) {
    for (const s of scores) {
      totalN += 1;
      const entry = distinctByKey.get(s.key);
      if (entry) {
        entry.count += 1;
      } else {
        distinctByKey.set(s.key, { val: s, count: 1 });
      }
    }
  }

  if (totalN < 3 || distinctByKey.size < 2) return null;

  let observedSum = 0;
  for (const scores of pairable) {
    const m = scores.length;
    let unitSum = 0;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        unitSum += encodedDistance(scores[i], scores[j]);
      }
    }
    observedSum += (2 / (m - 1)) * unitSum;
  }
  const Do = observedSum / totalN;

  const unique = Array.from(distinctByKey.values());
  let expectedSum = 0;
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      expectedSum +=
        unique[i].count *
        unique[j].count *
        encodedDistance(unique[i].val, unique[j].val);
    }
  }
  const totalPairings = (totalN * (totalN - 1)) / 2;
  const De = expectedSum / totalPairings;

  if (De === 0) return null;
  return round3(clampAlpha(1 - Do / De));
}

function bootstrapCI(
  units: EncodedValue[][],
  estimator: (sampled: EncodedValue[][]) => number | null,
  resamples: number,
  seed: number,
): [number, number] | null {
  if (resamples <= 0 || units.length < 2) return null;
  const rng = mulberry32(seed);
  const estimates: number[] = [];

  for (let b = 0; b < resamples; b++) {
    const sample: EncodedValue[][] = new Array(units.length);
    for (let i = 0; i < units.length; i++) {
      const idx = Math.floor(rng() * units.length);
      sample[i] = units[idx];
    }
    const val = estimator(sample);
    if (val !== null && Number.isFinite(val)) {
      estimates.push(val);
    }
  }

  if (estimates.length < 10) return null;
  estimates.sort((a, b) => a - b);
  const loIdx = Math.max(0, Math.floor(0.025 * (estimates.length - 1)));
  const hiIdx = Math.min(
    estimates.length - 1,
    Math.ceil(0.975 * (estimates.length - 1)),
  );
  return [estimates[loIdx], estimates[hiIdx]];
}

function groupVotesByPair(
  votes: readonly ReliabilityVoteRow[],
  scoringMode: string,
  includeUnsureInAlpha: boolean,
): { units: EncodedValue[][]; raterCount: number } {
  const byPair = new Map<string, EncodedValue[]>();
  const gradedRaters = new Set<string>();

  for (const vote of votes) {
    if (vote.isWarmup) continue;
    const encoded = encodeVoteValue(vote, scoringMode, includeUnsureInAlpha);
    if (!encoded) continue;
    gradedRaters.add(vote.userId);
    const list = byPair.get(vote.pairId);
    if (list) list.push(encoded);
    else byPair.set(vote.pairId, [encoded]);
  }

  const units = Array.from(byPair.values()).filter((vals) => vals.length >= 2);
  return { units, raterCount: gradedRaters.size };
}

/**
 * Compute scale-aware Krippendorff's alpha and a 1,000-resample item-cluster bootstrap 95% CI.
 */
export function computeScaleAwareAlpha(
  votes: readonly ReliabilityVoteRow[],
  scoringMode: string,
  options: {
    includeUnsureInAlpha?: boolean;
    bootstrapResamples?: number;
    seed?: number;
  } = {},
): MetricWithCI {
  const includeUnsureInAlpha = options.includeUnsureInAlpha ?? true;
  const resamples = options.bootstrapResamples ?? 1000;
  const seed = options.seed ?? 42;

  const { units, raterCount } = groupVotesByPair(
    votes,
    scoringMode,
    includeUnsureInAlpha,
  );

  if (raterCount < 2 || units.length === 0) {
    return {
      value: null,
      ci95: null,
      note: "Requires at least 2 reviewers grading overlapping items.",
    };
  }

  const value = computePointAlpha(units);
  if (value === null) {
    return {
      value: null,
      ci95: null,
      note: "Undefined because marginal disagreement (De) is zero.",
    };
  }

  const ci95 = bootstrapCI(units, computePointAlpha, resamples, seed);
  return { value, ci95 };
}

function defaultCategoryCount(scoringMode: string, numericSpan?: number): number {
  switch (scoringMode) {
    case "binary":
    case "partition":
    case "exclusion":
    case "candidate_selection":
    case "certificate_review":
      return 2;
    case "sssom_relation":
      return 6;
    case "numeric":
      return numericSpan ?? 5;
    default:
      return 2;
  }
}

function computePointGwet(
  units: EncodedValue[][],
  scoringMode: string,
  numericBounds?: { min: number; max: number },
): number | null {
  const pairable = units.filter((u) => u.length >= 2);
  if (pairable.length === 0) return null;

  const isNumeric = scoringMode === "numeric";
  const categorySet = new Set<string>();
  const numericVals: number[] = [];

  for (const scores of pairable) {
    for (const s of scores) {
      categorySet.add(s.key);
      if (isNumeric && s.kind === "interval") {
        numericVals.push(s.num);
      }
    }
  }

  let rangeMin = numericBounds?.min ?? 1;
  let rangeMax = numericBounds?.max ?? 5;
  if (isNumeric && !numericBounds && numericVals.length > 0) {
    rangeMin = numericVals[0];
    rangeMax = numericVals[0];
    for (let i = 1; i < numericVals.length; i++) {
      if (numericVals[i] < rangeMin) rangeMin = numericVals[i];
      if (numericVals[i] > rangeMax) rangeMax = numericVals[i];
    }
  }
  const span = isNumeric ? Math.max(1, rangeMax - rangeMin) : 1;

  const categories = Array.from(categorySet);
  const q = Math.max(
    categories.length,
    defaultCategoryCount(scoringMode, isNumeric ? Math.round(span) + 1 : undefined),
  );

  let sumPa = 0;
  const piSum = new Map<string, number>();
  for (const scores of pairable) {
    const m = scores.length;
    let agreeSum = 0;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        if (isNumeric && scores[i].kind === "interval" && scores[j].kind === "interval") {
          const d = ((scores[i] as { num: number }).num - (scores[j] as { num: number }).num) / span;
          agreeSum += 1 - d * d;
        } else {
          agreeSum += scores[i].key === scores[j].key ? 1 : 0;
        }
      }
    }
    sumPa += (2 / (m * (m - 1))) * agreeSum;

    for (const s of scores) {
      piSum.set(s.key, (piSum.get(s.key) ?? 0) + 1 / m);
    }
  }

  const U = pairable.length;
  const Pa = sumPa / U;

  let sumPiVar = 0;
  piSum.forEach((totalProp) => {
    const pi = totalProp / U;
    sumPiVar += pi * (1 - pi);
  });

  let twFactor = 1 / (q - 1);
  if (isNumeric) {
    const qNum = Math.max(2, Math.round(span) + 1);
    twFactor = qNum / (qNum - 1) - (qNum * (qNum + 1)) / (6 * (qNum - 1) * (qNum - 1));
  }

  const Pe = twFactor * sumPiVar;
  if (Pe >= 1) return null;
  return round3(clampAlpha((Pa - Pe) / (1 - Pe)));
}

/**
 * Compute Gwet's AC1 (categorical modes) or quadratic-weighted AC2 (numeric mode) with 95% bootstrap CI.
 */
export function computeGwetAC(
  votes: readonly ReliabilityVoteRow[],
  scoringMode: string,
  options: {
    includeUnsureInAlpha?: boolean;
    bootstrapResamples?: number;
    seed?: number;
    numericBounds?: { min: number; max: number };
  } = {},
): GwetACMetric {
  const coefficient = scoringMode === "numeric" ? "AC2" : "AC1";
  const includeUnsureInAlpha = options.includeUnsureInAlpha ?? true;
  const resamples = options.bootstrapResamples ?? 1000;
  const seed = options.seed ?? 42;

  const { units, raterCount } = groupVotesByPair(
    votes,
    scoringMode,
    includeUnsureInAlpha,
  );

  if (raterCount < 2 || units.length === 0) {
    return {
      coefficient,
      value: null,
      ci95: null,
      note: "Requires at least 2 reviewers grading overlapping items.",
    };
  }

  const estimator = (sample: EncodedValue[][]) =>
    computePointGwet(sample, scoringMode, options.numericBounds);
  const value = estimator(units);
  if (value === null) {
    return {
      coefficient,
      value: null,
      ci95: null,
      note: "Insufficient variance for Gwet agreement.",
    };
  }

  const ci95 = bootstrapCI(units, estimator, resamples, seed);
  return { coefficient, value, ci95 };
}

/** Map a vote from any supported scoring mode to positive (true), negative (false), or unknown (null). */
export function voteToPolarity(
  vote: ReliabilityVoteRow,
  config: CampaignConfig,
): boolean | null {
  if (vote.isWarmup) return null;
  switch (config.scoring.mode) {
    case "binary":
      if (vote.scoreBinary === "match") return true;
      if (vote.scoreBinary === "no_match") return false;
      return null;
    case "numeric": {
      if (vote.scoreNumeric == null || Number.isNaN(vote.scoreNumeric)) return null;
      const confirm = config.consensus.numericConfirmThreshold ?? 4;
      const reject = config.consensus.numericRejectThreshold ?? 2;
      if (vote.scoreNumeric >= confirm) return true;
      if (vote.scoreNumeric <= reject) return false;
      return null;
    }
    case "partition": {
      const len = vote.scorePartition?.groups?.length ?? 0;
      if (len === 0) return null;
      return len === 1;
    }
    case "exclusion": {
      if (!vote.scoreExclusion) return null;
      return vote.scoreExclusion.excluded.length === 0;
    }
    case "candidate_selection": {
      const d = vote.scoreCandidate?.disposition;
      if (!d || d === "unsure") return null;
      return d === "selected";
    }
    case "sssom_relation": {
      const s = vote.scoreSssom;
      if (!s || s === "unsure") return null;
      if (s === "no_match") return false;
      if (config.scoring.sssom?.exactOnly) {
        return s === "exactMatch";
      }
      return true;
    }
    case "certificate_review": {
      const v = vote.scoreCertificate?.verdict;
      if (!v || v === "unsure") return null;
      if (v === "confirmed" || v === "correct_refusal") return true;
      if (v === "wrong_node" || v === "missing_evidence") return false;
      return null;
    }
  }
}

/**
 * Compute Cicchetti-Feinstein positive and negative specific agreement across active votes.
 */
export function computeSpecificAgreement(
  votes: readonly ReliabilityVoteRow[],
  config: CampaignConfig,
): SpecificAgreement {
  const byPair = new Map<string, boolean[]>();
  for (const vote of votes) {
    const polarity = voteToPolarity(vote, config);
    if (polarity === null) continue;
    const list = byPair.get(vote.pairId);
    if (list) list.push(polarity);
    else byPair.set(vote.pairId, [polarity]);
  }

  let pp = 0;
  let nn = 0;
  let pn = 0;
  byPair.forEach((vals) => {
    if (vals.length < 2) return;
    for (let i = 0; i < vals.length; i++) {
      for (let j = i + 1; j < vals.length; j++) {
        if (vals[i] && vals[j]) pp += 1;
        else if (!vals[i] && !vals[j]) nn += 1;
        else pn += 1;
      }
    }
  });

  const posDenom = 2 * pp + pn;
  const negDenom = 2 * nn + pn;
  return {
    positive: posDenom > 0 ? round3((2 * pp) / posDenom) : null,
    negative: negDenom > 0 ? round3((2 * nn) / negDenom) : null,
  };
}
