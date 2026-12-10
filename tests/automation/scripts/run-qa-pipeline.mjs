import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";
import { generateDashboard } from "./generate-dashboard.mjs";

const repoRoot = resolve(import.meta.dirname, "../../..");
const reportsDir = resolve(repoRoot, "reports");
const runId = process.env.QA_RUN_ID || randomUUID();
const startedAt = new Date().toISOString();
const startMs = Date.now();

function gitInfo(args, fallback = "unknown") {
  try {
    return (
      execFileSync("git", args, {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || fallback
    );
  } catch {
    return fallback;
  }
}

function isPortListening(host, port) {
  return new Promise((resolvePromise) => {
    const socket = net.createConnection({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolvePromise(true);
    });
    socket.once("error", () => {
      resolvePromise(false);
    });
  });
}

async function waitForServer(url, child, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test application exited early with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {
      // Wait for server startup
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for test application at ${url}.`);
}

function runCommand(command, args, env = {}) {
  const t0 = Date.now();
  const res = spawnSync(command, args, {
    cwd: repoRoot,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  const durationMs = Date.now() - t0;
  const exitCode = res.status ?? (res.signal ? 130 : 1);
  return {
    status: res.signal ? "interrupted" : exitCode === 0 ? "passed" : "failed",
    exitCode,
    durationMs,
    command: [command, ...args].join(" "),
  };
}

function clearStaleArtifacts() {
  mkdirSync(reportsDir, { recursive: true });
  for (const name of [
    "unit-results.json",
    "integration-results.json",
    "results.json",
    "junit.xml",
    "failed-tests.json",
    "failed-tests.csv",
    "pipeline-summary.json",
    "phase3-results.json",
  ]) {
    const target = resolve(reportsDir, name);
    if (existsSync(target)) rmSync(target, { force: true });
  }
}

function resolvePlaywrightGrep(scope, rawGrep) {
  const trimmed = String(rawGrep || "").trim();
  if (trimmed && trimmed !== "@all") return trimmed;
  if (scope === "phase3") return "@phase3";
  if (scope === "phase2") return "@phase2";
  return "";
}

async function main() {
  clearStaleArtifacts();

  const scope = (process.env.QA_SCOPE || "phase2").toLowerCase();
  const qaSource = (process.env.QA_SOURCE || "overlay").toLowerCase();
  const pwGrep = resolvePlaywrightGrep(scope, process.env.QA_PW_GREP);
  const runPlaywright = scope === "phase2" || scope === "phase3" || scope === "all";
  const runPhase3 = scope === "phase3" || scope === "all";

  let typecheckPassed = process.env.QA_TYPECHECK_PASSED === "1";
  const buildPassed = process.env.QA_BUILD_PASSED === "1";
  if (!typecheckPassed && existsSync(resolve(repoRoot, "node_modules/.bin/tsc"))) {
    const tc = runCommand(resolve(repoRoot, "node_modules/.bin/tsc"), ["--noEmit"]);
    typecheckPassed = tc.status === "passed";
  }

  const suites = {
    unit: { status: "not-run", exitCode: null, durationMs: 0, command: "npm test" },
    integration: { status: "not-run", exitCode: null, durationMs: 0, command: "npm run test:integration" },
    playwright: { status: "not-run", exitCode: null, durationMs: 0, command: `playwright test (${scope}${pwGrep ? `: ${pwGrep}` : ": all"})` },
    phase3: { status: "not-run", exitCode: null, durationMs: 0, command: "node tests/automation/phase3/run-phase3.mjs" },
  };

  let managedServer = null;
  let playwrightBaseUrl = process.env.PW_BASE_URL || "http://127.0.0.1:3016";
  let playwrightReuse = process.env.PW_REUSE_SERVER === "1" ? "1" : "0";
  let interrupted = false;

  const onSignal = () => {
    interrupted = true;
    if (managedServer && managedServer.exitCode === null) {
      managedServer.kill("SIGTERM");
    }
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    console.log("\n=== [1/3] Running Unit Tests ===");
    suites.unit = runCommand(process.execPath, [
      "--disable-warning=ExperimentalWarning",
      "--test",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
      "--test-reporter-destination=./reports/unit-results.json",
      "tests/*.test.ts",
    ]);

    console.log("\n=== [2/3] Running Integration & Database Tests ===");
    const envLocalPath = resolve(repoRoot, ".env.local");
    if (!existsSync(envLocalPath)) {
      const reason = "Missing .env.local. Run `npm run backend:start` to start the isolated local Supabase stack.";
      console.warn(`Integration suite blocked: ${reason}`);
      suites.integration = {
        status: "blocked",
        exitCode: 1,
        durationMs: 0,
        command: "npm run test:integration",
        reason,
      };
    } else {
      const integrationOrigin = "http://127.0.0.1:3014";
      const portBusy = await isPortListening("127.0.0.1", 3014);

      if (portBusy && process.env.PW_REUSE_SERVER !== "1") {
        const reason =
          "Port 127.0.0.1:3014 is already in use and PW_REUSE_SERVER!=1; integration suite marked blocked to avoid hitting an unverified development server.";
        console.warn(`Integration suite blocked: ${reason}`);
        suites.integration = {
          status: "blocked",
          exitCode: 1,
          durationMs: 0,
          command: "npm run test:integration",
          reason,
        };
      } else {
        if (!portBusy) {
          managedServer = spawn(
            process.execPath,
            [resolve(repoRoot, "tests/automation/scripts/start-test-app.mjs")],
            {
              cwd: repoRoot,
              env: {
                ...process.env,
                INSTANTQUOTE_ENV: "local",
                INSTANTQUOTE_APP_ORIGIN: integrationOrigin,
                PW_BASE_URL: integrationOrigin,
              },
              stdio: "inherit",
            },
          );
          await waitForServer(integrationOrigin, managedServer);
        }
        playwrightBaseUrl = integrationOrigin;
        playwrightReuse = "1";

        suites.integration = runCommand(process.execPath, [
          "--conditions=react-server",
          "--env-file=.env.local",
          "--test",
          "--test-reporter=spec",
          "--test-reporter-destination=stdout",
          "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
          "--test-reporter-destination=./reports/integration-results.json",
          "tests/*.integration.mjs",
        ]);
      }
    }

    if (runPlaywright) {
      console.log("\n=== [3/4] Running Playwright UI & API Suite ===");
      const pwArgs = ["test", "--config", "tests/automation/playwright.config.ts"];
      if (pwGrep) pwArgs.push("--grep", pwGrep);
      suites.playwright = runCommand(
        resolve(repoRoot, "node_modules/.bin/playwright"),
        pwArgs,
        {
          QA_RUN_ID: runId,
          PW_BASE_URL: playwrightBaseUrl,
          PW_REUSE_SERVER: playwrightReuse,
        },
      );
    }

    if (runPhase3) {
      console.log("\n=== [4/4] Running Phase 3 Comprehensive Suite ===");
      suites.phase3 = runCommand(
        process.execPath,
        [resolve(repoRoot, "tests/automation/phase3/run-phase3.mjs")],
        {
          PW_BASE_URL: playwrightBaseUrl,
          PLAYWRIGHT_BASE_URL: playwrightBaseUrl,
          INSTANTQUOTE_APP_ORIGIN: playwrightBaseUrl,
          QA_TYPECHECK_PASSED: typecheckPassed ? "1" : "0",
          QA_BUILD_PASSED: buildPassed ? "1" : "0",
        },
      );
    }
  } catch (error) {
    console.error("QA pipeline error:", error);
    interrupted = true;
  } finally {
    if (managedServer && managedServer.exitCode === null) {
      managedServer.kill("SIGTERM");
    }

    const statuses = Object.values(suites).map((s) => s.status);
    let overallStatus = "passed";
    if (interrupted || statuses.includes("interrupted")) overallStatus = "interrupted";
    else if (statuses.includes("failed")) overallStatus = "failed";
    else if (statuses.includes("blocked")) overallStatus = "blocked";

    const summaryPayload = {
      runId,
      scope,
      qaSource,
      appRef: process.env.QA_APP_REF || null,
      pwGrep: pwGrep || "@all",
      phase3Batch: runPhase3 ? (process.env.QA_PHASE3_BATCH || "all") : "none",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      branch: gitInfo(["rev-parse", "--abbrev-ref", "HEAD"]),
      workflowBranch: process.env.GITHUB_REF_NAME || gitInfo(["rev-parse", "--abbrev-ref", "HEAD"]),
      commit: process.env.QA_APP_COMMIT || gitInfo(["rev-parse", "--short", "HEAD"]),
      qaCommit: process.env.QA_FRAMEWORK_COMMIT || gitInfo(["rev-parse", "--short", "HEAD"]),
      checks: {
        typecheck: typecheckPassed,
        build: buildPassed,
        migrations: suites.integration.status === "passed",
      },
      environment: {
        runner: process.env.GITHUB_ACTIONS ? "GitHub Actions (ubuntu-latest)" : "Local host",
        appOrigin: playwrightBaseUrl,
        nodeVersion: process.version,
        isolatedBackend: existsSync(resolve(repoRoot, ".env.local")),
      },
      overallStatus,
      suites,
    };

    if (runPhase3 && existsSync(resolve(repoRoot, "tests/automation/scripts/reconcile-phase3-requirements.py"))) {
      spawnSync("python3", [resolve(repoRoot, "tests/automation/scripts/reconcile-phase3-requirements.py")], {
        cwd: repoRoot,
        env: { ...process.env, QA_APP_COMMIT: summaryPayload.commit },
        stdio: "inherit",
      });
    }

    writeFileSync(resolve(reportsDir, "pipeline-summary.json"), JSON.stringify(summaryPayload, null, 2) + "\n", "utf8");
    const { outPath } = generateDashboard({ repoRoot });
    console.log(`\nConsolidated QA dashboard written to ${outPath}`);

    const firstFailure = Object.values(suites).find((s) => s.exitCode && s.exitCode !== 0);
    if (interrupted || firstFailure) {
      process.exitCode = firstFailure?.exitCode ?? 1;
    }
  }
}

await main();
