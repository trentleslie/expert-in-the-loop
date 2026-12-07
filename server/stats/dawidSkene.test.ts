import { describe, expect, it } from "vitest";
import { runDawidSkene, type DawidSkeneObservation } from "./dawidSkene";

describe("runDawidSkene", () => {
  it("converges and identifies an adversarial/noisy reviewer on multi-rater data", () => {
    const obs: DawidSkeneObservation[] = [];
    for (let i = 1; i <= 12; i++) {
      const truth = i <= 6 ? "positive" : "negative";
      const wrong = truth === "positive" ? "negative" : "positive";
      obs.push({ itemId: `item-${i}`, userId: "expert_good_1", category: truth });
      obs.push({ itemId: `item-${i}`, userId: "expert_good_2", category: truth });
      // Third rater flips almost every verdict
      obs.push({
        itemId: `item-${i}`,
        userId: "expert_noisy",
        category: i === 1 ? truth : wrong,
      });
    }

    const summary = runDawidSkene(obs);
    expect(summary.converged).toBe(true);
    expect(summary.iterations).toBeGreaterThan(0);
    expect(summary.itemPosteriors).toHaveLength(12);

    const item1 = summary.itemPosteriors.find((p) => p.itemId === "item-1")!;
    const item9 = summary.itemPosteriors.find((p) => p.itemId === "item-9")!;
    expect(item1.mapCategory).toBe("positive");
    expect(item1.confidence).toBeGreaterThan(0.9);
    expect(item9.mapCategory).toBe("negative");
    expect(item9.confidence).toBeGreaterThan(0.9);

    const good1 = summary.raters.find((r) => r.userId === "expert_good_1")!;
    const noisy = summary.raters.find((r) => r.userId === "expert_noisy")!;
    expect(good1.accuracy!).toBeGreaterThan(0.9);
    expect(noisy.accuracy!).toBeLessThan(0.25);
  });

  it("returns converged=false gracefully when there are fewer than 2 reviewers", () => {
    const summary = runDawidSkene([
      { itemId: "i1", userId: "solo", category: "positive" },
      { itemId: "i2", userId: "solo", category: "negative" },
    ]);
    expect(summary.converged).toBe(false);
    expect(summary.note).toBeTruthy();
    expect(summary.itemPosteriors).toEqual([]);
  });
});
