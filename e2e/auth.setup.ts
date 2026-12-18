import { mkdirSync } from "fs";
import { expect, test as setup, type Page } from "@playwright/test";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import {
  ADMIN_STORAGE_STATE,
  REVIEWER_STORAGE_STATE,
  isLocalAuth,
} from "./helpers";

const AUTH_DIR = "playwright/.clerk";

type Role = "admin" | "reviewer";

async function authenticatePersona(
  page: Page,
  opts: {
    userId: string;
    email: string;
    displayName: string;
    role: Role;
    storagePath: string;
  },
): Promise<void> {
  mkdirSync(AUTH_DIR, { recursive: true });

  if (isLocalAuth()) {
    await page.goto("/login");
    const loginRes = await page.request.post("/api/__test/login-as", {
      data: {
        userId: opts.userId,
        email: opts.email,
        displayName: opts.displayName,
        role: opts.role,
      },
    });
    expect(loginRes.status(), "local test login should succeed").toBe(200);
    await page.goto("/");
  } else {
    await setupClerkTestingToken({ page });
    await page.goto("/login");
    await clerk.loaded({ page });
    await clerk.signIn({ page, emailAddress: opts.email });
    await page.goto("/");
  }

  await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible({
    timeout: 20_000,
  });

  const meResult = await page.evaluate(async () => {
    const res = await fetch("/api/auth/me", { credentials: "include" });
    return {
      status: res.status,
      body: await res.json().catch(() => null),
    };
  });

  expect(meResult.status, "/api/auth/me should return 200").toBe(200);
  expect(
    meResult.body?.user?.email?.toLowerCase(),
    "authenticated email must match persona",
  ).toBe(opts.email.toLowerCase());
  expect(
    meResult.body?.user?.role,
    "authenticated role must match persona",
  ).toBe(opts.role);

  await page.context().storageState({ path: opts.storagePath });
}

setup("authenticate as QA admin", async ({ page }) => {
  await authenticatePersona(page, {
    userId: "e2e-qa-admin",
    email: process.env.E2E_ADMIN_EMAIL || "qa-admin+clerk_test@phenomehealth.org",
    displayName: "QA Admin",
    role: "admin",
    storagePath: ADMIN_STORAGE_STATE,
  });
});

setup("authenticate as QA reviewer", async ({ page }) => {
  await authenticatePersona(page, {
    userId: "e2e-qa-reviewer",
    email: process.env.E2E_REVIEWER_EMAIL || "qa-reviewer+clerk_test@phenomehealth.org",
    displayName: "QA Reviewer",
    role: "reviewer",
    storagePath: REVIEWER_STORAGE_STATE,
  });
});
