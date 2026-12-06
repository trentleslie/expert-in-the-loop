import { describe, expect, it } from "vitest";
import {
  computeKrippendorffAlphaFromVotes,
  summarizeVoteDistribution,
  voteToAlphaCategory,
  type AlphaVoteRow,
  type DistributionVoteRow,
} from "./analyticsHelpers";

function makeAlphaVote(overrides: Partial<AlphaVoteRow>): AlphaVoteRow {
  return {
    pairId: "p1",
    userId: "u1",
    scoringMode: "binary",
    scoreBinary: null,
    scoreNumeric: null,
    scorePartition: null,
    scoreExclusion: null,
    ...overrides,
  };
}

function makeDistVote(overrides: Partial<DistributionVoteRow>): DistributionVoteRow {
  return {
    scoringMode: "binary",
    scoreBinary: null,
    scoreNumeric: null,
    scorePartition: null,
    scoreExclusion: null,
    createdAt: "2026-12-01T12:00:00Z",
    ...overrides,
  };
}

describe("voteToAlphaCategory", () => {
  it("maps binary choices to distinct categories and null when missing", () => {
    expect(voteToAlphaCategory(makeAlphaVote({ scoreBinary: "match" }))).toBe(1);
    expect(voteToAlphaCategory(makeAlphaVote({ scoreBinary: "no_match" }))).toBe(0);
    expect(voteToAlphaCategory(makeAlphaVote({ scoreBinary: "unsure" }))).toBe(2);
    expect(voteToAlphaCategory(makeAlphaVote({ scoreBinary: null }))).toBeNull();
  });

  it("maps numeric scores and omits null scores", () => {
    expect(
      voteToAlphaCategory(makeAlphaVote({ scoringMode: "numeric", scoreNumeric: 4 })),
    ).toBe(4);
    expect(
      voteToAlphaCategory(makeAlphaVote({ scoringMode: "numeric", scoreNumeric: 0 })),
    ).toBe(0);
    expect(
      voteToAlphaCategory(makeAlphaVote({ scoringMode: "numeric", scoreNumeric: null })),
    ).toBeNull();
  });

  it("maps partition groupings: 1 group coherent (1), >1 over-merge (0), empty null", () => {
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "partition", scorePartition: { groups: [["a", "b"]] } }),
      ),
    ).toBe(1);
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "partition", scorePartition: { groups: [["a"], ["b"]] } }),
      ),
    ).toBe(0);
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "partition", scorePartition: { groups: [] } }),
      ),
    ).toBeNull();
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "partition", scorePartition: null }),
      ),
    ).toBeNull();
  });

  it("maps exclusion votes: 0 excluded coherent (1), >=1 over-merge (0), null omitted", () => {
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "exclusion", scoreExclusion: { excluded: [] } }),
      ),
    ).toBe(1);
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "exclusion", scoreExclusion: { excluded: ["m1"] } }),
      ),
    ).toBe(0);
    expect(
      voteToAlphaCategory(
        makeAlphaVote({ scoringMode: "exclusion", scoreExclusion: null }),
      ),
    ).toBeNull();
  });
});

describe("computeKrippendorffAlphaFromVotes", () => {
  it("computes disagreement (alpha < 1) for opposing partition votes", () => {
    const votes: AlphaVoteRow[] = [
      makeAlphaVote({
        pairId: "p1",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b"]] },
      }),
      makeAlphaVote({
        pairId: "p1",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["a"], ["b"]] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["c"], ["d"]] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["c", "d"]] },
      }),
    ];

    const res = computeKrippendorffAlphaFromVotes(votes);
    expect(res.alpha).not.toBeNull();
    expect(res.alpha!).toBeLessThan(1);
    expect(res.alpha).toBe(-0.5);
    expect(res.raterCount).toBe(2);
    expect(res.pairCount).toBe(2);
    expect(res.voteCount).toBe(4);
  });

  it("computes disagreement (alpha < 1) for opposing exclusion votes", () => {
    const votes: AlphaVoteRow[] = [
      makeAlphaVote({
        pairId: "p1",
        userId: "u1",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
      }),
      makeAlphaVote({
        pairId: "p1",
        userId: "u2",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: ["a"] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u1",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u2",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
      }),
    ];

    const res = computeKrippendorffAlphaFromVotes(votes);
    expect(res.alpha).toBe(0);
    expect(res.alpha!).toBeLessThan(1);
  });

  it("separates binary unsure from no_match rather than conflating them", () => {
    const votes: AlphaVoteRow[] = [
      makeAlphaVote({ pairId: "p1", userId: "u1", scoreBinary: "no_match" }),
      makeAlphaVote({ pairId: "p1", userId: "u2", scoreBinary: "unsure" }),
      makeAlphaVote({ pairId: "p2", userId: "u1", scoreBinary: "unsure" }),
      makeAlphaVote({ pairId: "p2", userId: "u2", scoreBinary: "no_match" }),
    ];

    const res = computeKrippendorffAlphaFromVotes(votes);
    expect(res.alpha).toBe(-0.5);
  });

  it("returns alpha: null when expected disagreement De === 0 (zero marginal variance)", () => {
    const votes: AlphaVoteRow[] = [
      makeAlphaVote({
        pairId: "p1",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b"]] },
      }),
      makeAlphaVote({
        pairId: "p1",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b"]] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["c", "d"]] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["c", "d"]] },
      }),
    ];

    const res = computeKrippendorffAlphaFromVotes(votes);
    expect(res.alpha).toBeNull();
    expect(res.raterCount).toBe(2);
    expect(res.pairCount).toBe(2);
    expect(res.voteCount).toBe(4);
  });

  it("excludes ungraded null votes from the coincidence matrix", () => {
    const votes: AlphaVoteRow[] = [
      makeAlphaVote({
        pairId: "p1",
        userId: "u1",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
      }),
      makeAlphaVote({
        pairId: "p1",
        userId: "u2",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
      }),
      // Single graded vote plus an ungraded payload on p2 would leave p2 single-rated
      // rather than inventing a 0-category disagreement.
      makeAlphaVote({
        pairId: "p2",
        userId: "u1",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: ["x"] },
      }),
      makeAlphaVote({
        pairId: "p2",
        userId: "u2",
        scoringMode: "exclusion",
        scoreExclusion: null,
      }),
      // Graded agreement on p3 in the negative class keeps De > 0 and alpha = 1
      makeAlphaVote({
        pairId: "p3",
        userId: "u1",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: ["y"] },
      }),
      makeAlphaVote({
        pairId: "p3",
        userId: "u2",
        scoringMode: "exclusion",
        scoreExclusion: { excluded: ["y"] },
      }),
    ];

    const res = computeKrippendorffAlphaFromVotes(votes);
    expect(res.alpha).toBe(1);
  });
});

