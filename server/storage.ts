import { 
  users, campaigns, pairs, votes, allowedDomains, skippedPairs, importTemplates, campaignMemberships,
  voteReveals, campaignTemplates,
  type User, type InsertUser,
  type Campaign, type InsertCampaign,
  type Pair, type InsertPair,
  type Vote, type InsertVote,
  type AllowedDomain, type InsertAllowedDomain,
  type InsertSkippedPair,
  type ImportTemplate, type InsertImportTemplate,
  type CampaignWithStats, type UserStats,
  type MembershipRole,
  type VoteReveal,
  type CampaignTemplate,
  type InsertCampaignTemplate,
  type AdjudicationStatus,
} from "@shared/schema";

// A campaign in the reviewer-home list, tagged with the caller's membership role
// (the Axis-2 per-campaign role source; null for admins viewing a campaign they
// are not a member of).
export type CampaignWithViewerRole = CampaignWithStats & {
  viewerRole: MembershipRole | null;
};
import {
  campaignConfigSchema,
  DEFAULT_BIOMAPPER_REASON_CODES,
  DEFAULT_CAMPAIGN_CONFIG,
  resolveCampaignConfig,
  type CampaignConfig,
  type EvidenceStatus,
  type ResolvedCampaignConfig,
} from "@shared/campaignConfig";
import { recomputeEvidenceStatusTx, withTransactionRetry, recomputeAndPersistEvidenceStatus } from "./evidenceStatus";
import {
  summarizeVoteDistribution,
  type VoteDistributionResult,
} from "./analyticsHelpers";
import { db, isPgliteDb } from "./db";
import { eq, and, sql, desc, count, not, inArray, lt, gte, between } from "drizzle-orm";
import { computeScaleAwareAlpha, voteToPolarity } from "./stats/reliability";
import { runDawidSkene } from "./stats/dawidSkene";
import { detectNonTransitiveChains } from "./stats/chains";
import {
  buildCampaignStatsBundle,
  buildVerificationReportBundle,
} from "./stats/reportBuilder";
import type {
  AdjudicationItem,
  AdjudicationQueueResponse,
  CampaignStatsBundle,
  ItemPosterior,
  VerificationReportBundle,
} from "@shared/statsTypes";

export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUserLastActive(id: string): Promise<void>;
  updateUserRole(id: string, role: "reviewer" | "admin"): Promise<void>;
  updateUserId(oldId: string, newId: string): Promise<void>;
  getAllUsers(): Promise<(User & { voteCount: number })[]>;
  getRecentUsers(limit: number): Promise<User[]>;
  
  // Campaigns
  getCampaign(id: string): Promise<Campaign | undefined>;
  getCampaignConfig(campaignId: string): Promise<ResolvedCampaignConfig>;
  getAllCampaigns(): Promise<CampaignWithStats[]>;
  getCampaignsWithStats(campaignIds?: string[]): Promise<CampaignWithStats[]>;
  createCampaign(campaign: InsertCampaign): Promise<Campaign>;
  updateCampaignStatus(id: string, status: Campaign["status"]): Promise<void>;
  updateCampaignConfig(id: string, config: CampaignConfig): Promise<void>;
  updateCampaignDetails(id: string, fields: { name: string; description?: string | null; instructions?: string | null }): Promise<void>;
  recomputeCampaignEvidenceStatus(campaignId: string): Promise<{ recomputed: number; status: "done" | "failed" }>;
  reconcileStaleRecomputes(): Promise<void>;
  getDistinctCampaignTypes(visibleCampaignIds?: string[]): Promise<string[]>;
  
  // Pairs
  getPair(id: string): Promise<Pair | undefined>;
  createPairs(pairsData: InsertPair[]): Promise<number>;
  getPairIdentifiers(campaignId: string): Promise<{
    sourceDataset: string;
    sourceId: string;
    targetDataset: string | null;
    targetId: string | null;
    itemShape: string;
  }[]>;
  getNextPairForUser(campaignId: string, userId: string, config?: CampaignConfig): Promise<Pair | null>;
  getUserWarmupCount(campaignId: string, userId: string): Promise<number>;
  getCampaignWarmupTotal(campaignId: string): Promise<number>;
  getPairsCount(campaignId: string): Promise<number>;
  getReviewedPairsCount(campaignId: string): Promise<number>;
  getCampaignProgress(campaignId: string): Promise<{ reviewed: number; total: number }>;
  
  // Votes
  castVote(
    pairId: string,
    userId: string,
    voteData: Pick<
      InsertVote,
      | "scoreBinary"
      | "scoreNumeric"
      | "scorePartition"
      | "scoreExclusion"
      | "scoreCandidate"
      | "scoreSssom"
      | "scoreCertificate"
      | "reasonCodes"
      | "initialVote"
      | "revealedAiAt"
      | "isWarmup"
      | "scoringMode"
      | "expertSelectedCode"
      | "reviewerNotes"
    >,
    config: CampaignConfig,
  ): Promise<{ vote: Vote; evidenceStatus: EvidenceStatus }>;
  getVotesByPair(pairId: string): Promise<Vote[]>;
  hasUserVotedOnPair(pairId: string, userId: string): Promise<boolean>;
  getUserVotes(userId: string): Promise<(Vote & { pair: Pair })[]>;
  getUserVotesCount(userId: string): Promise<number>;
  getUserVotesPerCampaign(userId: string): Promise<{ campaignId: string; campaignName: string; voteCount: number }[]>;
  getUserRecentActivity(userId: string, days: number): Promise<{ date: string; count: number }[]>;
  getUserAgreementRate(userId: string): Promise<number | null>;
  getUserStats(userId: string): Promise<UserStats>;
  
  // Skipped pairs
  skipPair(pairId: string, userId: string): Promise<void>;

  // Campaign memberships (now access control: owner | participant)
  joinCampaign(campaignId: string, userId: string): Promise<void>;
  getJoinedCampaignIds(userId: string): Promise<string[]>;
  getCampaignRoster(campaignId: string): Promise<{ userId: string; email: string; displayName: string | null; role: MembershipRole; joinedAt: Date }[]>;
  // Access-control point checks and resolvers (used by the campaign-access guard)
  getCampaignMembership(campaignId: string, userId: string): Promise<{ role: MembershipRole } | null>;
  getCampaignIdForPair(pairId: string): Promise<string | null>;
  getCampaignIdForVote(voteId: string): Promise<string | null>;
  // Visibility = membership (owner ∪ participant)
  getVisibleCampaignIds(userId: string): Promise<string[]>;
  listCampaignsForUser(userId: string): Promise<CampaignWithViewerRole[]>;
  // Membership management (owner-gated at the route layer)
  addCampaignOwner(campaignId: string, userId: string): Promise<void>;
  removeCampaignParticipant(campaignId: string, userId: string): Promise<{ removed: boolean; reason?: "last_owner" | "not_found" }>;
  countCampaignOwners(campaignId: string): Promise<number>;

  // Allowed domains
  isDomainAllowed(domain: string): Promise<boolean>;
  getAllowedDomains(): Promise<AllowedDomain[]>;
  addAllowedDomain(domain: InsertAllowedDomain): Promise<AllowedDomain>;
  removeAllowedDomain(domain: string): Promise<void>;
  
  // Admin stats
  getAdminStats(): Promise<{
    totalUsers: number;
    totalCampaigns: number;
    totalVotes: number;
    activeCampaigns: number;
    recentUsers: User[];
  }>;
  
  // Export
  getCampaignExportData(campaignId: string): Promise<{
    pair: Pair;
    votes: Vote[];
    positiveRate: number | null;
    totalVoteCount: number;
  }[]>;
  
  // Results Browser (paginated)
  getCampaignResults(campaignId: string, options: {
    page: number;
    limit: number;
    search?: string;
    consensus?: "match" | "no_match" | "disagreement" | "unreviewed" | null;
    minVotes?: number;
    maxVotes?: number;
  }): Promise<{
    pairs: {
      pair: Pair;
      voteCount: number;
      positiveVotes: number;
      negativeVotes: number;
      meanScore: number | null;
      skipCount: number;
      positiveRate: number | null;
    }[];
    total: number;
    page: number;
    totalPages: number;
  }>;

  // Get pair details with all votes
  getPairDetails(pairId: string): Promise<{
    pair: Pair;
    votes: (Vote & { user: Pick<User, "id" | "email" | "displayName"> })[];
    skipCount: number;
  } | null>;
  
  // Database explorer
  executeReadOnlyQuery(sql: string): Promise<{
    columns: string[];
    rows: Record<string, unknown>[];
  }>;
  
  // Import Templates
  getImportTemplates(): Promise<ImportTemplate[]>;
  getImportTemplate(id: string): Promise<ImportTemplate | undefined>;
  createImportTemplate(template: InsertImportTemplate): Promise<ImportTemplate>;
  deleteImportTemplate(id: string): Promise<void>;
  
  // Krippendorff's Alpha
  calculateKrippendorffAlpha(campaignId: string): Promise<{
    alpha: number | null;
    raterCount: number;
    pairCount: number;
    voteCount: number;
  }>;
  
  // Analytics
  // visibleCampaignIds restricts the cross-campaign aggregate to the caller's
  // visible set (reviewers); pass undefined for admins (all campaigns).
  getCampaignAnalyticsSummary(visibleCampaignIds?: string[]): Promise<{
    id: string;
    name: string;
    status: string;
    totalPairs: number;
    reviewedPairs: number;
    completionPercent: number;
    totalVotes: number;
    uniqueReviewers: number;
    avgVotesPerPair: number;
    alpha: number | null;
    disagreementCount: number;
    daysSinceLastActivity: number | null;
  }[]>;
  
  getVoteDistribution(campaignId: string): Promise<VoteDistributionResult>;
  
  getReviewerStats(campaignId: string): Promise<{
    userId: string;
    email: string;
    displayName: string | null;
    totalVotes: number;
    activityLast7Days: number[];
    agreementRate: number | null;
    positiveRate: number | null;
    avgTimeSeconds: number | null;
    skipCount: number;
    flags: string[];
  }[]>;
  
  getHighDisagreementPairs(campaignId: string, limit?: number): Promise<{
    pair: Pair;
    voteCount: number;
    positiveVotes: number;
    negativeVotes: number;
    positiveRate: number;
    numericScores: number[];
    numericMean: number | null;
    numericStdDev: number | null;
    reviewerNotes: { note: string; scoreBinary: Vote["scoreBinary"]; scoreNumeric: number | null }[];
  }[]>;
  
  getDisagreementByConfidence(campaignId: string): Promise<{
    bucket: string;
    totalPairs: number;
    disagreementCount: number;
    disagreementRate: number;
  }[]>;
  
  getSkipAnalysis(campaignId: string): Promise<{
    totalSkips: number;
    uniquePairsSkipped: number;
    skipRate: number;
    mostSkippedPairs: {
      pair: Pair;
      skipCount: number;
      voteCount: number;
    }[];
    skipsByReviewer: {
      userId: string;
      email: string;
      skipCount: number;
      skipRate: number;
    }[];
  }>;
  
  // When campaignId is absent, visibleCampaignIds restricts the all-campaign
  // aggregate to the caller's visible set (reviewers); undefined = all (admin).
  getVotesOverTime(campaignId?: string, visibleCampaignIds?: string[]): Promise<{
    date: string;
    count: number;
    cumulative: number;
  }[]>;

  // Stage-1 reveals (human_first_reveal blinding)
  getVoteReveal(pairId: string, userId: string): Promise<VoteReveal | undefined>;
  upsertVoteReveal(pairId: string, userId: string, initialVote: Record<string, unknown>): Promise<VoteReveal>;
  getCampaignReveals(campaignId: string): Promise<VoteReveal[]>;

  // Campaign Templates (#6)
  getCampaignTemplates(): Promise<CampaignTemplate[]>;
  getCampaignTemplate(id: string): Promise<CampaignTemplate | undefined>;
  createCampaignTemplate(template: InsertCampaignTemplate): Promise<CampaignTemplate>;
  deleteCampaignTemplate(id: string): Promise<void>;
  ensureDefaultCampaignTemplates(): Promise<CampaignTemplate[]>;

  // Statistical Verification, Reporting, Adjudication, & Deprecation (#47-#55, #4)
  getCampaignStatsBundle(campaignId: string): Promise<CampaignStatsBundle | null>;
  getCampaignVerificationReport(campaignId: string): Promise<VerificationReportBundle | null>;
  getCampaignAdjudications(campaignId: string): Promise<AdjudicationQueueResponse | null>;
  adjudicatePair(
    campaignId: string,
    pairId: string,
    params: {
      decision: AdjudicationStatus;
      resolvedPayload?: Record<string, unknown> | null;
      reason: string;
      userId: string;
      replacedByPairId?: string | null;
    },
  ): Promise<Pair | null>;
  deprecatePair(
    campaignId: string,
    pairId: string,
    params: {
      reason: string;
      userId: string;
      replacedByPairId?: string | null;
    },
  ): Promise<Pair | null>;
}

