import { stringify } from "csv-stringify/sync";
import {
  EVIDENCE_STATUS_VALUES,
  resolveCampaignConfig,
  type CampaignConfig,
  type EvidenceStatus,
} from "@shared/campaignConfig";
import { parseMembers } from "@shared/members";
import type { Campaign, Pair, Vote } from "@shared/schema";
import type {
  AiVsExpertBucket,
  AnchoringSummary,
  CampaignStatsBundle,
  GrrasChecklistEntry,
  ReasonCount,
  SentinelRaterSummary,
  VerificationReportBundle,
} from "@shared/statsTypes";
import { evaluateExpectedVote } from "../blinding";
import { runDawidSkene, type DawidSkeneObservation, type DawidSkeneUserMeta } from "./dawidSkene";
import { computeGwetAC, computeScaleAwareAlpha, computeSpecificAgreement, voteToPolarity } from "./reliability";
import { computeSampleSize } from "./sampleSize";

export type RevealRecord = {
  pairId: string;
  userId: string;
  initialVote: Record<string, unknown>;
};

export type UserSummary = {
  id: string;
  email: string;
  displayName: string | null;
};

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function escapeHtml(raw: string | null | undefined): string {
  const s = String(raw ?? "");
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dawidSkeneCategoryForVote(
  vote: Vote,
  config: CampaignConfig,
): string | null {
  if (config.scoring.mode === "candidate_selection" && vote.scoreCandidate) {
    const c = vote.scoreCandidate;
    if (c.disposition === "unsure") return null;
    return c.disposition === "selected" && c.selectedId
      ? `selected:${c.selectedId}`
      : c.disposition;
  }
  const polarity = voteToPolarity(vote, config);
  if (polarity === true) return "positive";
  if (polarity === false) return "negative";
  return null;
}

function normalizeVerdictForShift(
  votePayload: Record<string, unknown> | Vote,
  config: CampaignConfig,
): string | null {
  const v = votePayload as Partial<Vote>;
  switch (config.scoring.mode) {
    case "binary":
      return v.scoreBinary ?? null;
    case "numeric":
      return v.scoreNumeric != null ? String(v.scoreNumeric) : null;
    case "partition":
      return v.scorePartition?.groups
        ? v.scorePartition.groups.map((g) => [...g].sort().join("|")).sort().join(";")
        : null;
    case "exclusion":
      return v.scoreExclusion?.excluded
        ? [...v.scoreExclusion.excluded].sort().join(",")
        : null;
    case "candidate_selection":
      return v.scoreCandidate
        ? `${v.scoreCandidate.disposition}:${v.scoreCandidate.selectedId ?? ""}`
        : null;
    case "sssom_relation":
      return v.scoreSssom ?? null;
    case "certificate_review":
      return v.scoreCertificate
        ? `${v.scoreCertificate.verdict}:${v.scoreCertificate.suggestedId ?? ""}`
        : null;
  }
}

function matchesAiRecommendation(
  votePayload: Record<string, unknown> | Vote,
  pair: Pair,
  config: CampaignConfig,
): boolean | null {
  const v = votePayload as Partial<Vote>;
  const hasAiTarget = pair.targetId != null && pair.targetId !== "";
  switch (config.scoring.mode) {
    case "binary":
      if (pair.llmConfidence == null) return null;
      return pair.llmConfidence >= 0.5
        ? v.scoreBinary === "match"
        : v.scoreBinary === "no_match";
    case "candidate_selection": {
      const chosen = pair.candidates?.find((c) => c.isChosen)?.id ?? pair.targetId;
      if (!chosen) return null;
      return v.scoreCandidate?.disposition === "selected" && v.scoreCandidate?.selectedId === chosen;
    }
    case "certificate_review": {
      const certState = (pair.resolutionCertificate as { state?: string } | null)?.state;
      if (!certState) return null;
      if (certState === "resolved") return v.scoreCertificate?.verdict === "confirmed";
      if (certState === "refused") return v.scoreCertificate?.verdict === "correct_refusal";
      return null;
    }
    case "sssom_relation":
      if (!hasAiTarget) return v.scoreSssom === "no_match";
      return v.scoreSssom != null && v.scoreSssom !== "no_match" && v.scoreSssom !== "unsure";
    case "partition":
      return (v.scorePartition?.groups?.length ?? 0) === 1;
    case "exclusion":
      return (v.scoreExclusion?.excluded?.length ?? 0) === 0;
    default:
      return null;
  }
}

function computeAnchoringSummary(
  reveals: readonly RevealRecord[],
  activeVotes: readonly Vote[],
  pairMap: ReadonlyMap<string, Pair>,
  config: CampaignConfig,
): AnchoringSummary {
  const voteByPairUser = new Map<string, Vote>();
  for (const v of activeVotes) {
    if (!v.isWarmup) {
      voteByPairUser.set(`${v.pairId}::${v.userId}`, v);
    }
  }

  let revealCount = 0;
  let changedCount = 0;
  let measurableTowardAi = 0;
  let towardAiCount = 0;

  for (const rev of reveals) {
    const finalVote = voteByPairUser.get(`${rev.pairId}::${rev.userId}`);
    const pair = pairMap.get(rev.pairId);
    if (!finalVote || !pair || pair.isWarmup || pair.isSentinel) continue;

    revealCount += 1;
    const initKey = normalizeVerdictForShift(rev.initialVote, config);
    const finalKey = normalizeVerdictForShift(finalVote, config);
    if (initKey !== null && finalKey !== null && initKey !== finalKey) {
      changedCount += 1;
      const initMatchAi = matchesAiRecommendation(rev.initialVote, pair, config);
      const finalMatchAi = matchesAiRecommendation(finalVote, pair, config);
      if (initMatchAi !== null && finalMatchAi !== null) {
        measurableTowardAi += 1;
        if (!initMatchAi && finalMatchAi) {
          towardAiCount += 1;
        }
      }
    }
  }

  return {
    revealCount,
    changedCount,
    shiftRate: revealCount > 0 ? round3(changedCount / revealCount) : null,
    towardAiRate: measurableTowardAi > 0 ? round3(towardAiCount / measurableTowardAi) : null,
  };
}

function computeSentinelSummary(
  sentinelPairs: readonly Pair[],
  activeVotes: readonly Vote[],
  config: CampaignConfig,
  usersById: ReadonlyMap<string, UserSummary>,
): SentinelRaterSummary[] {
  const sentinelById = new Map(sentinelPairs.map((p) => [p.id, p]));
  const stats = new Map<string, { total: number; correct: number }>();

  for (const v of activeVotes) {
    if (v.isWarmup) continue;
    const sentinel = sentinelById.get(v.pairId);
    if (!sentinel?.sentinelExpected) continue;
    const rec = stats.get(v.userId) ?? { total: 0, correct: 0 };
    rec.total += 1;
    if (
      evaluateExpectedVote(
        config.scoring.mode,
        v,
        sentinel.sentinelExpected.expectedValue,
        sentinel.sentinelExpected.tolerance,
      )
    ) {
      rec.correct += 1;
    }
    stats.set(v.userId, rec);
  }

  return Array.from(stats.entries())
    .map(([userId, rec]) => {
      const user = usersById.get(userId);
      return {
        userId,
        email: user?.email,
        displayName: user?.displayName ?? null,
        totalSentinels: rec.total,
        correctSentinels: rec.correct,
        accuracy: rec.total > 0 ? round3(rec.correct / rec.total) : null,
      };
    })
    .sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0));
}

