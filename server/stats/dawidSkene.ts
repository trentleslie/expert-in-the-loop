import type { DawidSkeneSummary, ItemPosterior, RaterDiagnostic } from "@shared/statsTypes";

export type DawidSkeneObservation = {
  itemId: string;
  userId: string;
  category: string;
};

export type DawidSkeneUserMeta = {
  email?: string;
  displayName?: string | null;
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Fit a multi-rater Dawid-Skene latent class EM model over nominal item categories.
 *
 * Uses symmetric Laplace smoothing (alpha = 0.5) so rare classes and sparse rater confusion
 * cells remain well-defined without zero-probability collapse.
 */
export function runDawidSkene(
  observations: readonly DawidSkeneObservation[],
  userMeta: ReadonlyMap<string, DawidSkeneUserMeta> = new Map(),
  options: { maxIterations?: number; tolerance?: number; smoothing?: number } = {},
): DawidSkeneSummary {
  const maxIterations = options.maxIterations ?? 50;
  const tolerance = options.tolerance ?? 1e-5;
  const smoothing = options.smoothing ?? 0.5;

  if (observations.length === 0) {
    return {
      converged: false,
      iterations: 0,
      note: "No graded votes available for Dawid-Skene estimation.",
      itemPosteriors: [],
      raters: [],
    };
  }

  const categories = Array.from(new Set(observations.map((o) => o.category))).sort();
  if (categories.length < 2) {
    return {
      converged: false,
      iterations: 0,
      note: "Dawid-Skene requires at least 2 observed response categories.",
      itemPosteriors: [],
      raters: [],
    };
  }

  const byItem = new Map<string, DawidSkeneObservation[]>();
  const ratersSet = new Set<string>();
  for (const obs of observations) {
    ratersSet.add(obs.userId);
    const list = byItem.get(obs.itemId);
    if (list) list.push(obs);
    else byItem.set(obs.itemId, [obs]);
  }

  const multiRatedItems = Array.from(byItem.values()).filter((list) => list.length >= 2);
  if (ratersSet.size < 2 || multiRatedItems.length < 2) {
    return {
      converged: false,
      iterations: 0,
      note: "Requires at least 2 reviewers and 2 multi-rated items for EM convergence.",
      itemPosteriors: [],
      raters: [],
    };
  }

  const items = Array.from(byItem.keys()).sort();
  const raterIds = Array.from(ratersSet).sort();
  const K = categories.length;
  const catIdx = new Map<string, number>(categories.map((c, idx) => [c, idx]));

  // Initialize item posteriors directly from normalized vote counts per item.
  const posteriors = new Map<string, number[]>();
  for (const itemId of items) {
    const counts = new Array<number>(K).fill(0);
    const obsList = byItem.get(itemId)!;
    for (const o of obsList) {
      counts[catIdx.get(o.category)!] += 1;
    }
    const total = obsList.length;
    posteriors.set(
      itemId,
      counts.map((c) => c / total),
    );
  }

  let priors = new Array<number>(K).fill(1 / K);
  const confusion = new Map<string, number[][]>();
  for (const raterId of raterIds) {
    confusion.set(
      raterId,
      Array.from({ length: K }, () => new Array<number>(K).fill(1 / K)),
    );
  }

  let converged = false;
  let iterations = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    iterations = iter;

    // M-step: update class priors and per-rater confusion matrices P(observed = l | true = j).
    const nextPriors = new Array<number>(K).fill(smoothing);
    for (const itemId of items) {
      const p = posteriors.get(itemId)!;
      for (let j = 0; j < K; j++) {
        nextPriors[j] += p[j];
      }
    }
    const priorSum = nextPriors.reduce((a, b) => a + b, 0);
    priors = nextPriors.map((v) => v / priorSum);

    const raterCounts = new Map<string, number[][]>();
    for (const raterId of raterIds) {
      raterCounts.set(
        raterId,
        Array.from({ length: K }, () => new Array<number>(K).fill(smoothing)),
      );
    }

    for (const obs of observations) {
      const p = posteriors.get(obs.itemId)!;
      const mat = raterCounts.get(obs.userId)!;
      const obsIdx = catIdx.get(obs.category)!;
      for (let j = 0; j < K; j++) {
        mat[j][obsIdx] += p[j];
      }
    }

    for (const raterId of raterIds) {
      const countsMat = raterCounts.get(raterId)!;
      const probMat = confusion.get(raterId)!;
      for (let j = 0; j < K; j++) {
        const rowSum = countsMat[j].reduce((a, b) => a + b, 0);
        for (let l = 0; l < K; l++) {
          probMat[j][l] = rowSum > 0 ? countsMat[j][l] / rowSum : 1 / K;
        }
      }
    }

    // E-step: update item posteriors using log-space likelihoods to prevent underflow.
    let maxDelta = 0;
    for (const itemId of items) {
      const prev = posteriors.get(itemId)!;
      const logProbs = priors.map((pi) => Math.log(Math.max(pi, 1e-12)));
      for (const obs of byItem.get(itemId)!) {
        const mat = confusion.get(obs.userId)!;
        const obsIdx = catIdx.get(obs.category)!;
        for (let j = 0; j < K; j++) {
          logProbs[j] += Math.log(Math.max(mat[j][obsIdx], 1e-12));
        }
      }
      const maxLog = Math.max(...logProbs);
      const exps = logProbs.map((lp) => Math.exp(lp - maxLog));
      const sumExp = exps.reduce((a, b) => a + b, 0);
      const next = exps.map((e) => e / sumExp);

      for (let j = 0; j < K; j++) {
        maxDelta = Math.max(maxDelta, Math.abs(next[j] - prev[j]));
      }
      posteriors.set(itemId, next);
    }

    if (maxDelta < tolerance) {
      converged = true;
      break;
    }
  }

  const itemPosteriors: ItemPosterior[] = items.map((itemId) => {
    const vec = posteriors.get(itemId)!;
    const map: Record<string, number> = {};
    let bestCat = categories[0];
    let bestProb = -1;
    for (let j = 0; j < K; j++) {
      const rounded = round4(vec[j]);
      map[categories[j]] = rounded;
      if (vec[j] > bestProb) {
        bestProb = vec[j];
        bestCat = categories[j];
      }
    }
    return {
      itemId,
      posteriors: map,
      mapCategory: bestCat,
      confidence: round4(bestProb),
      voteCount: byItem.get(itemId)!.length,
    };
  });

  const voteCountByRater = new Map<string, number>();
  for (const obs of observations) {
    voteCountByRater.set(obs.userId, (voteCountByRater.get(obs.userId) ?? 0) + 1);
  }

  const positiveCatIndex = categories.indexOf("positive");
  const negativeCatIndex = categories.indexOf("negative");

  const raters: RaterDiagnostic[] = raterIds.map((userId) => {
    const mat = confusion.get(userId)!;
    const confusionObj: Record<string, Record<string, number>> = {};
    let weightedAcc = 0;
    for (let j = 0; j < K; j++) {
      const rowObj: Record<string, number> = {};
      for (let l = 0; l < K; l++) {
        rowObj[categories[l]] = round4(mat[j][l]);
      }
      confusionObj[categories[j]] = rowObj;
      weightedAcc += priors[j] * mat[j][j];
    }

    const meta = userMeta.get(userId);
    return {
      userId,
      email: meta?.email,
      displayName: meta?.displayName,
      accuracy: round4(weightedAcc),
      sensitivity:
        positiveCatIndex >= 0 ? round4(mat[positiveCatIndex][positiveCatIndex]) : null,
      specificity:
        negativeCatIndex >= 0 ? round4(mat[negativeCatIndex][negativeCatIndex]) : null,
      voteCount: voteCountByRater.get(userId) ?? 0,
      confusionMatrix: confusionObj,
    };
  });

  return {
    converged,
    iterations,
    itemPosteriors,
    raters: raters.sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0)),
  };
}