describe("summarizeVoteDistribution", () => {
  it("tracks all four scoring modes, coherence breakdown, and daily activity separately", () => {
    const votes: DistributionVoteRow[] = [
      makeDistVote({
        scoringMode: "binary",
        scoreBinary: "match",
        createdAt: "2026-12-01T10:00:00Z",
      }),
      makeDistVote({
        scoringMode: "binary",
        scoreBinary: "no_match",
        createdAt: "2026-12-01T11:00:00Z",
      }),
      makeDistVote({
        scoringMode: "binary",
        scoreBinary: "unsure",
        createdAt: "2026-12-01T12:00:00Z",
      }),
      makeDistVote({
        scoringMode: "numeric",
        scoreNumeric: 5,
        createdAt: "2026-12-02T09:00:00Z",
      }),
      makeDistVote({
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b"]] },
        createdAt: "2026-12-02T10:00:00Z",
      }),
      makeDistVote({
        scoringMode: "partition",
        scorePartition: { groups: [["a"], ["b"]] },
        createdAt: "2026-12-02T11:00:00Z",
      }),
      makeDistVote({
        scoringMode: "exclusion",
        scoreExclusion: { excluded: [] },
        createdAt: "2026-12-03T08:00:00Z",
      }),
      makeDistVote({
        scoringMode: "exclusion",
        scoreExclusion: { excluded: ["m1"] },
        createdAt: "2026-12-03T09:00:00Z",
      }),
    ];

    const dist = summarizeVoteDistribution(votes);

    expect(dist.binaryVotes).toBe(3);
    expect(dist.numericVotes).toBe(1);
    expect(dist.partitionVotes).toBe(2);
    expect(dist.exclusionVotes).toBe(2);
    expect(dist.matchVotes).toBe(1);
    expect(dist.noMatchVotes).toBe(1);
    expect(dist.unsureVotes).toBe(1);
    expect(dist.coherentVotes).toBe(2);
    expect(dist.overMergeVotes).toBe(2);
    expect(dist.numericStats).toEqual({ mean: 5, median: 5, stdDev: 0 });
    expect(dist.votesByDay).toEqual([
      { date: "2026-12-01", binary: 3, numeric: 0, partition: 0, exclusion: 0 },
      { date: "2026-12-02", binary: 0, numeric: 1, partition: 2, exclusion: 0 },
      { date: "2026-12-03", binary: 0, numeric: 0, partition: 0, exclusion: 2 },
    ]);
  });

  it("handles extreme integer numeric scores directly without range-loop amplification", () => {
    const votes: DistributionVoteRow[] = [
      makeDistVote({ scoringMode: "numeric", scoreNumeric: 2147483647 }),
      makeDistVote({ scoringMode: "numeric", scoreNumeric: -2147483648 }),
      makeDistVote({ scoringMode: "numeric", scoreNumeric: 3 }),
      makeDistVote({ scoringMode: "numeric", scoreNumeric: 2147483647 }),
    ];

    const dist = summarizeVoteDistribution(votes);

    expect(dist.numericScoreDistribution).toEqual([
      { score: -2147483648, count: 1 },
      { score: 1, count: 0 },
      { score: 2, count: 0 },
      { score: 3, count: 1 },
      { score: 4, count: 0 },
      { score: 5, count: 0 },
      { score: 2147483647, count: 2 },
    ]);
  });
});
