import { and, eq, sql } from "drizzle-orm";
import { db, isPgliteDb } from "./db";
import { pairs, votes } from "@shared/schema";
import type { CampaignConfig, EvidenceStatus } from "@shared/campaignConfig";
import type { ItemPosterior } from "@shared/statsTypes";

/**
 * Evidence-status computation engine.
 *
 * `computeEvidenceStatus` is a pure function of (campaign config, active votes)
 * used to determine each item's consensus tier cleanly.
 */

/** Minimal vote shape the scorer needs (structurally matches a Vote row). */
export interface VoteForScoring {
  scoreBinary: "match" | "no_match" | "unsure" | null;
  scoreNumeric: number | null;
  // Partition mode: the reviewer's grouping of the pair's members into concepts.
  // Exactly one group => coherent; more than one => an over-merge. null for binary/numeric.
  scorePartition?: { groups: string[][] } | null;
  // Exclusion mode: the member ids the reviewer flagged as NOT belonging.
  // Empty => coherent (one concept); non-empty => an over-merge. null => not graded.
  scoreExclusion?: { excluded: string[] } | null;
  // BioMapper candidate selection, SSSOM/SKOS predicate, and certificate verdicts.
  scoreCandidate?: { selectedId: string | null; disposition: string } | null;
  scoreSssom?: string | null;
  scoreCertificate?: { verdict: string; suggestedId?: string | null } | null;
  isWarmup?: boolean;
}

/**
 * Observability for the total-function safety net. `fallbacks` increments every
 * time computeEvidenceStatus swallows an internal error and returns `in_review`.
 */
export const evidenceStatusMetrics = { fallbacks: 0 };

const SSSOM_POSITIVE_SET = new Set([
  "exactMatch",
  "closeMatch",
  "broadMatch",
  "narrowMatch",
  "relatedMatch",
]);

function applyDawidSkeneStatus(
  config: CampaignConfig,
  posterior: ItemPosterior,
): EvidenceStatus {
  const { confirmPct, rejectPct } = config.consensus;
  const posProb = posterior.posteriors.positive;
  const negProb = posterior.posteriors.negative;
  if (typeof posProb === "number" && typeof negProb === "number") {
    if (posProb * 100 >= confirmPct) return "expert_confirmed";
    if (negProb * 100 >= rejectPct) return "expert_rejected";
    return "disputed";
  }

  // Categorical Dawid-Skene (e.g. candidate_selection / sssom_relation / certificate_review)
  const sorted = Object.entries(posterior.posteriors).sort((a, b) => b[1] - a[1]);
  if (sorted.length > 0) {
    const [topCat, topProb] = sorted[0];
    const isNegative =
      topCat === "no_match" ||
      topCat === "none_match" ||
      topCat === "mixture" ||
      topCat === "unmappable" ||
      topCat === "wrong_node" ||
      topCat === "missing_evidence";
    if (!isNegative && topCat !== "unsure" && topProb * 100 >= confirmPct) {
      return "expert_confirmed";
    }
    if (isNegative && topProb * 100 >= rejectPct) {
      return "expert_rejected";
    }
  }
  return "disputed";
}

/**
 * Compute a pair's evidence status from its active votes and the campaign config.
 *
 * Total (never throws): on any internal error it logs, bumps the fallback metric,
 * and returns the `in_review` sentinel.
 */