function computeAiVsExpert(pairs: readonly Pair[]): AiVsExpertBucket[] {
  const buckets = [
    { bucket: "0.9-1.0", min: 0.9, max: 1.01 },
    { bucket: "0.8-0.9", min: 0.8, max: 0.9 },
    { bucket: "0.7-0.8", min: 0.7, max: 0.8 },
    { bucket: "0.6-0.7", min: 0.6, max: 0.7 },
    { bucket: "<0.6", min: 0, max: 0.6 },
  ];

  return buckets.map((b) => {
    const matching = pairs.filter(
      (p) =>
        p.llmConfidence != null &&
        p.llmConfidence >= b.min &&
        p.llmConfidence < b.max &&
        (p.evidenceStatus === "expert_confirmed" || p.evidenceStatus === "expert_rejected"),
    );
    const agreedCount = matching.filter((p) => p.evidenceStatus === "expert_confirmed").length;
    return {
      bucket: b.bucket,
      totalItems: matching.length,
      agreedCount,
      agreementRate: matching.length > 0 ? round3(agreedCount / matching.length) : null,
    };
  });
}

function computeReasonBreakdown(
  votes: readonly Vote[],
  config: CampaignConfig,
): ReasonCount[] {
  const resolved = resolveCampaignConfig(config);
  const metaByCode = new Map(resolved.reasonTaxonomy.codes.map((c) => [c.code, c]));
  const counts = new Map<string, number>();
  let totalTags = 0;

  for (const v of votes) {
    if (!Array.isArray(v.reasonCodes)) continue;
    for (const code of v.reasonCodes) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
      totalTags += 1;
    }
  }

  return Array.from(counts.entries())
    .map(([code, count]) => {
      const meta = metaByCode.get(code);
      return {
        code,
        label: meta?.label ?? code,
        semapv: meta?.semapv,
        count,
        pct: totalTags > 0 ? Math.round((count / totalTags) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/**
 * Assemble the complete statistical verification payload for GET /api/campaigns/:id/stats.
 */
export function buildCampaignStatsBundle(params: {
  campaign: Campaign;
  config: CampaignConfig;
  pairs: readonly Pair[];
  activeVotes: readonly Vote[];
  reveals: readonly RevealRecord[];
  usersById: ReadonlyMap<string, UserSummary>;
}): CampaignStatsBundle {
  const resolved = resolveCampaignConfig(params.config);
  const pairMap = new Map(params.pairs.map((p) => [p.id, p]));

  const stakeholderPairs = params.pairs.filter(
    (p) => !p.isWarmup && !p.isSentinel && p.evidenceStatus !== "deprecated",
  );
  const stakeholderPairIds = new Set(stakeholderPairs.map((p) => p.id));
  const sentinelPairs = params.pairs.filter((p) => p.isSentinel && !p.isWarmup);

  const stakeholderVotes = params.activeVotes.filter(
    (v) => !v.isWarmup && stakeholderPairIds.has(v.pairId),
  );

  const numericBounds =
    resolved.scoring.mode === "numeric"
      ? { min: resolved.scoring.numeric.min, max: resolved.scoring.numeric.max }
      : undefined;

  const krippendorffAlpha = computeScaleAwareAlpha(
    stakeholderVotes,
    resolved.scoring.mode,
    { includeUnsureInAlpha: resolved.consensus.includeUnsureInAlpha },
  );

  const gwetAC = computeGwetAC(stakeholderVotes, resolved.scoring.mode, {
    includeUnsureInAlpha: resolved.consensus.includeUnsureInAlpha,
    numericBounds,
  });

  const specificAgreement = computeSpecificAgreement(stakeholderVotes, resolved);

  const dsObs: DawidSkeneObservation[] = [];
  for (const v of stakeholderVotes) {
    const category = dawidSkeneCategoryForVote(v, resolved);
    if (category !== null) {
      dsObs.push({ itemId: v.pairId, userId: v.userId, category });
    }
  }
  const userMetaMap = new Map<string, DawidSkeneUserMeta>();
  params.usersById.forEach((u, id) => {
    userMetaMap.set(id, { email: u.email, displayName: u.displayName });
  });
  const dawidSkene = runDawidSkene(dsObs, userMetaMap);

  const anchoring = computeAnchoringSummary(
    params.reveals,
    params.activeVotes,
    pairMap,
    resolved,
  );
  const sentinelSummary = computeSentinelSummary(
    sentinelPairs,
    params.activeVotes,
    resolved,
    params.usersById,
  );
  const aiVsExpert = computeAiVsExpert(stakeholderPairs);
  const reasonBreakdown = computeReasonBreakdown(stakeholderVotes, resolved);

  const raters = new Set(stakeholderVotes.map((v) => v.userId));
  const reviewedItemIds = new Set(stakeholderVotes.map((v) => v.pairId));

  return {
    campaignId: params.campaign.id,
    campaignName: params.campaign.name,
    scoringMode: resolved.scoring.mode,
    raterCount: raters.size,
    itemCount: stakeholderPairs.length > 0 ? stakeholderPairs.length : reviewedItemIds.size,
    voteCount: stakeholderVotes.length,
    krippendorffAlpha,
    gwetAC,
    specificAgreement,
    dawidSkene,
    anchoring,
    sentinelSummary,
    aiVsExpert,
    reasonBreakdown,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Build the GRRAS / DECIDE-AI verification report bundle for GET /api/campaigns/:id/report.
 */
export function buildVerificationReportBundle(params: {
  campaign: Campaign;
  config: CampaignConfig;
  pairs: readonly Pair[];
  activeVotes: readonly Vote[];
  reveals: readonly RevealRecord[];
  usersById: ReadonlyMap<string, UserSummary>;
}): VerificationReportBundle {
  const resolved = resolveCampaignConfig(params.config);
  const stats = buildCampaignStatsBundle(params);

  const nonWarmupNonSentinel = params.pairs.filter((p) => !p.isWarmup && !p.isSentinel);
  const evidenceTiers: Record<EvidenceStatus, number> = {
    unreviewed: 0,
    in_review: 0,
    expert_confirmed: 0,
    expert_rejected: 0,
    disputed: 0,
    deprecated: 0,
  };
  for (const p of nonWarmupNonSentinel) {
    if ((EVIDENCE_STATUS_VALUES as readonly string[]).includes(p.evidenceStatus)) {
      evidenceTiers[p.evidenceStatus as EvidenceStatus] += 1;
    }
  }

  const reviewedItems = nonWarmupNonSentinel.filter(
    (p) => p.evidenceStatus !== "unreviewed" && p.evidenceStatus !== "deprecated",
  ).length;
  const deprecatedItems = evidenceTiers.deprecated;
  const disputedItems = evidenceTiers.disputed;
  const adjudicatedCount = nonWarmupNonSentinel.filter(
    (p) => p.adjudicationStatus != null && p.adjudicationStatus !== "deprecated",
  ).length;

  let studyPlanCheck: VerificationReportBundle["studyPlanCheck"] = undefined;
  const sp = resolved.studyPlan;
  if (sp) {
    let targetItems: number | undefined;
    if (
      sp.targetRaters != null &&
      sp.expectedAgreement != null &&
      sp.expectedPrevalence != null &&
      sp.desiredCiWidth != null
    ) {
      targetItems = computeSampleSize({
        targetRaters: sp.targetRaters,
        expectedAgreement: sp.expectedAgreement,
        expectedPrevalence: sp.expectedPrevalence,
        desiredCiWidth: sp.desiredCiWidth,
      }).requiredItems;
    }
    const activeLivePairs = nonWarmupNonSentinel.filter(
      (p) => p.evidenceStatus !== "deprecated",
    );
    const liveIds = new Set(activeLivePairs.map((p) => p.id));
    const ratersByPair = new Map<string, Set<string>>();
    for (const v of params.activeVotes) {
      if (v.isWarmup || !liveIds.has(v.pairId)) continue;
      let raters = ratersByPair.get(v.pairId);
      if (!raters) {
        raters = new Set<string>();
        ratersByPair.set(v.pairId, raters);
      }
      raters.add(v.userId);
    }
    const minRatersPerItem = sp.targetRaters ?? resolved.consensus.minVotes;
    const sufficientlyReviewed = activeLivePairs.filter(
      (p) => (ratersByPair.get(p.id)?.size ?? 0) >= minRatersPerItem,
    ).length;

    const raterOk = sp.targetRaters == null || stats.raterCount >= sp.targetRaters;
    const itemOk = targetItems == null || sufficientlyReviewed >= targetItems;
    studyPlanCheck = {
      targetRaters: sp.targetRaters,
      observedRaters: stats.raterCount,
      targetItems,
      observedItems: sufficientlyReviewed,
      targetMet: raterOk && itemOk,
    };
  }

  const checklist: GrrasChecklistEntry[] = [
    {
      section: "GRRAS",
      item: "Multiple independent expert raters",
      status: stats.raterCount >= 2 ? "met" : stats.raterCount === 1 ? "partial" : "missing",
      detail: `${stats.raterCount} active reviewer(s) across ${stats.voteCount} non-warmup votes.`,
    },
    {
      section: "GRRAS",
      item: "Scale-appropriate reliability with 95% CIs",
      status:
        stats.krippendorffAlpha.value !== null || stats.gwetAC.value !== null
          ? stats.krippendorffAlpha.ci95 !== null
            ? "met"
            : "partial"
          : "missing",
      detail: `Alpha=${stats.krippendorffAlpha.value ?? "N/A"}, Gwet ${stats.gwetAC.coefficient}=${stats.gwetAC.value ?? "N/A"}.`,
    },
    {
      section: "GRRAS",
      item: "Consensus methodology & Dawid-Skene diagnostics",
      status:
        resolved.consensus.method === "dawid_skene"
          ? stats.dawidSkene.converged
            ? "met"
            : "partial"
          : "met",
      detail: `Method=${resolved.consensus.method}, DS converged=${stats.dawidSkene.converged}.`,
    },
    {
      section: "DECIDE-AI",
      item: "AI cognitive forcing / blinding controls",
      status:
        resolved.blinding.aiVisibility === "always_show"
          ? "partial"
          : stats.anchoring.revealCount > 0 || resolved.blinding.aiVisibility === "blind_ai"
            ? "met"
            : "partial",
      detail: `Visibility=${resolved.blinding.aiVisibility}, reveals=${stats.anchoring.revealCount}, shiftRate=${stats.anchoring.shiftRate ?? "N/A"}.`,
    },
    {
      section: "DECIDE-AI",
      item: "Structured override / rejection taxonomy",
      status: resolved.reasonTaxonomy.enabled
        ? stats.reasonBreakdown.length > 0
          ? "met"
          : "partial"
        : "not_applicable",
      detail: resolved.reasonTaxonomy.enabled
        ? `${stats.reasonBreakdown.reduce((s, r) => s + r.count, 0)} tagged reason(s).`
        : "Reason taxonomy disabled on this campaign.",
    },
    {
      section: "DECIDE-AI",
      item: "Gold-standard sentinel & warmup quality checks",
      status: stats.sentinelSummary.length > 0 ? "met" : "not_applicable",
      detail: `${stats.sentinelSummary.length} reviewer(s) evaluated on hidden sentinels.`,
    },
    {
      section: "DECIDE-AI",
      item: "Disputed item adjudication",
      status:
        disputedItems === 0 ? "met" : adjudicatedCount > 0 ? "partial" : "missing",
      detail: `${disputedItems} unresolved disputed item(s); ${adjudicatedCount} adjudicated.`,
    },
  ];

  return {
    campaign: {
      id: params.campaign.id,
      name: params.campaign.name,
      campaignType: params.campaign.campaignType,
      status: params.campaign.status,
      scoringMode: resolved.scoring.mode,
      consensusMethod: resolved.consensus.method,
      aiVisibility: resolved.blinding.aiVisibility,
      totalItems: nonWarmupNonSentinel.length,
      reviewedItems,
      deprecatedItems,
      disputedItems,
      evidenceTiers,
    },
    stats,
    studyPlanCheck,
    checklist,
    generatedAt: new Date().toISOString(),
  };
}

function lookupCandidateInfo(
  pair: Pair,
  candidateId: string,
): { objectId: string; objectLabel: string; objectSource: string } {
  const match = Array.isArray(pair.candidates)
    ? pair.candidates.find((c) => c.id === candidateId)
    : undefined;
  if (match) {
    return {
      objectId: match.id,
      objectLabel: match.label || match.id,
      objectSource:
        match.dataset ||
        (match.id.includes(":") ? match.id.split(":")[0] : pair.targetDataset ?? ""),
    };
  }
  if (pair.targetId === candidateId) {
    return {
      objectId: candidateId,
      objectLabel: pair.targetText ?? candidateId,
      objectSource:
        pair.targetDataset ??
        (candidateId.includes(":") ? candidateId.split(":")[0] : ""),
    };
  }
  return {
    objectId: candidateId,
    objectLabel: candidateId,
    objectSource: candidateId.includes(":") ? candidateId.split(":")[0] : pair.targetDataset ?? "",
  };
}

function resolveSssomObject(
  pair: Pair,
  pairVotes: readonly Vote[],
  config: CampaignConfig,
): {
  objectId: string;
  objectLabel: string;
  objectSource: string;
  rejectedByDisposition: boolean;
} {
  const adjPayload =
    pair.adjudicationPayload &&
    typeof pair.adjudicationPayload === "object" &&
    !Array.isArray(pair.adjudicationPayload)
      ? (pair.adjudicationPayload as Record<string, unknown>)
      : null;
  const adjId = adjPayload
    ? [adjPayload.selectedId, adjPayload.targetId, adjPayload.suggestedId].find(
        (v): v is string => typeof v === "string" && v.trim() !== "",
      )
    : undefined;
  if (adjId) {
    return { ...lookupCandidateInfo(pair, adjId.trim()), rejectedByDisposition: false };
  }

  if (config.scoring.mode === "candidate_selection") {
    const counts = new Map<string, number>();
    for (const v of pairVotes) {
      if (!v.scoreCandidate || v.scoreCandidate.disposition === "unsure") continue;
      const key =
        v.scoreCandidate.disposition === "selected" && v.scoreCandidate.selectedId
          ? `selected:${v.scoreCandidate.selectedId}`
          : v.scoreCandidate.disposition;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const modal = Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0];
    if (modal?.startsWith("selected:")) {
      const chosenId = modal.slice("selected:".length);
      return { ...lookupCandidateInfo(pair, chosenId), rejectedByDisposition: false };
    }
    if (modal === "none_match" || modal === "mixture" || modal === "unmappable") {
      return {
        objectId: pair.targetId ?? "",
        objectLabel: pair.targetText ?? "",
        objectSource: pair.targetDataset ?? "",
        rejectedByDisposition: true,
      };
    }
  }

  if (config.scoring.mode === "certificate_review") {
    const suggestedCounts = new Map<string, number>();
    for (const v of pairVotes) {
      if (
        v.scoreCertificate?.verdict === "wrong_node" &&
        typeof v.scoreCertificate.suggestedId === "string" &&
        v.scoreCertificate.suggestedId.trim() !== ""
      ) {
        const sid = v.scoreCertificate.suggestedId.trim();
        suggestedCounts.set(sid, (suggestedCounts.get(sid) ?? 0) + 1);
      }
    }
    const topSuggested = Array.from(suggestedCounts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0];
    if (topSuggested && pair.evidenceStatus === "expert_confirmed") {
      return { ...lookupCandidateInfo(pair, topSuggested), rejectedByDisposition: false };
    }
  }

  return {
    objectId: pair.targetId ?? "",
    objectLabel: pair.targetText ?? "",
    objectSource: pair.targetDataset ?? "",
    rejectedByDisposition: false,
  };
}

function sssomPredicateForCohortGroup(pair: Pair): {
  predicate: string;
  justification: string;
} {
  if (pair.adjudicationStatus === "adjudicated_rejected") {
    return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
  }
  if (pair.adjudicationStatus === "adjudicated_confirmed") {
    return { predicate: "skos:exactMatch", justification: "semapv:ManualMappingCuration" };
  }
  if (pair.evidenceStatus === "expert_rejected") {
    return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
  }
  if (pair.evidenceStatus === "expert_confirmed") {
    return { predicate: "skos:exactMatch", justification: "semapv:ManualMappingCuration" };
  }
  return { predicate: "skos:relatedMatch", justification: "semapv:ManualMappingCuration" };
}

function sssomPredicateForItem(
  pair: Pair,
  pairVotes: readonly Vote[],
  config: CampaignConfig,
  resolvedObject: { objectId: string; rejectedByDisposition: boolean },
): { predicate: string; justification: string } {
  // Owner adjudication takes precedence over raw vote tallies.
  if (pair.adjudicationStatus === "adjudicated_rejected") {
    return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
  }
  if (pair.adjudicationStatus === "adjudicated_confirmed") {
    const adjPayload =
      pair.adjudicationPayload &&
      typeof pair.adjudicationPayload === "object" &&
      !Array.isArray(pair.adjudicationPayload)
        ? (pair.adjudicationPayload as Record<string, unknown>)
        : null;
    const explicitRel = adjPayload
      ? [adjPayload.scoreSssom, adjPayload.predicate].find(
          (v): v is string => typeof v === "string" && v.trim() !== "",
        )
      : undefined;
    if (explicitRel) {
      const normalizedRel = explicitRel.replace(/^skos:/, "").replace(/^sssom:/, "");
      if (normalizedRel === "no_match" || normalizedRel === "NoMatch") {
        return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
      }
      return { predicate: `skos:${normalizedRel}`, justification: "semapv:ManualMappingCuration" };
    }
    if (!resolvedObject.objectId) {
      return { predicate: "sssom:NoMatch", justification: "semapv:Unmapped" };
    }
    return { predicate: "skos:exactMatch", justification: "semapv:ManualMappingCuration" };
  }

  if (!resolvedObject.objectId) {
    return { predicate: "sssom:NoMatch", justification: "semapv:Unmapped" };
  }
  if (resolvedObject.rejectedByDisposition || pair.evidenceStatus === "expert_rejected") {
    return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
  }
  if (config.scoring.mode === "sssom_relation") {
    const counts = new Map<string, number>();
    for (const v of pairVotes) {
      if (v.scoreSssom && v.scoreSssom !== "unsure") {
        counts.set(v.scoreSssom, (counts.get(v.scoreSssom) ?? 0) + 1);
      }
    }
    const modal = Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0];
    if (modal === "no_match") {
      return { predicate: "sssom:NoMatch", justification: "semapv:ManualMappingCuration" };
    }
    if (modal) {
      return { predicate: `skos:${modal}`, justification: "semapv:ManualMappingCuration" };
    }
  }
  if (pair.evidenceStatus === "expert_confirmed") {
    return {
      predicate: "skos:exactMatch",
      justification:
        pair.resolutionLayer === "ai_assisted"
          ? "semapv:SemanticSimilarityThresholdMatching"
          : "semapv:ManualMappingCuration",
    };
  }
  return { predicate: "skos:relatedMatch", justification: "semapv:ManualMappingCuration" };
}

/**
 * Serialize verified campaign items to canonical SSSOM TSV with YAML metadata header.
 */
export function serializeSssomTsv(params: {
  campaignName: string;
  campaignId: string;
  config: CampaignConfig;
  items: readonly { pair: Pair; votes: readonly Vote[]; positiveRate: number | null }[];
}): string {
  const headerLines = [
    `# mapping_set_id: urn:eitl:campaign:${params.campaignId}`,
    `# mapping_set_title: "${params.campaignName.replace(/"/g, '\\"')}"`,
    `# mapping_date: ${new Date().toISOString().split("T")[0]}`,
    `# license: https://creativecommons.org/licenses/by/4.0/`,
  ];

  const rows: Record<string, string | number>[] = [];
  for (const item of params.items) {
    const { pair, votes: pairVotes } = item;
    if (pair.isWarmup || pair.isSentinel || pair.evidenceStatus === "deprecated") {
      continue;
    }

    const activeNotes = pairVotes
      .filter((v) => v.reviewerNotes)
      .map((v) => v.reviewerNotes)
      .join(" | ");
    const authors = Array.from(new Set(pairVotes.map((v) => v.userId))).join("|");

    if (pair.itemShape === "cohort_group") {
      const members = parseMembers(pair.sourceMetadata);
      if (members.length > 0) {
        const { predicate, justification } = sssomPredicateForCohortGroup(pair);
        for (const member of members) {
          rows.push({
            subject_id: member.id,
            subject_label: member.text,
            subject_source: pair.sourceDataset,
            predicate_id: predicate,
            object_id: pair.sourceId,
            object_label: pair.sourceText,
            object_source: pair.targetDataset ?? pair.sourceDataset,
            mapping_justification: justification,
            confidence: pair.llmConfidence != null ? pair.llmConfidence.toFixed(3) : "",
            author_id: authors,
            reviewer_count: pairVotes.length,
            evidence_status: pair.evidenceStatus,
            comment: activeNotes,
          });
        }
        continue;
      }
    }

    const resolvedObject = resolveSssomObject(pair, pairVotes, params.config);
    const { predicate, justification } = sssomPredicateForItem(
      pair,
      pairVotes,
      params.config,
      resolvedObject,
    );
    rows.push({
      subject_id: pair.sourceId,
      subject_label: pair.sourceText,
      subject_source: pair.sourceDataset,
      predicate_id: predicate,
      object_id: resolvedObject.objectId,
      object_label: resolvedObject.objectLabel,
      object_source: resolvedObject.objectSource,
      mapping_justification: justification,
      confidence: pair.llmConfidence != null ? pair.llmConfidence.toFixed(3) : "",
      author_id: authors,
      reviewer_count: pairVotes.length,
      evidence_status: pair.evidenceStatus,
      comment: activeNotes,
    });
  }

  const columns = [
    "subject_id",
    "subject_label",
    "subject_source",
    "predicate_id",
    "object_id",
    "object_label",
    "object_source",
    "mapping_justification",
    "confidence",
    "author_id",
    "reviewer_count",
    "evidence_status",
    "comment",
  ];
  const formulaPrefix = /^[=+\-@\t\r]/;
  const body = stringify(rows, {
    header: true,
    columns,
    delimiter: "\t",
    cast: {
      string: (value) => (formulaPrefix.test(value) ? `'${value}` : value),
    },
  });
  return `${headerLines.join("\n")}\n${body}`;
}

/**
 * Render a standalone printable GRRAS/DECIDE-AI verification report in Phenome styling.
 */
export function renderHtmlReport(report: VerificationReportBundle): string {
  const { campaign, stats, checklist, studyPlanCheck } = report;
  const alphaText =
    stats.krippendorffAlpha.value !== null
      ? `${stats.krippendorffAlpha.value.toFixed(3)}${
          stats.krippendorffAlpha.ci95
            ? ` (95% CI: ${stats.krippendorffAlpha.ci95[0].toFixed(3)} to ${stats.krippendorffAlpha.ci95[1].toFixed(3)})`
            : ""
        }`
      : "N/A";
  const gwetText =
    stats.gwetAC.value !== null
      ? `${stats.gwetAC.value.toFixed(3)}${
          stats.gwetAC.ci95
            ? ` (95% CI: ${stats.gwetAC.ci95[0].toFixed(3)} to ${stats.gwetAC.ci95[1].toFixed(3)})`
            : ""
        }`
      : "N/A";

  const checklistRows = checklist
    .map(
      (c) => `<tr>
        <td>${escapeHtml(c.section)}</td>
        <td>${escapeHtml(c.item)}</td>
        <td><span class="pill pill-${escapeHtml(c.status)}">${escapeHtml(c.status)}</span></td>
        <td>${escapeHtml(c.detail)}</td>
      </tr>`,
    )
    .join("");

  const raterRows = stats.dawidSkene.raters
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.displayName || r.email || r.userId)}</td>
        <td class="num">${r.voteCount}</td>
        <td class="num">${r.accuracy != null ? (r.accuracy * 100).toFixed(1) + "%" : "N/A"}</td>
        <td class="num">${r.sensitivity != null ? (r.sensitivity * 100).toFixed(1) + "%" : "N/A"}</td>
        <td class="num">${r.specificity != null ? (r.specificity * 100).toFixed(1) + "%" : "N/A"}</td>
      </tr>`,
    )
    .join("");

  const reasonRows = stats.reasonBreakdown
    .map(
      (r) => `<tr>
        <td><code>${escapeHtml(r.code)}</code></td>
        <td>${escapeHtml(r.label)}</td>
        <td class="num">${r.count}</td>
        <td class="num">${r.pct.toFixed(1)}%</td>
      </tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Verification Report: ${escapeHtml(campaign.name)}</title>
  <style>
    body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; color: #0B152D; background: #FFFFFF; margin: 32px auto; max-width: 960px; padding: 0 20px; line-height: 1.5; }
    h1, h2 { color: #00063D; margin-top: 24px; }
    .meta { color: #4B5565; font-size: 13px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 16px 0; }
    .card { border: 1px solid #E3E7EE; border-radius: 8px; padding: 14px; background: #FAFBFD; }
    .card-label { font-size: 12px; color: #4B5565; text-transform: uppercase; letter-spacing: 0.04em; }
    .card-val { font-size: 20px; font-weight: 700; color: #113682; margin-top: 4px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
    th, td { border-bottom: 1px solid #E3E7EE; padding: 8px 10px; text-align: left; }
    th { background: #F4F6FA; color: #0B152D; font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
    .pill-met { background: #E6F4EE; color: #005B33; }
    .pill-partial { background: #FEF3C7; color: #92400E; }
    .pill-missing { background: #FEE2E2; color: #B91C1C; }
    .pill-not_applicable { background: #F4F6FA; color: #4B5565; }
    @media print { body { margin: 0; } .card { break-inside: avoid; } }
  </style>
</head>
<body>
  <h1>Stakeholder Verification Report: ${escapeHtml(campaign.name)}</h1>
  <div class="meta">
    Campaign Type: ${escapeHtml(campaign.campaignType)} | Scoring Mode: <code>${escapeHtml(campaign.scoringMode)}</code> |
    Consensus: ${escapeHtml(campaign.consensusMethod)} | AI Blinding: ${escapeHtml(campaign.aiVisibility)} |
    Generated: ${escapeHtml(report.generatedAt)}
  </div>

  <div class="grid">
    <div class="card"><div class="card-label">Items Reviewed</div><div class="card-val">${campaign.reviewedItems} / ${campaign.totalItems}</div></div>
    <div class="card"><div class="card-label">Active Raters</div><div class="card-val">${stats.raterCount} (${stats.voteCount} votes)</div></div>
    <div class="card"><div class="card-label">Krippendorff Alpha</div><div class="card-val">${escapeHtml(alphaText)}</div></div>
    <div class="card"><div class="card-label">Gwet ${escapeHtml(stats.gwetAC.coefficient)}</div><div class="card-val">${escapeHtml(gwetText)}</div></div>
  </div>

  ${
    studyPlanCheck
      ? `<p><strong>Study Plan Check:</strong> Observed ${studyPlanCheck.observedRaters} raters / ${studyPlanCheck.observedItems} items (Target satisfied: ${studyPlanCheck.targetMet ? "Yes" : "No"}).</p>`
      : ""
  }

  <h2>GRRAS and DECIDE-AI Verification Checklist</h2>
  <table>
    <thead><tr><th>Framework</th><th>Criterion</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>${checklistRows}</tbody>
  </table>

  <h2>Reviewer Diagnostics (Dawid-Skene EM)</h2>
  ${
    raterRows
      ? `<table><thead><tr><th>Reviewer</th><th class="num">Votes</th><th class="num">Accuracy</th><th class="num">Sensitivity</th><th class="num">Specificity</th></tr></thead><tbody>${raterRows}</tbody></table>`
      : `<p>${escapeHtml(stats.dawidSkene.note ?? "Insufficient overlapping multi-rater data for Dawid-Skene EM.")}</p>`
  }

  ${
    reasonRows
      ? `<h2>Override Reason Code Breakdown</h2><table><thead><tr><th>Code</th><th>Label</th><th class="num">Count</th><th class="num">Share</th></tr></thead><tbody>${reasonRows}</tbody></table>`
      : ""
  }
</body>
</html>`;
}

/**
 * Render a concise Markdown methods and verification summary (zero em dashes).
 */
export function renderMarkdownReport(report: VerificationReportBundle): string {
  const { campaign, stats, checklist, studyPlanCheck } = report;
  const lines: string[] = [
    `# Verification Report: ${campaign.name}`,
    "",
    `- **Campaign ID:** \`${campaign.id}\``,
    `- **Scoring Mode:** \`${campaign.scoringMode}\` | **Consensus Method:** \`${campaign.consensusMethod}\` | **AI Visibility:** \`${campaign.aiVisibility}\``,
    `- **Items:** ${campaign.reviewedItems} reviewed / ${campaign.totalItems} total (${campaign.disputedItems} disputed, ${campaign.deprecatedItems} deprecated)`,
    `- **Reviewers & Votes:** ${stats.raterCount} reviewer(s), ${stats.voteCount} non-warmup votes`,
    `- **Krippendorff's Alpha:** ${stats.krippendorffAlpha.value ?? "N/A"}${stats.krippendorffAlpha.ci95 ? ` (95% CI: ${stats.krippendorffAlpha.ci95[0]} to ${stats.krippendorffAlpha.ci95[1]})` : ""}`,
    `- **Gwet ${stats.gwetAC.coefficient}:** ${stats.gwetAC.value ?? "N/A"}${stats.gwetAC.ci95 ? ` (95% CI: ${stats.gwetAC.ci95[0]} to ${stats.gwetAC.ci95[1]})` : ""}`,
    `- **Specific Agreement (pos / neg):** ${stats.specificAgreement.positive ?? "N/A"} / ${stats.specificAgreement.negative ?? "N/A"}`,
    `- **AI Anchoring Shifts:** ${stats.anchoring.changedCount} / ${stats.anchoring.revealCount} reveals (shiftRate=${stats.anchoring.shiftRate ?? "N/A"}, towardAiRate=${stats.anchoring.towardAiRate ?? "N/A"})`,
  ];

  if (studyPlanCheck) {
    lines.push(
      `- **Study Plan Target Met:** ${studyPlanCheck.targetMet ? "Yes" : "No"} (observed ${studyPlanCheck.observedRaters} raters, ${studyPlanCheck.observedItems} items)`,
    );
  }

  lines.push("", "## GRRAS / DECIDE-AI Checklist", "", "| Framework | Item | Status | Detail |", "|---|---|---|---|");
  for (const c of checklist) {
    lines.push(`| ${c.section} | ${c.item} | ${c.status} | ${c.detail} |`);
  }

  if (stats.reasonBreakdown.length > 0) {
    lines.push("", "## Reason Codes", "", "| Code | Label | Count | Share |", "|---|---|---:|---:|");
    for (const r of stats.reasonBreakdown) {
      lines.push(`| ${r.code} | ${r.label} | ${r.count} | ${r.pct}% |`);
    }
  }

  lines.push("");
  return lines.join("\n");
}
