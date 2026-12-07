import { describe, expect, it } from "vitest";
import { detectNonTransitiveChains, type ChainCandidatePair } from "./chains";

function edge(
  id: string,
  sourceId: string,
  targetId: string | null,
  evidenceStatus: string,
  overrides: Partial<ChainCandidatePair> = {},
): ChainCandidatePair {
  return {
    id,
    sourceId,
    sourceText: `Entity ${sourceId}`,
    targetId,
    targetText: targetId ? `Entity ${targetId}` : null,
    itemShape: targetId ? "pair" : "unmapped",
    evidenceStatus,
    adjudicationStatus: null,
    ...overrides,
  };
}

describe("detectNonTransitiveChains", () => {
  it("flags open triangles when A-B and B-C are confirmed and A-C is absent or rejected", () => {
    const flags = detectNonTransitiveChains([
      edge("p1", "A", "B", "expert_confirmed"),
      edge("p2", "B", "C", "expert_confirmed"),
      edge("p3", "A", "C", "expert_rejected"),
      edge("p4", "B", "D", "expert_confirmed"), // A-D is absent, C-D is absent
    ]);

    expect(flags).toEqual([
      {
        a: "A",
        b: "B",
        c: "C",
        aText: "Entity A",
        bText: "Entity B",
        cText: "Entity C",
        edgeABPairId: "p1",
        edgeBCPairId: "p2",
        edgeACPairId: "p3",
        edgeACStatus: "expert_rejected",
      },
      {
        a: "A",
        b: "B",
        c: "D",
        aText: "Entity A",
        bText: "Entity B",
        cText: "Entity D",
        edgeABPairId: "p1",
        edgeBCPairId: "p4",
        edgeACPairId: null,
        edgeACStatus: "absent",
      },
      {
        a: "C",
        b: "B",
        c: "D",
        aText: "Entity C",
        bText: "Entity B",
        cText: "Entity D",
        edgeABPairId: "p2",
        edgeBCPairId: "p4",
        edgeACPairId: null,
        edgeACStatus: "absent",
      },
    ]);
  });

  it("ignores closed confirmed triangles, non-pair shapes, and deprecated edges", () => {
    const flags = detectNonTransitiveChains([
      edge("p1", "A", "B", "expert_confirmed"),
      edge("p2", "B", "C", "expert_confirmed"),
      edge("p3", "A", "C", "expert_confirmed"),
      edge("p4", "C", "D", "deprecated"),
      edge("p5", "X", null, "expert_confirmed", { itemShape: "single_entity" }),
    ]);

    expect(flags).toEqual([]);
  });
});
