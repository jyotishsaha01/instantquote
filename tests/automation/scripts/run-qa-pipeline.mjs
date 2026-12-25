import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { approvedBrowserExclusion, assertCiBrowserSelection, quickGrep } from "./ci-policy.mjs";
import { generateDashboard } from "./generate-dashboard.mjs";
import { discoverPlaywrightInventory, isSecurityTaggedVariation, playwrightVariations, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";

const repoRoot = resolve(import.meta.dirname, "../../..");
const reportsDir = resolve(repoRoot, "reports");
const appOrigin = "http://127.0.0.1:3014";
const appEnv = { PW_BASE_URL: appOrigin, PLAYWRIGHT_BASE_URL: appOrigin, INSTANTQUOTE_APP_ORIGIN: appOrigin };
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
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Test application exited early with code ${child.exitCode ?? child.signalCode}.`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      await response.body?.cancel();
      if (response.status < 500) return;
    } catch {
      // Wait for server startup
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for test application at ${url}.`);
}

export async function startPipelineApplication({ stdio = "inherit" } = {}) {
  if (!existsSync(resolve(repoRoot, ".env.local"))) {
    return { reason: "Missing .env.local. Start the isolated local Supabase stack with `npm run backend:start`." };
  }
  if (await isPortListening("127.0.0.1", 3014)) {
    return { reason: "Port 127.0.0.1:3014 is occupied. Free it before running this pipeline so it can own and verify the application." };
  }
  const { loadQaEnvironment } = await import("../config/env.ts");
  loadQaEnvironment({ discoveryOnly: false });
  const server = spawn(process.execPath, [resolve(repoRoot, "tests/automation/scripts/start-test-app.mjs")], {
    cwd: repoRoot,
    env: { ...process.env, ...appEnv, INSTANTQUOTE_ENV: "local" },
    stdio,
  });
  try {
    await waitForServer(appOrigin, server);
    return { server };
  } catch (error) {
    return { server, reason: error.message };
  }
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
    "html",
  ]) {
    const target = resolve(reportsDir, name);
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  }
}

const SUPPORTED_SCOPES = new Set(["phase1", "phase2", "phase3", "phase4", "all"]);
const SUPPORTED_PHASE4_BATCHES = new Set(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "all"]);

export function validatePhase4BatchInput(rawBatch) {
  const normalized = String(rawBatch || "all").trim().toLowerCase();
  if (!normalized || normalized === "none") return [];
  const tokens = [...new Set(normalized.split(",").map((s) => s.trim()))];
  if (tokens.includes("all") && tokens.length > 1) {
    throw new Error("QA_PHASE4_BATCH cannot combine all with individual batches.");
  }
  for (const token of tokens) {
    if (!SUPPORTED_PHASE4_BATCHES.has(token)) {
      throw new Error(`Unsupported QA_PHASE4_BATCH selector: "${token}". Expected all or A..J.`);
    }
  }
  return tokens;
}

export function resolvePlaywrightGrep(scope, rawGrep) {
  const requested = String(rawGrep || "").trim();
  const filter = requested && requested !== "@all" ? requested : "";
  const phaseTag = { phase2: "@phase2", phase3: "@phase3" }[scope];
  if (phaseTag && filter) return `(?=.*${phaseTag})(?=.*(?:${filter}))`;
  return phaseTag || filter;
}

export function buildPlaywrightSelection(scope, opts, phase4Batches) {
  const args = ["test", "--config", "tests/automation/playwright.config.ts"];
  const grep = resolvePlaywrightGrep(scope, opts.rawGrep);
  if (scope === "phase4" || scope === "all") {
    const phase4 = phase4Batches.includes("all")
      ? "phase4/"
      : phase4Batches.length ? `phase4/batch-[${phase4Batches.join("")}]-` : "(?!)";
    args.push(scope === "all" ? `specs/(?!phase4/)|specs/${phase4}` : `specs/${phase4}`);
  }
  if (grep) args.push("--grep", grep);
  const excludedTags = ["@stress", "@endurance", ...(opts.ciLevel === "functional" ? ["@security"] : [])];
  if (opts.rawGrep !== "@stress" && opts.rawGrep !== "@endurance") args.push("--grep-invert", excludedTags.join("|"));
  if (opts.browser) args.push("--project", opts.browser);
  if (opts.headed) args.push("--headed");
  return args;
}

