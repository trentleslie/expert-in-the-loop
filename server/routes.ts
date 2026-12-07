import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { clerkClient } from "@clerk/express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import {
  EXPORT_FORMATS,
  isExportFormat,
  buildExportRows,
  serializeExport,
  exportContentType,
  exportFilename,
} from "./exportSerializer";
import { storage } from "./storage";
import {
  getRequestAuth,
  isLocalTestAuthEnabled,
  LOCAL_TEST_AUTH_COOKIE,
  requireAuth,
  requireAdmin,
} from "./auth";
import { requireCampaignAccess, requireCampaignOwner } from "./campaignAccess";
import { resolveMigrationEmail } from "./authMigration";
import { isCampaignJoinable } from "./campaignMembership";
import {
  ADJUDICATION_STATUS_VALUES,
  CANDIDATE_DISPOSITION_VALUES,
  CERTIFICATE_VERDICT_VALUES,
  SSSOM_VOTE_VALUES,
  insertCampaignSchema,
  insertCampaignTemplateSchema,
  insertVoteSchema,
  updateCampaignDetailsSchema,
  type InsertPair,
  type Campaign,
} from "@shared/schema";
import { RESOLUTION_LAYER_VALUES, campaignConfigSchema } from "@shared/campaignConfig";
import {
  isSelfPair,
  normalizeBiomapperPayload,
  pairDedupKey,
  type BiomapperFormat,
} from "@shared/biomapperIngest";
import { parseMembers } from "@shared/members";
import { validatePartitionGroups } from "@shared/partitionVote";
import { validateExcludedMembers } from "@shared/exclusionVote";
import { evaluateExpectedVote, isRejectionVote, stripAiFieldsForClient } from "./blinding";
import { computeSampleSize } from "./stats/sampleSize";
import { z } from "zod";

const upload = multer({ storage: multer.memoryStorage() });

