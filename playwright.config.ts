import { defineConfig, devices } from "@playwright/test";

const isLocal = process.env.E2E_LOCAL_AUTH === "1";
const baseURL = isLocal
  ? "http://127.0.0.1:5179"
  : process.env.E2E_BASE_URL || "https://dev.expertintheloop.io";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global.setup.ts",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ["list"],
    ["html", { open: "never" }],
    ["junit", { outputFile: "test-results/e2e-junit.xml" }],
  ],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  ...(isLocal
    ? {
        webServer: {
          command:
            "NODE_ENV=development PORT=5179 DATABASE_URL=pglite://memory EITL_LOCAL_TEST_AUTH=1 VITE_LOCAL_TEST_AUTH=1 npx tsx server/index.ts",
          url: "http://127.0.0.1:5179/",
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      }
    : {}),
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "desktop-chromium",
      dependencies: ["setup"],
      testMatch: /(seed|biomapper-qa)\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-chromium",
      dependencies: ["setup"],
      testMatch: /mobile\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