function parsePipelineOptions() {
  const args = process.argv.slice(2);
  const env = { ...process.env };
  const ciLevel = env.QA_CI_LEVEL;
  const validateOnly = args.includes("--validate-selection");
  if (ciLevel) {
    if (!["quick", "full", "functional"].includes(ciLevel)) throw new Error("Unknown CI regression level.");
    const functional = ciLevel === "functional";
    return {
      validateOnly, ciLevel, scope: "all", rawGrep: ciLevel === "quick" ? quickGrep : "",
      phase3Batch: functional ? "pricing,fields,templates,regional,entitlements,e2e,release" : "all",
      phase4Batch: "all", headed: false, slowMo: "", browser: ciLevel === "quick" ? "chromium" : "",
      workload: "", qaSource: "native",
    };
  }
  const readVal = (flag) => {
    const match = args.find((a) => a.startsWith(`${flag}=`));
    return match ? match.slice(flag.length + 1) : undefined;
  };
  return {
    validateOnly,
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

function listPlaywrightSelection(args, env) {
  const res = spawnSync(resolve(repoRoot, "node_modules/.bin/playwright"), [...args, "--list", "--reporter=json"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, ...env, QA_DISCOVERY_ONLY: "1" },
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) throw new Error(`Playwright discovery failed: ${res.stderr || res.stdout || res.error}`);
  const report = JSON.parse(res.stdout);
  return { report, ...summarizePlaywrightSelection(report), inventory: discoverPlaywrightInventory(report) };
}

export function summarizePlaywrightSelection(report) {
  const variations = playwrightVariations(report);
  const outcomes = (tests) => {
    const runnable = tests.filter((test) => test.expectedStatus !== "skipped");
    const skipped = tests.filter((test) => test.expectedStatus === "skipped" || test.results?.at(-1)?.status === "skipped");
    const unstarted = runnable.filter((test) => !test.results?.length);
    const flaky = runnable.filter((test) => test.status === "flaky");
    const interrupted = runnable.filter((test) => test.status === "interrupted" || test.results?.at(-1)?.status === "interrupted");
    const explicitlyBlocked = runnable.filter((test) => test.annotations?.some((annotation) => annotation.type === "blocked"));
    const failed = runnable.filter((test) => test.status === "unexpected" || ["failed", "timedOut"].includes(test.results?.at(-1)?.status));
    const executed = runnable.filter((test) => ["passed", "failed", "timedOut"].includes(test.results?.at(-1)?.status));
    const status = failed.length ? "failed"
      : interrupted.length ? "interrupted"
        : explicitlyBlocked.length || skipped.length || unstarted.length || flaky.length || !runnable.length || executed.length !== runnable.length ? "blocked"
          : "passed";
    return { runnable: runnable.length, skipped: skipped.length, unstarted: unstarted.length, flaky: flaky.length, explicitlyBlocked: explicitlyBlocked.length, failed: failed.length, interrupted: interrupted.length, executed: executed.length, status };
  };
  const allTests = variations.map(({ test }) => test);
  const phase4Tests = variations.filter(({ selection }) => /(?:^|\/)phase4\//.test(selection.file)).map(({ test }) => test);
  const all = outcomes(allTests);
  const phase4Result = outcomes(phase4Tests);
  return {
    variations: all.runnable,
    skippedVariations: all.skipped,
    unstartedVariations: all.unstarted,
    flakyVariations: all.flaky,
    blockedVariations: all.explicitlyBlocked,
    failedVariations: all.failed,
    interruptedVariations: all.interrupted,
    executed: all.executed,
    status: all.status,
    phase4Variations: phase4Result.runnable,
    phase4SkippedVariations: phase4Result.skipped,
    phase4UnstartedVariations: phase4Result.unstarted,
    phase4FlakyVariations: phase4Result.flaky,
    phase4BlockedVariations: phase4Result.explicitlyBlocked,
    phase4FailedVariations: phase4Result.failed,
    phase4InterruptedVariations: phase4Result.interrupted,
    phase4Executed: phase4Result.executed,
    phase4Status: phase4Result.status,
  };
}

async function main() {
  const opts = parsePipelineOptions();
  const validateOnly = opts.validateOnly;
  const scope = opts.scope;
  if (!SUPPORTED_SCOPES.has(scope)) {
    throw new Error(`Unsupported QA_SCOPE "${scope}". Expected one of: ${[...SUPPORTED_SCOPES].join(", ")}.`);
  }

  const qaSource = opts.qaSource;
  const pwGrep = opts.rawGrep || "@all";
  const runPlaywright = scope === "phase2" || scope === "phase3" || scope === "phase4" || scope === "all";
  const runPhase3 = opts.ciLevel !== "quick" && (scope === "phase3" || scope === "all");
  const runPhase4 = scope === "phase4" || scope === "all";
  const phase4Batches = runPhase4 ? validatePhase4BatchInput(opts.phase4Batch) : [];
  if (opts.browser && !["chromium", "firefox", "webkit"].includes(opts.browser)) {
    throw new Error(`Unsupported QA_BROWSER "${opts.browser}". Expected chromium | firefox | webkit.`);
  }

  if (opts.slowMo && (!/^\d+$/.test(opts.slowMo) || Number(opts.slowMo) > 5000)) {
    throw new Error("QA_SLOW_MO must be an integer between 0 and 5000 milliseconds.");
  }
  const browserEnv = {
    QA_HEADED: opts.headed ? "1" : "0",
    QA_SLOW_MO: opts.slowMo,
    QA_BROWSER: opts.browser,
    QA_WORKLOAD_PROFILE: opts.workload.trim() || "light",
  };
  const pwArgs = buildPlaywrightSelection(scope, opts, phase4Batches);
  if (opts.ciLevel) pwArgs.push("--retries=0");
  const discovered = runPlaywright ? listPlaywrightSelection(pwArgs, browserEnv) : null;
  if (opts.ciLevel) assertCiBrowserSelection(opts.ciLevel, discovered.report);
  if (opts.ciLevel === "functional") {
    const fullSelection = buildPlaywrightSelection(scope, { ...opts, ciLevel: "full", rawGrep: "" }, phase4Batches);
    const complete = listPlaywrightSelection(fullSelection, browserEnv);
    const selectedIds = new Set(discovered.inventory.map(({id, projectName}) => JSON.stringify([id, projectName])));
    const omitted = complete.inventory.filter(({id, projectName}) =>
      !selectedIds.has(JSON.stringify([id, projectName])));
    const securityIds = new Set(playwrightVariations(complete.report)
      .filter(isSecurityTaggedVariation)
      .map(({selection}) => JSON.stringify([selection.id, selection.projectName])));
    const unexpectedOmissions = omitted.filter(({id, projectName}) =>
      !securityIds.has(JSON.stringify([id, projectName])));
    if (unexpectedOmissions.length) {
      throw new Error(`Functional selection omitted ${unexpectedOmissions.length} scenarios not tagged @security.`);
    }
    const phase3Manifest = JSON.parse(readFileSync(resolve(repoRoot, "reports/phase3/manifest.json"), "utf8"));
    discovered.excludedCoverage = {
      playwrightSecurityVariations: Object.fromEntries(
        Object.entries(Object.groupBy(omitted, ({projectName}) => projectName))
          .map(([browser, rows]) => [browser, rows.length]),
      ),
      totalPlaywrightSecurityVariations: omitted.length,
      phase3SecurityBatch: "Unverified",
      phase3SecurityCases: phase3Manifest.cases.filter(({sheet}) => sheet === "Security cases").length,
      phase4StressAndEndurance: "Unverified; retained as separately opt-in workload suites.",
      productionAndManualGates: "Unverified; local-only tests do not activate external providers or physical devices.",
      fullRegressionGate: "Unverified",
    };
  }
  if (discovered) {
    if (!discovered.variations || (scope === "phase4" && !discovered.phase4Variations)) {
      throw new Error("Playwright selected zero runnable tests for the requested scope, batch, browser and suite.");
    }
    console.log(`Discovery preflight found ${discovered.variations} runnable Playwright variations, including ${discovered.phase4Variations} in Phase 4.`);
  }

  if (validateOnly) {
    if (opts.ciLevel) {
      mkdirSync(reportsDir, { recursive: true });
      writeFileSync(resolve(reportsDir, "ci-discovery-private.json"), JSON.stringify({
        runId, commit: process.env.QA_APP_COMMIT, playwrightSelection: discovered.inventory,
        ...(discovered.excludedCoverage && { excludedCoverage: discovered.excludedCoverage }),
      }), { mode: 0o600 });
    }
    console.log(
      `Selection validation passed cleanly (scope=${scope}, grep=${pwGrep || "@all"}, phase4Batches=${phase4Batches.join(",") || "none"}, headed=${opts.headed}, browser=${opts.browser || "all"}). No application tests were executed.`,
    );
    return;
  }

  if (process.env.QA_DISCOVERY_ONLY === "1" || process.env.INSTANTQUOTE_ENV === "production") {
    throw new Error("Application execution is incompatible with the discovery-only or production environment.");
  }
  clearStaleArtifacts();

  let typecheckPassed = process.env.QA_TYPECHECK_PASSED === "1";
  const buildPassed = process.env.QA_BUILD_PASSED === "1";
  if (!typecheckPassed && existsSync(resolve(repoRoot, "node_modules/.bin/tsc"))) {
    const generated = runCommand(resolve(repoRoot, "node_modules/.bin/next"), ["typegen"]);
    typecheckPassed = generated.status === "passed"
      && runCommand(resolve(repoRoot, "node_modules/.bin/tsc"), ["--noEmit"]).status === "passed";
  }

  const suites = {
    unit: { status: "not-run", exitCode: null, durationMs: 0, command: "npm test" },
    integration: { status: "not-run", exitCode: null, durationMs: 0, command: "npm run test:integration" },
    playwright: { status: "not-run", exitCode: null, durationMs: 0, command: `playwright test (${scope}${pwGrep ? `: ${pwGrep}` : ": all"})` },
    phase3: { status: "not-run", exitCode: null, durationMs: 0, command: "node tests/automation/phase3/run-phase3.mjs" },
    phase4: { status: "not-run", exitCode: null, durationMs: 0, command: `playwright test --grep ${pwGrep || "@phase4"} (batches=${phase4Batches.join(",") || "none"})` },
  };

  const appCommit = process.env.QA_APP_COMMIT || gitInfo(["rev-parse", "HEAD"]);
  const qaCommit = process.env.QA_FRAMEWORK_COMMIT || gitInfo(["rev-parse", "HEAD"]);
  let managedServer = null;
  let serverFailure;
  const showProgress = (suite, status, durationMs) => {
    console.log(`QA progress suite=${suite} ${status}${durationMs === undefined ? "" : ` seconds=${Math.floor(durationMs / 1000)}`}`);
  };
  const block = (suite, reason) => {
    Object.assign(suites[suite], { status: "blocked", exitCode: 1, reason });
    if (suite !== "phase4") showProgress(suite, "blocked");
  };
  const execute = (suite, command, args, env) => {
    showProgress(suite, "started");
    const result = runCommand(command, args, env);
    if (suite !== "playwright") showProgress(suite, result.status, result.durationMs);
    return result;
  };
  const checkServer = async () => {
    if (serverFailure) return serverFailure;
    try {
      await waitForServer(appOrigin, managedServer, 3_000);
    } catch (error) {
      serverFailure = error.message;
    }
    return serverFailure;
  };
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
    suites.unit = execute("unit", process.execPath, [
      "--conditions=react-server",
      "--disable-warning=ExperimentalWarning",
      "--test",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
      "--test-reporter-destination=./reports/unit-results.json",
      "tests/*.test.ts",
    ]);

    const owned = await startPipelineApplication();
    managedServer = owned.server;
    serverFailure = owned.reason;
    if (serverFailure) {
      console.warn(`Application-dependent suites blocked: ${serverFailure}`);
      block("integration", serverFailure);
    } else {
      suites.integration = execute("integration", process.execPath, [
        "--conditions=react-server",
        "--env-file=.env.local",
        "--test",
        "--test-reporter=spec",
        "--test-reporter-destination=stdout",
        "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
        "--test-reporter-destination=./reports/integration-results.json",
        "tests/*.integration.mjs",
      ], appEnv);
    }

    const browserBlock = runPlaywright && await checkServer();
    if (browserBlock) {
      block("playwright", browserBlock);
      if (runPhase4) block("phase4", browserBlock);
    } else if (runPlaywright) {
      suites.playwright = execute("playwright", resolve(repoRoot, "node_modules/.bin/playwright"), pwArgs, {
        ...browserEnv,
        QA_RUN_ID: runId,
        QA_APP_COMMIT: appCommit,
        QA_FRAMEWORK_COMMIT: qaCommit,
        ...appEnv,
        PW_REUSE_SERVER: "1",
      });
      const resultPath = resolve(reportsDir, "results.json");
      let report = null;
      try {
        if (existsSync(resultPath)) report = JSON.parse(readFileSync(resultPath, "utf8"));
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.error("Playwright results could not be parsed.");
      }
      const counts = summarizePlaywrightSelection(report);
      const evidence = reconcilePlaywrightEvidence(report, discovered.inventory, { runId, appCommit, qaCommit },
        opts.ciLevel ? approvedBrowserExclusion : undefined);
      const runnerStatus = suites.playwright.status;
      const canAttribute = evidence.inventoryMatches && !evidence.identityMismatches.length;
      suites.playwright.evidence = evidence;
      if (runnerStatus === "passed" && !evidence.completePass) {
        Object.assign(suites.playwright, {
          status: canAttribute && counts.status !== "passed" ? counts.status : "blocked",
          exitCode: 1,
        });
      }
      if (!evidence.completePass) {
        suites.playwright.reason = `Playwright evidence: ${evidence.missing.length} missing, ${evidence.unexpected.length} unexpected, ${evidence.duplicateActual.length} duplicate, ${evidence.mismatched.length} descriptor mismatches, ${evidence.malformedActual} malformed, ${evidence.identityMismatches.length} run or commit mismatches, ${evidence.reportErrors} runner errors, ${evidence.uncleanResults.length} unclean results.`;
      }
      showProgress("playwright", suites.playwright.status, suites.playwright.durationMs);
      if (discovered.phase4Variations) {
        const ciPassed = opts.ciLevel && runnerStatus === "passed" && evidence.completePass;
        let status = ciPassed ? "passed" : canAttribute ? counts.phase4Status : "blocked";
        if (runnerStatus === "interrupted") status = "interrupted";
        else if (status === "passed" && (!evidence.completePass || runnerStatus !== "passed")) status = "blocked";
        suites.phase4 = {
          status,
          exitCode: status === "passed" ? 0 : 1,
          durationMs: 0,
          command: "Phase 4 subset of Playwright (counted once)",
          executedVariations: canAttribute ? counts.phase4Executed : 0,
          ...(opts.ciLevel && { approvedExternal: evidence.approvedExternal.length }),
        };
      }
    }

    const phase3Block = runPhase3 && await checkServer();
    if (phase3Block) {
      block("phase3", phase3Block);
    } else if (runPhase3) {
      suites.phase3 = execute("phase3",
        process.execPath,
        [resolve(repoRoot, "tests/automation/phase3/run-phase3.mjs"), `--batch=${opts.phase3Batch}`],
        {
          ...appEnv,
          QA_PHASE3_COMPLETE_BROWSER_EVIDENCE: scope === "all" && !opts.rawGrep && !opts.browser
            && phase4Batches.includes("all") && suites.playwright.status === "passed"
            && suites.playwright.evidence?.completePass ? "1" : "0",
          QA_PHASE3_BATCH: opts.phase3Batch,
          QA_TYPECHECK_PASSED: typecheckPassed ? "1" : "0",
          QA_BUILD_PASSED: buildPassed ? "1" : "0",
          ...browserEnv,
          QA_RUN_ID: runId,
          QA_APP_COMMIT: appCommit,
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
      ...(opts.ciLevel && { ciLevel: opts.ciLevel }),
      qaSource,
      browser: opts.browser || null,
      headed: opts.headed,
      appRef: process.env.QA_APP_REF || null,
      pwGrep: pwGrep || "@all",
      phase3Batch: runPhase3 ? opts.phase3Batch : "none",
      phase4Batch: runPhase4 ? (phase4Batches.join(",") || "all") : "none",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startMs,
      branch: gitInfo(["rev-parse", "--abbrev-ref", "HEAD"]),
      workflowBranch: process.env.GITHUB_REF_NAME || gitInfo(["rev-parse", "--abbrev-ref", "HEAD"]),
      commit: appCommit,
      qaCommit,
      checks: {
        typecheck: typecheckPassed,
        build: buildPassed,
        migrations: suites.integration.status === "passed",
      },
      environment: {
        runner: process.env.GITHUB_ACTIONS ? "GitHub Actions (ubuntu-latest)" : "Local host",
        appOrigin,
        nodeVersion: process.version,
        isolatedBackend: existsSync(resolve(repoRoot, ".env.local")),
      },
      overallStatus,
      ...(discovered && { playwrightSelection: discovered.inventory }),
      ...(discovered?.excludedCoverage && { excludedCoverage: discovered.excludedCoverage }),
      suites,
    };

    const phase3SummaryFile = resolve(reportsDir, "phase3-results.json");
    if (runPhase3 && existsSync(phase3SummaryFile) && existsSync(resolve(repoRoot, "tests/automation/scripts/reconcile-phase3-requirements.py"))) {
      const { artifacts } = JSON.parse(readFileSync(phase3SummaryFile, "utf8"));
      spawnSync("python3", [resolve(repoRoot, "tests/automation/scripts/reconcile-phase3-requirements.py")], {
        cwd: repoRoot,
        env: { ...process.env, QA_APP_COMMIT: summaryPayload.commit, QA_PHASE3_ARTIFACTS: resolve(repoRoot, artifacts) },
        stdio: "inherit",
      });
    }

    writeFileSync(resolve(reportsDir, "pipeline-summary.json"), JSON.stringify(summaryPayload, null, 2) + "\n", "utf8");
    const { outPath } = generateDashboard({ repoRoot, writePhase4Evidence: runPhase4 });
    console.log(`\nConsolidated QA dashboard written to ${outPath}`);

    const firstFailure = Object.values(suites).find((s) => s.exitCode && s.exitCode !== 0);
    if (interrupted || firstFailure || !typecheckPassed) {
      process.exitCode = firstFailure?.exitCode ?? 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
