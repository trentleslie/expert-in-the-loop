/**
 * Pure aggregation helpers for campaign inter-rater reliability (Krippendorff's alpha)
 * and vote distribution analytics across all four scoring modes.
 */

export type AlphaVoteRow = {
  pairId: string;
  userId: string;
  scoringMode: string;
  scoreBinary: string | null;
  scoreNumeric: number | null;
  scorePartition: { groups: string[][] } | null;
  scoreExclusion: { excluded: string[] } | null;
};

export type DistributionVoteRow = {
  scoringMode: string;
  scoreBinary: string | null;
  scoreNumeric: number | null;
  scorePartition: { groups: string[][] } | null;
  scoreExclusion: { excluded: string[] } | null;
  scoreCandidate?: { selectedId: string | null; disposition: string } | null;
  scoreSssom?: string | null;
  scoreCertificate?: { verdict: string; suggestedId?: string | null } | null;
  isWarmup?: boolean;
  createdAt: Date | string;
};

export type KrippendorffAlphaResult = {
  alpha: number | null;
  raterCount: number;
  pairCount: number;
  voteCount: number;
};

export type VoteDistributionResult = {
  binaryVotes: number;
  numericVotes: number;
  partitionVotes: number;
  exclusionVotes: number;
  matchVotes: number;
  noMatchVotes: number;
  unsureVotes: number;
  coherentVotes: number;
  overMergeVotes: number;
  numericScoreDistribution: { score: number; count: number }[];
  numericStats: { mean: number; median: number; stdDev: number } | null;
  votesByDay: {
    date: string;
    binary: number;
    numeric: number;
    partition: number;
    exclusion: number;
  }[];
};

/**
 * Map an active vote from any scoring mode into its reliability category value.
 *
 * Returns `null` for ungraded or malformed payloads so callers can omit them from
 * the reliability matrix rather than fabricating synthetic scores.
 */
export function voteToAlphaCategory(vote: AlphaVoteRow): number | null {
  switch (vote.scoringMode) {
    case "numeric":
      return typeof vote.scoreNumeric === "number" && Number.isFinite(vote.scoreNumeric)
        ? vote.scoreNumeric
        : null;
    case "binary":
      if (vote.scoreBinary === "match") return 1;
      if (vote.scoreBinary === "no_match") return 0;
      if (vote.scoreBinary === "unsure") return 2;
      return null;
    case "partition": {
      const groups = vote.scorePartition?.groups;
      if (!Array.isArray(groups) || groups.length === 0) return null;
      return groups.length === 1 ? 1 : 0;
    }
    case "exclusion": {
      const excluded = vote.scoreExclusion?.excluded;
      if (!Array.isArray(excluded)) return null;
      return excluded.length === 0 ? 1 : 0;
    }
    default:
      return null;
  }
}

/**
 * Compute nominal Krippendorff's alpha from active campaign votes.
 *
 * Ungraded votes (`voteToAlphaCategory(v) === null`) are omitted from the coincidence
 * matrix. When marginal variance is zero (`De === 0`), returns `alpha: null` because
 * agreement beyond chance is mathematically undefined.
 */
export function computeKrippendorffAlphaFromVotes(
  campaignVotes: readonly AlphaVoteRow[],
): KrippendorffAlphaResult {
  if (campaignVotes.length === 0) {
    return { alpha: null, raterCount: 0, pairCount: 0, voteCount: 0 };
  }

  const raters = new Set<string>();
  const pairIds = new Set<string>();
  const gradedRaters = new Set<string>();
  const dataMatrix = new Map<string, number[]>();

  for (const vote of campaignVotes) {
    raters.add(vote.userId);
    pairIds.add(vote.pairId);
    const category = voteToAlphaCategory(vote);
    if (category === null) continue;

    gradedRaters.add(vote.userId);
    const existing = dataMatrix.get(vote.pairId);
    if (existing) {
      existing.push(category);
    } else {
      dataMatrix.set(vote.pairId, [category]);
    }
  }

  const baseCounts = {
    raterCount: raters.size,
    pairCount: pairIds.size,
    voteCount: campaignVotes.length,
  };

  if (gradedRaters.size < 2) {
    return { alpha: null, ...baseCounts };
  }

  const unitsWithRatings = Array.from(dataMatrix.values()).filter(
    (scores) => scores.length >= 2,
  );
  if (unitsWithRatings.length < 1) {
    return { alpha: null, ...baseCounts };
  }

  let totalN = 0;
  const valueCounts = new Map<number, number>();
  for (const scores of unitsWithRatings) {
    for (const score of scores) {
      totalN++;
      valueCounts.set(score, (valueCounts.get(score) || 0) + 1);
    }
  }

  if (totalN < 3) {
    return { alpha: null, ...baseCounts };
  }

  let observedDisagreement = 0;
  let totalPairingsWithinUnits = 0;
  for (const scores of unitsWithRatings) {
    const m = scores.length;
    if (m < 2) continue;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        if (scores[i] !== scores[j]) {
          observedDisagreement += 1;
        }
        totalPairingsWithinUnits += 1;
      }
    }
  }

  if (totalPairingsWithinUnits === 0) {
    return { alpha: null, ...baseCounts };
  }

  const Do = observedDisagreement / totalPairingsWithinUnits;

  let expectedDisagreement = 0;
  const counts = Array.from(valueCounts.values());
  for (let i = 0; i < counts.length; i++) {
    for (let j = i + 1; j < counts.length; j++) {
      expectedDisagreement += counts[i] * counts[j];
    }
  }

  const totalPairings = (totalN * (totalN - 1)) / 2;
  const De = expectedDisagreement / totalPairings;

  if (De === 0) {
    return { alpha: null, ...baseCounts };
  }

  const alpha = 1 - Do / De;
  return {
    alpha: Math.max(-1, Math.min(1, Math.round(alpha * 1000) / 1000)),
    ...baseCounts,
  };
}

