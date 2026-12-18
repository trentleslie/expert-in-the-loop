import { expect, test } from "@playwright/test";
import {
  ADMIN_STORAGE_STATE,
  assertNoRuntimeErrors,
  attachRuntimeErrorGuards,
  maybeSetupClerkToken,
} from "./helpers";

test.use({ storageState: ADMIN_STORAGE_STATE });

test("seed baseline renders authenticated home without runtime errors", async ({
  page,
}) => {
  const guard = attachRuntimeErrorGuards(page);
  await maybeSetupClerkToken(page);

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Welcome back/i }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Your campaigns/i }),
  ).toBeVisible();

  assertNoRuntimeErrors(guard);
});
