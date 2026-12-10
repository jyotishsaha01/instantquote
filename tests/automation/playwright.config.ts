import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, devices, firefox, webkit } from "@playwright/test";
import { loadQaEnvironment } from "./config/env.ts";

const qaEnv = loadQaEnvironment();
const automationDir = import.meta.dirname;
const reportsDir = resolve(qaEnv.repoRoot, "reports");

const hasFirefox = Boolean(process.env.CI) || existsSync(firefox.executablePath());
const hasWebKit = Boolean(process.env.CI) || existsSync(webkit.executablePath());

export default defineConfig({
  testDir: resolve(automationDir, "specs"),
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
    ["html", { outputFolder: resolve(reportsDir, "html"), open: "never" }],
    ["json", { outputFile: resolve(reportsDir, "results.json") }],
    ["junit", { outputFile: resolve(reportsDir, "junit.xml") }],
    [resolve(automationDir, "reporters/failure-reporter.ts")],
  ],
  use: {
    baseURL: qaEnv.baseURL,
    screenshot: "off",
    video: "off",
    trace: "off",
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
            testMatch: /(ui\/(dashboard-onboarding|phase2-coverage-gaps)|phase3\/phase3-suite)\.spec\.ts/,
            use: { ...devices["Desktop Firefox"] },
          },
        ]
      : []),
    ...(hasWebKit
      ? [
          {
            name: "webkit",
            testMatch: /(ui\/(dashboard-onboarding|phase2-coverage-gaps)|phase3\/phase3-suite)\.spec\.ts/,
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
