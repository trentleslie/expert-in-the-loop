import { describe, expect, it } from "vitest";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import {
  computeGwetAC,
  computeScaleAwareAlpha,
  computeSpecificAgreement,
  type ReliabilityVoteRow,
} from "./reliability";

function makeVote(overrides: Partial<ReliabilityVoteRow>): ReliabilityVoteRow {
  return {
    pairId: "p1",
    userId: "u1",
    scoringMode: "binary",
    ...overrides,
  };
}

describe("computeScaleAwareAlpha", () => {
  it("computes ordinal/interval distance for numeric ratings rather than treating 4 vs 5 equal to 1 vs 5", () => {
    const closeDisagree: ReliabilityVoteRow[] = [
      makeVote({ pairId: "p1", userId: "u1", scoringMode: "numeric", scoreNumeric: 5 }),
      makeVote({ pairId: "p1", userId: "u2", scoringMode: "numeric", scoreNumeric: 4 }),
      makeVote({ pairId: "p2", userId: "u1", scoringMode: "numeric", scoreNumeric: 1 }),
      makeVote({ pairId: "p2", userId: "u2", scoringMode: "numeric", scoreNumeric: 2 }),
    ];
    const farDisagree: ReliabilityVoteRow[] = [
      makeVote({ pairId: "p1", userId: "u1", scoringMode: "numeric", scoreNumeric: 5 }),
      makeVote({ pairId: "p1", userId: "u2", scoringMode: "numeric", scoreNumeric: 1 }),
      makeVote({ pairId: "p2", userId: "u1", scoringMode: "numeric", scoreNumeric: 1 }),
      makeVote({ pairId: "p2", userId: "u2", scoringMode: "numeric", scoreNumeric: 5 }),
    ];

    const closeRes = computeScaleAwareAlpha(closeDisagree, "numeric", { bootstrapResamples: 0 });
    const farRes = computeScaleAwareAlpha(farDisagree, "numeric", { bootstrapResamples: 0 });

    expect(closeRes.value).not.toBeNull();
    expect(farRes.value).not.toBeNull();
    expect(closeRes.value!).toBeGreaterThan(farRes.value!);
    expect(closeRes.value!).toBeGreaterThan(0.7);
    expect(farRes.value!).toBeLessThan(0);
  });

  it("uses Jaccard similarity distance for partition and exclusion groupings", () => {
    const partialPartition: ReliabilityVoteRow[] = [
      makeVote({
        pairId: "p1",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b", "c"]] },
      }),
      makeVote({
        pairId: "p1",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["a", "b"], ["c"]] },
      }),
      makeVote({
        pairId: "p2",
        userId: "u1",
        scoringMode: "partition",
        scorePartition: { groups: [["d"], ["e"], ["f"]] },
      }),
      makeVote({
        pairId: "p2",
        userId: "u2",
        scoringMode: "partition",
        scorePartition: { groups: [["d"], ["e"], ["f"]] },
      }),
    ];

    const res = computeScaleAwareAlpha(partialPartition, "partition", { bootstrapResamples: 0 });
    expect(res.value).not.toBeNull();
    expect(res.value!).toBeGreaterThan(0.2);
    expect(res.value!).toBeLessThan(1);
  });

  it("respects includeUnsureInAlpha toggle on unsure binary votes", () => {
    const votes: ReliabilityVoteRow[] = [
      makeVote({ pairId: "p1", userId: "u1", scoreBinary: "match" }),
      makeVote({ pairId: "p1", userId: "u2", scoreBinary: "unsure" }),
      makeVote({ pairId: "p2", userId: "u1", scoreBinary: "no_match" }),
      makeVote({ pairId: "p2", userId: "u2", scoreBinary: "no_match" }),
    ];

    const included = computeScaleAwareAlpha(votes, "binary", {
      includeUnsureInAlpha: true,
      bootstrapResamples: 0,
    });
    const excluded = computeScaleAwareAlpha(votes, "binary", {
      includeUnsureInAlpha: false,
      bootstrapResamples: 0,
    });

    expect(included.value).not.toBeNull();
    // Excluding the single unsure vote leaves only 1 pair with 2 votes, so cannot compute
    expect(excluded.value).toBeNull();
  });

  it("returns null (not 1) when expected disagreement De === 0 and runs deterministic bootstrap CIs", () => {
    const constant: ReliabilityVoteRow[] = [
      makeVote({ pairId: "p1", userId: "u1", scoringMode: "certificate_review", scoreCertificate: { verdict: "confirmed" } }),
      makeVote({ pairId: "p1", userId: "u2", scoringMode: "certificate_review", scoreCertificate: { verdict: "confirmed" } }),
      makeVote({ pairId: "p2", userId: "u1", scoringMode: "certificate_review", scoreCertificate: { verdict: "confirmed" } }),
      makeVote({ pairId: "p2", userId: "u2", scoringMode: "certificate_review", scoreCertificate: { verdict: "confirmed" } }),
    ];
    expect(
      computeScaleAwareAlpha(constant, "certificate_review", { bootstrapResamples: 0 }).value,
    ).toBeNull();

    const mixed: ReliabilityVoteRow[] = [
      makeVote({ pairId: "p1", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "exactMatch" }),
      makeVote({ pairId: "p1", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "exactMatch" }),
      makeVote({ pairId: "p2", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "no_match" }),
      makeVote({ pairId: "p2", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "no_match" }),
      makeVote({ pairId: "p3", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "exactMatch" }),
      makeVote({ pairId: "p3", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "closeMatch" }),
      makeVote({ pairId: "p4", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "exactMatch" }),
      makeVote({ pairId: "p4", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "exactMatch" }),
      makeVote({ pairId: "p5", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "no_match" }),
      makeVote({ pairId: "p5", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "no_match" }),
      // Warmup votes must be ignored completely
      makeVote({ pairId: "w1", userId: "u1", scoringMode: "sssom_relation", scoreSssom: "exactMatch", isWarmup: true }),
      makeVote({ pairId: "w1", userId: "u2", scoringMode: "sssom_relation", scoreSssom: "no_match", isWarmup: true }),
    ];

    const run1 = computeScaleAwareAlpha(mixed, "sssom_relation", {
      bootstrapResamples: 200,
      seed: 123,
    });
    const run2 = computeScaleAwareAlpha(mixed, "sssom_relation", {
      bootstrapResamples: 200,
      seed: 123,
    });
    expect(run1).toEqual(run2);
    expect(run1.value).not.toBeNull();
    expect(run1.ci95).not.toBeNull();
    expect(run1.ci95![0]).toBeLessThanOrEqual(run1.value!);
    expect(run1.ci95![1]).toBeGreaterThanOrEqual(run1.value!);
  });
});

