import type { TransitiveChainFlag } from "@shared/statsTypes";

export type ChainCandidatePair = {
  id: string;
  sourceId: string;
  sourceText: string;
  targetId: string | null;
  targetText: string | null;
  itemShape: string;
  evidenceStatus: string;
  adjudicationStatus?: string | null;
};

function edgeKey(u: string, v: string): string {
  return u < v ? `${u}::${v}` : `${v}::${u}`;
}

/**
 * Detect open triangles (A confirmed B, B confirmed C, while edge A-C is absent or unconfirmed).
 *
 * Considers only non-deprecated pairwise items (`itemShape === "pair"` with non-null `targetId`).
 */
export function detectNonTransitiveChains(
  campaignPairs: readonly ChainCandidatePair[],
): TransitiveChainFlag[] {
  const pairEdges = campaignPairs.filter(
    (p) =>
      p.itemShape === "pair" &&
      p.targetId != null &&
      p.targetId !== "" &&
      p.sourceId !== p.targetId &&
      p.evidenceStatus !== "deprecated" &&
      p.adjudicationStatus !== "deprecated",
  );

  const edgeByKey = new Map<string, ChainCandidatePair>();
  const labelByNode = new Map<string, string>();
  const confirmedNeighbors = new Map<string, Array<{ neighbor: string; pairId: string }>>();

  for (const edge of pairEdges) {
    const a = edge.sourceId;
    const b = edge.targetId!;
    if (!labelByNode.has(a)) labelByNode.set(a, edge.sourceText);
    if (!labelByNode.has(b) && edge.targetText) labelByNode.set(b, edge.targetText);

    const k = edgeKey(a, b);
    const prev = edgeByKey.get(k);
    if (!prev || edge.evidenceStatus === "expert_confirmed") {
      edgeByKey.set(k, edge);
    }

    if (edge.evidenceStatus === "expert_confirmed") {
      const adjA = confirmedNeighbors.get(a) ?? [];
      adjA.push({ neighbor: b, pairId: edge.id });
      confirmedNeighbors.set(a, adjA);

      const adjB = confirmedNeighbors.get(b) ?? [];
      adjB.push({ neighbor: a, pairId: edge.id });
      confirmedNeighbors.set(b, adjB);
    }
  }

  const flags: TransitiveChainFlag[] = [];
  const seenTriples = new Set<string>();

  confirmedNeighbors.forEach((neighbors, b) => {
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = i + 1; j < neighbors.length; j++) {
        const left = neighbors[i];
        const right = neighbors[j];
        if (left.neighbor === right.neighbor) continue;

        const [aEdge, cEdge] =
          left.neighbor < right.neighbor ? [left, right] : [right, left];
        const a = aEdge.neighbor;
        const c = cEdge.neighbor;
        const tripleKey = `${a}::${b}::${c}`;
        if (seenTriples.has(tripleKey)) continue;
        seenTriples.add(tripleKey);

        const direct = edgeByKey.get(edgeKey(a, c));
        if (direct?.evidenceStatus === "expert_confirmed") continue;

        const acStatus: TransitiveChainFlag["edgeACStatus"] = direct
          ? (direct.evidenceStatus as TransitiveChainFlag["edgeACStatus"])
          : "absent";

        flags.push({
          a,
          b,
          c,
          aText: labelByNode.get(a) ?? null,
          bText: labelByNode.get(b) ?? null,
          cText: labelByNode.get(c) ?? null,
          edgeABPairId: aEdge.pairId,
          edgeBCPairId: cEdge.pairId,
          edgeACPairId: direct?.id ?? null,
          edgeACStatus: acStatus,
        });
      }
    }
  });

  return flags.sort((x, y) =>
    `${x.a}:${x.b}:${x.c}`.localeCompare(`${y.a}:${y.b}:${y.c}`),
  );
}
