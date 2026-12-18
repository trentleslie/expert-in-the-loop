import { expect, test } from "@playwright/test";
import {
  ADMIN_STORAGE_STATE,
  archiveCampaignSafe,
  assertNoRuntimeErrors,
  attachRuntimeErrorGuards,
  maybeSetupClerkToken,
} from "./helpers";

test.use({ storageState: ADMIN_STORAGE_STATE });

test.describe("Mobile 390x844 Layout QA", () => {
  let tempCampaignId: string | undefined;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({
      storageState: ADMIN_STORAGE_STATE,
    });
    const page = await context.newPage();
    try {
      await maybeSetupClerkToken(page);
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: /Welcome back/i }),
      ).toBeVisible({ timeout: 20_000 });

      const existing = await page.evaluate(async () => {
        const res = await fetch("/api/campaigns", { credentials: "include" });
        const list = await res.json();
        return Array.isArray(list)
          ? list.some((c: { status: string }) => c.status === "active")
          : false;
      });

      if (!existing) {
        tempCampaignId = await page.evaluate(async () => {
          const createRes = await fetch("/api/campaigns", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: `[QA-E2E-MOBILE-${Date.now()}] Layout Check`,
              campaignType: "certificate_review",
              description: "Temporary campaign for mobile layout test",
            }),
          });
          if (!createRes.ok) {
            throw new Error(`Create mobile temp campaign failed: HTTP ${createRes.status}`);
          }
          const created = await createRes.json();
          return created.id as string;
        });

        await page.evaluate(async (id) => {
          const activateRes = await fetch(`/api/campaigns/${id}`, {
            method: "PATCH",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "active" }),
          });
          if (!activateRes.ok) {
            throw new Error(`Activate mobile temp campaign failed: HTTP ${activateRes.status}`);
          }
        }, tempCampaignId);
      }
    } finally {
      await context.close();
    }
  });

  test.afterAll(async ({ browser }) => {
    await archiveCampaignSafe(browser, tempCampaignId);
  });

  test("primary routes render without horizontal overflow and campaign titles keep readable width", async ({
    page,
  }) => {
    const guard = attachRuntimeErrorGuards(page);
    await maybeSetupClerkToken(page);

    for (const route of ["/", "/admin/campaigns", "/vote-history"]) {
      await page.goto(route);
      await expect(page.locator("main")).toBeVisible();

      if (route === "/") {
        const titles = page.locator('[data-testid^="text-campaign-name-"]');
        await expect(titles.first()).toBeVisible();
        const count = await titles.count();
        expect(count, "at least one campaign title should be visible").toBeGreaterThan(0);
        for (let i = 0; i < Math.min(count, 5); i += 1) {
          const box = await titles.nth(i).boundingBox();
          expect(box?.width ?? 0).toBeGreaterThanOrEqual(140);
        }
      } else if (route === "/admin/campaigns") {
        await expect(
          page.getByRole("heading", { name: "Campaign Management" }),
        ).toBeVisible();
      } else if (route === "/vote-history") {
        await expect(
          page.getByRole("heading", { name: "Vote History" }),
        ).toBeVisible();
      }

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${route} horizontal scrollWidth should fit viewport`,
      ).toBeLessThanOrEqual(overflow.innerWidth + 2);
    }

    assertNoRuntimeErrors(guard);
  });
});
