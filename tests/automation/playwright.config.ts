import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, devices, firefox, webkit } from "@playwright/test";
import { loadQaEnvironment } from "./config/env.ts";

const qaEnv = loadQaEnvironment();
const automationDir = import.meta.dirname;
const reportsDir = resolve(qaEnv.repoRoot, "reports");
const firefoxDiagnostic = process.env.QA_CI_LEVEL === "firefox-diagnostic";

const hasFirefox = (Boolean(process.env.CI) || process.env.QA_BROWSER === "firefox") || existsSync(firefox.executablePath());
const hasWebKit = (Boolean(process.env.CI) || process.env.QA_BROWSER === "webkit") || existsSync(webkit.executablePath());
const isHeaded = process.env.QA_HEADED === "1" || process.argv.includes("--headed");
const slowMoMs = Number.parseInt(process.env.QA_SLOW_MO || "0", 10) || 0;

export default defineConfig({
  metadata: {
    qaRunId: process.env.QA_RUN_ID ?? "",
    qaAppCommit: process.env.QA_APP_COMMIT ?? "",
    qaCommit: process.env.QA_FRAMEWORK_COMMIT ?? "",
  },
  testDir: resolve(automationDir, "specs"),
  testIgnore: firefoxDiagnostic ? [] : "**/diagnostics/**",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  outputDir: resolve(qaEnv.repoRoot, "test-results"),
  reporter: [
    ["list"],
    ...(process.env.QA_CI_LEVEL ? [[resolve(automationDir, "reporters/ci-progress.ts")] as [string]] : []),
    ["html", { outputFolder: resolve(reportsDir, "html"), open: "never" }],
    ["json", { outputFile: resolve(reportsDir, "results.json") }],
    ["junit", { outputFile: resolve(reportsDir, "junit.xml") }],
    [resolve(automationDir, "reporters/failure-reporter.ts")],
  ],
  use: {
    baseURL: qaEnv.baseURL,
    headless: !isHeaded,
    ...(slowMoMs > 0 ? { launchOptions: { slowMo: slowMoMs } } : {}),
    screenshot: "only-on-failure",
    video: "off",
    trace: process.env.QA_TRACE_MODE === "off" ? "off" : "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    ...(hasFirefox
      ? [
          {
            name: "firefox",
            testMatch: firefoxDiagnostic
              ? /(?:diagnostics\/firefox-lifecycle|phase4\/batch-b-hosted-pages|ui\/dashboard-onboarding)\.spec\.ts$/u
              : /(ui\/(dashboard-onboarding|phase2-coverage-gaps)|phase3\/phase3-suite|phase4\/(batch-a-foundation|batch-[bcdefghj]-.*|batch-i-(security-authz|compatibility-a11y|exploratory-monkey|performance)|ui\/.*|e2e\/.*))\.spec\.ts/,
            use: { ...devices["Desktop Firefox"] },
          },
        ]
      : []),
    ...(hasWebKit
      ? [
          {
            name: "webkit",
            testMatch: /(ui\/(dashboard-onboarding|phase2-coverage-gaps)|phase3\/phase3-suite|phase4\/(batch-a-foundation|batch-[bcdefghj]-.*|batch-i-(security-authz|compatibility-a11y|exploratory-monkey|performance)|ui\/.*|e2e\/.*))\.spec\.ts/,
            use: { ...devices["Desktop Safari"] },
          },
        ]
      : []),
  ],
  webServer: {
    command: `node "${resolve(automationDir, "scripts/start-test-app.mjs")}"`,
    url: qaEnv.baseURL,
    reuseExistingServer: qaEnv.reuseExistingServer,
    timeout: 120_000,
    env: {
      INSTANTQUOTE_ENV: "local",
      INSTANTQUOTE_APP_ORIGIN: qaEnv.baseURL,
      PW_BASE_URL: qaEnv.baseURL,
    },
  },
});
