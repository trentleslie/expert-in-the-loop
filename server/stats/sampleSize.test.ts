import { describe, expect, it } from "vitest";
import { computeSampleSize } from "./sampleSize";

describe("computeSampleSize", () => {
  it("computes positive requiredItems and totalReviews with monotonic sensitivity", () => {
    const baseline = computeSampleSize({
      targetRaters: 3,
      expectedAgreement: 0.8,
      expectedPrevalence: 0.5,
      desiredCiWidth: 0.2,
    });
    const tighter = computeSampleSize({
      targetRaters: 3,
      expectedAgreement: 0.8,
      expectedPrevalence: 0.5,
      desiredCiWidth: 0.1,
    });
    const moreRaters = computeSampleSize({
      targetRaters: 5,
      expectedAgreement: 0.8,
      expectedPrevalence: 0.5,
      desiredCiWidth: 0.2,
    });
    const skewed = computeSampleSize({
      targetRaters: 3,
      expectedAgreement: 0.8,
      expectedPrevalence: 0.1,
      desiredCiWidth: 0.2,
    });

    expect(baseline.method).toBe("rotondi_donner_ci");
    expect(baseline.totalReviews).toBe(baseline.requiredItems * 3);
    expect(tighter.requiredItems).toBeGreaterThan(baseline.requiredItems);
    expect(moreRaters.requiredItems).toBeLessThanOrEqual(baseline.requiredItems);
    expect(skewed.requiredItems).toBeGreaterThan(baseline.requiredItems);
  });

  it("rejects invalid parameters", () => {
    expect(() =>
      computeSampleSize({
        targetRaters: 1,
        expectedAgreement: 0.8,
        expectedPrevalence: 0.5,
        desiredCiWidth: 0.2,
      }),
    ).toThrow();
    expect(() =>
      computeSampleSize({
        targetRaters: 3,
        expectedAgreement: 1.0,
        expectedPrevalence: 0.5,
        desiredCiWidth: 0.2,
      }),
    ).toThrow();
  });
});