export function computeEvidenceStatus(
  config: CampaignConfig,
  rawVotes: VoteForScoring[],
  options: { dawidSkenePosterior?: ItemPosterior | null } = {},
): EvidenceStatus {
  try {
    const activeVotes = rawVotes.filter((v) => !v.isWarmup);
    const total = activeVotes.length;
    if (total === 0) return "unreviewed";

    const minVotes = config.consensus.minVotes ?? 2;
    if (total < minVotes) return "in_review";

    if (
      config.consensus.method === "dawid_skene" &&
      options.dawidSkenePosterior
    ) {
      return applyDawidSkeneStatus(config, options.dawidSkenePosterior);
    }

    if (config.scoring.mode === "binary") {
      // Unsure votes are in the denominator but contribute to neither numerator.
      const matches = activeVotes.filter((v) => v.scoreBinary === "match").length;
      const noMatches = activeVotes.filter((v) => v.scoreBinary === "no_match").length;
      const matchPct = (matches / total) * 100;
      const noMatchPct = (noMatches / total) * 100;
      if (matchPct >= config.consensus.confirmPct) return "expert_confirmed";
      if (noMatchPct >= config.consensus.rejectPct) return "expert_rejected";
      return "disputed";
    }

    if (config.scoring.mode === "partition") {
      const graded = activeVotes.filter((v) => (v.scorePartition?.groups?.length ?? 0) > 0);
      const coherent = graded.filter((v) => v.scorePartition!.groups.length === 1).length;
      const overMerge = graded.filter((v) => v.scorePartition!.groups.length > 1).length;
      const coherentPct = (coherent / total) * 100;
      const overMergePct = (overMerge / total) * 100;
      if (coherentPct >= config.consensus.confirmPct) return "expert_confirmed";
      if (overMergePct >= config.consensus.rejectPct) return "expert_rejected";
      return "disputed";
    }

    if (config.scoring.mode === "exclusion") {
      const graded = activeVotes.filter((v) => v.scoreExclusion != null);
      const coherent = graded.filter((v) => v.scoreExclusion!.excluded.length === 0).length;
      const overMerge = graded.filter((v) => v.scoreExclusion!.excluded.length > 0).length;
      const coherentPct = (coherent / total) * 100;
      const overMergePct = (overMerge / total) * 100;
      if (coherentPct >= config.consensus.confirmPct) return "expert_confirmed";
      if (overMergePct >= config.consensus.rejectPct) return "expert_rejected";
      return "disputed";
    }

    if (config.scoring.mode === "candidate_selection") {
      const choiceCounts = new Map<string, number>();
      for (const v of activeVotes) {
        const cand = v.scoreCandidate;
        if (!cand || cand.disposition === "unsure") continue;
        const key =
          cand.disposition === "selected" && cand.selectedId
            ? `selected:${cand.selectedId}`
            : cand.disposition;
        choiceCounts.set(key, (choiceCounts.get(key) ?? 0) + 1);
      }
      const sorted = Array.from(choiceCounts.entries()).sort((a, b) => b[1] - a[1]);
      if (sorted.length === 0) return "disputed";
      const [topKey, topCount] = sorted[0];
      const topPct = (topCount / total) * 100;
      if (topKey.startsWith("selected:") && topPct >= config.consensus.confirmPct) {
        return "expert_confirmed";
      }
      if (
        (topKey === "none_match" || topKey === "mixture" || topKey === "unmappable") &&
        topPct >= config.consensus.rejectPct
      ) {
        return "expert_rejected";
      }
      return "disputed";
    }

    if (config.scoring.mode === "sssom_relation") {
      const exactOnly = config.scoring.sssom?.exactOnly ?? false;
      const skosCounts = new Map<string, number>();
      let positiveCount = 0;
      let negativeCount = 0;
      for (const v of activeVotes) {
        const s = v.scoreSssom;
        if (!s || s === "unsure") continue;
        if (s === "no_match") {
          negativeCount += 1;
        } else if (SSSOM_POSITIVE_SET.has(s)) {
          positiveCount += 1;
          skosCounts.set(s, (skosCounts.get(s) ?? 0) + 1);
        }
      }
      const posPct = (positiveCount / total) * 100;
      const negPct = (negativeCount / total) * 100;
      if (negPct >= config.consensus.rejectPct) return "expert_rejected";
      if (posPct >= config.consensus.confirmPct) {
        if (!exactOnly) return "expert_confirmed";
        const exactCount = skosCounts.get("exactMatch") ?? 0;
        const highestOther = Array.from(skosCounts.entries())
          .filter(([k]) => k !== "exactMatch")
          .reduce((max, [, c]) => Math.max(max, c), 0);
        if (exactCount > 0 && exactCount > highestOther) {
          return "expert_confirmed";
        }
      }
      return "disputed";
    }

    if (config.scoring.mode === "certificate_review") {
      let positive = 0;
      let negative = 0;
      for (const v of activeVotes) {
        const verdict = v.scoreCertificate?.verdict;
        if (!verdict || verdict === "unsure") continue;
        if (verdict === "confirmed" || verdict === "correct_refusal") positive += 1;
        else if (verdict === "wrong_node" || verdict === "missing_evidence") negative += 1;
      }
      if ((positive / total) * 100 >= config.consensus.confirmPct) {
        return "expert_confirmed";
      }
      if ((negative / total) * 100 >= config.consensus.rejectPct) {
        return "expert_rejected";
      }
      return "disputed";
    }

    // numeric
    const { numericConfirmThreshold, numericRejectThreshold } = config.consensus;
    if (numericConfirmThreshold == null || numericRejectThreshold == null) {
      throw new Error(
        "numeric scoring requires numericConfirmThreshold and numericRejectThreshold",
      );
    }
    const scores = activeVotes
      .map((v) => v.scoreNumeric)
      .filter((n): n is number => n != null && !Number.isNaN(n));
    if (scores.length === 0) {
      throw new Error("numeric scoring computed over zero numeric scores");
    }
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    if (mean >= numericConfirmThreshold) return "expert_confirmed";
    if (mean <= numericRejectThreshold) return "expert_rejected";
    return "disputed";
  } catch (err) {
    evidenceStatusMetrics.fallbacks += 1;
    console.error(
      "[evidenceStatus] compute fallback -> in_review (config/logic error):",
      err,
    );
    return "in_review";
  }
}