export class DatabaseStorage implements IStorage {
  // Users
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    // Case-insensitive match: the stored email (from Google OAuth) and the Clerk
    // primary email can differ only in casing. An exact eq() would miss the match
    // and create a duplicate row (defaulting role:'reviewer'), silently demoting
    // an admin during the Clerk cutover.
    const [user] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`);
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUserLastActive(id: string): Promise<void> {
    await db.update(users).set({ lastActive: new Date() }).where(eq(users.id, id));
  }

  async updateUserRole(id: string, role: "reviewer" | "admin"): Promise<void> {
    await db.update(users).set({ role }).where(eq(users.id, id));
  }

  async updateUserId(oldId: string, newId: string): Promise<void> {
    // Re-points the user's PK (legacy Google-OAuth id -> Clerk id) on first login.
    // Relies on ON UPDATE CASCADE on every users.id FK (campaigns.created_by,
    // votes.user_id, allowed_domains.added_by, skipped_pairs.user_id,
    // import_templates.created_by) — without it this UPDATE FK-violates for any
    // user who owns rows. See migration-001 + shared/schema.ts onUpdate:"cascade".
    await db.update(users).set({ id: newId }).where(eq(users.id, oldId));
  }

  async getAllUsers(): Promise<(User & { voteCount: number })[]> {
    const result = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        createdAt: users.createdAt,
        lastActive: users.lastActive,
        voteCount: sql<number>`COALESCE(COUNT(${votes.id}), 0)::int`,
      })
      .from(users)
      .leftJoin(votes, and(eq(users.id, votes.userId), eq(votes.isActive, true)))
      .groupBy(users.id)
      .orderBy(desc(users.createdAt));
    
    return result;
  }

  async getRecentUsers(limit: number): Promise<User[]> {
    return db.select().from(users).orderBy(desc(users.createdAt)).limit(limit);
  }

  // Campaigns
  async getCampaign(id: string): Promise<Campaign | undefined> {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id));
    return campaign || undefined;
  }

  /**
   * Resolve a campaign's effective config. Reads the stored JSONB and validates
   * it; falls back to DEFAULT_CAMPAIGN_CONFIG when the column is null (archived /
   * pre-cutover campaigns) or fails validation. Always returns a usable config so
   * the vote/consensus path never has to handle a missing/invalid one.
   */
  async getCampaignConfig(campaignId: string): Promise<ResolvedCampaignConfig> {
    const [campaign] = await db
      .select({ config: campaigns.config })
      .from(campaigns)
      .where(eq(campaigns.id, campaignId));
    if (!campaign?.config) return DEFAULT_CAMPAIGN_CONFIG;
    const parsed = campaignConfigSchema.safeParse(campaign.config);
    if (!parsed.success) {
      console.error(
        `[storage] invalid campaign config for ${campaignId}; using DEFAULT_CAMPAIGN_CONFIG:`,
        parsed.error.issues,
      );
      return DEFAULT_CAMPAIGN_CONFIG;
    }
    return resolveCampaignConfig(parsed.data);
  }

  async getAllCampaigns(): Promise<CampaignWithStats[]> {
    return this.getCampaignsWithStats();
  }

  async getCampaignsWithStats(campaignIds?: string[]): Promise<CampaignWithStats[]> {
    // Optional visible-id filter — reviewers see only their campaigns. An empty
    // array means "no visible campaigns" (return nothing), which is distinct
    // from undefined ("all campaigns", admin).
    if (campaignIds && campaignIds.length === 0) return [];
    const campaignList = await db
      .select()
      .from(campaigns)
      .where(campaignIds ? inArray(campaigns.id, campaignIds) : undefined)
      .orderBy(desc(campaigns.createdAt));

    const result: CampaignWithStats[] = [];
    for (const campaign of campaignList) {
      const progress = await this.getCampaignProgress(campaign.id);

      // Evidence-tier breakdown (excluding warmup and hidden sentinels).
      const tierRows = await db
        .select({ status: pairs.evidenceStatus, c: count() })
        .from(pairs)
        .where(
          and(
            eq(pairs.campaignId, campaign.id),
            eq(pairs.isWarmup, false),
            eq(pairs.isSentinel, false),
          ),
        )
        .groupBy(pairs.evidenceStatus);
      const evidenceTiers: Record<EvidenceStatus, number> = {
        unreviewed: 0,
        in_review: 0,
        expert_confirmed: 0,
        expert_rejected: 0,
        disputed: 0,
        deprecated: 0,
      };
      for (const r of tierRows) {
        if (r.status in evidenceTiers) {
          evidenceTiers[r.status as EvidenceStatus] = Number(r.c);
        }
      }

      result.push({
        ...campaign,
        totalPairs: progress.total,
        reviewedPairs: progress.reviewed,
        evidenceTiers,
      });
    }
    return result;
  }

  async createCampaign(campaign: InsertCampaign): Promise<Campaign> {
    // Create the campaign AND its creator's owner membership atomically. Every
    // campaign must have >=1 owner so it satisfies the access invariant and stays
    // manageable without relying on the global-admin bypass (backfill covers
    // pre-existing campaigns; this covers ones created after deploy).
    return db.transaction(async (tx) => {
      const [created] = await tx.insert(campaigns).values(campaign).returning();
      await tx
        .insert(campaignMemberships)
        .values({ campaignId: created.id, userId: created.createdBy, role: "owner" })
        .onConflictDoUpdate({
          target: [campaignMemberships.campaignId, campaignMemberships.userId],
          set: { role: "owner" },
        });
      return created;
    });
  }

  async updateCampaignStatus(id: string, status: Campaign["status"]): Promise<void> {
    await db.update(campaigns).set({ status }).where(eq(campaigns.id, id));
  }

  async updateCampaignConfig(id: string, config: CampaignConfig): Promise<void> {
    await db.update(campaigns).set({ config }).where(eq(campaigns.id, id));
  }

  async updateCampaignDetails(
    id: string,
    fields: { name: string; description?: string | null; instructions?: string | null },
  ): Promise<void> {
    // Explicit allowlist — never spread a request body here. This is the guard
    // against mass-assignment of server-managed columns (campaignType, config,
    // status, createdBy) through the details PATCH path. Only set fields that
    // were actually provided (undefined = leave untouched → true partial update).
    const set: Partial<{ name: string; description: string | null; instructions: string | null }> = {
      name: fields.name,
    };
    if (fields.description !== undefined) set.description = fields.description;
    if (fields.instructions !== undefined) set.instructions = fields.instructions;
    await db.update(campaigns).set(set).where(eq(campaigns.id, id));
  }

  /**
   * Bulk-recompute every pair's evidence status for a campaign under a freshly
   * persisted config. Drives the recomputeStatus lifecycle: running -> done on
   * success, running -> failed on error. Each pair recompute runs in its own
   * retrying transaction (recomputeAndPersistEvidenceStatus), so one contended
   * pair doesn't take down the whole batch.
   */
  async recomputeCampaignEvidenceStatus(
    campaignId: string,
  ): Promise<{ recomputed: number; status: "done" | "failed" }> {
    await db
      .update(campaigns)
      .set({ recomputeStatus: "running" })
      .where(eq(campaigns.id, campaignId));

    try {
      const config = await this.getCampaignConfig(campaignId);
      const resolved = resolveCampaignConfig(config);
      let recomputed = 0;

      if (resolved.consensus.method === "dawid_skene") {
        recomputed = await withTransactionRetry(() =>
          db.transaction(async (tx) => {
            if (!isPgliteDb) {
              await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
            }
            // Acquire the same campaign-row lock as castVote so concurrent votes cannot
            // commit between the campaign-wide EM fit and individual tier writes.
            await tx.execute(
              sql`SELECT 1 FROM ${campaigns} WHERE ${campaigns.id} = ${campaignId} FOR UPDATE`,
            );
            const posteriorMap = await this.fitCampaignDawidSkene(tx, campaignId, resolved);
            const campaignPairs = await tx
              .select({ id: pairs.id })
              .from(pairs)
              .where(eq(pairs.campaignId, campaignId))
              .orderBy(pairs.id);

            let count = 0;
            for (const { id } of campaignPairs) {
              await recomputeEvidenceStatusTx(tx, id, resolved, {
                dawidSkenePosterior: posteriorMap.get(id) ?? null,
              });
              count += 1;
            }
            return count;
          }),
        );
      } else {
        const campaignPairs = await db
          .select({ id: pairs.id })
          .from(pairs)
          .where(eq(pairs.campaignId, campaignId))
          .orderBy(pairs.id);

        for (const { id } of campaignPairs) {
          await recomputeAndPersistEvidenceStatus(id, resolved);
          recomputed += 1;
        }
      }

      await db
        .update(campaigns)
        .set({ recomputeStatus: "done" })
        .where(eq(campaigns.id, campaignId));
      return { recomputed, status: "done" };
    } catch (err) {
      console.error(`[storage] recomputeCampaignEvidenceStatus failed for ${campaignId}:`, err);
      await db
        .update(campaigns)
        .set({ recomputeStatus: "failed" })
        .where(eq(campaigns.id, campaignId));
      throw err;
    }
  }

  /**
   * Startup recovery: any campaign left in 'running' was interrupted by a crash
   * (the bulk recompute never reached its done/failed terminal write). Mark them
   * 'failed' so the admin UI can offer a retry instead of a permanently stuck row.
   */
  async reconcileStaleRecomputes(): Promise<void> {
    await db
      .update(campaigns)
      .set({ recomputeStatus: "failed" })
      .where(eq(campaigns.recomputeStatus, "running"));
  }

  async getDistinctCampaignTypes(visibleCampaignIds?: string[]): Promise<string[]> {
    if (visibleCampaignIds && visibleCampaignIds.length === 0) return [];
    const result = await db
      .selectDistinct({ campaignType: campaigns.campaignType })
      .from(campaigns)
      .where(visibleCampaignIds ? inArray(campaigns.id, visibleCampaignIds) : undefined)
      .orderBy(campaigns.campaignType);
    return result.map(r => r.campaignType);
  }

  // Pairs
  async getPair(id: string): Promise<Pair | undefined> {
    const [pair] = await db.select().from(pairs).where(eq(pairs.id, id));
    return pair || undefined;
  }

  async createPairs(pairsData: InsertPair[]): Promise<number> {
    if (pairsData.length === 0) return 0;
    const inserted = await db.insert(pairs).values(pairsData).returning();
    return inserted.length;
  }

  async getPairIdentifiers(campaignId: string): Promise<{
    sourceDataset: string;
    sourceId: string;
    targetDataset: string | null;
    targetId: string | null;
    itemShape: string;
  }[]> {
    return db
      .select({
        sourceDataset: pairs.sourceDataset,
        sourceId: pairs.sourceId,
        targetDataset: pairs.targetDataset,
        targetId: pairs.targetId,
        itemShape: pairs.itemShape,
      })
      .from(pairs)
      .where(eq(pairs.campaignId, campaignId));
  }

  async getUserWarmupCount(campaignId: string, userId: string): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`COUNT(DISTINCT ${votes.pairId})::int` })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, true),
          eq(votes.userId, userId),
        ),
      );
    return Number(row?.count ?? 0);
  }

  async getCampaignWarmupTotal(campaignId: string): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, true),
          not(eq(pairs.evidenceStatus, "deprecated")),
        ),
      );
    return Number(row?.count ?? 0);
  }

  async getNextPairForUser(
    campaignId: string,
    userId: string,
    config?: CampaignConfig,
  ): Promise<Pair | null> {
    const campaign = await this.getCampaign(campaignId);
    if (!campaign || campaign.status === "archived" || campaign.status === "completed") {
      return null;
    }

    const resolved = resolveCampaignConfig(config ?? (await this.getCampaignConfig(campaignId)));

    // Exclude any pair the user has already voted on (active or superseded) or skipped.
    const userVotes = await db
      .select({ pairId: votes.pairId })
      .from(votes)
      .where(eq(votes.userId, userId));

    const userSkips = await db
      .select({ pairId: skippedPairs.pairId })
      .from(skippedPairs)
      .where(eq(skippedPairs.userId, userId));

    const excludedIds = [...userVotes.map((v) => v.pairId), ...userSkips.map((s) => s.pairId)];
    const notExcluded =
      excludedIds.length > 0 ? not(inArray(pairs.id, excludedIds)) : sql`true`;

    if (resolved.calibration.enabled && resolved.calibration.warmupCount > 0) {
      const completedWarmups = await this.getUserWarmupCount(campaignId, userId);
      if (completedWarmups < resolved.calibration.warmupCount) {
        const warmupRows = await db
          .select()
          .from(pairs)
          .where(
            and(
              eq(pairs.campaignId, campaignId),
              eq(pairs.isWarmup, true),
              not(eq(pairs.evidenceStatus, "deprecated")),
              notExcluded,
            ),
          )
          .orderBy(pairs.createdAt, pairs.id)
          .limit(1);

        if (warmupRows.length > 0) {
          return warmupRows[0];
        }
      }
    }

    // Under human_first_reveal, pin any pair this user has already revealed
    // (Stage 1 committed) but not yet voted on or skipped so mid-flow reloads
    // always return to the same revealed item.
    if (resolved.blinding.aiVisibility === "human_first_reveal") {
      const pendingReveals = await db
        .select({ pair: pairs })
        .from(voteReveals)
        .innerJoin(pairs, eq(voteReveals.pairId, pairs.id))
        .where(
          and(
            eq(voteReveals.userId, userId),
            eq(pairs.campaignId, campaignId),
            eq(pairs.isWarmup, false),
            not(eq(pairs.evidenceStatus, "deprecated")),
            notExcluded,
          ),
        )
        .orderBy(voteReveals.revealedAt, pairs.id)
        .limit(1);

      if (pendingReveals.length > 0) {
        return pendingReveals[0].pair;
      }
    }

    const strategyOrder =
      resolved.queueStrategy === "balanced_n_rater"
        ? sql`COUNT(${votes.id}), RANDOM()`
        : resolved.queueStrategy === "uncertainty_first"
          ? sql`COALESCE(${pairs.llmConfidence}, 0.5) ASC, COUNT(${votes.id}), RANDOM()`
          : resolved.queueStrategy === "disputed_first"
            ? sql`CASE WHEN ${pairs.evidenceStatus} = 'disputed' THEN 0 ELSE 1 END, COUNT(${votes.id}), RANDOM()`
            : sql`
                CASE
                  WHEN COUNT(${votes.id}) = 0 THEN 0
                  WHEN ${pairs.llmConfidence} < 0.7 AND COUNT(${votes.id}) < 3 THEN 1
                  WHEN ${pairs.evidenceStatus} = 'disputed' THEN 2
                  ELSE 3
                END,
                COUNT(${votes.id}),
                RANDOM()
              `;

    // Normal review queue excludes warmup items and deprecated items, while blending hidden sentinels.
    const pairsWithVoteCounts = await db
      .select({
        pair: pairs,
        voteCount: sql<number>`COALESCE(COUNT(${votes.id}), 0)::int`,
      })
      .from(pairs)
      .leftJoin(votes, and(eq(pairs.id, votes.pairId), eq(votes.isActive, true)))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          not(eq(pairs.evidenceStatus, "deprecated")),
          notExcluded,
        ),
      )
      .groupBy(pairs.id)
      .orderBy(strategyOrder)
      .limit(1);

    if (pairsWithVoteCounts.length === 0) {
      return null;
    }

    return pairsWithVoteCounts[0].pair;
  }

  async getPairsCount(campaignId: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          not(eq(pairs.evidenceStatus, "deprecated")),
        ),
      );
    return Number(result?.count ?? 0);
  }

  async getReviewedPairsCount(campaignId: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`COUNT(DISTINCT ${pairs.id})::int` })
      .from(pairs)
      .innerJoin(votes, eq(pairs.id, votes.pairId))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          not(eq(pairs.evidenceStatus, "deprecated")),
          eq(votes.isActive, true),
          eq(votes.isWarmup, false),
        ),
      );
    return Number(result?.count ?? 0);
  }

  async getCampaignProgress(campaignId: string): Promise<{ reviewed: number; total: number }> {
    const total = await this.getPairsCount(campaignId);
    const reviewed = await this.getReviewedPairsCount(campaignId);
    return { reviewed, total };
  }

  // Votes
  private async fitCampaignDawidSkene(
    executor: Pick<typeof db, "select">,
    campaignId: string,
    resolved: ResolvedCampaignConfig,
  ): Promise<Map<string, ItemPosterior>> {
    const campaignVotes = await executor
      .select({ vote: votes })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(votes.isActive, true),
          eq(votes.isWarmup, false),
        ),
      );
    const obs = campaignVotes
      .map(({ vote: v }) => {
        if (resolved.scoring.mode === "candidate_selection" && v.scoreCandidate) {
          if (v.scoreCandidate.disposition === "unsure") return null;
          const cat =
            v.scoreCandidate.disposition === "selected" && v.scoreCandidate.selectedId
              ? `selected:${v.scoreCandidate.selectedId}`
              : v.scoreCandidate.disposition;
          return { itemId: v.pairId, userId: v.userId, category: cat };
        }
        const polarity = voteToPolarity(v, resolved);
        if (polarity === null) return null;
        return {
          itemId: v.pairId,
          userId: v.userId,
          category: polarity ? "positive" : "negative",
        };
      })
      .filter((x): x is { itemId: string; userId: string; category: string } => x !== null);
    const summary = runDawidSkene(obs);
    return new Map(summary.itemPosteriors.map((p) => [p.itemId, p]));
  }

  /**
   * Cast a vote: immutable create-or-supersede + evidence-status recompute atomically.
   */
  async castVote(
    pairId: string,
    userId: string,
    voteData: Pick<
      InsertVote,
      | "scoreBinary"
      | "scoreNumeric"
      | "scorePartition"
      | "scoreExclusion"
      | "scoreCandidate"
      | "scoreSssom"
      | "scoreCertificate"
      | "reasonCodes"
      | "initialVote"
      | "revealedAiAt"
      | "isWarmup"
      | "scoringMode"
      | "expertSelectedCode"
      | "reviewerNotes"
    >,
    config: CampaignConfig,
  ): Promise<{ vote: Vote; evidenceStatus: EvidenceStatus }> {
    const resolved = resolveCampaignConfig(config);
    return withTransactionRetry(() =>
      db.transaction(async (tx) => {
        if (!isPgliteDb) {
          await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
        }

        const [targetPair] = await tx
          .select({ campaignId: pairs.campaignId })
          .from(pairs)
          .where(eq(pairs.id, pairId));

        // Lock campaign row first when using campaign-wide Dawid-Skene fit so
        // concurrent votes cannot acquire pair locks in conflicting orders.
        if (resolved.consensus.method === "dawid_skene" && targetPair) {
          await tx.execute(
            sql`SELECT 1 FROM ${campaigns} WHERE ${campaigns.id} = ${targetPair.campaignId} FOR UPDATE`,
          );
        }

        await tx.execute(sql`SELECT 1 FROM ${pairs} WHERE ${pairs.id} = ${pairId} FOR UPDATE`);

        const existingActive = await tx
          .select({ id: votes.id })
          .from(votes)
          .where(and(eq(votes.pairId, pairId), eq(votes.userId, userId), eq(votes.isActive, true)));

        const [created] = await tx
          .insert(votes)
          .values({ pairId, userId, ...voteData, isActive: true })
          .returning();

        if (existingActive.length > 0) {
          await tx
            .update(votes)
            .set({ supersededBy: created.id, isActive: false, updatedAt: new Date() })
            .where(inArray(votes.id, existingActive.map((v) => v.id)));
        }

        if (resolved.consensus.method === "dawid_skene" && targetPair) {
          const posteriorMap = await this.fitCampaignDawidSkene(tx, targetPair.campaignId, resolved);
          const affectedPairs = await tx
            .select({ id: pairs.id })
            .from(pairs)
            .where(
              and(
                eq(pairs.campaignId, targetPair.campaignId),
                eq(pairs.isWarmup, false),
                eq(pairs.isSentinel, false),
                not(eq(pairs.evidenceStatus, "deprecated")),
              ),
            )
            .orderBy(pairs.id);

          let currentStatus: EvidenceStatus | null = null;
          for (const { id: affectedId } of affectedPairs) {
            const st = await recomputeEvidenceStatusTx(tx, affectedId, resolved, {
              dawidSkenePosterior: posteriorMap.get(affectedId) ?? null,
            });
            if (affectedId === pairId) {
              currentStatus = st;
            }
          }
          if (currentStatus === null) {
            currentStatus = await recomputeEvidenceStatusTx(tx, pairId, resolved, {
              dawidSkenePosterior: posteriorMap.get(pairId) ?? null,
            });
          }
          return { vote: created, evidenceStatus: currentStatus };
        }

        const evidenceStatus = await recomputeEvidenceStatusTx(tx, pairId, resolved);
        return { vote: created, evidenceStatus };
      }),
    );
  }

  async getVotesByPair(pairId: string): Promise<Vote[]> {
    // Active votes only — superseded rows are history (see EXCEPTION lists for
    // the chain-returning readers getUserVotes / getPairDetails).
    return db
      .select()
      .from(votes)
      .where(and(eq(votes.pairId, pairId), eq(votes.isActive, true)));
  }

  async hasUserVotedOnPair(pairId: string, userId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: votes.id })
      .from(votes)
      .where(and(eq(votes.pairId, pairId), eq(votes.userId, userId)))
      .limit(1);
    return !!row;
  }

  async getUserVotes(userId: string): Promise<(Vote & { pair: Pair })[]> {
    const result = await db
      .select()
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(eq(votes.userId, userId))
      .orderBy(desc(votes.createdAt));
    
    return result.map(row => ({
      ...row.votes,
      pair: row.pairs,
    }));
  }

  async getUserVotesCount(userId: string): Promise<number> {
    const [result] = await db
      .select({ count: count() })
      .from(votes)
      .where(and(eq(votes.userId, userId), eq(votes.isActive, true)));
    return result?.count || 0;
  }

  async getUserVotesPerCampaign(userId: string): Promise<{ campaignId: string; campaignName: string; voteCount: number }[]> {
    const result = await db
      .select({
        campaignId: campaigns.id,
        campaignName: campaigns.name,
        voteCount: sql<number>`COUNT(${votes.id})::int`,
      })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .innerJoin(campaigns, eq(pairs.campaignId, campaigns.id))
      .where(and(eq(votes.userId, userId), eq(votes.isActive, true)))
      .groupBy(campaigns.id, campaigns.name);
    
    return result;
  }

  async getUserRecentActivity(userId: string, days: number): Promise<{ date: string; count: number }[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    const result = await db
      .select({
        date: sql<string>`DATE(${votes.createdAt})::text`,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(votes)
      .where(and(eq(votes.userId, userId), gte(votes.createdAt, startDate), eq(votes.isActive, true)))
      .groupBy(sql`DATE(${votes.createdAt})`)
      .orderBy(sql`DATE(${votes.createdAt})`);
    
    return result;
  }

  async getUserAgreementRate(userId: string): Promise<number | null> {
    // Calculate agreement rate: how often user's vote matches the majority
    const userVotesWithConsensus = await db
      .select({
        userVote: votes.scoreBinary,
        pairId: votes.pairId,
      })
      .from(votes)
      .where(and(eq(votes.userId, userId), eq(votes.isActive, true)));

    if (userVotesWithConsensus.length === 0) return null;

    let agreements = 0;
    let comparablePairs = 0;

    for (const uv of userVotesWithConsensus) {
      // Get all votes for this pair
      const pairVotes = await db
        .select({ scoreBinary: votes.scoreBinary })
        .from(votes)
        .where(and(eq(votes.pairId, uv.pairId), eq(votes.isActive, true)));
      
      if (pairVotes.length < 2) continue; // Need at least 2 votes to compare
      
      // Only count definitive votes (match or no_match) for consensus
      const definitiveVotes = pairVotes.filter(v => v.scoreBinary === "match" || v.scoreBinary === "no_match");
      if (definitiveVotes.length < 2) continue;
      
      const positiveVotes = definitiveVotes.filter(v => v.scoreBinary === "match").length;
      const consensusIsMatch = positiveVotes > definitiveVotes.length / 2;
      
      // Compare user's vote to consensus (only if user's vote is definitive)
      const userVoteIsMatch = uv.userVote === "match";
      const userVoteIsNoMatch = uv.userVote === "no_match";
      
      if (!userVoteIsMatch && !userVoteIsNoMatch) continue; // Skip unsure votes
      
      if ((userVoteIsMatch && consensusIsMatch) || (userVoteIsNoMatch && !consensusIsMatch)) {
        agreements++;
      }
      comparablePairs++;
    }

    return comparablePairs > 0 ? agreements / comparablePairs : null;
  }

  async getUserStats(userId: string): Promise<UserStats> {
    const totalVotes = await this.getUserVotesCount(userId);
    const votesPerCampaign = await this.getUserVotesPerCampaign(userId);
    const agreementRate = await this.getUserAgreementRate(userId);
    const recentActivity = await this.getUserRecentActivity(userId, 30);
    
    return {
      totalVotes,
      votesPerCampaign,
      agreementRate,
      recentActivity,
    };
  }

  // Skipped pairs
  async skipPair(pairId: string, userId: string): Promise<void> {
    await db.insert(skippedPairs).values({ pairId, userId }).onConflictDoNothing();
  }

  async joinCampaign(campaignId: string, userId: string): Promise<void> {
    // Idempotent on repeat link-opens (composite unique on campaign_id, user_id).
    // Joins create a 'participant' — set explicitly (don't rely on the column
    // default) so intent is legible and never demote an existing owner.
    await db
      .insert(campaignMemberships)
      .values({ campaignId, userId, role: "participant" })
      .onConflictDoNothing();
  }

  async getJoinedCampaignIds(userId: string): Promise<string[]> {
    const rows = await db
      .select({ campaignId: campaignMemberships.campaignId })
      .from(campaignMemberships)
      .where(eq(campaignMemberships.userId, userId));
    return rows.map((r) => r.campaignId);
  }

  // Visibility now equals membership (owner ∪ participant). Thin alias over
  // getJoinedCampaignIds to avoid churn in existing callers.
  async getVisibleCampaignIds(userId: string): Promise<string[]> {
    return this.getJoinedCampaignIds(userId);
  }

  async getCampaignRoster(campaignId: string): Promise<{ userId: string; email: string; displayName: string | null; role: MembershipRole; joinedAt: Date }[]> {
    // Membership-derived (NOT vote-derived) — includes reviewers who joined but
    // haven't voted yet, which the analytics Reviewers tab cannot show. Now
    // carries `role` so the Members dialog can render owner vs participant.
    return db
      .select({
        userId: campaignMemberships.userId,
        email: users.email,
        displayName: users.displayName,
        role: campaignMemberships.role,
        joinedAt: campaignMemberships.joinedAt,
      })
      .from(campaignMemberships)
      .innerJoin(users, eq(campaignMemberships.userId, users.id))
      .where(eq(campaignMemberships.campaignId, campaignId))
      .orderBy(desc(campaignMemberships.joinedAt));
  }

  // Point-check for the campaign-access guard: does this user have a membership
  // in this campaign, and with what role?
  async getCampaignMembership(campaignId: string, userId: string): Promise<{ role: MembershipRole } | null> {
    const [row] = await db
      .select({ role: campaignMemberships.role })
      .from(campaignMemberships)
      .where(and(eq(campaignMemberships.campaignId, campaignId), eq(campaignMemberships.userId, userId)));
    return row ?? null;
  }

  // Resolve the owning campaign of a pair (for pairParam-sourced guards).
  async getCampaignIdForPair(pairId: string): Promise<string | null> {
    const [row] = await db
      .select({ campaignId: pairs.campaignId })
      .from(pairs)
      .where(eq(pairs.id, pairId));
    return row?.campaignId ?? null;
  }

  // Resolve the owning campaign of a vote (votes → pairs.campaignId). No
  // voteId-keyed routes exist today, but the resolver keeps the guard total.
  async getCampaignIdForVote(voteId: string): Promise<string | null> {
    const [row] = await db
      .select({ campaignId: pairs.campaignId })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(eq(votes.id, voteId));
    return row?.campaignId ?? null;
  }

  // Reviewer home list: campaigns the user can see, each tagged with the caller's
  // membership role. Composes getCampaignsWithStats (filtered to the visible ids)
  // rather than duplicating the stats query.
  async listCampaignsForUser(userId: string): Promise<CampaignWithViewerRole[]> {
    const memberships = await db
      .select({ campaignId: campaignMemberships.campaignId, role: campaignMemberships.role })
      .from(campaignMemberships)
      .where(eq(campaignMemberships.userId, userId));
    if (memberships.length === 0) return [];
    const roleByCampaign = new Map(memberships.map((m) => [m.campaignId, m.role]));
    const stats = await this.getCampaignsWithStats(Array.from(roleByCampaign.keys()));
    return stats.map((c) => ({ ...c, viewerRole: roleByCampaign.get(c.id) ?? null }));
  }

  // Add (or promote to) owner. Upsert so an existing participant is promoted and
  // a brand-new co-owner row is inserted.
  async addCampaignOwner(campaignId: string, userId: string): Promise<void> {
    await db
      .insert(campaignMemberships)
      .values({ campaignId, userId, role: "owner" })
      .onConflictDoUpdate({
        target: [campaignMemberships.campaignId, campaignMemberships.userId],
        set: { role: "owner" },
      });
  }

  async countCampaignOwners(campaignId: string): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(campaignMemberships)
      .where(and(eq(campaignMemberships.campaignId, campaignId), eq(campaignMemberships.role, "owner")));
    return row?.count ?? 0;
  }

  // Remove a member. Enforces the ≥1-owner invariant: refuses to remove the last
  // owner. Returns a discriminated result so the route can map to 404/409.
  //
  // The count-then-delete MUST be atomic. Without serialization, two owners
  // removing each other concurrently both COUNT 2 owners before either DELETE
  // commits, both pass the `owners <= 1` guard, and both delete — leaving the
  // campaign with zero owners (invariant violated). We take a FOR UPDATE row lock
  // on the parent campaign up front: a single, deterministic lock point (no
  // deadlock) that serializes all membership mutations for one campaign. The
  // second remover blocks until the first commits, then re-reads the reduced
  // owner count and is refused. Bounded lock_timeout + retry mirrors castVote so
  // transient contention doesn't fail the request hard.
  async removeCampaignParticipant(campaignId: string, userId: string): Promise<{ removed: boolean; reason?: "last_owner" | "not_found" }> {
    return withTransactionRetry(() =>
      db.transaction(async (tx) => {
        if (!isPgliteDb) {
          await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
        }
        // Serialize concurrent membership mutations for this campaign.
        await tx.execute(sql`SELECT 1 FROM ${campaigns} WHERE ${campaigns.id} = ${campaignId} FOR UPDATE`);

        const [membership] = await tx
          .select({ role: campaignMemberships.role })
          .from(campaignMemberships)
          .where(and(eq(campaignMemberships.campaignId, campaignId), eq(campaignMemberships.userId, userId)));
        if (!membership) return { removed: false, reason: "not_found" as const };

        if (membership.role === "owner") {
          const [row] = await tx
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(campaignMemberships)
            .where(and(eq(campaignMemberships.campaignId, campaignId), eq(campaignMemberships.role, "owner")));
          if ((row?.count ?? 0) <= 1) return { removed: false, reason: "last_owner" as const };
        }

        await tx
          .delete(campaignMemberships)
          .where(and(eq(campaignMemberships.campaignId, campaignId), eq(campaignMemberships.userId, userId)));
        return { removed: true };
      }),
    );
  }

  // Allowed domains
  async isDomainAllowed(domain: string): Promise<boolean> {
    const [result] = await db
      .select()
      .from(allowedDomains)
      .where(eq(allowedDomains.domain, domain.toLowerCase()));
    return !!result;
  }

  async getAllowedDomains(): Promise<AllowedDomain[]> {
    return db.select().from(allowedDomains).orderBy(allowedDomains.domain);
  }

  async addAllowedDomain(domainData: InsertAllowedDomain): Promise<AllowedDomain> {
    const [domain] = await db
      .insert(allowedDomains)
      .values({ ...domainData, domain: domainData.domain.toLowerCase() })
      .returning();
    return domain;
  }

  async removeAllowedDomain(domain: string): Promise<void> {
    await db.delete(allowedDomains).where(eq(allowedDomains.domain, domain.toLowerCase()));
  }

  // Admin stats
  async getAdminStats() {
    const [userCount] = await db.select({ count: count() }).from(users);
    const [campaignCount] = await db.select({ count: count() }).from(campaigns);
    const [voteCount] = await db.select({ count: count() }).from(votes).where(eq(votes.isActive, true));
    const [activeCount] = await db
      .select({ count: count() })
      .from(campaigns)
      .where(eq(campaigns.status, "active"));
    const recentUsers = await this.getRecentUsers(5);

    return {
      totalUsers: userCount?.count || 0,
      totalCampaigns: campaignCount?.count || 0,
      totalVotes: voteCount?.count || 0,
      activeCampaigns: activeCount?.count || 0,
      recentUsers,
    };
  }

  // Export
  async getCampaignExportData(campaignId: string) {
    const campaignPairs = await db
      .select()
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
        ),
      );

    const result = [];
    for (const pair of campaignPairs) {
      const pairVotes = await this.getVotesByPair(pair.id); // active votes only
      const positiveVotes = pairVotes.filter(v => v.scoreBinary === "match").length;
      const positiveRate = pairVotes.length > 0 ? positiveVotes / pairVotes.length : null;
      const [totalRow] = await db
        .select({ c: count() })
        .from(votes)
        .where(eq(votes.pairId, pair.id));

      result.push({
        pair,
        votes: pairVotes,
        positiveRate,
        totalVoteCount: Number(totalRow?.c ?? 0),
      });
    }

    return result;
  }

  async getCampaignResults(campaignId: string, options: {
    page: number;
    limit: number;
    search?: string;
    consensus?: "match" | "no_match" | "disagreement" | "unreviewed" | null;
    minVotes?: number;
    maxVotes?: number;
  }) {
    const { page, limit, search, consensus, minVotes, maxVotes } = options;
    const offset = (page - 1) * limit;

    // Exclude calibration warmup and hidden sentinel items from stakeholder results.
    const allPairs = await db
      .select({
        pair: pairs,
        voteCount: sql<number>`COALESCE(COUNT(DISTINCT ${votes.id}), 0)::int`,
        positiveVotes: sql<number>`COALESCE(SUM(CASE WHEN ${votes.scoreBinary} = 'match' THEN 1 ELSE 0 END), 0)::int`,
        negativeVotes: sql<number>`COALESCE(SUM(CASE WHEN ${votes.scoreBinary} = 'no_match' THEN 1 ELSE 0 END), 0)::int`,
        meanScore: sql<number | null>`AVG(${votes.scoreNumeric})::float`,
        skipCount: sql<number>`COALESCE(COUNT(DISTINCT ${skippedPairs.id}), 0)::int`,
      })
      .from(pairs)
      .leftJoin(votes, and(eq(pairs.id, votes.pairId), eq(votes.isActive, true)))
      .leftJoin(skippedPairs, eq(pairs.id, skippedPairs.pairId))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
        ),
      )
      .groupBy(pairs.id)
      .orderBy(desc(pairs.createdAt));

    let filteredPairs = allPairs.map(row => ({
      pair: row.pair,
      voteCount: row.voteCount,
      positiveVotes: row.positiveVotes,
      negativeVotes: row.negativeVotes,
      meanScore: row.meanScore,
      skipCount: row.skipCount,
      positiveRate: row.voteCount > 0 ? row.positiveVotes / row.voteCount : null,
    }));

    if (search) {
      const searchLower = search.toLowerCase();
      filteredPairs = filteredPairs.filter(
        row =>
          row.pair.sourceText.toLowerCase().includes(searchLower) ||
          (row.pair.targetText ?? "").toLowerCase().includes(searchLower) ||
          row.pair.sourceId.toLowerCase().includes(searchLower) ||
          (row.pair.targetId ?? "").toLowerCase().includes(searchLower)
      );
    }

    if (consensus) {
      filteredPairs = filteredPairs.filter(row => {
        const status = row.pair.evidenceStatus;
        if (consensus === "unreviewed") return status === "unreviewed";
        if (consensus === "match") return status === "expert_confirmed";
        if (consensus === "no_match") return status === "expert_rejected";
        if (consensus === "disagreement") return status === "disputed";
        if ((consensus as string) === "deprecated") return status === "deprecated";
        return true;
      });
    }

    // Vote count filters
    if (minVotes !== undefined) {
      filteredPairs = filteredPairs.filter(row => row.voteCount >= minVotes);
    }
    if (maxVotes !== undefined) {
      filteredPairs = filteredPairs.filter(row => row.voteCount <= maxVotes);
    }

    const total = filteredPairs.length;
    const totalPages = Math.ceil(total / limit);
    const paginatedPairs = filteredPairs.slice(offset, offset + limit);

    return {
      pairs: paginatedPairs,
      total,
      page,
      totalPages,
    };
  }

  async getPairDetails(pairId: string) {
    const [pair] = await db.select().from(pairs).where(eq(pairs.id, pairId));
    if (!pair) return null;

    const pairVotes = await db
      .select({
        vote: votes,
        user: {
          id: users.id,
          email: users.email,
          displayName: users.displayName,
        },
      })
      .from(votes)
      .innerJoin(users, eq(votes.userId, users.id))
      .where(eq(votes.pairId, pairId))
      .orderBy(desc(votes.createdAt));

    const [skipResult] = await db
      .select({ count: count() })
      .from(skippedPairs)
      .where(eq(skippedPairs.pairId, pairId));

    return {
      pair,
      votes: pairVotes.map(row => ({
        ...row.vote,
        user: row.user,
      })),
      skipCount: skipResult?.count || 0,
    };
  }
  
  async executeReadOnlyQuery(sqlQuery: string): Promise<{ columns: string[]; rows: Record<string, unknown>[] }> {
    const result = await db.execute(sql.raw(sqlQuery));
    if (!result.rows || result.rows.length === 0) {
      return { columns: [], rows: [] };
    }
    const columns = result.fields?.map((f: { name: string }) => f.name) || Object.keys(result.rows[0] || {});
    return {
      columns,
      rows: result.rows as Record<string, unknown>[],
    };
  }
  
  async getImportTemplates(): Promise<ImportTemplate[]> {
    return db.select().from(importTemplates).orderBy(desc(importTemplates.createdAt));
  }
  
  async getImportTemplate(id: string): Promise<ImportTemplate | undefined> {
    const [template] = await db.select().from(importTemplates).where(eq(importTemplates.id, id));
    return template;
  }
  
  async createImportTemplate(template: InsertImportTemplate): Promise<ImportTemplate> {
    const [created] = await db.insert(importTemplates).values(template).returning();
    return created;
  }
  
  async deleteImportTemplate(id: string): Promise<void> {
    await db.delete(importTemplates).where(eq(importTemplates.id, id));
  }
  
  async calculateKrippendorffAlpha(campaignId: string): Promise<{
    alpha: number | null;
    raterCount: number;
    pairCount: number;
    voteCount: number;
  }> {
    const config = await this.getCampaignConfig(campaignId);
    const campaignVotes = await db
      .select({
        pairId: votes.pairId,
        userId: votes.userId,
        scoringMode: votes.scoringMode,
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
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
          not(eq(pairs.evidenceStatus, "deprecated")),
          eq(votes.isActive, true),
          eq(votes.isWarmup, false),
        ),
      );

    if (campaignVotes.length === 0) {
      return { alpha: null, raterCount: 0, pairCount: 0, voteCount: 0 };
    }

    const res = computeScaleAwareAlpha(campaignVotes, config.scoring.mode, {
      includeUnsureInAlpha: config.consensus.includeUnsureInAlpha,
      bootstrapResamples: 0,
    });
    const raters = new Set(campaignVotes.map((v) => v.userId));
    const pairIds = new Set(campaignVotes.map((v) => v.pairId));
    return {
      alpha: res.value,
      raterCount: raters.size,
      pairCount: pairIds.size,
      voteCount: campaignVotes.length,
    };
  }
  
  async getCampaignAnalyticsSummary(visibleCampaignIds?: string[]): Promise<{
    id: string;
    name: string;
    status: string;
    totalPairs: number;
    reviewedPairs: number;
    completionPercent: number;
    totalVotes: number;
    uniqueReviewers: number;
    avgVotesPerPair: number;
    alpha: number | null;
    disagreementCount: number;
    daysSinceLastActivity: number | null;
  }[]> {
    // Route-guard alone is insufficient here — this endpoint aggregates ACROSS
    // campaigns. Restrict to the caller's visible set (reviewers); admins pass
    // undefined for all. Empty array = no visible campaigns → empty result.
    if (visibleCampaignIds && visibleCampaignIds.length === 0) return [];
    const allCampaigns = await this.getCampaignsWithStats(visibleCampaignIds);
    const result = [];
    
    for (const campaign of allCampaigns) {
      const campaignVotes = await db
        .select({ userId: votes.userId, pairId: votes.pairId, scoreBinary: votes.scoreBinary, scoringMode: votes.scoringMode, createdAt: votes.createdAt })
        .from(votes)
        .innerJoin(pairs, eq(votes.pairId, pairs.id))
        .where(
          and(
            eq(pairs.campaignId, campaign.id),
            eq(pairs.isWarmup, false),
            eq(pairs.isSentinel, false),
            eq(votes.isActive, true),
            eq(votes.isWarmup, false),
          ),
        );
      
      const uniqueReviewers = new Set(campaignVotes.map(v => v.userId)).size;
      const reviewedPairs = new Set(campaignVotes.map(v => v.pairId)).size;
      const avgVotesPerPair = reviewedPairs > 0 ? Math.round((campaignVotes.length / reviewedPairs) * 10) / 10 : 0;
      
      // R12: disagreement = pairs whose stored evidenceStatus is 'disputed'
      // (engine-computed, covers binary and numeric). No threshold recompute here.
      const [disputed] = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(pairs)
        .where(
          and(
            eq(pairs.campaignId, campaign.id),
            eq(pairs.isWarmup, false),
            eq(pairs.isSentinel, false),
            eq(pairs.evidenceStatus, "disputed"),
          ),
        );
      const disagreementCount = disputed?.count ?? 0;
      
      const alpha = await this.calculateKrippendorffAlpha(campaign.id);
      
      let daysSinceLastActivity: number | null = null;
      if (campaignVotes.length > 0) {
        const latestVote = campaignVotes.reduce((latest, v) => 
          v.createdAt > latest ? v.createdAt : latest, campaignVotes[0].createdAt);
        daysSinceLastActivity = Math.floor((Date.now() - new Date(latestVote).getTime()) / (1000 * 60 * 60 * 24));
      }
      
      result.push({
        id: campaign.id,
        name: campaign.name,
        status: campaign.status,
        totalPairs: campaign.totalPairs || 0,
        reviewedPairs,
        completionPercent: campaign.totalPairs ? Math.round((reviewedPairs / campaign.totalPairs) * 100) : 0,
        totalVotes: campaignVotes.length,
        uniqueReviewers,
        avgVotesPerPair,
        alpha: alpha.alpha,
        disagreementCount,
        daysSinceLastActivity,
      });
    }
    
    return result;
  }
  
  async getVoteDistribution(campaignId: string): Promise<VoteDistributionResult> {
    const campaignVotes = await db
      .select({
        scoringMode: votes.scoringMode,
        scoreBinary: votes.scoreBinary,
        scoreNumeric: votes.scoreNumeric,
        scorePartition: votes.scorePartition,
        scoreExclusion: votes.scoreExclusion,
        scoreCandidate: votes.scoreCandidate,
        scoreSssom: votes.scoreSssom,
        scoreCertificate: votes.scoreCertificate,
        isWarmup: votes.isWarmup,
        createdAt: votes.createdAt,
      })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
          eq(votes.isActive, true),
          eq(votes.isWarmup, false),
        ),
      );

    return summarizeVoteDistribution(campaignVotes);
  }
  
  async getReviewerStats(campaignId: string): Promise<{
    userId: string;
    email: string;
    displayName: string | null;
    totalVotes: number;
    activityLast7Days: number[];
    agreementRate: number | null;
    positiveRate: number | null;
    avgTimeSeconds: number | null;
    skipCount: number;
    flags: string[];
  }[]> {
    const campaignVotes = await db
      .select({
        id: votes.id,
        pairId: votes.pairId,
        userId: votes.userId,
        scoreBinary: votes.scoreBinary,
        scoringMode: votes.scoringMode,
        createdAt: votes.createdAt,
      })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(and(eq(pairs.campaignId, campaignId), eq(votes.isActive, true)));

    const usersData = await db.select().from(users);
    const userMap = new Map(usersData.map(u => [u.id, u]));
    
    const skipsData = await db
      .select({ userId: skippedPairs.userId, pairId: skippedPairs.pairId })
      .from(skippedPairs)
      .innerJoin(pairs, eq(skippedPairs.pairId, pairs.id))
      .where(eq(pairs.campaignId, campaignId));
    
    const skipsByUser = new Map<string, number>();
    skipsData.forEach(s => {
      skipsByUser.set(s.userId, (skipsByUser.get(s.userId) || 0) + 1);
    });
    
    const binaryVotes = campaignVotes.filter(v => v.scoringMode === "binary");
    
    const pairConsensus = new Map<string, boolean>();
    const pairVotes = new Map<string, { positive: number; negative: number }>();
    binaryVotes.forEach(v => {
      if (!pairVotes.has(v.pairId)) {
        pairVotes.set(v.pairId, { positive: 0, negative: 0 });
      }
      const counts = pairVotes.get(v.pairId)!;
      if (v.scoreBinary === "match") counts.positive++;
      else if (v.scoreBinary === "no_match") counts.negative++;
      // Note: "unsure" votes are not counted as positive or negative
    });
    pairVotes.forEach((counts, pairId) => {
      pairConsensus.set(pairId, counts.positive > counts.negative);
    });
    
    const userStats = new Map<string, {
      votes: typeof campaignVotes;
      binaryVotes: typeof binaryVotes;
      positiveCount: number;
      agreementCount: number;
    }>();
    
    campaignVotes.forEach(v => {
      if (!userStats.has(v.userId)) {
        userStats.set(v.userId, { votes: [], binaryVotes: [], positiveCount: 0, agreementCount: 0 });
      }
      const stats = userStats.get(v.userId)!;
      stats.votes.push(v);
      
      if (v.scoringMode === "binary") {
        stats.binaryVotes.push(v);
        if (v.scoreBinary === "match") stats.positiveCount++;
        
        const consensus = pairConsensus.get(v.pairId);
        // For agreement: compare whether vote matches consensus (only definitive votes count)
        const voteIsPositive = v.scoreBinary === "match" ? true : v.scoreBinary === "no_match" ? false : null;
        if (consensus !== undefined && voteIsPositive !== null && voteIsPositive === consensus) {
          stats.agreementCount++;
        }
      }
    });
    
    const now = new Date();
    const result = [];
    
    for (const [userId, stats] of Array.from(userStats.entries())) {
      const user = userMap.get(userId);
      if (!user) continue;
      
      const activityLast7Days: number[] = [];
      for (let i = 6; i >= 0; i--) {
        const day = new Date(now);
        day.setDate(day.getDate() - i);
        const dayStr = day.toISOString().split('T')[0];
        const count = stats.votes.filter((v: { createdAt: Date }) => 
          new Date(v.createdAt).toISOString().split('T')[0] === dayStr
        ).length;
        activityLast7Days.push(count);
      }
      
      const totalVotes = stats.votes.length;
      const binaryCount = stats.binaryVotes.length;
      const positiveRate = binaryCount >= 5 ? Math.round((stats.positiveCount / binaryCount) * 100) : null;
      const agreementRate = binaryCount >= 5 ? Math.round((stats.agreementCount / binaryCount) * 100) : null;
      const skipCount = skipsByUser.get(userId) || 0;
      
      const flags: string[] = [];
      if (positiveRate !== null && agreementRate !== null) {
        if (agreementRate < 75) flags.push("low_agreement");
        if (positiveRate > 85) flags.push("high_positive_bias");
        if (positiveRate < 35) flags.push("high_negative_bias");
      }
      
      result.push({
        userId,
        email: user.email,
        displayName: user.displayName,
        totalVotes,
        activityLast7Days,
        agreementRate,
        positiveRate,
        avgTimeSeconds: null,
        skipCount,
        flags,
      });
    }
    
    return result.sort((a, b) => b.totalVotes - a.totalVotes);
  }
  
  async getHighDisagreementPairs(campaignId: string, limit: number = 50): Promise<{
    pair: Pair;
    voteCount: number;
    positiveVotes: number;
    negativeVotes: number;
    positiveRate: number;
    numericScores: number[];
    numericMean: number | null;
    numericStdDev: number | null;
    reviewerNotes: { note: string; scoreBinary: Vote["scoreBinary"]; scoreNumeric: number | null }[];
  }[]> {
    const campaignPairs = await db
      .select()
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
        ),
      );
    const pairMap = new Map(campaignPairs.map(p => [p.id, p]));

    const allVotes = await db
      .select()
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(and(eq(pairs.campaignId, campaignId), eq(votes.isActive, true)));

    const pairStats = new Map<string, {
      positiveVotes: number;
      negativeVotes: number;
      numericScores: number[];
      // Reviewer notes are the qualitative reasoning behind a vote. We keep each
      // note with the score it accompanied so the UI can show which "side" of a
      // disputed pair the comment came from (e.g. a match-voter's rationale vs a
      // no_match-voter's).
      reviewerNotes: { note: string; scoreBinary: Vote["scoreBinary"]; scoreNumeric: number | null }[];
    }>();

    allVotes.forEach(({ votes: v }) => {
      if (!pairStats.has(v.pairId)) {
        pairStats.set(v.pairId, { positiveVotes: 0, negativeVotes: 0, numericScores: [], reviewerNotes: [] });
      }
      const stats = pairStats.get(v.pairId)!;
      if (v.scoringMode === "binary") {
        if (v.scoreBinary === "match") stats.positiveVotes++;
        else if (v.scoreBinary === "no_match") stats.negativeVotes++;
        // Note: "unsure" votes are not counted as positive or negative
      }
      if (v.scoreNumeric) stats.numericScores.push(v.scoreNumeric);
      const note = v.reviewerNotes?.trim();
      if (note) {
        stats.reviewerNotes.push({ note, scoreBinary: v.scoreBinary, scoreNumeric: v.scoreNumeric });
      }
    });
    
    const result = [];
    for (const [pairId, stats] of Array.from(pairStats.entries())) {
      const pair = pairMap.get(pairId);
      if (!pair) continue;
      // R12: "high disagreement" = stored evidenceStatus 'disputed' (engine-computed).
      if (pair.evidenceStatus !== "disputed") continue;

      const voteCount = stats.positiveVotes + stats.negativeVotes;
      const positiveRate = voteCount > 0 ? Math.round((stats.positiveVotes / voteCount) * 100) : 0;
      
      let numericMean: number | null = null;
      let numericStdDev: number | null = null;
      if (stats.numericScores.length > 0) {
        numericMean = Math.round((stats.numericScores.reduce((a: number, b: number) => a + b, 0) / stats.numericScores.length) * 100) / 100;
        const variance = stats.numericScores.reduce((sum: number, s: number) => sum + Math.pow(s - numericMean!, 2), 0) / stats.numericScores.length;
        numericStdDev = Math.round(Math.sqrt(variance) * 100) / 100;
      }
      
      result.push({
        pair,
        voteCount,
        positiveVotes: stats.positiveVotes,
        negativeVotes: stats.negativeVotes,
        positiveRate,
        numericScores: stats.numericScores,
        numericMean,
        numericStdDev,
        reviewerNotes: stats.reviewerNotes,
      });
    }
    
    return result
      .sort((a, b) => Math.abs(50 - a.positiveRate) - Math.abs(50 - b.positiveRate))
      .slice(0, limit);
  }
  
  async getDisagreementByConfidence(campaignId: string): Promise<{
    bucket: string;
    totalPairs: number;
    disagreementCount: number;
    disagreementRate: number;
  }[]> {
    const campaignPairs = await db
      .select()
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
        ),
      );

    const buckets = [
      { name: "0.9-1.0", min: 0.9, max: 1.0 },
      { name: "0.8-0.9", min: 0.8, max: 0.9 },
      { name: "0.7-0.8", min: 0.7, max: 0.8 },
      { name: "0.6-0.7", min: 0.6, max: 0.7 },
      { name: "<0.6", min: 0, max: 0.6 },
    ];
    
    const result = buckets.map(bucket => {
      const pairsInBucket = campaignPairs.filter(p => {
        const conf = p.llmConfidence || 0;
        return conf >= bucket.min && conf < bucket.max;
      });
      
      // R12: disagreement = stored evidenceStatus 'disputed' (engine-computed).
      const disagreementCount = pairsInBucket.filter(p => p.evidenceStatus === "disputed").length;
      
      return {
        bucket: bucket.name,
        totalPairs: pairsInBucket.length,
        disagreementCount,
        disagreementRate: pairsInBucket.length > 0 ? Math.round((disagreementCount / pairsInBucket.length) * 100) : 0,
      };
    });
    
    return result;
  }
  
  async getSkipAnalysis(campaignId: string): Promise<{
    totalSkips: number;
    uniquePairsSkipped: number;
    skipRate: number;
    mostSkippedPairs: {
      pair: Pair;
      skipCount: number;
      voteCount: number;
    }[];
    skipsByReviewer: {
      userId: string;
      email: string;
      skipCount: number;
      skipRate: number;
    }[];
  }> {
    const campaignPairs = await db
      .select()
      .from(pairs)
      .where(
        and(
          eq(pairs.campaignId, campaignId),
          eq(pairs.isWarmup, false),
          eq(pairs.isSentinel, false),
        ),
      );
    const pairMap = new Map(campaignPairs.map(p => [p.id, p]));
    
    const skipsData = await db
      .select()
      .from(skippedPairs)
      .innerJoin(pairs, eq(skippedPairs.pairId, pairs.id))
      .where(eq(pairs.campaignId, campaignId));
    
    const votesData = await db
      .select({ pairId: votes.pairId, userId: votes.userId, id: votes.id })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(and(eq(pairs.campaignId, campaignId), eq(votes.isActive, true)));

    const usersData = await db.select().from(users);
    const userMap = new Map(usersData.map(u => [u.id, u]));
    
    const pairSkipCounts = new Map<string, number>();
    const pairVoteCounts = new Map<string, number>();
    const userSkipCounts = new Map<string, number>();
    const userVoteCounts = new Map<string, number>();
    
    skipsData.forEach(({ skipped_pairs: s }) => {
      pairSkipCounts.set(s.pairId, (pairSkipCounts.get(s.pairId) || 0) + 1);
      userSkipCounts.set(s.userId, (userSkipCounts.get(s.userId) || 0) + 1);
    });
    
    votesData.forEach(v => {
      pairVoteCounts.set(v.pairId, (pairVoteCounts.get(v.pairId) || 0) + 1);
      userVoteCounts.set(v.userId, (userVoteCounts.get(v.userId) || 0) + 1);
    });
    
    const mostSkippedPairs = Array.from(pairSkipCounts.entries())
      .map(([pairId, skipCount]) => ({
        pair: pairMap.get(pairId)!,
        skipCount,
        voteCount: pairVoteCounts.get(pairId) || 0,
      }))
      .filter(p => p.pair)
      .sort((a, b) => b.skipCount - a.skipCount)
      .slice(0, 20);
    
    const skipsByReviewer = Array.from(userSkipCounts.entries())
      .map(([userId, skipCount]) => {
        const user = userMap.get(userId);
        const userVotes = userVoteCounts.get(userId) || 0;
        return {
          userId,
          email: user?.email || "Unknown",
          skipCount,
          skipRate: userVotes + skipCount > 0 ? Math.round((skipCount / (userVotes + skipCount)) * 100) : 0,
        };
      })
      .sort((a, b) => b.skipCount - a.skipCount);
    
    const totalSkips = skipsData.length;
    const uniquePairsSkipped = pairSkipCounts.size;
    const totalReviewed = new Set(votesData.map(v => v.pairId)).size;
    const skipRate = totalReviewed + uniquePairsSkipped > 0 
      ? Math.round((uniquePairsSkipped / (totalReviewed + uniquePairsSkipped)) * 100)
      : 0;
    
    return {
      totalSkips,
      uniquePairsSkipped,
      skipRate,
      mostSkippedPairs,
      skipsByReviewer,
    };
  }
  
  async getVotesOverTime(campaignId?: string, visibleCampaignIds?: string[]): Promise<{
    date: string;
    count: number;
    cumulative: number;
  }[]> {
    let allVotes: { createdAt: Date }[];

    if (campaignId) {
      allVotes = await db
        .select({ createdAt: votes.createdAt })
        .from(votes)
        .innerJoin(pairs, eq(votes.pairId, pairs.id))
        .where(and(eq(pairs.campaignId, campaignId), eq(votes.isActive, true)));
    } else if (visibleCampaignIds) {
      // No campaignId → all-campaign aggregate; restrict to the caller's visible
      // set so a reviewer can't read cross-campaign totals. Empty = no data.
      if (visibleCampaignIds.length === 0) return [];
      allVotes = await db
        .select({ createdAt: votes.createdAt })
        .from(votes)
        .innerJoin(pairs, eq(votes.pairId, pairs.id))
        .where(and(inArray(pairs.campaignId, visibleCampaignIds), eq(votes.isActive, true)));
    } else {
      // Admin: unfiltered across all campaigns.
      allVotes = await db
        .select({ createdAt: votes.createdAt })
        .from(votes)
        .where(eq(votes.isActive, true));
    }

    const dayMap = new Map<string, number>();
    allVotes.forEach(v => {
      const dateStr = new Date(v.createdAt).toISOString().split('T')[0];
      dayMap.set(dateStr, (dayMap.get(dateStr) || 0) + 1);
    });
    
    const sortedDays = Array.from(dayMap.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));
    
    let cumulative = 0;
    return sortedDays.map(d => {
      cumulative += d.count;
      return { ...d, cumulative };
    });
  }

  // Stage-1 cognitive-forcing reveals
  async getVoteReveal(pairId: string, userId: string): Promise<VoteReveal | undefined> {
    const [row] = await db
      .select()
      .from(voteReveals)
      .where(and(eq(voteReveals.pairId, pairId), eq(voteReveals.userId, userId)));
    return row;
  }

  async upsertVoteReveal(
    pairId: string,
    userId: string,
    initialVote: Record<string, unknown>,
  ): Promise<VoteReveal> {
    const inserted = await db
      .insert(voteReveals)
      .values({ pairId, userId, initialVote })
      .onConflictDoNothing({
        target: [voteReveals.pairId, voteReveals.userId],
      })
      .returning();
    if (inserted.length > 0) {
      return inserted[0];
    }
    const existing = await this.getVoteReveal(pairId, userId);
    if (!existing) {
      throw new Error("Vote reveal conflict without existing row");
    }
    return existing;
  }

  async getCampaignReveals(campaignId: string): Promise<VoteReveal[]> {
    const rows = await db
      .select({ reveal: voteReveals })
      .from(voteReveals)
      .innerJoin(pairs, eq(voteReveals.pairId, pairs.id))
      .where(eq(pairs.campaignId, campaignId));
    return rows.map((r) => r.reveal);
  }

  // Campaign templates (#6)
  async getCampaignTemplates(): Promise<CampaignTemplate[]> {
    return db.select().from(campaignTemplates).orderBy(campaignTemplates.createdAt);
  }

  async getCampaignTemplate(id: string): Promise<CampaignTemplate | undefined> {
    const [row] = await db.select().from(campaignTemplates).where(eq(campaignTemplates.id, id));
    return row;
  }

  async createCampaignTemplate(template: InsertCampaignTemplate): Promise<CampaignTemplate> {
    const [created] = await db.insert(campaignTemplates).values(template).returning();
    return created;
  }

  async deleteCampaignTemplate(id: string): Promise<void> {
    await db.delete(campaignTemplates).where(eq(campaignTemplates.id, id));
  }

  async ensureDefaultCampaignTemplates(): Promise<CampaignTemplate[]> {
    const existing = await this.getCampaignTemplates();
    const existingNames = new Set(existing.map((t) => t.name));

    const defaults: InsertCampaignTemplate[] = [
      {
        name: "Single-Entity Certificate Audit",
        description: "Audit BioMapper entity mappings and resolution certificates with human-first reveal and warmup calibration.",
        config: {
          ...DEFAULT_CAMPAIGN_CONFIG,
          scoring: { mode: "certificate_review" },
          blinding: { aiVisibility: "human_first_reveal", randomizeCandidateOrder: false },
          reasonTaxonomy: {
            enabled: true,
            requireReasonOnReject: true,
            codes: DEFAULT_BIOMAPPER_REASON_CODES,
          },
          calibration: { enabled: true, warmupCount: 3 },
        },
        createdBy: null,
      },
      {
        name: "2-Cohort Harmonization Review",
        description: "Evaluate 2-cohort variable links and unresolved items using SSSOM/SKOS mapping predicates.",
        config: {
          ...DEFAULT_CAMPAIGN_CONFIG,
          scoring: { mode: "sssom_relation", sssom: { exactOnly: false } },
          blinding: { aiVisibility: "always_show", randomizeCandidateOrder: false },
          reasonTaxonomy: {
            enabled: true,
            requireReasonOnReject: true,
            codes: DEFAULT_BIOMAPPER_REASON_CODES,
          },
        },
        createdBy: null,
      },
      {
        name: "N-Cohort Over-Merge Partition",
        description: "Partition multi-cohort concept clusters into distinct biological concepts and capture override reasons.",
        config: {
          ...DEFAULT_CAMPAIGN_CONFIG,
          scoring: { mode: "partition", partition: { maxGroups: 8 } },
          blinding: { aiVisibility: "always_show", randomizeCandidateOrder: false },
          reasonTaxonomy: {
            enabled: true,
            requireReasonOnReject: true,
            codes: DEFAULT_BIOMAPPER_REASON_CODES,
          },
        },
        createdBy: null,
      },
    ];

    const missing = defaults.filter((d) => !existingNames.has(d.name));
    if (missing.length > 0) {
      await db.insert(campaignTemplates).values(missing);
    }
    return this.getCampaignTemplates();
  }

  private async loadCampaignBundleInputs(campaignId: string) {
    const campaign = await this.getCampaign(campaignId);
    if (!campaign) return null;
    const config = await this.getCampaignConfig(campaignId);
    const campaignPairs = await db
      .select()
      .from(pairs)
      .where(eq(pairs.campaignId, campaignId));
    const voteRows = await db
      .select({ vote: votes })
      .from(votes)
      .innerJoin(pairs, eq(votes.pairId, pairs.id))
      .where(and(eq(pairs.campaignId, campaignId), eq(votes.isActive, true)));
    const activeVotes = voteRows.map((r) => r.vote);
    const reveals = await this.getCampaignReveals(campaignId);
    const allUsers = await db
      .select({ id: users.id, email: users.email, displayName: users.displayName })
      .from(users);
    const usersById = new Map(allUsers.map((u) => [u.id, u]));
    return { campaign, config, pairs: campaignPairs, activeVotes, reveals, usersById };
  }

  async getCampaignStatsBundle(campaignId: string): Promise<CampaignStatsBundle | null> {
    const inputs = await this.loadCampaignBundleInputs(campaignId);
    if (!inputs) return null;
    return buildCampaignStatsBundle(inputs);
  }

  async getCampaignVerificationReport(
    campaignId: string,
  ): Promise<VerificationReportBundle | null> {
    const inputs = await this.loadCampaignBundleInputs(campaignId);
    if (!inputs) return null;
    return buildVerificationReportBundle(inputs);
  }

  async getCampaignAdjudications(
    campaignId: string,
  ): Promise<AdjudicationQueueResponse | null> {
    const inputs = await this.loadCampaignBundleInputs(campaignId);
    if (!inputs) return null;

    const votesByPair = new Map<string, Vote[]>();
    for (const v of inputs.activeVotes) {
      if (v.isWarmup) continue;
      const list = votesByPair.get(v.pairId);
      if (list) list.push(v);
      else votesByPair.set(v.pairId, [v]);
    }

    const toAdjudicationItem = (pair: Pair): AdjudicationItem => {
      const pVotes = votesByPair.get(pair.id) ?? [];
      const counts: Record<string, number> = {};
      const reasonSet = new Set<string>();
      for (const v of pVotes) {
        const key =
          v.scoreBinary ??
          (v.scoreNumeric != null ? String(v.scoreNumeric) : null) ??
          v.scoreSssom ??
          v.scoreCertificate?.verdict ??
          v.scoreCandidate?.disposition ??
          (v.scorePartition?.groups?.length === 1 ? "coherent" : v.scorePartition ? "over_merge" : null) ??
          (v.scoreExclusion ? (v.scoreExclusion.excluded.length === 0 ? "coherent" : "over_merge") : "other");
        counts[key] = (counts[key] ?? 0) + 1;
        if (Array.isArray(v.reasonCodes)) {
          for (const rc of v.reasonCodes) reasonSet.add(rc);
        }
      }
      return {
        pairId: pair.id,
        sourceId: pair.sourceId,
        sourceText: pair.sourceText,
        sourceDataset: pair.sourceDataset,
        targetId: pair.targetId ?? null,
        targetText: pair.targetText ?? null,
        targetDataset: pair.targetDataset ?? null,
        itemShape: pair.itemShape,
        evidenceStatus: pair.evidenceStatus as EvidenceStatus,
        resolutionLayer: pair.resolutionLayer,
        adjudicationStatus: pair.adjudicationStatus ?? null,
        adjudicationReason: pair.adjudicationReason ?? null,
        adjudicatedBy: pair.adjudicatedBy ?? null,
        adjudicatedAt: pair.adjudicatedAt ? pair.adjudicatedAt.toISOString() : null,
        deprecatedReason: pair.deprecatedReason ?? null,
        replacedByPairId: pair.replacedByPairId ?? null,
        voteSummary: {
          totalVotes: pVotes.length,
          voteCounts: counts,
          reasonCodes: Array.from(reasonSet),
        },
      };
    };

    const nonWarmupNonSentinel = inputs.pairs.filter((p) => !p.isWarmup && !p.isSentinel);
    const disputedItems = nonWarmupNonSentinel
      .filter((p) => p.evidenceStatus === "disputed" && !p.adjudicationStatus)
      .map(toAdjudicationItem);
    const history = nonWarmupNonSentinel
      .filter((p) => p.adjudicationStatus != null)
      .map(toAdjudicationItem);
    const transitiveChains = detectNonTransitiveChains(nonWarmupNonSentinel);

    return { disputedItems, transitiveChains, history };
  }

  async adjudicatePair(
    campaignId: string,
    pairId: string,
    params: {
      decision: AdjudicationStatus;
      resolvedPayload?: Record<string, unknown> | null;
      reason: string;
      userId: string;
      replacedByPairId?: string | null;
    },
  ): Promise<Pair | null> {
    const [existing] = await db
      .select()
      .from(pairs)
      .where(and(eq(pairs.id, pairId), eq(pairs.campaignId, campaignId)));
    if (!existing) return null;

    if (params.replacedByPairId) {
      const [rep] = await db
        .select({ id: pairs.id })
        .from(pairs)
        .where(and(eq(pairs.id, params.replacedByPairId), eq(pairs.campaignId, campaignId)));
      if (!rep) {
        throw new Error("Replacement pair not found in campaign");
      }
    }

    const nextStatus: EvidenceStatus =
      params.decision === "adjudicated_confirmed"
        ? "expert_confirmed"
        : params.decision === "adjudicated_rejected"
          ? "expert_rejected"
          : "deprecated";

    const [updated] = await db
      .update(pairs)
      .set({
        evidenceStatus: nextStatus,
        adjudicationStatus: params.decision,
        adjudicationPayload: params.resolvedPayload ?? null,
        adjudicatedBy: params.userId,
        adjudicatedAt: new Date(),
        adjudicationReason: params.reason,
        deprecatedReason: params.decision === "deprecated" ? params.reason : existing.deprecatedReason,
        replacedByPairId: params.replacedByPairId ?? existing.replacedByPairId,
      })
      .where(eq(pairs.id, pairId))
      .returning();

    return updated ?? null;
  }

  async deprecatePair(
    campaignId: string,
    pairId: string,
    params: {
      reason: string;
      userId: string;
      replacedByPairId?: string | null;
    },
  ): Promise<Pair | null> {
    return this.adjudicatePair(campaignId, pairId, {
      decision: "deprecated",
      reason: params.reason,
      userId: params.userId,
      replacedByPairId: params.replacedByPairId,
    });
  }
}

export const storage = new DatabaseStorage();