// Global admins are superusers over every campaign (per the admin-superuser
// ledger decision): they see all campaigns and bypass the per-campaign guard.
function isAdminReq(req: Request): boolean {
  return (getRequestAuth(req).sessionClaims as Record<string, unknown>)?.role === "admin";
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // ==================== DEV-ONLY LOCAL TEST AUTH ROUTES ====================
  if (isLocalTestAuthEnabled()) {
    app.post("/api/__test/login-as", async (req, res) => {
      try {
        const { userId, email, displayName, role } = req.body ?? {};
        if (!userId || typeof userId !== "string" || userId.trim() === "") {
          return res.status(400).json({ message: "userId is required" });
        }
        const normalizedId = userId.trim();
        const validRole: "reviewer" | "admin" = role === "admin" ? "admin" : "reviewer";
        let user = await storage.getUser(normalizedId);
        if (!user) {
          user = await storage.createUser({
            id: normalizedId,
            email:
              typeof email === "string" && email.trim() !== ""
                ? email.trim()
                : `${normalizedId}@test.local`,
            displayName:
              typeof displayName === "string" && displayName.trim() !== ""
                ? displayName.trim()
                : normalizedId,
            role: validRole,
          });
        } else if (role !== undefined && user.role !== validRole) {
          await storage.updateUserRole(normalizedId, validRole);
          user = (await storage.getUser(normalizedId)) ?? user;
        }
        res.cookie(LOCAL_TEST_AUTH_COOKIE, normalizedId, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
        });
        return res.json({ user });
      } catch (error) {
        console.error("Error in local test login:", error);
        return res.status(500).json({ message: "Failed to set local test session" });
      }
    });

    app.post("/api/__test/logout", (_req, res) => {
      res.clearCookie(LOCAL_TEST_AUTH_COOKIE, { path: "/" });
      return res.json({ success: true });
    });
  }

  // ==================== AUTH ROUTES ====================

  // Get current user (find-or-create on first call)
  // Uses requireAuth to enforce domain whitelist before creating local records
  app.get("/api/auth/me", requireAuth, async (req, res) => {
    const auth = getRequestAuth(req);
    const userId = auth.userId!; // guaranteed by requireAuth

    try {
      if (isLocalTestAuthEnabled()) {
        const user = await storage.getUser(userId);
        if (!user) {
          return res.status(401).json({ message: "Local test user not provisioned" });
        }
        return res.json({ user });
      }

      // Find by Clerk userId first, then fall back to email lookup
      // (handles migration from Google OAuth IDs to Clerk IDs)
      let user = await storage.getUser(userId);
      if (!user) {
        const clerkUser = await clerkClient.users.getUser(userId);
        const resolved = resolveMigrationEmail(clerkUser);
        if (!resolved.ok) {
          // An unverified or missing primary email must not match-and-migrate an
          // existing local row (account takeover) nor create one under a synthetic
          // address. Treat as unauthenticated. (Cutover guard — Unit 1b.)
          return res.status(403).json({ message: "A verified email address is required." });
        }
        const email = resolved.email;

        // Check if user exists with this email but a different (old) ID
        const existingByEmail = await storage.getUserByEmail(email);
        if (existingByEmail) {
          // Migrate: update the old ID to the new Clerk ID
          await storage.updateUserId(existingByEmail.id, userId);
          user = await storage.getUser(userId);
        } else {
          user = await storage.createUser({
            id: userId,
            email,
            displayName:
              clerkUser.fullName ||
              clerkUser.firstName ||
              email.split("@")[0],
            role: ((clerkUser.publicMetadata as Record<string, unknown>)?.role as "reviewer" | "admin") || "reviewer",
          });
        }
      }

      // Reconcile the Clerk session-token `role` claim with the authoritative DB role.
      const claimRole = (auth.sessionClaims as Record<string, unknown> | undefined)?.role;
      if (user && user.role && claimRole !== user.role) {
        try {
          await clerkClient.users.updateUserMetadata(userId, {
            publicMetadata: { role: user.role },
          });
        } catch (syncError) {
          console.error("[auth] Failed to sync role to Clerk (will retry next login):", syncError);
        }
      }

      return res.json({ user });
    } catch (error) {
      console.error("Error fetching user:", error);
      return res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // ==================== CAMPAIGN ROUTES ====================

  // List campaigns
  app.get("/api/campaigns", requireAuth, async (req, res) => {
    try {
      // Reviewers see only campaigns they own or participate in, each tagged with
      // their per-campaign role (viewerRole). Admins see all (unfiltered).
      if (isAdminReq(req)) {
        const campaigns = await storage.getCampaignsWithStats();
        return res.json(campaigns);
      }
      const campaigns = await storage.listCampaignsForUser(getRequestAuth(req).userId!);
      res.json(campaigns);
    } catch (error) {
      console.error("Error fetching campaigns:", error);
      res.status(500).json({ message: "Failed to fetch campaigns" });
    }
  });

  // Get distinct campaign types for autocomplete
  app.get("/api/campaign-types", requireAuth, async (req, res) => {
    try {
      // Restrict distinct types to the reviewer's visible campaigns (admins: all).
      const visibleIds = isAdminReq(req)
        ? undefined
        : await storage.getVisibleCampaignIds(getRequestAuth(req).userId!);
      const types = await storage.getDistinctCampaignTypes(visibleIds);
      res.json(types);
    } catch (error) {
      console.error("Error fetching campaign types:", error);
      res.status(500).json({ message: "Failed to fetch campaign types" });
    }
  });

  // Get single campaign
  app.get("/api/campaigns/:id", requireAuth, requireCampaignAccess("param"), async (req, res) => {
    try {
      const campaign = await storage.getCampaign(req.params.id);
      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found" });
      }
      res.json(campaign);
    } catch (error) {
      console.error("Error fetching campaign:", error);
      res.status(500).json({ message: "Failed to fetch campaign" });
    }
  });

  // Create campaign (admin only)
  app.post("/api/campaigns", requireAdmin, async (req, res) => {
    try {
      const validatedData = insertCampaignSchema.parse({
        ...req.body,
        createdBy: getRequestAuth(req).userId!,
        status: "draft",
      });
      const campaign = await storage.createCampaign(validatedData);
      res.status(201).json(campaign);
    } catch (error) {
      console.error("Error creating campaign:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid campaign data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to create campaign" });
    }
  });

  // Update campaign status (admin only)
  // Two mutually-exclusive update paths share this route, dispatched on body
  // shape: a status change (lifecycle) OR a detail edit (name/description/
  // instructions). The status guard must live INSIDE its branch — a details-only
  // body has no `status`, so validating it unconditionally would 400 every edit.
  app.patch("/api/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      // 404 on a missing campaign so a no-op UPDATE can't masquerade as success
      // (mirrors PUT /:id/config). Covers both the status and details branches.
      const existing = await storage.getCampaign(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Campaign not found" });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const hasStatus = body.status !== undefined;
      const hasDetails = ["name", "description", "instructions"].some((k) => body[k] !== undefined);

      if (hasStatus && hasDetails) {
        return res.status(400).json({ message: "Update either status or details, not both" });
      }

      if (hasStatus) {
        const { status } = body as { status: unknown };
        if (typeof status !== "string" || !["draft", "active", "completed", "archived"].includes(status)) {
          return res.status(400).json({ message: "Invalid status" });
        }
        await storage.updateCampaignStatus(req.params.id, status as Campaign["status"]);
        return res.json({ success: true });
      }

      if (hasDetails) {
        const parsed = updateCampaignDetailsSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({ message: "Invalid campaign details", errors: parsed.error.flatten() });
        }
        await storage.updateCampaignDetails(req.params.id, parsed.data);
        return res.json({ success: true });
      }

      return res.status(400).json({ message: "No updatable fields provided" });
    } catch (error) {
      console.error("Error updating campaign:", error);
      res.status(500).json({ message: "Failed to update campaign" });
    }
  });

  // Update campaign config (admin only). Validates against the shared contract,
  // persists, and — if the campaign already has votes — bulk-recomputes evidence
  // status under the new config (consensus thresholds / scoring mode may change
  // every pair's tier). Returns the recompute outcome so the UI can show
  // running -> done/failed.
  app.put("/api/campaigns/:id/config", requireAdmin, async (req, res) => {
    try {
      const campaign = await storage.getCampaign(req.params.id);
      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found" });
      }

      const parsed = campaignConfigSchema.safeParse(req.body?.config);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid campaign config", errors: parsed.error.errors });
      }

      await storage.updateCampaignConfig(req.params.id, parsed.data);

      // Only campaigns with existing votes need a recompute — a config edit on a
      // not-yet-reviewed campaign just takes effect on future votes.
      const progress = await storage.getCampaignProgress(req.params.id);
      if (progress.reviewed > 0) {
        const result = await storage.recomputeCampaignEvidenceStatus(req.params.id);
        return res.json({ success: true, recomputed: result.recomputed, recomputeStatus: result.status });
      }

      return res.json({ success: true, recomputed: 0, recomputeStatus: "idle" });
    } catch (error) {
      console.error("Error updating campaign config:", error);
      // recomputeCampaignEvidenceStatus already persisted recomputeStatus='failed'.
      res.status(500).json({ message: "Failed to update campaign config", recomputeStatus: "failed" });
    }
  });

  // Upload pairs to campaign (admin only)
  // Accepts multipart .json/.csv/.tsv files OR application/json BioMapper/pre-mapped payloads.
  app.post("/api/campaigns/:id/pairs", requireAdmin, upload.single("file"), async (req, res) => {
    try {
      const campaignId = req.params.id;
      const campaign = await storage.getCampaign(campaignId);

      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found" });
      }

      let pairsData: InsertPair[] = [];
      let detectedFormat: BiomapperFormat = "generic";
      const formatHintRaw =
        typeof req.body?.format === "string"
          ? (req.body.format as BiomapperFormat)
          : typeof req.query?.format === "string"
            ? (req.query.format as BiomapperFormat)
            : undefined;
      const armHintRaw =
        typeof req.body?.arm === "string"
          ? req.body.arm
          : typeof req.query?.arm === "string"
            ? req.query.arm
            : undefined;

      if (req.is("application/json")) {
        const body = req.body ?? {};
        const hasKnownPayload =
          Array.isArray(body) ||
          Array.isArray(body.pairs) ||
          Array.isArray(body.results) ||
          Array.isArray(body.entities) ||
          Array.isArray(body.mappings) ||
          Array.isArray(body.eitl_pairs) ||
          Array.isArray(body.links) ||
          Array.isArray(body.groups) ||
          Array.isArray(body.review) ||
          Array.isArray(body.unresolved) ||
          typeof body.kind === "string" ||
          (body.arms != null && typeof body.arms === "object" && !Array.isArray(body.arms));

        if (!hasKnownPayload) {
          return res.status(400).json({ message: "Request body must contain a non-empty items payload" });
        }

        const normalized = normalizeBiomapperPayload(body, {
          campaignId,
          defaultPairType: campaign.campaignType,
          formatHint: formatHintRaw,
          arm: armHintRaw,
        });

        if (normalized.invalidIndices.length > 0) {
          return res.status(400).json({
            message: `${normalized.invalidIndices.length} item(s) are missing required sourceText/sourceId fields.`,
            invalidIndices: normalized.invalidIndices,
          });
        }
        if (normalized.pairs.length === 0) {
          return res.status(400).json({ message: "Request body must contain at least one valid item" });
        }

        pairsData = normalized.pairs;
        detectedFormat = normalized.format;
      } else {
        if (!req.file) {
          return res.status(400).json({ message: "No file uploaded" });
        }

        const fileContent = req.file.buffer.toString("utf-8");
        const trimmed = fileContent.trim();
        const isJsonUpload =
          req.file.mimetype === "application/json" ||
          req.file.originalname.endsWith(".json") ||
          trimmed.startsWith("{") ||
          trimmed.startsWith("[");

        if (isJsonUpload) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(fileContent);
          } catch {
            return res.status(400).json({ message: "Uploaded JSON file is not valid JSON." });
          }

          const normalized = normalizeBiomapperPayload(parsed, {
            campaignId,
            defaultPairType: campaign.campaignType,
            formatHint: formatHintRaw,
            arm: armHintRaw,
          });
          if (normalized.invalidIndices.length > 0) {
            return res.status(400).json({
              message: `${normalized.invalidIndices.length} item(s) are missing required sourceText/sourceId fields.`,
              invalidIndices: normalized.invalidIndices,
            });
          }
          if (normalized.pairs.length === 0) {
            return res.status(400).json({ message: "Uploaded JSON file contains no valid items." });
          }

          pairsData = normalized.pairs;
          detectedFormat = normalized.format;
        } else {
          const firstLine = fileContent.split(/\r?\n/)[0] || "";
          const tabCount = (firstLine.match(/\t/g) || []).length;
          const commaCount = (firstLine.match(/,/g) || []).length;
          const delimiter =
            req.file.originalname.endsWith(".tsv") || tabCount > commaCount ? "\t" : ",";

          const records = parse(fileContent, {
            columns: true,
            delimiter,
            skip_empty_lines: true,
            trim: true,
          }) as Record<string, unknown>[];

          const STANDARD_COLS = new Set([
            "source_text", "source_dataset", "source_id", "source_metadata",
            "target_text", "target_dataset", "target_id", "target_metadata",
            "pair_type", "resolution_layer", "llm_confidence", "confidence_score",
            "llm_model", "llm_reasoning", "item_shape", "candidates", "resolution_certificate",
            "is_warmup", "warmup_explanation", "is_sentinel", "sentinel_expected",
          ]);

          const metadataErrors: { row: number; column: string }[] = [];
          const parseMetadataCell = (raw: unknown, column: string, index: number): unknown => {
            if (typeof raw !== "string" || raw.trim() === "") return null;
            try {
              return JSON.parse(raw);
            } catch {
              metadataErrors.push({ row: index + 1, column });
              return null;
            }
          };

          const preppedRows = records.map((row, index) => {
            const extraMetadata: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(row)) {
              if (!STANDARD_COLS.has(key) && value !== "" && value != null) {
                extraMetadata[key] = value;
              }
            }
            const parsedSourceMeta = row.source_metadata
              ? parseMetadataCell(row.source_metadata, "source_metadata", index)
              : Object.keys(extraMetadata).length > 0
                ? extraMetadata
                : null;
            const parsedTargetMeta = row.target_metadata
              ? parseMetadataCell(row.target_metadata, "target_metadata", index)
              : null;

            return {
              ...row,
              source_metadata: parsedSourceMeta,
              target_metadata: parsedTargetMeta,
            };
          });

          if (metadataErrors.length > 0) {
            return res.status(400).json({
              message: "Invalid JSON in metadata column(s); each cell must contain valid JSON.",
              errors: metadataErrors,
            });
          }

          const normalized = normalizeBiomapperPayload(preppedRows, {
            campaignId,
            defaultPairType: campaign.campaignType,
            formatHint: formatHintRaw,
          });
          if (normalized.invalidIndices.length > 0) {
            return res.status(400).json({
              message: `${normalized.invalidIndices.length} row(s) are missing required sourceText/sourceId fields.`,
              invalidIndices: normalized.invalidIndices,
            });
          }

          pairsData = normalized.pairs;
          detectedFormat = normalized.format;
        }
      }

      // Provenance validation
      const invalidLayers = pairsData
        .map((p, i) => ({ i, rl: p.resolutionLayer }))
        .filter((x) => x.rl != null && !(RESOLUTION_LAYER_VALUES as readonly string[]).includes(x.rl));
      if (invalidLayers.length > 0) {
        return res.status(400).json({
          message: `Invalid resolution_layer value(s). Allowed: ${RESOLUTION_LAYER_VALUES.join(", ")}.`,
          invalidIndices: invalidLayers.map((x) => x.i),
        });
      }

      // Same-source filtering (opt-in per campaign; bypassed automatically for one-sided items)
      const config = await storage.getCampaignConfig(campaignId);
      let sameSourcePairs: string[] = [];
      let crossSourcePairsData = pairsData;
      if (config.import.sourcePrefixFilter) {
        const prefixes = config.import.sourcePrefixes ?? [];
        crossSourcePairsData = pairsData.filter((p) => {
          if (isSelfPair(p, prefixes)) {
            sameSourcePairs.push(`${p.sourceId} <-> ${p.targetId}`);
            return false;
          }
          return true;
        });
      }

      // Shape-aware duplicate detection across existing rows and within the same upload batch
      const existingPairsRaw = await storage.getPairIdentifiers(campaignId);
      const existingSet = new Set(existingPairsRaw.map((p) => pairDedupKey(p)));

      const duplicates: string[] = [];
      const uniquePairsData = crossSourcePairsData.filter((p) => {
        const key = pairDedupKey(p);
        if (existingSet.has(key)) {
          duplicates.push(key);
          return false;
        }
        existingSet.add(key);
        return true;
      });

      if (uniquePairsData.length === 0) {
        const reasons: string[] = [];
        if (duplicates.length > 0) reasons.push(`${duplicates.length} duplicate(s)`);
        if (sameSourcePairs.length > 0) reasons.push(`${sameSourcePairs.length} same-source pair(s)`);
        return res.status(409).json({
          message: `No new items were imported. Skipped: ${reasons.join(", ")}.`,
          duplicateCount: duplicates.length,
          sameSourceCount: sameSourcePairs.length,
          importedCount: 0,
        });
      }

      const count = await storage.createPairs(uniquePairsData);

      const skippedMessages: string[] = [];
      if (duplicates.length > 0) skippedMessages.push(`${duplicates.length} duplicate(s)`);
      if (sameSourcePairs.length > 0) skippedMessages.push(`${sameSourcePairs.length} same-source pair(s)`);

      res.json({
        count,
        format: detectedFormat,
        message: `Successfully imported ${count} item(s)${skippedMessages.length > 0 ? `. Skipped: ${skippedMessages.join(", ")}.` : "."}`,
        importedCount: count,
        duplicateCount: duplicates.length,
        sameSourceCount: sameSourcePairs.length,
        skippedDuplicates: duplicates.length > 0 ? duplicates : undefined,
        skippedSameSource: sameSourcePairs.length > 0 ? sameSourcePairs : undefined,
      });
    } catch (error) {
      console.error("Error uploading pairs:", error);
      res.status(500).json({ message: "Failed to upload pairs" });
    }
  });

  // Get next pair for review (enforces server-side AI blinding & warmup calibration)
  app.get("/api/campaigns/:id/next-pair", requireAuth, requireCampaignAccess("param"), async (req, res) => {
    try {
      const campaignId = req.params.id;
      const userId = getRequestAuth(req).userId!;

      const campaign = await storage.getCampaign(campaignId);
      if (!campaign) return res.status(404).json({ message: "Campaign not found" });
      if (campaign.status === "archived" || campaign.status === "completed") {
        return res.status(403).json({ message: "Campaign is not open for voting" });
      }

      const config = await storage.getCampaignConfig(campaignId);
      const pair = await storage.getNextPairForUser(campaignId, userId, config);
      const progress = await storage.getCampaignProgress(campaignId);
      const warmupTotal = await storage.getCampaignWarmupTotal(campaignId);
      const warmupCompleted = await storage.getUserWarmupCount(campaignId, userId);
      const targetWarmup = config.calibration.enabled
        ? Math.min(config.calibration.warmupCount, warmupTotal)
        : 0;
      const warmupRemaining = Math.max(0, targetWarmup - warmupCompleted);

      if (!pair) {
        return res.json({
          pair: null,
          progress,
          aiRevealed: false,
          initialVote: null,
          isWarmup: false,
          warmupRemaining,
          sessionStats: { reviewCount: 0, streak: 0 },
        });
      }

      const aiVisibility = config.blinding.aiVisibility;
      const reveal =
        aiVisibility === "human_first_reveal"
          ? await storage.getVoteReveal(pair.id, userId)
          : undefined;
      const aiRevealed =
        aiVisibility === "always_show"
          ? true
          : aiVisibility === "blind_ai"
            ? false
            : !!reveal;

      res.json({
        pair: stripAiFieldsForClient(pair, config, userId, !!reveal),
        progress,
        aiRevealed,
        initialVote: reveal?.initialVote ?? null,
        isWarmup: pair.isWarmup,
        warmupRemaining,
        sessionStats: {
          reviewCount: 0,
          streak: 0,
        },
      });
    } catch (error) {
      console.error("Error getting next pair:", error);
      res.status(500).json({ message: "Failed to get next pair" });
    }
  });

  // Stage-1 cognitive-forcing reveal commit: persists initialVote before returning AI fields
  app.post("/api/pairs/:id/reveal", requireAuth, requireCampaignAccess("pairParam"), async (req, res) => {
    try {
      const pairId = req.params.id;
      const userId = getRequestAuth(req).userId!;
      const initialVote = req.body?.initialVote;

      if (
        !initialVote ||
        typeof initialVote !== "object" ||
        Array.isArray(initialVote) ||
        Object.keys(initialVote).length === 0
      ) {
        return res.status(400).json({
          message: "initialVote object is required before revealing AI evidence.",
        });
      }

      const pair = await storage.getPair(pairId);
      if (!pair) return res.status(404).json({ message: "Pair not found" });
      const config = await storage.getCampaignConfig(pair.campaignId);

      const reveal = await storage.upsertVoteReveal(
        pairId,
        userId,
        initialVote as Record<string, unknown>,
      );

      return res.json({
        pair: stripAiFieldsForClient(pair, config, userId, true),
        aiRevealed: true,
        initialVote: reveal.initialVote,
      });
    } catch (error) {
      console.error("Error recording reveal:", error);
      res.status(500).json({ message: "Failed to reveal AI evidence" });
    }
  });

  // Get campaign results with pagination and filters (campaign owner or global admin)
  app.get("/api/campaigns/:id/results", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const campaignId = req.params.id;
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);
      const search = req.query.search as string | undefined;
      const consensus = req.query.consensus as "match" | "no_match" | "disagreement" | "unreviewed" | undefined;
      const minVotes = req.query.minVotes ? parseInt(req.query.minVotes as string) : undefined;
      const maxVotes = req.query.maxVotes ? parseInt(req.query.maxVotes as string) : undefined;

      const results = await storage.getCampaignResults(campaignId, {
        page,
        limit,
        search,
        consensus: consensus || null,
        minVotes,
        maxVotes,
      });

      res.json(results);
    } catch (error) {
      console.error("Error fetching campaign results:", error);
      res.status(500).json({ message: "Failed to fetch campaign results" });
    }
  });

  // Get pair details with all votes (campaign owner or global admin)
  app.get("/api/pairs/:id/details", requireAuth, requireCampaignOwner("pairParam"), async (req, res) => {
    try {
      const pairId = req.params.id;
      const details = await storage.getPairDetails(pairId);

      if (!details) {
        return res.status(404).json({ message: "Pair not found" });
      }

      res.json(details);
    } catch (error) {
      console.error("Error fetching pair details:", error);
      res.status(500).json({ message: "Failed to fetch pair details" });
    }
  });

  // Export campaign results (csv|tsv|json|sssom|html|md; campaign owner or global admin)
  app.get("/api/campaigns/:id/export", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const campaignId = req.params.id;
      const campaign = await storage.getCampaign(campaignId);

      if (!campaign) {
        return res.status(404).json({ message: "Campaign not found" });
      }

      const format = req.query.format ?? "csv";
      if (!isExportFormat(format)) {
        return res
          .status(400)
          .json({ message: `Invalid format. Allowed: ${EXPORT_FORMATS.join(", ")}.` });
      }

      const exportData = await storage.getCampaignExportData(campaignId);
      const rows = buildExportRows(exportData);
      const config = format === "sssom" ? await storage.getCampaignConfig(campaignId) : undefined;
      const report =
        format === "html" || format === "md"
          ? (await storage.getCampaignVerificationReport(campaignId)) ?? undefined
          : undefined;

      const body = serializeExport(rows, format, {
        campaignId,
        campaignName: campaign.name,
        exportedAt: new Date().toISOString(),
        config,
        rawItems: exportData,
        report,
      });

      res.setHeader("Content-Type", exportContentType(format));
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${exportFilename(campaign.name, format)}"`,
      );
      res.send(body);
    } catch (error) {
      console.error("Error exporting campaign:", error);
      res.status(500).json({ message: "Failed to export campaign" });
    }
  });

  // ==================== PAIR/VOTE ROUTES ====================

  async function castVoteHandler(req: Request, res: Response) {
    try {
      const pairId = req.params.id;
      const userId = getRequestAuth(req).userId!;

      const pair = await storage.getPair(pairId);
      if (!pair) return res.status(404).json({ message: "Pair not found" });

      const campaign = await storage.getCampaign(pair.campaignId);
      if (!campaign) return res.status(404).json({ message: "Campaign not found" });
      if (campaign.status === "archived" || campaign.status === "completed") {
        return res.status(403).json({ message: "Campaign is not open for voting" });
      }

      const config = await storage.getCampaignConfig(pair.campaignId);
      const mode = config.scoring.mode;

      if (mode === "binary") {
        if (
          !["match", "no_match", "unsure"].includes(req.body.scoreBinary) ||
          req.body.scoreNumeric != null
        ) {
          return res.status(400).json({ message: "This campaign uses binary scoring; provide valid scoreBinary only." });
        }
      } else if (mode === "numeric") {
        const val = req.body.scoreNumeric;
        const { min, max } = config.scoring.numeric;
        if (
          typeof val !== "number" ||
          !Number.isInteger(val) ||
          val < min ||
          val > max ||
          req.body.scoreBinary != null
        ) {
          return res.status(400).json({
            message: `This campaign uses numeric scoring; provide an integer scoreNumeric between ${min} and ${max}.`,
          });
        }
      } else if (mode === "partition") {
        if (req.body.scoreBinary != null || req.body.scoreNumeric != null) {
          return res.status(400).json({ message: "This campaign uses partition scoring; provide scorePartition only." });
        }
        const problem = validatePartitionGroups(
          req.body.scorePartition?.groups,
          parseMembers(pair.sourceMetadata).map((m) => m.id),
          config.scoring.partition.maxGroups,
        );
        if (problem) {
          return res.status(400).json({ message: `Invalid scorePartition.groups: ${problem}.` });
        }
      } else if (mode === "exclusion") {
        if (req.body.scoreBinary != null || req.body.scoreNumeric != null) {
          return res.status(400).json({ message: "This campaign uses exclusion scoring; provide scoreExclusion only." });
        }
        const problem = validateExcludedMembers(
          req.body.scoreExclusion?.excluded,
          parseMembers(pair.sourceMetadata).map((m) => m.id),
        );
        if (problem) {
          return res.status(400).json({ message: `Invalid scoreExclusion.excluded: ${problem}.` });
        }
      } else if (mode === "candidate_selection") {
        const cand = req.body.scoreCandidate;
        if (
          !cand ||
          typeof cand !== "object" ||
          !(CANDIDATE_DISPOSITION_VALUES as readonly string[]).includes(cand.disposition)
        ) {
          return res.status(400).json({ message: "Valid scoreCandidate payload is required." });
        }
        if (cand.disposition === "selected") {
          if (typeof cand.selectedId !== "string" || cand.selectedId.trim() === "") {
            return res.status(400).json({ message: "selectedId is required when disposition is selected." });
          }
          if (Array.isArray(pair.candidates) && pair.candidates.length > 0) {
            const validIds = new Set(pair.candidates.map((c) => c.id));
            if (!validIds.has(cand.selectedId)) {
              return res.status(400).json({ message: `Unknown candidate selectedId "${cand.selectedId}".` });
            }
          }
        }
      } else if (mode === "sssom_relation") {
        if (!(SSSOM_VOTE_VALUES as readonly string[]).includes(req.body.scoreSssom)) {
          return res.status(400).json({ message: "Valid scoreSssom predicate is required." });
        }
      } else if (mode === "certificate_review") {
        const cert = req.body.scoreCertificate;
        if (
          !cert ||
          typeof cert !== "object" ||
          !(CERTIFICATE_VERDICT_VALUES as readonly string[]).includes(cert.verdict)
        ) {
          return res.status(400).json({ message: "Valid scoreCertificate payload is required." });
        }
      }

      const reasonCodesResult = z
        .array(z.string().min(1).max(64))
        .max(20)
        .nullish()
        .safeParse(req.body.reasonCodes);
      if (!reasonCodesResult.success) {
        return res.status(400).json({ message: "Invalid reasonCodes array." });
      }
      const reasonCodes = reasonCodesResult.data ?? null;

      if (
        config.reasonTaxonomy.enabled &&
        config.reasonTaxonomy.requireReasonOnReject &&
        !pair.isWarmup &&
        isRejectionVote(mode, req.body, config) &&
        (!reasonCodes || reasonCodes.length === 0)
      ) {
        return res.status(400).json({
          message: "Reason code(s) are required when rejecting or overriding this item.",
        });
      }

      let revealRecord: { initialVote: Record<string, unknown>; revealedAt: Date } | null = null;
      if (config.blinding.aiVisibility === "human_first_reveal" && !pair.isWarmup) {
        const rev = await storage.getVoteReveal(pairId, userId);
        if (!rev) {
          const hasPriorVote =
            req.method === "PATCH"
              ? await storage.hasUserVotedOnPair(pairId, userId)
              : false;
          if (!hasPriorVote) {
            return res.status(409).json({
              message: "Stage 1 judgment must be revealed before submitting a vote.",
            });
          }
        } else {
          revealRecord = { initialVote: rev.initialVote, revealedAt: rev.revealedAt };
        }
      }

      const voteData = insertVoteSchema.parse({
        pairId,
        userId,
        scoreBinary: mode === "binary" ? req.body.scoreBinary : null,
        scoreNumeric: mode === "numeric" ? req.body.scoreNumeric : null,
        scorePartition: mode === "partition" ? { groups: req.body.scorePartition.groups } : null,
        scoreExclusion: mode === "exclusion" ? { excluded: req.body.scoreExclusion.excluded } : null,
        scoreCandidate: mode === "candidate_selection" ? req.body.scoreCandidate : null,
        scoreSssom: mode === "sssom_relation" ? req.body.scoreSssom : null,
        scoreCertificate: mode === "certificate_review" ? req.body.scoreCertificate : null,
        reasonCodes,
        initialVote: revealRecord?.initialVote ?? null,
        revealedAiAt: revealRecord?.revealedAt ?? null,
        isWarmup: pair.isWarmup,
        scoringMode: mode,
        expertSelectedCode: req.body.expertSelectedCode ?? null,
        reviewerNotes: req.body.reviewerNotes ?? null,
      });

      const { vote, evidenceStatus } = await storage.castVote(pairId, userId, voteData, config);
      await storage.updateUserLastActive(userId);

      const warmupFeedback =
        pair.isWarmup && pair.sentinelExpected
          ? {
              expected: pair.sentinelExpected.expectedValue,
              isCorrect: evaluateExpectedVote(
                mode,
                voteData,
                pair.sentinelExpected.expectedValue,
                pair.sentinelExpected.tolerance,
              ),
              explanation: pair.warmupExplanation ?? null,
            }
          : pair.isWarmup
            ? {
                expected: null,
                isCorrect: true,
                explanation: pair.warmupExplanation ?? null,
              }
            : undefined;

      res.status(201).json({ ...vote, evidenceStatus, ...(warmupFeedback ? { warmupFeedback } : {}) });
    } catch (error) {
      console.error("Error casting vote:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid vote data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to submit vote" });
    }
  }

  // Submit vote for a pair
  app.post("/api/pairs/:id/vote", requireAuth, requireCampaignAccess("pairParam"), castVoteHandler);

  // Skip a pair
  app.post("/api/pairs/:id/skip", requireAuth, requireCampaignAccess("pairParam"), async (req, res) => {
    try {
      const pairId = req.params.id;
      const userId = getRequestAuth(req).userId!;

      // Handler-level backstop: skipPair is a bare onConflictDoNothing insert with
      // no existence check of its own, so re-resolve the pair→campaign here as
      // defense-in-depth against a middleware-wiring mistake (unlike castVote,
      // which re-fetches the campaign).
      const campaignId = await storage.getCampaignIdForPair(pairId);
      if (!campaignId) return res.status(404).json({ message: "Pair not found" });

      await storage.skipPair(pairId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error skipping pair:", error);
      res.status(500).json({ message: "Failed to skip pair" });
    }
  });

  // ==================== CAMPAIGN MEMBERSHIP (reviewer focus) ====================

  // Join a campaign via its shareable link (intentional-only association).
  app.post("/api/campaigns/:id/join", requireAuth, async (req, res) => {
    try {
      const campaignId = req.params.id;
      const userId = getRequestAuth(req).userId!;
      const campaign = await storage.getCampaign(campaignId);
      if (!campaign) return res.status(404).json({ message: "Campaign not found" });
      // Only active campaigns are joinable — draft/completed/archived joins would
      // create memberships that never surface on the active-only reviewer home.
      if (!isCampaignJoinable(campaign.status)) {
        return res.status(403).json({ message: "Campaign is not open for joining" });
      }
      await storage.joinCampaign(campaignId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error joining campaign:", error);
      res.status(500).json({ message: "Failed to join campaign" });
    }
  });

  // Roster of who has joined a campaign (membership-derived — includes
  // joined-but-not-yet-voted reviewers, unlike the vote-derived analytics tab).
  // Relaxed from requireAdmin → requireCampaignOwner so a non-admin owner can
  // open the Members dialog. Each row carries `role` (owner | participant).
  app.get("/api/campaigns/:id/roster", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const roster = await storage.getCampaignRoster(req.params.id);
      res.json(roster);
    } catch (error) {
      console.error("Error fetching campaign roster:", error);
      res.status(500).json({ message: "Failed to fetch campaign roster" });
    }
  });

  // Add a co-owner (promote an existing member or insert an owner row). Owner or
  // admin only. add-by-email is deferred — this takes a resolved { userId }.
  app.post("/api/campaigns/:id/owners", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const { userId } = req.body ?? {};
      if (!userId || typeof userId !== "string") {
        return res.status(400).json({ message: "userId is required" });
      }
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });
      await storage.addCampaignOwner(req.params.id, userId);
      res.status(201).json({ success: true });
    } catch (error) {
      console.error("Error adding campaign owner:", error);
      res.status(500).json({ message: "Failed to add campaign owner" });
    }
  });

  // Remove a member from the roster. Owner or admin only. Refuses removing the
  // last owner (≥1-owner invariant).
  app.delete("/api/campaigns/:id/participants/:userId", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const result = await storage.removeCampaignParticipant(req.params.id, req.params.userId);
      if (!result.removed) {
        if (result.reason === "last_owner") {
          return res.status(409).json({ message: "Cannot remove the last owner of a campaign" });
        }
        return res.status(404).json({ message: "Membership not found" });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing campaign participant:", error);
      res.status(500).json({ message: "Failed to remove campaign participant" });
    }
  });

  // ==================== USER ROUTES ====================

  // Get all users (admin only)
  app.get("/api/users", requireAdmin, async (req, res) => {
    try {
      const users = await storage.getAllUsers();
      res.json(users);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  // Update user role (admin only) — updates Clerk publicMetadata (authoritative) and local DB (cache)
  app.patch("/api/users/:id/role", requireAdmin, async (req, res) => {
    try {
      const { role } = req.body;
      if (!["reviewer", "admin"].includes(role)) {
        return res.status(400).json({ message: "Invalid role" });
      }
      // Update Clerk publicMetadata (authoritative source for role).
      // updateUserMetadata MERGES; updateUser({publicMetadata}) would replace
      // the whole object and drop any other keys.
      if (!isLocalTestAuthEnabled()) {
        await clerkClient.users.updateUserMetadata(req.params.id, {
          publicMetadata: { role },
        });
      }
      // Update local DB (cache/audit)
      await storage.updateUserRole(req.params.id, role);
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating user role:", error);
      res.status(500).json({ message: "Failed to update user role" });
    }
  });

  // Get current user stats
  app.get("/api/users/me/stats", requireAuth, async (req, res) => {
    try {
      const userId = getRequestAuth(req).userId!;
      const stats = await storage.getUserStats(userId);
      res.json(stats);
    } catch (error) {
      console.error("Error fetching user stats:", error);
      res.status(500).json({ message: "Failed to fetch user stats" });
    }
  });

  // Get the campaign ids the current user has joined (drives the joined-first
  // reviewer home). Named under /api/users/me/* so it can't be shadowed by
  // GET /api/campaigns/:id (which would match :id="mine").
  app.get("/api/users/me/campaigns", requireAuth, async (req, res) => {
    try {
      const userId = getRequestAuth(req).userId!;
      const ids = await storage.getJoinedCampaignIds(userId);
      res.json(ids);
    } catch (error) {
      console.error("Error fetching joined campaigns:", error);
      res.status(500).json({ message: "Failed to fetch joined campaigns" });
    }
  });

  // Get current user's vote history
  app.get("/api/users/me/votes", requireAuth, async (req, res) => {
    try {
      const userId = getRequestAuth(req).userId!;
      const userVotes = await storage.getUserVotes(userId);
      const uniqueCampaignIds = Array.from(new Set(userVotes.map((v) => v.pair.campaignId)));
      const configEntries = await Promise.all(
        uniqueCampaignIds.map(async (cid) => [cid, await storage.getCampaignConfig(cid)] as const),
      );
      const configByCampaign = new Map(configEntries);
      const sanitizedVotes = userVotes.map((v) => {
        const cfg = configByCampaign.get(v.pair.campaignId);
        const vis = cfg?.blinding.aiVisibility ?? "always_show";
        const isRevealed =
          vis === "always_show"
            ? true
            : vis === "blind_ai"
              ? false
              : v.revealedAiAt != null;
        return {
          ...v,
          pair: cfg
            ? stripAiFieldsForClient(v.pair, cfg, userId, isRevealed)
            : { ...v.pair, isSentinel: false, sentinelExpected: null },
        };
      });
      res.json(sanitizedVotes);
    } catch (error) {
      console.error("Error fetching user votes:", error);
      res.status(500).json({ message: "Failed to fetch vote history" });
    }
  });

  // Edit a vote (correction from vote-history) — supersedes the prior vote via
  // the same atomic create-or-supersede path as POST.
  app.patch("/api/pairs/:id/vote", requireAuth, requireCampaignAccess("pairParam"), castVoteHandler);

  // ==================== ADMIN ROUTES ====================

  // Get admin dashboard stats
  app.get("/api/admin/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAdminStats();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching admin stats:", error);
      res.status(500).json({ message: "Failed to fetch admin stats" });
    }
  });

  // Domain management is now handled via Clerk Dashboard allowlist
  // and the ALLOWED_EMAIL_DOMAINS environment variable.
  // The /api/admin/domains routes have been removed.

  // ==================== INTER-RATER RELIABILITY ====================

  // Get Krippendorff's Alpha for a campaign
  app.get("/api/campaigns/:id/alpha", requireAuth, requireCampaignAccess("param"), async (req, res) => {
    try {
      const result = await storage.calculateKrippendorffAlpha(req.params.id);
      res.json(result);
    } catch (error) {
      console.error("Error calculating alpha:", error);
      res.status(500).json({ message: "Failed to calculate alpha" });
    }
  });

  // ==================== IMPORT TEMPLATES ====================

  // Get all import templates
  app.get("/api/import-templates", requireAdmin, async (req, res) => {
    try {
      const templates = await storage.getImportTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Error fetching templates:", error);
      res.status(500).json({ message: "Failed to fetch templates" });
    }
  });

  // Create import template
  app.post("/api/import-templates", requireAdmin, async (req, res) => {
    try {
      const { name, description, columnMappings } = req.body;
      if (!name || !columnMappings) {
        return res.status(400).json({ message: "Name and column mappings are required" });
      }
      const template = await storage.createImportTemplate({
        name,
        description: description || null,
        columnMappings,
        createdBy: getRequestAuth(req).userId!,
      });
      res.status(201).json(template);
    } catch (error) {
      console.error("Error creating template:", error);
      res.status(500).json({ message: "Failed to create template" });
    }
  });

  // Get single import template by id
  app.get("/api/import-templates/:id", requireAdmin, async (req, res) => {
    try {
      const template = await storage.getImportTemplate(req.params.id);
      if (!template) {
        return res.status(404).json({ message: "Template not found" });
      }
      res.json(template);
    } catch (error) {
      console.error("Error fetching template:", error);
      res.status(500).json({ message: "Failed to fetch template" });
    }
  });

  // Delete import template
  app.delete("/api/import-templates/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteImportTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting template:", error);
      res.status(500).json({ message: "Failed to delete template" });
    }
  });

  // ==================== ANALYTICS ROUTES ====================
  // Aggregate analytics (summary, vote distribution, alpha) are open to any
  // campaign member (owner|participant). Per-reviewer, decision-linked analytics
  // (reviewers, disagreements, skips) are OWNER/ADMIN ONLY — exposing another
  // reviewer's identity, score-linked notes, or vote patterns to an active
  // participant would break blinding (reviewers must stay independent).

  // Campaign analytics summary (all campaigns)
  app.get("/api/analytics/campaigns", requireAuth, async (req, res) => {
    try {
      // Cross-campaign aggregate — restrict to the reviewer's visible set so it
      // cannot leak other campaigns' totals (admins: unfiltered).
      const visibleIds = isAdminReq(req)
        ? undefined
        : await storage.getVisibleCampaignIds(getRequestAuth(req).userId!);
      const summary = await storage.getCampaignAnalyticsSummary(visibleIds);
      res.json(summary);
    } catch (error) {
      console.error("Error fetching analytics summary:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Vote distribution for a campaign
  app.get("/api/analytics/campaigns/:id/votes", requireAuth, requireCampaignAccess("param"), async (req, res) => {
    try {
      const distribution = await storage.getVoteDistribution(req.params.id);
      res.json(distribution);
    } catch (error) {
      console.error("Error fetching vote distribution:", error);
      res.status(500).json({ message: "Failed to fetch vote distribution" });
    }
  });

  // Reviewer stats for a campaign — per-reviewer identity + vote patterns (blinding: owner/admin only)
  app.get("/api/analytics/campaigns/:id/reviewers", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const stats = await storage.getReviewerStats(req.params.id);
      res.json(stats);
    } catch (error) {
      console.error("Error fetching reviewer stats:", error);
      res.status(500).json({ message: "Failed to fetch reviewer stats" });
    }
  });

  // High disagreement pairs — includes score-linked reviewer notes (blinding: owner/admin only)
  app.get("/api/analytics/campaigns/:id/disagreements", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const pairs = await storage.getHighDisagreementPairs(req.params.id, limit);
      const byConfidence = await storage.getDisagreementByConfidence(req.params.id);
      res.json({ pairs, byConfidence });
    } catch (error) {
      console.error("Error fetching disagreement data:", error);
      res.status(500).json({ message: "Failed to fetch disagreement data" });
    }
  });

  // Skip analysis — includes per-reviewer skip breakdown (blinding: owner/admin only)
  app.get("/api/analytics/campaigns/:id/skips", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const analysis = await storage.getSkipAnalysis(req.params.id);
      res.json(analysis);
    } catch (error) {
      console.error("Error fetching skip analysis:", error);
      res.status(500).json({ message: "Failed to fetch skip analysis" });
    }
  });

  // Votes over time (optional campaignId query param). campaignId arrives as a
  // query param (not a route param), so the access check is inline rather than
  // via the requireCampaignAccess middleware:
  //   - ?campaignId present → the caller must be a member of that campaign (or
  //     admin); non-members get 404 (enumeration hardening).
  //   - absent → restrict the all-campaign aggregate to the caller's visible set.
  app.get("/api/analytics/votes-over-time", requireAuth, async (req, res) => {
    try {
      const campaignId = req.query.campaignId as string | undefined;
      const admin = isAdminReq(req);
      const userId = getRequestAuth(req).userId!;

      if (campaignId) {
        if (!admin) {
          const membership = await storage.getCampaignMembership(campaignId, userId);
          if (!membership) return res.status(404).json({ message: "Not found" });
        }
        const data = await storage.getVotesOverTime(campaignId);
        return res.json(data);
      }

      const visibleIds = admin ? undefined : await storage.getVisibleCampaignIds(userId);
      const data = await storage.getVotesOverTime(undefined, visibleIds);
      res.json(data);
    } catch (error) {
      console.error("Error fetching votes over time:", error);
      res.status(500).json({ message: "Failed to fetch votes over time" });
    }
  });

  // Execute read-only SQL query (admin only)
  app.post("/api/database/query", requireAdmin, async (req, res) => {
    try {
      const { sql } = req.body;
      if (!sql || typeof sql !== "string") {
        return res.status(400).json({ message: "SQL query is required" });
      }

      const normalizedSql = sql.trim().replace(/\s+/g, " ").toUpperCase();
      
      const forbiddenPatterns = [
        /^INSERT\b/i, /^UPDATE\b/i, /^DELETE\b/i, /^DROP\b/i, /^ALTER\b/i,
        /^CREATE\b/i, /^TRUNCATE\b/i, /^GRANT\b/i, /^REVOKE\b/i, 
        /^EXECUTE\b/i, /^EXEC\b/i, /^CALL\b/i, /^SET\b/i, /^VACUUM\b/i,
        /^COPY\b/i, /^LOCK\b/i, /^REINDEX\b/i, /^CLUSTER\b/i,
        /;\s*INSERT\b/i, /;\s*UPDATE\b/i, /;\s*DELETE\b/i, /;\s*DROP\b/i,
        /;\s*ALTER\b/i, /;\s*CREATE\b/i, /;\s*TRUNCATE\b/i,
      ];
      
      const containsForbidden = forbiddenPatterns.some(pattern => pattern.test(sql));
      
      if (containsForbidden) {
        return res.status(403).json({ message: "Only SELECT queries are allowed. Mutating operations are blocked." });
      }
      
      if (!normalizedSql.startsWith("SELECT ") && !normalizedSql.startsWith("WITH ") && !normalizedSql.startsWith("EXPLAIN ")) {
        return res.status(403).json({ message: "Only SELECT, WITH, or EXPLAIN queries are allowed" });
      }

      const startTime = Date.now();
      const result = await storage.executeReadOnlyQuery(sql);
      const executionTime = Date.now() - startTime;

      res.json({
        columns: result.columns,
        rows: result.rows,
        rowCount: result.rows.length,
        executionTime,
      });
    } catch (error: any) {
      console.error("Query error:", error);
      res.status(400).json({ message: error.message || "Query execution failed" });
    }
  });

  // ==================== STATISTICAL VERIFICATION & REPORTING ====================

  app.get("/api/campaigns/:id/stats", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const bundle = await storage.getCampaignStatsBundle(req.params.id);
      if (!bundle) return res.status(404).json({ message: "Campaign not found" });
      res.json(bundle);
    } catch (error) {
      console.error("Error computing campaign stats bundle:", error);
      res.status(500).json({ message: "Failed to compute campaign statistics" });
    }
  });

  app.get("/api/campaigns/:id/report", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const report = await storage.getCampaignVerificationReport(req.params.id);
      if (!report) return res.status(404).json({ message: "Campaign not found" });
      res.json(report);
    } catch (error) {
      console.error("Error building verification report:", error);
      res.status(500).json({ message: "Failed to build verification report" });
    }
  });

  app.post("/api/stats/sample-size", requireAuth, async (req, res) => {
    try {
      const {
        targetRaters,
        expectedAgreement,
        expectedPrevalence,
        desiredCiWidth,
      } = req.body ?? {};
      const result = computeSampleSize({
        targetRaters: Number(targetRaters),
        expectedAgreement: Number(expectedAgreement),
        expectedPrevalence: Number(expectedPrevalence),
        desiredCiWidth: Number(desiredCiWidth),
      });
      res.json(result);
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Invalid sample size parameters" });
    }
  });

  // ==================== ADJUDICATION & PAIR DEPRECATION ====================

  app.get("/api/campaigns/:id/adjudications", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const queue = await storage.getCampaignAdjudications(req.params.id);
      if (!queue) return res.status(404).json({ message: "Campaign not found" });
      res.json(queue);
    } catch (error) {
      console.error("Error fetching adjudication queue:", error);
      res.status(500).json({ message: "Failed to fetch adjudication queue" });
    }
  });

  app.post("/api/campaigns/:id/adjudicate/:pairId", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const { decision, resolvedPayload, reason, replacedByPairId } = req.body ?? {};
      if (!(ADJUDICATION_STATUS_VALUES as readonly string[]).includes(decision)) {
        return res.status(400).json({
          message: `Invalid decision. Allowed: ${ADJUDICATION_STATUS_VALUES.join(", ")}.`,
        });
      }
      if (typeof reason !== "string" || reason.trim() === "") {
        return res.status(400).json({ message: "An adjudication reason is required." });
      }
      const userId = getRequestAuth(req).userId!;
      const updated = await storage.adjudicatePair(req.params.id, req.params.pairId, {
        decision,
        resolvedPayload: resolvedPayload ?? null,
        reason: reason.trim(),
        userId,
        replacedByPairId: typeof replacedByPairId === "string" && replacedByPairId.trim() !== ""
          ? replacedByPairId.trim()
          : null,
      });
      if (!updated) return res.status(404).json({ message: "Pair not found in campaign" });
      res.json(updated);
    } catch (error: any) {
      if (error?.message === "Replacement pair not found in campaign") {
        return res.status(400).json({ message: error.message });
      }
      console.error("Error adjudicating pair:", error);
      res.status(500).json({ message: "Failed to adjudicate pair" });
    }
  });

  app.post("/api/campaigns/:id/deprecate/:pairId", requireAuth, requireCampaignOwner("param"), async (req, res) => {
    try {
      const { reason, replacedByPairId } = req.body ?? {};
      if (typeof reason !== "string" || reason.trim() === "") {
        return res.status(400).json({ message: "A deprecation reason is required." });
      }
      const userId = getRequestAuth(req).userId!;
      const updated = await storage.deprecatePair(req.params.id, req.params.pairId, {
        reason: reason.trim(),
        userId,
        replacedByPairId: typeof replacedByPairId === "string" && replacedByPairId.trim() !== ""
          ? replacedByPairId.trim()
          : null,
      });
      if (!updated) return res.status(404).json({ message: "Pair not found in campaign" });
      res.json(updated);
    } catch (error: any) {
      if (error?.message === "Replacement pair not found in campaign") {
        return res.status(400).json({ message: error.message });
      }
      console.error("Error deprecating pair:", error);
      res.status(500).json({ message: "Failed to deprecate pair" });
    }
  });

  // ==================== CAMPAIGN TEMPLATES (#6) ====================

  app.get("/api/campaign-templates", requireAdmin, async (_req, res) => {
    try {
      const templates = await storage.ensureDefaultCampaignTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Error fetching campaign templates:", error);
      res.status(500).json({ message: "Failed to fetch campaign templates" });
    }
  });

  app.post("/api/campaign-templates", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignTemplateSchema.safeParse({
        ...req.body,
        createdBy: getRequestAuth(req).userId!,
      });
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid campaign template", errors: parsed.error.errors });
      }
      const created = await storage.createCampaignTemplate(parsed.data);
      res.status(201).json(created);
    } catch (error) {
      console.error("Error creating campaign template:", error);
      res.status(500).json({ message: "Failed to create campaign template" });
    }
  });

  app.delete("/api/campaign-templates/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteCampaignTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting campaign template:", error);
      res.status(500).json({ message: "Failed to delete campaign template" });
    }
  });

  return httpServer;
}