/** Drizzle transaction handle type (avoids naming the long generic). */
type Tx = Parameters<Parameters<typeof db["transaction"]>[0]>[0];

/**
 * Recompute + persist a pair's evidence status INSIDE an existing transaction.
 * Preserves warmup/sentinel/adjudicated/deprecated pairs without overwriting their tier.
 */
export async function recomputeEvidenceStatusTx(
  tx: Tx,
  pairId: string,
  config: CampaignConfig,
  options: { dawidSkenePosterior?: ItemPosterior | null } = {},
): Promise<EvidenceStatus> {
  await tx.execute(sql`SELECT 1 FROM ${pairs} WHERE ${pairs.id} = ${pairId} FOR UPDATE`);

  const [pairRow] = await tx
    .select({
      evidenceStatus: pairs.evidenceStatus,
      isWarmup: pairs.isWarmup,
      isSentinel: pairs.isSentinel,
      adjudicationStatus: pairs.adjudicationStatus,
    })
    .from(pairs)
    .where(eq(pairs.id, pairId));

  if (
    pairRow &&
    (pairRow.isWarmup || pairRow.isSentinel || pairRow.adjudicationStatus != null)
  ) {
    return pairRow.evidenceStatus as EvidenceStatus;
  }

  const active = await tx
    .select({
      scoreBinary: votes.scoreBinary,
      scoreNumeric: votes.scoreNumeric,
      scorePartition: votes.scorePartition,
      scoreExclusion: votes.scoreExclusion,
      scoreCandidate: votes.scoreCandidate,
      scoreSssom: votes.scoreSssom,
      scoreCertificate: votes.scoreCertificate,
      isWarmup: votes.isWarmup,
    })
    .from(votes)
    .where(and(eq(votes.pairId, pairId), eq(votes.isActive, true)));

  const status = computeEvidenceStatus(config, active, options);
  await tx.update(pairs).set({ evidenceStatus: status }).where(eq(pairs.id, pairId));
  return status;
}

const SERIALIZATION_FAILURE = "40001";
const DEADLOCK_DETECTED = "40P01";
const LOCK_NOT_AVAILABLE = "55P03";
const RETRYABLE_CODES = new Set([
  SERIALIZATION_FAILURE,
  DEADLOCK_DETECTED,
  LOCK_NOT_AVAILABLE,
]);

/**
 * Run a transactional operation with bounded retry on transient Postgres contention errors.
 */
export async function withTransactionRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code != null && RETRYABLE_CODES.has(code) && attempt < maxRetries) {
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
}

/**
 * Standalone recompute (its own transaction). Used by the bulk recompute path.
 */
export async function recomputeAndPersistEvidenceStatus(
  pairId: string,
  config: CampaignConfig,
  options: { dawidSkenePosterior?: ItemPosterior | null } = {},
): Promise<EvidenceStatus> {
  return withTransactionRetry(() =>
    db.transaction(async (tx) => {
      if (!isPgliteDb) {
        await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
      }
      return recomputeEvidenceStatusTx(tx, pairId, config, options);
    }),
  );
}

/** Active (non-superseded) votes for a pair. */
export async function getActiveVotesForPair(pairId: string) {
  return db
    .select()
    .from(votes)
    .where(and(eq(votes.pairId, pairId), eq(votes.isActive, true)));
}
