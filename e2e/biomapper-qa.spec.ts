import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";
import {
  ADMIN_STORAGE_STATE,
  REVIEWER_STORAGE_STATE,
  allowingExpectedStatus,
  archiveCampaignSafe,
  assertNoRuntimeErrors,
  attachRuntimeErrorGuards,
  maybeSetupClerkToken,
} from "./helpers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(__dirname, "fixtures", "biomapper-smoke.json");

test.describe.serial("BioMapper Verification End-to-End QA", () => {
  let createdCampaignId = "";
  const uniqueName = `[QA-E2E-${Date.now()}] BioMapper Certificate QA`;

  test.afterAll(async ({ browser }) => {
    await archiveCampaignSafe(browser, createdCampaignId);
  });

  test("organizer creates certificate campaign via wizard with seeded templates, upload, sample size, and synced min votes", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
    });
    const page = await context.newPage();
    const guard = attachRuntimeErrorGuards(page);

    try {
      await maybeSetupClerkToken(page);
      await page.goto("/admin/campaigns");
      await expect(
        page.getByRole("heading", { name: "Campaign Management" }),
      ).toBeVisible();

      await page.getByTestId("button-create-campaign").first().click();
      const step1 = page.getByTestId("wizard-step-1");
      await expect(step1).toBeVisible();

      // Verify all 3 seeded BioMapper templates render alongside custom card.
      await expect(
        step1.getByRole("button", { name: /Single-Entity Certificate Audit/i }),
      ).toBeVisible();
      await expect(
        step1.getByRole("button", { name: /2-Cohort Harmonization Review/i }),
      ).toBeVisible();
      await expect(
        step1.getByRole("button", { name: /N-Cohort Over-Merge Partition/i }),
      ).toBeVisible();

      await step1
        .getByRole("button", { name: /Single-Entity Certificate Audit/i })
        .click();
      await page.getByTestId("input-campaign-name").fill(uniqueName);
      await expect(page.getByTestId("input-campaign-type")).toHaveValue(
        "certificate_review",
      );

      // Step 2: upload biomapper_entity JSON bundle (4 items: 1 unmapped, 1 warmup).
      await page.getByTestId("wizard-button-next").click();
      await page.getByTestId("wizard-input-file").setInputFiles(FIXTURE_PATH);
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("biomapper_entity");
      await expect(dialog).toContainText("4 items");
      await expect(dialog).toContainText("1 unmapped");
      await expect(dialog).toContainText("1 warmups");

      // Step 3: Consensus accordion is expanded and min votes is visible.
      await page.getByTestId("wizard-button-next").click();
      await expect(page.getByTestId("wizard-step-3")).toBeVisible();
      await expect(page.getByTestId("config-section-consensus")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect(page.getByTestId("input-min-votes")).toHaveValue("2");

      // Step 4: Rotondi-Donner calculation, Sync min votes to 3, launch active.
      await page.getByTestId("wizard-button-next").click();
      await expect(page.getByTestId("wizard-step-4")).toBeVisible();

      await page.getByTestId("button-compute-sample-size").click();
      await expect(page.getByTestId("text-ss-required-items")).toHaveText(
        /^\d+$/,
      );
      await expect(page.getByTestId("text-ss-total-reviews")).toHaveText(
        /^\d+$/,
      );

      await page.getByTestId("button-sync-min-votes").click();
      await expect(page.getByTestId("wizard-step-4")).toContainText(
        "Min votes: 3 | Raters / item: 3",
      );

      await page.getByTestId("button-submit-campaign").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const campaigns = await page.evaluate(async () => {
        const res = await fetch("/api/campaigns", { credentials: "include" });
        return res.json();
      });
      const created = campaigns.find(
        (c: { name: string }) => c.name === uniqueName,
      );
      expect(created, "created campaign should exist in /api/campaigns").toBeTruthy();
      createdCampaignId = created.id;
      expect(created.status).toBe("active");
      expect(created.totalPairs).toBe(3);

      assertNoRuntimeErrors(guard);
    } finally {
      await context.close();
    }
  });

  test("reviewer sees access guard, joins campaign, passes wire blinding, Stage 1-2 reload persistence, reason enforcement, and vote edit supersession", async ({
    browser,
  }) => {
    expect(createdCampaignId).toBeTruthy();
    const context = await browser.newContext({
      storageState: REVIEWER_STORAGE_STATE,
    });
    const page = await context.newPage();
    const guard = attachRuntimeErrorGuards(page);

    try {
      await maybeSetupClerkToken(page);

      // Access guard before joining: hidden on home and 403 on next-pair.
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: /Your campaigns/i }),
      ).toBeVisible();
      await expect(
        page.getByTestId(`card-campaign-${createdCampaignId}`),
      ).toHaveCount(0);

      const preJoinNextPairStatus = await allowingExpectedStatus(
        guard,
        [403, 404],
        async () =>
          page.evaluate(async (id) => {
            const res = await fetch(`/api/campaigns/${id}/next-pair`, {
              credentials: "include",
            });
            return res.status;
          }, createdCampaignId),
      );
      expect([403, 404]).toContain(preJoinNextPairStatus);

      // Join campaign and enter review session.
      await page.goto(`/campaigns/${createdCampaignId}/join`);
      await expect(page).toHaveURL(new RegExp(`/review/${createdCampaignId}`));
      await expect(page.getByTestId("text-campaign-title")).toContainText(
        uniqueName,
      );

      // Warmup calibration item first, while capturing the exact wire payload for the next live item.
      await expect(page.getByTestId("badge-warmup-remaining")).toBeVisible();
      await page.getByTestId("button-certificate-confirmed").click();
      const liveNextPairPromise = page.waitForResponse(async (res) => {
        if (
          !res.url().includes(`/api/campaigns/${createdCampaignId}/next-pair`) ||
          res.request().method() !== "GET" ||
          res.status() !== 200
        ) {
          return false;
        }
        const body = await res.json().catch(() => null);
        return Boolean(body && body.pair && !body.isWarmup);
      });
      await page.getByTestId("button-primary-review-action").click();
      await expect(page.getByTestId("banner-warmup-feedback")).toBeVisible();

      // Stage 1 live item: guarantee a mapped item (skip UNMAPPED if served first) so all AI fields & candidates are exercised.
      await expect(page.getByTestId("panel-ai-locked")).toBeVisible();
      const stage1Response = await liveNextPairPromise;
      let stage1Data = await stage1Response.json();
      if (stage1Data.pair.sourceId === "SYN:E2E_UNMAPPED") {
        const skippedId = stage1Data.pair.id;
        const mappedNextPairPromise = page.waitForResponse(async (res) => {
          if (
            !res.url().includes(`/api/campaigns/${createdCampaignId}/next-pair`) ||
            res.request().method() !== "GET" ||
            res.status() !== 200
          ) {
            return false;
          }
          const body = await res.json().catch(() => null);
          return Boolean(
            body && body.pair && !body.isWarmup && body.pair.id !== skippedId,
          );
        });
        await page.getByTestId("button-skip").click();
        stage1Data = await (await mappedNextPairPromise).json();
        await expect(page.getByTestId("text-entity-source")).not.toContainText(
          "Unmapped Synthetic Peptide E2E",
        );
      }

      expect(stage1Data.isWarmup).toBe(false);
      expect(stage1Data.aiRevealed).toBe(false);
      expect(stage1Data.pair.sourceId).not.toBe("SYN:E2E_UNMAPPED");
      expect(stage1Data.pair.llmConfidence).toBeNull();
      expect(stage1Data.pair.llmReasoning).toBeNull();
      expect(stage1Data.pair.resolutionLayer).toBe("unspecified");
      expect(stage1Data.pair.resolutionCertificate).toBeNull();
      expect(Array.isArray(stage1Data.pair.candidates)).toBe(true);
      expect(stage1Data.pair.candidates.length).toBeGreaterThanOrEqual(2);
      for (const c of stage1Data.pair.candidates) {
        expect(c.score).toBeNull();
        expect(c.isChosen).toBe(false);
      }

      const lockedSourceText = (
        await page.getByTestId("text-entity-source").innerText()
      ).trim();

      // Stage 1 lock -> Stage 2 reveal: verify stripped AI fields & candidates return on the wire.
      const revealPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/pairs/${stage1Data.pair.id}/reveal`) &&
          res.request().method() === "POST" &&
          res.status() === 200,
      );
      await page.getByTestId("button-certificate-wrong_node").click();
      await page.getByTestId("button-primary-review-action").click();
      const revealData = await (await revealPromise).json();
      expect(revealData.aiRevealed).toBe(true);
      expect(typeof revealData.pair.llmConfidence).toBe("number");
      expect(revealData.pair.llmConfidence).toBeGreaterThan(0);
      expect(typeof revealData.pair.llmReasoning).toBe("string");
      expect(revealData.pair.llmReasoning.length).toBeGreaterThan(0);
      expect(revealData.pair.resolutionLayer).not.toBe("unspecified");
      expect(revealData.pair.resolutionCertificate).toBeTruthy();
      expect(Array.isArray(revealData.pair.candidates)).toBe(true);
      expect(revealData.pair.candidates.length).toBeGreaterThanOrEqual(2);
      expect(
        revealData.pair.candidates.some(
          (c: { score: unknown }) => typeof c.score === "number" && c.score > 0,
        ),
      ).toBe(true);
      expect(
        revealData.pair.candidates.some(
          (c: { isChosen: boolean }) => c.isChosen === true,
        ),
      ).toBe(true);

      await expect(page.getByTestId("panel-ai-locked")).toHaveCount(0);
      await expect(page.getByTestId("panel-ai-evidence-inline")).toBeVisible();
      await expect(
        page.getByTestId("card-resolution-certificate"),
      ).toBeVisible();

      // Reload persistence: revealed Stage 2 item remains pinned and unlocked.
      await page.reload();
      await expect(page.getByTestId("text-campaign-title")).toContainText(
        uniqueName,
      );
      await expect(page.getByTestId("text-entity-source")).toHaveText(
        lockedSourceText,
      );
      await expect(page.getByTestId("panel-ai-locked")).toHaveCount(0);
      await expect(page.getByTestId("panel-ai-evidence-inline")).toBeVisible();
      await expect(
        page.getByTestId("card-resolution-certificate"),
      ).toBeVisible();

      // Reason code required before submitting Wrong node in Stage 2.
      await page.getByTestId("button-primary-review-action").click();
      await expect(page.getByTestId("text-reason-error")).toBeVisible();
      await expect(page.getByTestId("text-progress")).toContainText("0/3");

      await page.getByTestId("button-reason-granularity_mismatch").click();
      await page.getByTestId("button-primary-review-action").click();
      await expect(page.getByTestId("text-progress")).toContainText("1/3");

      // Vote history edit & supersession persistence.
      await page.goto("/vote-history");
      const targetCard = page
        .locator('[data-testid^="card-vote-"]', { hasText: uniqueName })
        .filter({ hasText: lockedSourceText })
        .first();
      await expect(targetCard).toBeVisible();
      await targetCard.locator('[data-testid^="button-edit-vote-"]').click();

      const dialog = page.getByRole("dialog");
      await expect(page.getByTestId("button-save-vote")).toBeVisible();
      expect(
        await dialog.getByTestId("input-certificate-suggested-id").count(),
      ).toBeLessThanOrEqual(1);

      const editNote = "E2E superseded vote note";
      await page.getByTestId("input-edit-notes").fill(editNote);
      await page.getByTestId("button-save-vote").click();
      await expect(dialog).toHaveCount(0);

      await page.reload();
      const updatedCards = page.locator('[data-testid^="card-vote-"]', {
        hasText: uniqueName,
      });
      await expect(
        updatedCards.filter({ hasText: "Superseded" }).first(),
      ).toBeVisible();
      await expect(
        updatedCards.filter({ hasText: editNote }).first(),
      ).toBeVisible();

      assertNoRuntimeErrors(guard);
    } finally {
      await context.close();
    }
  });

  test("report, adjudication workbench, and all 6 exports succeed without em dashes", async ({
    browser,
  }) => {
    expect(createdCampaignId).toBeTruthy();
    const context = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
    });
    const page = await context.newPage();
    const guard = attachRuntimeErrorGuards(page);

    try {
      await maybeSetupClerkToken(page);

      await page.goto(`/campaigns/${createdCampaignId}/report`);
      await expect(page.getByTestId("text-report-title")).toContainText(
        uniqueName,
      );
      await expect(page.getByTestId("report-export-bar")).toBeVisible();

      for (const fmt of ["html", "md", "sssom", "csv", "tsv", "json"] as const) {
        const res = await page.evaluate(
          async ({ id, format }) => {
            const r = await fetch(`/api/campaigns/${id}/export?format=${format}`, {
              credentials: "include",
            });
            return { status: r.status, body: await r.text() };
          },
          { id: createdCampaignId, format: fmt },
        );
        expect(res.status, `export format ${fmt} HTTP status`).toBe(200);
        expect(res.body.length, `export format ${fmt} non-empty`).toBeGreaterThan(
          0,
        );
        if (fmt === "sssom" || fmt === "html" || fmt === "md") {
          expect(
            res.body.includes("\u2014"),
            `${fmt} export must not contain U+2014 em dashes`,
          ).toBe(false);
        }
      }

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("export-sssom").click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/\.sssom\.tsv$/);

      await page.goto(`/campaigns/${createdCampaignId}/adjudicate`);
      await expect(
        page.getByRole("heading", { name: /Adjudication & Chain Triage/i }),
      ).toBeVisible();

      assertNoRuntimeErrors(guard);
    } finally {
      await context.close();
    }
  });

  test("organizer archives campaign via confirmation dialog", async ({
    browser,
  }) => {
    expect(createdCampaignId).toBeTruthy();
    const context = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
    });
    const page = await context.newPage();
    const guard = attachRuntimeErrorGuards(page);

    try {
      await maybeSetupClerkToken(page);
      await page.goto("/admin/campaigns");

      await page
        .getByTestId(`button-campaign-menu-${createdCampaignId}`)
        .click();
      await page.getByRole("menuitem", { name: "Archive" }).click();
      await page
        .getByTestId(`button-confirm-status-archived-${createdCampaignId}`)
        .click();

      await expect
        .poll(async () => {
          return page.evaluate(async (id) => {
            const res = await fetch("/api/campaigns", {
              credentials: "include",
            });
            const list = await res.json();
            return list.find((c: { id: string }) => c.id === id)?.status;
          }, createdCampaignId);
        })
        .toBe("archived");

      assertNoRuntimeErrors(guard);
    } finally {
      await context.close();
    }
  });
});
