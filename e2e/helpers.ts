import { expect, type Browser, type Page, type Response } from "@playwright/test";
import { setupClerkTestingToken } from "@clerk/testing/playwright";

export const ADMIN_STORAGE_STATE = "playwright/.clerk/admin.json";
export const REVIEWER_STORAGE_STATE = "playwright/.clerk/reviewer.json";

export function isLocalAuth(): boolean {
  return process.env.E2E_LOCAL_AUTH === "1";
}

export async function maybeSetupClerkToken(page: Page): Promise<void> {
  if (!isLocalAuth()) {
    await setupClerkTestingToken({ page });
  }
}

export interface RuntimeErrorGuard {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  allowedStatuses: Set<number>;
}

export function attachRuntimeErrorGuards(page: Page): RuntimeErrorGuard {
  const guard: RuntimeErrorGuard = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
    allowedStatuses: new Set<number>(),
  };

  page.on("pageerror", (err) => {
    guard.pageErrors.push(err.message || String(err));
  });

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (
      guard.allowedStatuses.size > 0 &&
      Array.from(guard.allowedStatuses).some((code) =>
        text.includes(`status of ${code}`),
      )
    ) {
      return;
    }
    guard.consoleErrors.push(text);
  });

  page.on("response", (res: Response) => {
    const status = res.status();
    if (status < 500) return;
    const url = res.url();
    if (url.includes("clerk.")) return;
    guard.serverErrors.push(`${status} ${res.request().method()} ${url}`);
  });

  return guard;
}

export async function allowingExpectedStatus<T>(
  guard: RuntimeErrorGuard,
  statuses: number | number[],
  fn: () => Promise<T>,
): Promise<T> {
  const list = Array.isArray(statuses) ? statuses : [statuses];
  for (const s of list) guard.allowedStatuses.add(s);
  try {
    return await fn();
  } finally {
    for (const s of list) guard.allowedStatuses.delete(s);
  }
}

export function assertNoRuntimeErrors(guard: RuntimeErrorGuard): void {
  expect(guard.pageErrors, "unexpected pageerror events").toEqual([]);
  expect(guard.consoleErrors, "unexpected console.error events").toEqual([]);
  expect(guard.serverErrors, "unexpected HTTP >= 500 responses").toEqual([]);
}

export async function archiveCampaignSafe(
  browser: Browser,
  campaignId: string | undefined,
): Promise<void> {
  if (!campaignId) return;
  const context = await browser.newContext({ storageState: ADMIN_STORAGE_STATE });
  const page = await context.newPage();
  try {
    await maybeSetupClerkToken(page);
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Welcome back/i }),
    ).toBeVisible({ timeout: 20_000 });
    await page.evaluate(async (id) => {
      const res = await fetch(`/api/campaigns/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "archived" }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Archive failed with HTTP ${res.status}: ${body}`);
      }
    }, campaignId);
  } catch (err) {
    console.warn(`Cleanup archive warning for ${campaignId}:`, err);
  } finally {
    await context.close();
  }
}
