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
    "phase4-results.json",
  ]) {
    const target = resolve(reportsDir, name);
    if (existsSync(target)) rmSync(target, { force: true });
  }
}

const SUPPORTED_SCOPES = new Set(["phase1", "phase2", "phase3", "phase4", "all"]);
const SUPPORTED_PHASE4_BATCHES = new Set(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "all"]);

export function validatePhase4BatchInput(rawBatch) {
  const normalized = String(rawBatch || "all").trim().toLowerCase();
  if (!normalized || normalized === "none") return [];
  const tokens = normalized.split(",").map((s) => s.trim()).filter(Boolean);
  for (const token of tokens) {
    if (!SUPPORTED_PHASE4_BATCHES.has(token)) {
      throw new Error(`Unsupported QA_PHASE4_BATCH selector: "${token}". Expected all or A..J.`);
    }
  }
  return tokens;
}

export function resolvePlaywrightGrep(scope, rawGrep) {
  const trimmed = String(rawGrep || "").trim();
  if (trimmed && trimmed !== "@all") return trimmed;
  if (scope === "phase4") return "@phase4";
  if (scope === "phase3") return "@phase3";
  if (scope === "phase2") return "@phase2";
  return "";
}

function parsePipelineOptions() {
  const args = process.argv.slice(2);
  const env = { ...process.env };
  const readVal = (flag) => {
    const match = args.find((a) => a.startsWith(`${flag}=`));
    return match ? match.slice(flag.length + 1) : undefined;
  };
  return {
    validateOnly: args.includes("--validate-selection"),
    scope: (readVal("--scope") || env.QA_SCOPE || "phase2").toLowerCase(),
    rawGrep: readVal("--grep") ?? env.QA_PW_GREP,
    phase3Batch: readVal("--phase3-batch") || env.QA_PHASE3_BATCH || "all",
    phase4Batch: readVal("--phase4-batch") || env.QA_PHASE4_BATCH || "all",
    headed: args.includes("--headed") || env.QA_HEADED === "1",
    slowMo: readVal("--slow-mo") || env.QA_SLOW_MO || "",
    browser: (readVal("--browser") || env.QA_BROWSER || "").toLowerCase(),
    workload: readVal("--workload") || env.QA_WORKLOAD_PROFILE || "",
    qaSource: (env.QA_SOURCE || "overlay").toLowerCase(),
  };
}

function verifyPlaywrightSelection(pwGrep, browserProject = "") {
  const pwBin = resolve(repoRoot, "node_modules/.bin/playwright");
  const args = ["test", "--config", "tests/automation/playwright.config.ts", "--list"];
  if (pwGrep) args.push("--grep", pwGrep);
  if (browserProject) args.push("--project", browserProject);
  const res = spawnSync(pwBin, args, {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, QA_DISCOVERY_ONLY: "1" },
  });
  const output = `${res.stdout || ""}\n${res.stderr || ""}`;
  const totalMatch = output.match(/Total:\s*(\d+)\s+test/iu);
  const discoveredCount = totalMatch ? Number.parseInt(totalMatch[1], 10) : 0;
  if (res.status !== 0 || discoveredCount <= 0) {
    throw new Error(
      `Playwright discovery failed or selected 0 tests (grep="${pwGrep || "@all"}", project="${browserProject || "all"}", exit=${res.status}):\n${output.trim()}`,
    );
  }
  return discoveredCount;
}

async function main() {
  const opts = parsePipelineOptions();
  const validateOnly = opts.validateOnly;
  const scope = opts.scope;
  if (!SUPPORTED_SCOPES.has(scope)) {
    throw new Error(`Unsupported QA_SCOPE "${scope}". Expected one of: ${[...SUPPORTED_SCOPES].join(", ")}.`);
  }

  const qaSource = opts.qaSource;
  const pwGrep = resolvePlaywrightGrep(scope, opts.rawGrep);
  const runPlaywright = scope === "phase2" || scope === "phase3" || scope === "phase4" || scope === "all";
  const runPhase3 = scope === "phase3" || scope === "all";
  const runPhase4 = scope === "phase4" || scope === "all";
  const phase4Batches = runPhase4 ? validatePhase4BatchInput(opts.phase4Batch) : [];
  if (opts.browser && !["chromium", "firefox", "webkit"].includes(opts.browser)) {
    throw new Error(`Unsupported QA_BROWSER "${opts.browser}". Expected chromium | firefox | webkit.`);
  }

  if (runPlaywright) {
    const discovered = verifyPlaywrightSelection(pwGrep, opts.browser);
    console.log(`Discovery preflight passed: ${discovered} Playwright test(s) selected for grep="${pwGrep || "@all"}" (project="${opts.browser || "default"}").`);
  }

  if (validateOnly) {
    console.log(
      `Selection validation passed cleanly (scope=${scope}, grep=${pwGrep || "@all"}, phase4Batches=${phase4Batches.join(",") || "none"}, headed=${opts.headed}, browser=${opts.browser || "all"}). No application tests were executed.`,
    );
    return;
  }

  clearStaleArtifacts();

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
    phase4: { status: "not-run", exitCode: null, durationMs: 0, command: `playwright test --grep ${pwGrep || "@phase4"} (batches=${phase4Batches.join(",") || "none"})` },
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
      if (opts.browser) pwArgs.push("--project", opts.browser);
      if (opts.headed) pwArgs.push("--headed", "--workers=1");
      suites.playwright = runCommand(
        resolve(repoRoot, "node_modules/.bin/playwright"),
        pwArgs,
        {
          QA_RUN_ID: runId,
          PW_BASE_URL: playwrightBaseUrl,
          PW_REUSE_SERVER: playwrightReuse,
          QA_PHASE4_BATCH: phase4Batches.join(",") || "none",
          ...(opts.headed ? { QA_HEADED: "1" } : {}),
          ...(opts.slowMo ? { QA_SLOW_MO: opts.slowMo } : {}),
          ...(opts.browser ? { QA_BROWSER: opts.browser } : {}),
          ...(opts.workload ? { QA_WORKLOAD_PROFILE: opts.workload } : {}),
        },
      );
      if (runPhase4) {
        suites.phase4 = {
          ...suites.playwright,
          command: `playwright test (${scope}, phase4 batches=${phase4Batches.join(",")})`,
        };
      }
    }

    if (runPhase3) {
      console.log("\n=== [4/4] Running Phase 3 Comprehensive Suite ===");
      suites.phase3 = runCommand(
        process.execPath,
        [resolve(repoRoot, "tests/automation/phase3/run-phase3.mjs"), `--batch=${opts.phase3Batch}`],
        {
          PW_BASE_URL: playwrightBaseUrl,
          PLAYWRIGHT_BASE_URL: playwrightBaseUrl,
          INSTANTQUOTE_APP_ORIGIN: playwrightBaseUrl,
          QA_PHASE3_BATCH: opts.phase3Batch,
          QA_TYPECHECK_PASSED: typecheckPassed ? "1" : "0",
          QA_BUILD_PASSED: buildPassed ? "1" : "0",
          ...(opts.headed ? { QA_HEADED: "1" } : {}),
          ...(opts.slowMo ? { QA_SLOW_MO: opts.slowMo } : {}),
          ...(opts.browser ? { QA_BROWSER: opts.browser } : {}),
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
      phase3Batch: runPhase3 ? opts.phase3Batch : "none",
      phase4Batch: runPhase4 ? (phase4Batches.join(",") || "all") : "none",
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