/**
 * Summarize active votes by scoring mode, category outcome, numeric stats, and day.
 */
export function summarizeVoteDistribution(
  campaignVotes: readonly DistributionVoteRow[],
): VoteDistributionResult {
  let binaryVotes = 0;
  let numericVotes = 0;
  let partitionVotes = 0;
  let exclusionVotes = 0;
  let matchVotes = 0;
  let noMatchVotes = 0;
  let unsureVotes = 0;
  let coherentVotes = 0;
  let overMergeVotes = 0;

  const numericScores: number[] = [];
  const dayMap = new Map<
    string,
    { binary: number; numeric: number; partition: number; exclusion: number }
  >();

  for (const v of campaignVotes) {
    if (v.isWarmup) continue;
    const created = new Date(v.createdAt);
    const dateStr = Number.isNaN(created.getTime())
      ? "unknown"
      : created.toISOString().split("T")[0];
    let day = dayMap.get(dateStr);
    if (!day) {
      day = { binary: 0, numeric: 0, partition: 0, exclusion: 0 };
      dayMap.set(dateStr, day);
    }

    if (v.scoringMode === "numeric") {
      numericVotes++;
      day.numeric++;
      if (v.scoreNumeric != null && Number.isFinite(v.scoreNumeric)) {
        numericScores.push(v.scoreNumeric);
      }
    } else if (v.scoringMode === "partition") {
      partitionVotes++;
      day.partition++;
      const groups = v.scorePartition?.groups;
      if (Array.isArray(groups) && groups.length > 0) {
        if (groups.length === 1) coherentVotes++;
        else overMergeVotes++;
      }
    } else if (v.scoringMode === "exclusion") {
      exclusionVotes++;
      day.exclusion++;
      const excluded = v.scoreExclusion?.excluded;
      if (Array.isArray(excluded)) {
        if (excluded.length === 0) coherentVotes++;
        else overMergeVotes++;
      }
    } else if (v.scoringMode === "candidate_selection") {
      const disp = v.scoreCandidate?.disposition;
      if (disp === "selected") coherentVotes++;
      else if (disp === "none_match" || disp === "mixture" || disp === "unmappable") overMergeVotes++;
      else if (disp === "unsure") unsureVotes++;
    } else if (v.scoringMode === "sssom_relation") {
      const s = v.scoreSssom;
      if (s === "no_match") overMergeVotes++;
      else if (s === "unsure") unsureVotes++;
      else if (s) coherentVotes++;
    } else if (v.scoringMode === "certificate_review") {
      const verdict = v.scoreCertificate?.verdict;
      if (verdict === "confirmed" || verdict === "correct_refusal") coherentVotes++;
      else if (verdict === "wrong_node" || verdict === "missing_evidence") overMergeVotes++;
      else if (verdict === "unsure") unsureVotes++;
    } else {
      binaryVotes++;
      day.binary++;
      if (v.scoreBinary === "match") matchVotes++;
      else if (v.scoreBinary === "no_match") noMatchVotes++;
      else if (v.scoreBinary === "unsure") unsureVotes++;
    }
  }

  const scoreCounts = new Map<number, number>([
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
  ]);
  for (const score of numericScores) {
    scoreCounts.set(score, (scoreCounts.get(score) ?? 0) + 1);
  }
  const numericScoreDistribution = Array.from(scoreCounts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([score, count]) => ({ score, count }));

  let numericStats: { mean: number; median: number; stdDev: number } | null = null;
  if (numericScores.length > 0) {
    const mean = numericScores.reduce((a, b) => a + b, 0) / numericScores.length;
    const sorted = [...numericScores].sort((a, b) => a - b);
    const median =
      sorted.length % 2 === 0
        ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
        : sorted[Math.floor(sorted.length / 2)];
    const variance =
      numericScores.reduce((sum, s) => sum + Math.pow(s - mean, 2), 0) / numericScores.length;
    const stdDev = Math.sqrt(variance);
    numericStats = {
      mean: Math.round(mean * 100) / 100,
      median: Math.round(median * 100) / 100,
      stdDev: Math.round(stdDev * 100) / 100,
    };
  }

  const votesByDay = Array.from(dayMap.entries())
    .map(([date, counts]) => ({ date, ...counts }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    binaryVotes,
    numericVotes,
    partitionVotes,
    exclusionVotes,
    matchVotes,
    noMatchVotes,
    unsureVotes,
    coherentVotes,
    overMergeVotes,
    numericScoreDistribution,
    numericStats,
    votesByDay,
  };
}