describe("computeGwetAC & computeSpecificAgreement", () => {
  it("keeps Gwet AC1 high under high prevalence (avoiding kappa prevalence paradox) and picks AC2 for numeric", () => {
    const highPrevalence: ReliabilityVoteRow[] = [];
    for (let i = 1; i <= 10; i++) {
      highPrevalence.push(makeVote({ pairId: `p${i}`, userId: "u1", scoreBinary: "match" }));
      highPrevalence.push(
        makeVote({
          pairId: `p${i}`,
          userId: "u2",
          scoreBinary: i === 10 ? "no_match" : "match",
        }),
      );
    }

    const alpha = computeScaleAwareAlpha(highPrevalence, "binary", { bootstrapResamples: 0 });
    const gwet = computeGwetAC(highPrevalence, "binary", { bootstrapResamples: 100 });
    expect(gwet.coefficient).toBe("AC1");
    expect(gwet.value!).toBeGreaterThan(0.8);
    expect(alpha.value!).toBeLessThan(0.1);

    const cfg: CampaignConfig = DEFAULT_CAMPAIGN_CONFIG;
    const spec = computeSpecificAgreement(highPrevalence, cfg);
    expect(spec.positive!).toBeGreaterThan(0.9);
    expect(spec.negative).toBe(0);

    const numVotes: ReliabilityVoteRow[] = [
      makeVote({ pairId: "n1", userId: "u1", scoringMode: "numeric", scoreNumeric: 5 }),
      makeVote({ pairId: "n1", userId: "u2", scoringMode: "numeric", scoreNumeric: 4 }),
      makeVote({ pairId: "n2", userId: "u1", scoringMode: "numeric", scoreNumeric: 1 }),
      makeVote({ pairId: "n2", userId: "u2", scoringMode: "numeric", scoreNumeric: 2 }),
    ];
    const ac2 = computeGwetAC(numVotes, "numeric", {
      bootstrapResamples: 0,
      numericBounds: { min: 1, max: 5 },
    });
    expect(ac2.coefficient).toBe("AC2");
    expect(ac2.value!).toBeGreaterThan(0.75);
  });
});
