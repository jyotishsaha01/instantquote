import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { assertSafeLocalTarget, loadQaEnvironment } from "../config/env.ts";
import { approvedBrowserExclusion, assessDevelopmentValidation, developmentEvidenceFiles, expectedPhase3Cases, isPublicProgress, phase3Disposition, phase3Reports, publicSelectionFailure, verifyDevelopmentEvidence } from "./ci-policy.mjs";
import { discoverPlaywrightInventory, isSecurityTaggedVariation, playwrightVariations, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";
import { buildPlaywrightSelection, startPipelineApplication } from "./run-qa-pipeline.mjs";
import { accountForSecuritySelection, defensiveGrep, reconcilePhase3DefensiveResults, validateSecurityArtifact } from "./security-ci-policy.mjs";
import {
  TARGETED_REGRESSION_BROWSERS,
  TARGETED_REGRESSION_CASE_IDS,
  TARGETED_REGRESSION_FILE,
  TARGETED_REGRESSION_TITLE,
  targetedRegressionEvidencePasses,
  targetedRegressionPlaywrightArgs,
  targetedRegressionRows,
  validateTargetedRegressionArtifact,
  validateTargetedRegressionSelection,
} from "./targeted-regression.mjs";
import { collectSensitiveSecrets, redactSensitive } from "../reporters/redact.ts";

const root = resolve(import.meta.dirname, "../../..");
const runnerScratch = process.env.RUNNER_TEMP ?? resolve(root, "reports/ci-private");
const { QA_CI_LEVEL: level, QA_RUN_ID: runId, QA_APP_COMMIT: commit } = process.env;
const isolatedSecurity = level === "security";
const firefoxDiagnostic = level === "firefox-diagnostic";
const targetedRegression = level === "targeted-regression";
const isolatedMode = isolatedSecurity || firefoxDiagnostic || targetedRegression;
if (isolatedMode && (!new RegExp(`^gha-[0-9]+-[0-9]+-${level}$`, "u").test(runId ?? "") || !/^[a-f0-9]{40}$/u.test(commit ?? ""))) {
  throw new Error("The selected mode requires an exact run identity and candidate SHA.");
}
const isolatedRoot = isolatedMode ? resolve(runnerScratch, runId) : undefined;
const output = isolatedRoot ? resolve(isolatedRoot, "artifact") : resolve(root, "reports/ci");
const scratch = isolatedRoot ? resolve(isolatedRoot, "private") : runnerScratch;
const browserResults = isolatedRoot ? resolve(scratch, "playwright-results.json") : resolve(root, "reports/results.json");
const widgetDiagnostic = ["widget-only", "widget-with-wizard"].includes(level);
const diagnosticAttempt = process.env.QA_DIAGNOSTIC_ATTEMPT;
const widgetTarget = "IQ-P4-03-TC006 IQ-P4-03-TC008 IQ-P4-04-TC001..004:";
const phases = ["select", "build", "types", "framework", "pipeline"];
const packageScripts = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).scripts;
const summaryFile = resolve(scratch, "instantquote-execution.json");

function readJson(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

function json(file, value) {
  writeFileSync(resolve(output, file), JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
}

function safeEndpoint(raw, protocol, name) {
  const url = assertSafeLocalTarget(raw, name);
  if (url.protocol !== protocol || url.hostname !== "127.0.0.1" || !url.port) {
    throw new Error(`Unexpected local protocol or host for ${name}.`);
  }
  return url;
}

async function ready() {
  if (process.env.INSTANTQUOTE_ENV !== "local" || process.env.INSTANTQUOTE_SES_SEND_ENABLED !== "0") {
    throw new Error("CI requires local mode with SES explicitly disabled.");
  }
  process.loadEnvFile(resolve(root, ".env.local"));
  const blocked = ["INSTANTQUOTE_EMAIL_PROVIDER", "INSTANTQUOTE_SES_FROM", "INSTANTQUOTE_SES_TOPIC_ARN",
    "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE", "SUPABASE_ACCESS_TOKEN",
    "QA_ALLOWED_ORIGINS"];
  if (blocked.some((name) => process.env[name])) throw new Error("CI refuses inherited external service configuration.");
  const env = loadQaEnvironment({ discoveryOnly: false });
  const api = safeEndpoint(env.supabaseUrl, "http:", "Supabase");
  const mail = safeEndpoint(env.mailpitUrl, "http:", "Mailpit");
  safeEndpoint(env.testDbUrl, "postgresql:", "PostgreSQL");
  const sql = spawnSync("psql", ["-XAt", "--dbname", env.testDbUrl, "-v", "ON_ERROR_STOP=1", "-c",
    "select version from supabase_migrations.schema_migrations"], {
    cwd: root, encoding: "utf8", env: { ...process.env, PGCONNECT_TIMEOUT: "5" }, timeout: 12_000,
  });
  const applied = new Set(sql.stdout?.trim().split(/\s+/u));
  const migrations = readdirSync(resolve(root, "supabase/migrations")).filter((file) => /^\d+_.*\.sql$/u.test(file));
  if (sql.status !== 0 || !migrations.length || migrations.some((file) => !applied.has(file.split("_")[0]))) {
    throw new Error("The disposable database is not ready or is missing tracked migrations.");
  }
  const [auth, inbox] = await Promise.all([
    fetch(new URL("/auth/v1/health", api), { headers: { apikey: env.supabasePublishableKey }, signal: AbortSignal.timeout(5000) }),
    fetch(new URL("/api/v1/messages?limit=1", mail), { signal: AbortSignal.timeout(5000) }),
  ]);
  if (!auth.ok || !inbox.ok) throw new Error("Local Supabase Auth or Mailpit failed its readiness check.");
  console.log(`Ready: ${migrations.length} migrations, local Supabase Auth and Mailpit. SES disabled.`);
}

async function run() {
  if ((!widgetDiagnostic && !["quick", "full", "functional", "security", "firefox-diagnostic", "targeted-regression"].includes(level)) || !runId || !/^[a-f0-9]{40}$/u.test(commit ?? "")) {
    throw new Error("Missing CI level, run identity or exact candidate commit.");
  }
  if (execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim() !== commit) {
    throw new Error("The worktree does not match the selected commit.");
  }
  if (isolatedRoot) {
    mkdirSync(runnerScratch, { recursive: true, mode: 0o700 });
    mkdirSync(isolatedRoot, { mode: 0o700 });
    mkdirSync(scratch, { mode: 0o700 });
  }
  const records = {
    runId, commit, stages: Object.fromEntries(phases.map((name) => [name, "not-run"])), stageDurationsMs: {},
  };
  const save = () => writeFileSync(summaryFile, JSON.stringify(records), { mode: 0o600 });
  save();
  async function stage(name, command, args, env = {}, acceptable = () => true) {
    records.stages[name] = "started";
    save();
    const log = openSync(resolve(scratch, `instantquote-${name}.log`), "w", 0o600);
    const started = Date.now();
    const elapsed = () => Math.floor((Date.now() - started) / 1000);
    console.log(`${name}: started.`);
    const heartbeat = setInterval(() => console.log(`${name}: running (${elapsed()}s elapsed).`), 30_000);
    let status;
    try {
      const child = spawn(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", log] });
      child.stdout.on("data", (chunk) => writeSync(log, chunk));
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        // Only relay the fixed progress protocol. Raw output stays on the disposable runner.
        if (isPublicProgress(line)) {
          console.log(line);
        }
      });
      status = await new Promise((resolveStatus) => {
        child.once("error", () => resolveStatus(null));
        child.once("close", resolveStatus);
      });
    } finally {
      clearInterval(heartbeat);
      closeSync(log);
    }
    const passed = status === 0 && acceptable();
    records.stages[name] = passed ? "passed" : "failed";
    records.stageDurationsMs[name] = Date.now() - started;
    save();
    console.log(`${name}: ${records.stages[name]} in ${elapsed()}s.`);
    return passed;
  }
  if (widgetDiagnostic) {
    if (!/^[1-5]$/u.test(diagnosticAttempt ?? "")) throw new Error("Invalid widget diagnostic attempt.");
    if (!await runWidgetDiagnostic(stage)) process.exitCode = 1;
    return;
  }
  if (level === "security") {
    if (!await runDefensiveSecurity(stage, records, save)) process.exitCode = 1;
    return;
  }
  if (firefoxDiagnostic) {
    if (!await runFirefoxDiagnostic(stage)) process.exitCode = 1;
    return;
  }
  if (targetedRegression) {
    if (!await runTargetedRegression(stage, records, save)) process.exitCode = 1;
    return;
  }
  const runner = "tests/automation/scripts/run-qa-pipeline.mjs";
  const validation = await stage("select", process.execPath, [runner, "--validate-selection"]);
  const framework = await stage("framework", process.execPath, [
    "--test", "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
    "--test-reporter-destination=./reports/ci-framework-private.json",
    "tests/automation/scripts/phase4-framework-selfcheck.test.mjs",
    "tests/automation/scripts/workspace-plan-fixture-contract.test.mjs",
    "tests/automation/scripts/dashboard-aggregation.test.mjs",
    "tests/automation/scripts/ci-policy.test.mjs",
  ], {}, () => cleanNodeReport(readJson(resolve(root, "reports/ci-framework-private.json"))));
  const lint = !packageScripts.lint || await stage("lint", "npm", ["run", "lint"]);
  if (!validation || !framework || !lint || !await stage("build", "npm", ["run", "build", "--", "--webpack"])
    || !await stage("types", "npm", ["run", "typecheck"])) {
    process.exitCode = 1;
    return;
  }
  if (!await stage("pipeline", process.execPath, [runner], { QA_TYPECHECK_PASSED: "1", QA_BUILD_PASSED: "1" })) {
    process.exitCode = 1;
  }
}

async function runFirefoxDiagnostic(stage) {
  const allowed = new Map([
    ["diagnostics/firefox-lifecycle.spec.ts", "Firefox lifecycle with an active owner session"],
    ["phase4/batch-b-hosted-pages.spec.ts", "IQ-P4-01-TC004:"],
    ["ui/dashboard-onboarding.spec.ts", "TC-F28-01-01 "],
  ]);
  const args = [
    "node_modules/.bin/playwright", "test", "--config=tests/automation/playwright.config.ts",
    ...allowed.keys(), "--project=firefox", "--workers=1", "--retries=0",
    "--grep", [...allowed.values()].join("|"), "--grep-invert", "@security|@stress|@endurance",
  ];
  const discovery = resolve(scratch, "firefox-discovery.json");
  const env = { QA_HEADED: "0", QA_TRACE_MODE: "off", PW_REUSE_SERVER: "0" };
  if (!await stage("select", process.execPath, [...args, "--list", "--reporter=json"], {
    ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: discovery,
  }, () => {
    const report = readJson(discovery);
    const rows = playwrightVariations(report);
    if (rows.length !== allowed.size || new Set(rows.map(({selection}) => selection.file)).size !== allowed.size ||
      rows.some(({selection, test, titlePath}) => !allowed.has(selection.file) ||
        !selection.title.startsWith(allowed.get(selection.file)) || selection.projectName !== "firefox" ||
        test.expectedStatus !== "passed" || isSecurityTaggedVariation({titlePath, test}) ||
        /@(?:stress|endurance)\b/u.test(titlePath.join(" ")))) return false;
    const selection = discoverPlaywrightInventory(report);
    writeFileSync(resolve(scratch, "firefox-selection.json"), JSON.stringify({ runId, commit, playwrightSelection: selection }), { mode: 0o600 });
    return true;
  })) return false;
  if (!await stage("build", "npm", ["run", "build", "--", "--webpack"])) return false;
  return stage("pipeline", process.execPath, [
    ...args, "--reporter=./tests/automation/reporters/ci-progress.ts,json",
  ], { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: browserResults });
}

async function runTargetedRegression(stage, records, save) {
  const args = targetedRegressionPlaywrightArgs();
  const discovery = resolve(scratch, "targeted-discovery.json");
  const selectionFile = resolve(scratch, "targeted-selection.json");
  const env = { QA_HEADED: "0", QA_TRACE_MODE: "on", PW_REUSE_SERVER: "0" };
  const selected = await stage("select", process.execPath, [
    "node_modules/.bin/playwright", ...args, "--list", "--reporter=json",
  ], {
    ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: discovery,
  }, () => {
    const report = readJson(discovery);
    const checked = validateTargetedRegressionSelection(report);
    writeFileSync(selectionFile, JSON.stringify({
      runId, commit, ...checked,
    }), { mode: 0o600 });
    return checked.valid;
  });
  if (!selected) return false;

  if (!await stage("framework", process.execPath, [
    "--test", "--test-reporter=./tests/automation/reporters/node-test-json-reporter.mjs",
    `--test-reporter-destination=${resolve(scratch, "targeted-framework-private.json")}`,
    "tests/automation/scripts/phase4-framework-selfcheck.test.mjs",
    "tests/automation/scripts/workspace-plan-fixture-contract.test.mjs",
    "tests/automation/scripts/dashboard-aggregation.test.mjs",
    "tests/automation/scripts/ci-policy.test.mjs",
  ], {}, () => cleanNodeReport(readJson(resolve(scratch, "targeted-framework-private.json"))))) return false;
  if (!await stage("build", "npm", ["run", "build", "--", "--webpack"])) return false;
  if (!await stage("types", "npm", ["run", "typecheck"])) return false;

  const secrets = collectSensitiveSecrets();
  const selection = readJson(selectionFile);
  const appLog = openSync(resolve(scratch, "instantquote-application.log"), "w", 0o600);
  const started = Date.now();
  records.stages.application = "started";
  save();
  console.log("application: started.");
  let owned;
  try {
    owned = await startPipelineApplication({ stdio: ["ignore", appLog, appLog] });
    if (owned.reason) {
      records.stages.application = "blocked";
      records.stageDurationsMs.application = Date.now() - started;
      save();
      console.log("application: blocked; isolated application readiness did not pass.");
      return false;
    }
    records.stages.application = "passed";
    records.stageDurationsMs.application = Date.now() - started;
    save();
    console.log(`application: passed in ${records.stageDurationsMs.application}ms.`);

    return await stage("pipeline", resolve(root, "node_modules/.bin/playwright"), [
      ...args, "--reporter=./tests/automation/reporters/ci-progress.ts,json",
    ], {
      ...env,
      QA_RUN_ID: runId,
      QA_APP_COMMIT: commit,
      QA_FRAMEWORK_COMMIT: commit,
      PW_REUSE_SERVER: "1",
      PLAYWRIGHT_JSON_OUTPUT_FILE: browserResults,
    }, () => {
      const browser = readBrowserReport(undefined, selection, secrets);
      return targetedRegressionEvidencePasses(browser);
    });
  } catch {
    records.stages.application = records.stages.application === "started" ? "failed" : records.stages.application;
    records.stageDurationsMs.application = Date.now() - started;
    save();
    console.log("application: failed; isolated application readiness did not pass.");
    return false;
  } finally {
    if (owned?.server && owned.server.exitCode === null && owned.server.signalCode === null) {
      const stopped = once(owned.server, "exit");
      owned.server.kill("SIGTERM");
      await stopped;
    }
    closeSync(appLog);
  }
}

function publishFirefoxDiagnostic() {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const current = (record) => record?.runId === runId && record?.commit === commit;
  const execution = readJson(summaryFile);
  const selection = readJson(resolve(scratch, "firefox-selection.json"));
  const stages = current(execution) ? execution.stages : {};
  const stageDurationsMs = current(execution) ? execution.stageDurationsMs : {};
  const status = (value) => ["success", "failure", "cancelled", "skipped"].includes(value) ? value : "not-run";
  const setup = { tools: status(process.env.QA_TOOLS_OUTCOME), backend: status(process.env.QA_BACKEND_OUTCOME) };
  const browser = readBrowserReport(undefined, current(selection) ? selection : undefined, [], true);
  const firefox = readJson(resolve(root, "node_modules/playwright-core/browsers.json"))?.browsers.find(({name}) => name === "firefox");
  const safeVersion = (value) => typeof value === "string" && /^[a-zA-Z0-9.-]{1,32}$/u.test(value) ? value : undefined;
  const environment = {
    platform: process.platform, architecture: process.arch, node: process.version,
    runnerImage: safeVersion(process.env.ImageOS), imageVersion: safeVersion(process.env.ImageVersion),
    playwright: safeVersion(readJson(resolve(root, "node_modules/playwright/package.json"))?.version),
    firefoxRevision: safeVersion(firefox?.revision), firefoxVersion: safeVersion(firefox?.browserVersion),
  };
  const passed = setup.tools === "success" && setup.backend === "success" && process.env.QA_EXECUTION_OUTCOME === "success" &&
    ["select", "build", "pipeline"].every((stage) => stages[stage] === "passed") && browser.gate;
  const obligation = "IQ-P4-15-TC003 / P4-AUTO-SEC-01 was not run. Scenario-specific Firefox security validation and Full Regression gates remain outstanding.";
  json("firefox-diagnostic.json", {
    runId, commit, result: passed ? "passed" : "failed", environment, setup, stages, stageDurationsMs,
    firefox: browser.projects.firefox, evidenceStatus: browser.evidenceStatus, runnerErrors: browser.runnerErrors,
    missing: browser.missing, unexpected: browser.unexpected, identityMismatches: browser.identityMismatches,
    obligation,
  });
  const summary = [
    "## InstantQuote Firefox infrastructure diagnostic", "",
    `Candidate \`${commit}\` · run \`${runId}\` · **${passed ? "passed" : "failed"}**`, "",
    `- Tools: ${setup.tools}. Disposable Supabase and Mailpit: ${setup.backend}.`,
    ...Object.entries(stages).filter(([, outcome]) => outcome !== "not-run").map(([stage, outcome]) =>
      `- ${stage}: ${outcome} (${stageDurationsMs[stage] ?? "unknown"} ms)`),
    ...(browser.projects.firefox?.rows ?? []).map(({title, outcome, durationMs}) => `- ${title}: ${outcome} (${durationMs} ms)`),
    `- Evidence: ${browser.evidenceStatus}. Missing: ${browser.missing}. Unexpected: ${browser.unexpected}. Identity mismatches: ${browser.identityMismatches.length}.`,
    "", obligation, "",
  ].join("\n");
  writeFileSync(resolve(output, "summary.md"), summary, { mode: 0o600 });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (!passed) process.exitCode = 1;
}

function publishTargetedRegression() {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const current = (record) => record?.runId === runId && record?.commit === commit;
  const execution = readJson(summaryFile);
  const selected = readJson(resolve(scratch, "targeted-selection.json"));
  const selection = current(selected) ? selected : undefined;
  const stages = current(execution) ? execution.stages : {};
  const stageDurationsMs = current(execution) ? execution.stageDurationsMs : {};
  const selectionStatus = stages.select === "passed" && selection?.valid === true
    ? "Passed" : stages.select === "failed" ? "Failed" : "Not Run";
  const setupStatus = (value) => ({
    success: "Passed", failure: "Failed", cancelled: "Blocked", skipped: "Not Run",
  })[value] ?? "Not Run";
  const setup = {
    tools: setupStatus(process.env.QA_TOOLS_OUTCOME),
    backend: setupStatus(process.env.QA_BACKEND_OUTCOME),
  };
  const browser = readBrowserReport(undefined, selection, collectSensitiveSecrets());
  const tests = targetedRegressionRows(browser.projects);
  const counts = Object.fromEntries(
    ["Passed", "Failed", "Blocked", "Unverified", "Not Run"].map((status) =>
      [status, tests.filter((row) => row.status === status).length]),
  );
  const completePass = process.env.QA_EXECUTION_OUTCOME === "success" && selectionStatus === "Passed" &&
    setup.tools === "Passed" && setup.backend === "Passed" &&
    ["select", "framework", "build", "types", "application", "pipeline"].every((name) => stages[name] === "passed") &&
    targetedRegressionEvidencePasses(browser);
  const result = completePass ? "passed" : "failed";
  const durationMs = Object.values(stageDurationsMs).reduce((total, value) =>
    Number.isFinite(value) ? total + value : total, 0);
  const specialistSecurity = {
    caseId: "IQ-P4-15-TC003",
    status: "Unverified",
    reason: "Scenario-specific Firefox security validation requires authorized specialist execution.",
  };
  const releaseGateDependencies = {
    "IQ-REL-0019": {
      status: "Not Run",
      dependency: "Requires complete current unit, integration, and Playwright regression evidence.",
    },
    "IQ-REL-0021": {
      status: "Not Run",
      dependency: "Depends on prior batch failures and IQ-REL-0019; targeted evidence is insufficient.",
    },
  };
  const report = {
    runId, commit, mode: "targeted-regression", result, durationMs,
    expected: {
      caseIds: TARGETED_REGRESSION_CASE_IDS,
      browsers: TARGETED_REGRESSION_BROWSERS,
      file: TARGETED_REGRESSION_FILE,
      title: TARGETED_REGRESSION_TITLE,
    },
    setup, selection: { status: selectionStatus, error: selection?.error ?? null },
    stages, stageDurationsMs,
    tests,
    counts,
    browserEvidence: {
      status: browser.evidenceStatus,
      completePass: completePass && browser.gate,
      missing: browser.missing,
      unexpected: browser.unexpected,
      identityMismatches: browser.identityMismatches,
      runnerErrors: browser.runnerErrors,
    },
    releaseGateDependencies,
    specialistSecurity,
    securityBaseline: { selectedChecks: 127, unverifiedInstances: 91 },
    fullRegression: { status: "Not Run", releaseApproval: "Unverified" },
  };
  const summaryLine = `Candidate \`${commit}\` · ${runId} · targeted-regression · **${result}**`;
  const summary = [
    "## InstantQuote targeted evidence-integrity regression", "",
    summaryLine, "",
    `- Overall targeted execution: **${result}** (${durationMs} ms).`,
    `- Selected cases: ${TARGETED_REGRESSION_CASE_IDS.join(", ")}.`,
    `- Selection: **${selectionStatus}**. Tools: ${setup.tools}; disposable backend: ${setup.backend}.`,
    ...Object.entries(stages).map(([name, status]) =>
      `- ${name}: ${status} (${stageDurationsMs[name] ?? "unknown"} ms)`),
    `- Test counts: ${Object.entries(counts).map(([status, count]) => `${status} ${count}`).join(", ")}.`,
    ...tests.map(({ projectName, status, durationMs: testDurationMs, failureLocation }) =>
      `- ${projectName}: ${status} (${testDurationMs} ms)${failureLocation?.file ? `; failure: ${failureLocation.file}:${failureLocation.line ?? "unknown"}` : ""}.`),
    `- Browser evidence: ${browser.evidenceStatus}; missing ${browser.missing}; unexpected ${browser.unexpected}; identity mismatches ${browser.identityMismatches.length}; runner errors ${browser.runnerErrors}.`,
    `- IQ-REL-0019: ${releaseGateDependencies["IQ-REL-0019"].status}; ${releaseGateDependencies["IQ-REL-0019"].dependency}`,
    `- IQ-REL-0021: ${releaseGateDependencies["IQ-REL-0021"].status}; ${releaseGateDependencies["IQ-REL-0021"].dependency}`,
    `- ${specialistSecurity.caseId}: ${specialistSecurity.status}; ${specialistSecurity.reason}`,
    `- Full Regression: ${report.fullRegression.status}; release approval: ${report.fullRegression.releaseApproval}.`,
    `- Security baseline: ${report.securityBaseline.selectedChecks} checks; ${report.securityBaseline.unverifiedInstances} remain Unverified.`,
    "",
  ].join("\n");
  json("targeted-regression.json", report);
  writeFileSync(resolve(output, "summary.md"), summary, { mode: 0o600 });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);

  if (process.env.QA_EXECUTION_OUTCOME === "success") {
    const artifact = readJson(resolve(output, "targeted-regression.json"));
    validateTargetedRegressionArtifact(artifact, summary, selection, { runId, commit });
  }
  if (!completePass || process.env.QA_EXECUTION_OUTCOME !== "success") process.exitCode = 1;
}

async function runWidgetDiagnostic(stage) {
  const file = "phase4/batch-c-integrations-popup.spec.ts";
  const wizard = "IQ-P4-03-TC001 IQ-P4-03-TC007:";
  const titles = level === "widget-with-wizard" ? [wizard, widgetTarget] : [widgetTarget];
  const args = [
    "node_modules/.bin/playwright", "test", "--config=tests/automation/playwright.config.ts",
    "batch-c-integrations-popup.spec.ts", "--project=webkit", "--workers=1", "--retries=0",
    "--grep", level === "widget-with-wizard" ? "IQ-P4-03-TC001 IQ-P4-03-TC007:|IQ-P4-03-TC006 IQ-P4-03-TC008" : "IQ-P4-03-TC006 IQ-P4-03-TC008",
    "--grep-invert", "@security|@stress|@endurance",
  ];
  const discovered = resolve(scratch, "widget-discovery.json");
  const env = { QA_HEADED: "0", QA_TRACE_MODE: "off", QA_WIDGET_DIAGNOSTIC: "1" };
  if (!await stage("select", process.execPath, [...args, "--list", "--reporter=json"], {
    ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: discovered,
  }, () => {
    const report = readJson(discovered);
    const rows = playwrightVariations(report);
    const selection = discoverPlaywrightInventory(report);
    if (rows.length !== titles.length || rows.some((row, index) =>
      row.selection.file !== file || row.selection.projectName !== "webkit" ||
      !row.selection.title.startsWith(titles[index]) || row.test.expectedStatus !== "passed" ||
      isSecurityTaggedVariation(row) || /@(?:stress|endurance)\b/u.test(row.titlePath.join(" "))
    )) return false;
    writeFileSync(resolve(scratch, "widget-selection.json"), JSON.stringify({ runId, commit, playwrightSelection: selection }), { mode: 0o600 });
    return true;
  })) return false;
  if (!await stage("build", "npm", ["run", "build", "--", "--webpack"])) return false;
  return stage("pipeline", process.execPath, [
    ...args, "--reporter=./tests/automation/reporters/ci-progress.ts,json",
  ], { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: resolve(root, "reports/results.json") });
}

function publishWidgetDiagnostic() {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const execution = readJson(summaryFile);
  const selection = readJson(resolve(scratch, "widget-selection.json"));
  const current = (record) => record?.runId === runId && record?.commit === commit;
  const expected = current(selection) ? selection : undefined;
  const stages = current(execution) ? execution.stages : {};
  const stageDurationsMs = current(execution) ? execution.stageDurationsMs : {};
  const browser = readBrowserReport(undefined, expected, [], true);
  const observed = browser.projects.webkit?.rows.find(({title}) => title.startsWith(widgetTarget))
    ?.trace?.flatMap(({submissionObservations}) => submissionObservations) ?? [];
  const hasBothSubmissions = ["widget-popup", "widget-inline"].every((label) =>
    observed.some((entry) => entry.label === label));
  const success = process.env.QA_EXECUTION_OUTCOME === "success" &&
    ["select", "build", "pipeline"].every((stage) => stages[stage] === "passed") && browser.gate && hasBothSubmissions;
  const result = {
    runId, commit, mode: level, attempt: diagnosticAttempt, stages, stageDurationsMs,
    result: success ? "passed" : "failed",
    scopeOutsideSelection: "Unverified",
    releaseGates: "Unverified by this diagnostic",
    missing: browser.missing, unexpected: browser.unexpected, identityMismatches: browser.identityMismatches,
    evidenceStatus: browser.evidenceStatus, runnerErrors: browser.runnerErrors, hasBothSubmissions,
    webkit: browser.projects.webkit,
  };
  json("widget-diagnostic.json", result);
  const summary = [
    "## R07-B4.3 WebKit widget diagnostic",
    "",
    `Candidate \`${commit}\` · ${level} · attempt ${diagnosticAttempt}/5 · **${result.result}**`,
    "",
    ...Object.entries(stages).filter(([, status]) => status !== "not-run").map(([stage, status]) =>
      `- ${stage}: ${status} (${stageDurationsMs[stage] ?? 0}ms)`),
    ...(result.webkit?.rows ?? []).map(({title, outcome, durationMs}) => `- ${title}: ${outcome} (${durationMs}ms)`),
    "",
    `Both widget submission observations captured: **${hasBothSubmissions ? "yes" : "no"}**.`,
    "All other coverage and release gates remain **Unverified** by this diagnostic.",
    "",
  ].join("\n");
  writeFileSync(resolve(output, "summary.md"), summary, { mode: 0o600 });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (!success) process.exitCode = 1;
}

async function runDefensiveSecurity(stage, records, save) {
  const executable = "node_modules/.bin/playwright";
  const fullArgs = buildPlaywrightSelection("all", { ciLevel: "full", rawGrep: "" }, ["all"]);
  const scopedArgs = buildPlaywrightSelection("all", { rawGrep: defensiveGrep }, ["all"]);
  const full = resolve(scratch, "security-full-discovery.json");
  const scoped = resolve(scratch, "security-scoped-discovery.json");
  const env = { QA_HEADED: "0", QA_TRACE_MODE: "off" };
  const list = (name, args, file, validate) => stage(name, process.execPath, [
    executable, ...args, "--list", "--reporter=json",
  ], { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: file }, validate);
  if (!await list("inventory", fullArgs, full) || !await list("select", scopedArgs, scoped, () => {
    const selection = accountForSecuritySelection(readJson(full), readJson(scoped), readJson(resolve(root, "reports/phase3/manifest.json")));
    writeFileSync(resolve(scratch, "security-selection.json"), JSON.stringify({ runId, commit, ...selection }), { mode: 0o600 });
    return true;
  })) return false;
  if (!await stage("build", "npm", ["run", "build", "--", "--webpack"])) return false;
  const selection = readJson(resolve(scratch, "security-selection.json"));
  let phase3Passed = false;
  const serverLog = openSync(resolve(scratch, "security-app.log"), "w", 0o600);
  try {
    const { server, reason } = await startPipelineApplication({ stdio: ["ignore", serverLog, serverLog] });
    try {
      if (reason) {
        records.stages.phase3 = "blocked";
        save();
        console.log("Phase 3 defensive checks blocked: isolated application readiness did not pass.");
      } else {
        phase3Passed = await stage("phase3", process.execPath, [
          "--conditions=react-server", "tests/automation/phase3/batch7-security.mjs",
        ], { QA_PHASE3_ARTIFACTS: scratch }, () => reconcilePhase3DefensiveResults(
          selection.phase3Selection, readJson(resolve(scratch, "batch7-security-results.json")), runId, commit,
        ).gate);
      }
    } finally {
      if (server && server.exitCode === null && server.signalCode === null) {
        const stopped = once(server, "exit");
        server.kill("SIGTERM");
        await stopped;
      }
    }
  } finally {
    closeSync(serverLog);
  }
  const browserPassed = await stage("pipeline", process.execPath, [
    executable, ...scopedArgs, "--workers=1", "--retries=0", "--reporter=./tests/automation/reporters/ci-progress.ts,json",
  ], { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: browserResults });
  return phase3Passed && browserPassed;
}

function publishDefensiveSecurity() {
  mkdirSync(isolatedRoot, { recursive: true, mode: 0o700 });
  mkdirSync(output, { mode: 0o700 });
  const execution = readJson(summaryFile);
  const inventory = readJson(resolve(scratch, "security-selection.json"));
  const current = (record) => record?.runId === runId && record?.commit === commit;
  const selection = current(inventory) ? inventory : undefined;
  const stages = current(execution) ? execution.stages : {};
  const browser = readBrowserReport(undefined, selection, [], true);
  const phase3 = reconcilePhase3DefensiveResults(
    selection?.phase3Selection ?? [], readJson(resolve(scratch, "batch7-security-results.json")), runId, commit,
  );
  if (stages.phase3 === "blocked" && !phase3.exactRun) {
    for (const row of phase3.rows) row.outcome = "Blocked";
  }
  const success = process.env.QA_EXECUTION_OUTCOME === "success" &&
    ["inventory", "select", "build", "phase3", "pipeline"].every((step) => stages[step] === "passed") &&
    browser.gate && phase3.gate;
  const tally = (outcomes, omitted) => ({
    Passed: outcomes.filter((value) => value === "Passed").length,
    Failed: outcomes.filter((value) => value === "Failed").length,
    Blocked: outcomes.filter((value) => value === "Blocked").length,
    Skipped: outcomes.filter((value) => value === "Skipped").length,
    Unverified: omitted + outcomes.filter((value) => value === "Unverified").length,
  });
  const baseline = { phase3: 87, chromium: 47, firefox: 42, webkit: 42 };
  const counts = { phase3: tally(phase3.rows.map(({outcome}) => outcome), selection?.unverifiedPhase3.length ?? baseline.phase3) };
  const labels = { passed: "Passed", failed: "Failed", blocked: "Blocked", skipped: "Skipped" };
  for (const project of ["chromium", "firefox", "webkit"]) {
    counts[project] = tally((browser.projects[project]?.rows ?? []).map(({outcome}) =>
      Object.hasOwn(labels, outcome) ? labels[outcome] : stages.build === "failed" ? "Blocked" : "Unverified"),
    selection ? selection.unverifiedBrowser.filter(({projectName}) => projectName === project).length : baseline[project]);
  }
  json("security-coverage.json", {
    runId, commit, stages, result: success ? "passed" : "failed",
    releaseGates: "Unverified by this execution",
    inventoryStatus: selection ? "reconciled" : "Unverified",
    baseline, counts, phase3,
    missing: browser.missing, unexpected: browser.unexpected, identityMismatches: browser.identityMismatches,
    runnerErrors: browser.runnerErrors, projects: browser.projects,
    unverifiedBrowser: selection?.unverifiedBrowser,
    unverifiedPhase3: selection?.unverifiedPhase3,
  });
  const summary = [
    "## InstantQuote defensive security",
    "",
    `Candidate \`${commit}\` · ${runId} · selected checks **${success ? "passed" : "failed"}**`,
    "",
    "| Suite | Passed | Failed | Blocked | Skipped | Unverified |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...Object.entries(counts).map(([suite, results]) => `| ${suite} | ${Object.values(results).join(" | ")} |`),
    "",
    ...(selection ? [
      `- Outside the reviewed scope: ${selection.unverifiedBrowser.length} browser variations and ${selection.unverifiedPhase3.length} Phase 3 cases. See the artifact for identities.`,
    ] : ["- Inventory did not reconcile. All 218 baseline instances remain **Unverified** by this run."]),
    "- Dependency provenance checks cover direct pinned dependencies and the tracker denylist. Advisory and transitive licence review remain Unverified.",
    "- Full Regression and release gates remain **Unverified** by this execution.",
    "",
  ].join("\n");
  writeFileSync(resolve(output, "summary.md"), summary, { mode: 0o600 });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (!success) process.exitCode = 1;
}

function cleanNodeReport(report, expectedFiles = []) {
  const counts = report?.summary;
  const files = new Set(report?.tests?.map(({file}) => file));
  return expectedFiles.every((file) => files.has(file)) && Array.isArray(report?.tests) && counts?.total > 0 && counts.total === report.tests.length
    && counts.total === counts.passed && counts.failed === 0 && counts.skipped === 0
    && report.tests.every(({status}) => status === "passed");
}

function safeFile(file) {
  const path = typeof file === "string" ? relative(root, resolve(root, file)).replaceAll("\\", "/") : "";
  return /^(?:tests|app|src)\/[A-Za-z0-9_./\[\]()-]+\.(?:[cm]?[jt]sx?)$/u.test(path) ? path : undefined;
}

function countOutcomes(rows) {
  const counts = { passed: 0, failed: 0, skipped: 0, blocked: 0, "not-run": 0, deferred: 0 };
  for (const {outcome} of rows) counts[outcome]++;
  return counts;
}

function attemptOutcome(test, expectedIdentity) {
  if (!expectedIdentity || !test) return "not-run";
  if (test.status === "unexpected" || test.status === "flaky"
    || test.results?.some(({status}) => ["failed", "timedOut", "interrupted"].includes(status))) return "failed";
  if (test.annotations?.some(({type}) => type === "blocked")) return "blocked";
  if (test.status === "skipped" || test.expectedStatus === "skipped") return "skipped";
  return test.results?.length === 1 && test.results[0].status === "passed" ? "passed" : "not-run";
}

// Structural events retain useful call sites without exposing arguments, cookies, DOM, or network payloads.
function stepTrace(steps, depth = 0) {
  if (depth >= 5) return [];
  return (steps ?? []).slice(0, 100).map((step) => ({
    kind: ["expect", "hook", "fixture", "pw:api", "test.step"].includes(step.category) ? step.category : "step",
    label: [
      "widget-inline form readiness", "widget-popup form readiness", "wizard unknown platform detection",
      "wizard Squarespace platform detection", "workspace return switch", "logout completion", "logout protected navigation",
      "Firefox owner provisioning", "Firefox application readiness", "Firefox context initialization",
      "Firefox login page and assets", "Firefox templates page and assets", "Firefox context cleanup",
      "security fixture provisioning", "security owner navigation", "security anonymous context startup", "security anonymous context teardown",
    ].includes(step.title) ? step.title : undefined,
    durationMs: Number.isFinite(step.duration) ? step.duration : undefined,
    failed: Boolean(step.error),
    file: safeFile(step.location?.file),
    line: Number.isSafeInteger(step.location?.line) ? step.location.line : undefined,
    ...(step.steps?.length && { children: stepTrace(step.steps, depth + 1) }),
  }));
}

function submissionObservations(attachments) {
  const fields = ["requests", "responses", "finished", "failed"];
  const formFlags = ["disabled", "busy", "inert", "centerHitsButton"];
  const formCounts = ["invalidFields", "clicks", "submits", "invalidEvents"];
  const hitTargets = ["floating-launcher", "popup-dialog", "popup-iframe", "inline-iframe", "other-iframe", "document", "other"];
  const isCount = (value) => Number.isInteger(value) && value >= 0 && value <= 100;
  function safeForm(form) {
    if (!form || !formFlags.every((key) => typeof form[key] === "boolean") ||
      !formCounts.every((key) => isCount(form[key]))) return null;
    return Object.fromEntries([...formFlags, ...formCounts].map((key) => [key, form[key]]));
  }
  return (attachments ?? []).filter((item) => item?.name === "submission-observation").slice(0, 3).flatMap(({body}) => {
    if (typeof body !== "string" || body.length > 2048) return [];
    try {
      const values = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
      const {label, clickCompleted, failureStage, actionability, responseStatus, networkFailure, persistedRows, pointerInterceptor, hostPointer} = values;
      if (!["widget-popup", "widget-inline", "password-reset"].includes(label) ||
        typeof clickCompleted !== "boolean" || !fields.every((key) => isCount(values[key]))) return [];
      return [{
        label, clickCompleted, ...Object.fromEntries(fields.map((key) => [key, values[key]])),
        ...(Object.hasOwn(values, "before") && { before: safeForm(values.before) }),
        ...(Object.hasOwn(values, "after") && { after: safeForm(values.after) }),
        ...(["click", "response"].includes(failureStage) && { failureStage }),
        ...(["pointer-intercepted", "unstable", "outside-viewport", "disabled", "not-visible", "detached", "unknown"].includes(actionability) && { actionability }),
        ...(hitTargets.includes(pointerInterceptor) && { pointerInterceptor }),
        ...(hostPointer && [...hitTargets, "outside-viewport", "none"].includes(hostPointer.centerHit) &&
          typeof hostPointer.floatingOverlap === "boolean" && {
            hostPointer: { centerHit: hostPointer.centerHit, floatingOverlap: hostPointer.floatingOverlap },
          }),
        ...(Number.isInteger(responseStatus) && responseStatus >= 100 && responseStatus <= 599 && { responseStatus }),
        ...(["aborted", "timeout", "other"].includes(networkFailure) && { networkFailure }),
        ...(isCount(persistedRows) && { persistedRows }),
      }];
    } catch {
      return [];
    }
  });
}

function wizardPlatformObservation(attachments, fixture) {
  const { body } = (attachments ?? []).find((item) => item?.name === `wizard-${fixture}-observation`) ?? {};
  if (typeof body !== "string" || body.length > 4096) return undefined;
  const isCount = (value) => Number.isInteger(value) && value >= 0 && value <= 100;
  function snapshot(value) {
    if (!value || !["address", "unknown-platform", "squarespace", "identified-platform", "other"].includes(value.screen) ||
      !["none", "invalid-address", "other"].includes(value.alert) ||
      typeof value.addressMatches !== "boolean" || typeof value.busy !== "boolean" ||
      !isCount(value.submits) || !isCount(value.invalidEvents)) return null;
    const { screen, addressMatches, busy, submits, invalidEvents, alert } = value;
    return { screen, addressMatches, busy, submits, invalidEvents, alert };
  }
  try {
    const { outcome, before, after, events } = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    if (!["passed", "click-failed", "heading-failed"].includes(outcome) || !Array.isArray(events)) return undefined;
    return {
      outcome, before: snapshot(before), after: snapshot(after),
      events: events.slice(0, 12).flatMap((event) => {
        if (!event || !["detect", "save", "other"].includes(event.action) ||
          !["request", "response", "request-failed"].includes(event.kind) || typeof event.addressMatches !== "boolean") return [];
        const { action, kind, addressMatches, status } = event;
        return [{
          action, kind, addressMatches,
          ...(kind === "response" && Number.isInteger(status) && status >= 100 && status <= 599 && { status }),
        }];
      }),
    };
  } catch {
    return undefined;
  }
}

function workspaceReturnObservation(attachments) {
  const { body } = (attachments ?? []).find((item) => item?.name === "workspace-return-observation") ?? {};
  if (typeof body !== "string" || body.length > 4096) return undefined;
  const workspaces = ["target", "source", "other", "missing"];
  function snapshot(value) {
    const flags = ["targetOption", "pickerEnabled", "pickerAlert"];
    if (!value || !workspaces.includes(value.rendered) || !workspaces.includes(value.picker) ||
      !["loading", "interactive", "complete"].includes(value.ready) ||
      !flags.every((flag) => typeof value[flag] === "boolean")) return null;
    const { rendered, picker, ready, targetOption, pickerEnabled, pickerAlert } = value;
    return { rendered, picker, ready, targetOption, pickerEnabled, pickerAlert };
  }
  try {
    const { outcome, persistedPreference, before, after, documentReplaced, events } = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    if (!["passed", "selection-failed", "render-failed"].includes(outcome) ||
      ![...workspaces, "unavailable"].includes(persistedPreference) || !Array.isArray(events)) return undefined;
    return {
      outcome, persistedPreference, before: snapshot(before), after: snapshot(after),
      documentReplaced: typeof documentReplaced === "boolean" ? documentReplaced : null,
      events: events.slice(0, 16).flatMap((entry) => {
        if (!entry || !["activation", "navigation"].includes(entry.operation) ||
          !["request", "response", "request-failed", "committed"].includes(entry.event)) return [];
        const targets = entry.operation === "activation" ? workspaces : ["dashboard", "login", "other"];
        if (!targets.includes(entry.target)) return [];
        const { operation, target, event, status } = entry;
        return [{ operation, target, event,
          ...(event === "response" && Number.isInteger(status) && status >= 100 && status <= 599 && { status }),
        }];
      }),
    };
  } catch {
    return undefined;
  }
}

function logoutObservation(attachments) {
  const { body } = (attachments ?? []).find((item) => item?.name === "logout-observation") ?? {};
  if (typeof body !== "string" || body.length > 1024) return undefined;
  try {
    const { requested, requestFailed, responseStatus, finalPage } = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    if (typeof requested !== "boolean" || typeof requestFailed !== "boolean" ||
      (responseStatus !== null && !(Number.isInteger(responseStatus) && responseStatus >= 100 && responseStatus <= 599)) ||
      !["settings", "logged-out", "logout-failed", "login", "other"].includes(finalPage)) return undefined;
    return { requested, requestFailed, responseStatus, finalPage };
  } catch {
    return undefined;
  }
}

function readBrowserReport(pipeline, found, secrets, diagnostic = false) {
  const results = readJson(browserResults);
  const inventory = pipeline?.playwrightSelection ?? found?.playwrightSelection ?? [];
  const expectedInventory = Array.isArray(inventory) ? inventory : [];
  if (results == null) {
    const rows = expectedInventory.map((selection) => ({
      ...selection, outcome: "not-run", durationMs: 0,
    }));
    const browser = Object.groupBy(rows, ({projectName}) => projectName);
    return {
      projects: Object.fromEntries(Object.entries(browser).map(([project, items]) => [project, {
        counts: countOutcomes(items), durationMs: 0, rows: items,
      }])),
      gate: false,
      missing: rows.length,
      unexpected: 0,
      identityMismatches: [],
      approvedExternal: [],
      runnerErrors: 0,
      evidenceStatus: "not-run",
    };
  }
  const proof = reconcilePlaywrightEvidence(results, expectedInventory, { runId, appCommit: commit, qaCommit: commit }, diagnostic ? undefined : approvedBrowserExclusion);
  const actual = new Map(playwrightVariations(results).map(({selection, test}) => [JSON.stringify([selection.id, selection.projectName]), test]));
  const matching = results != null && proof.identityMismatches.length === 0;
  const browser = Object.groupBy(expectedInventory.map((selection) => {
    const test = actual.get(JSON.stringify([selection.id, selection.projectName]));
    const outcome = attemptOutcome(test, matching);
    const external = !diagnostic && matching && test ? approvedBrowserExclusion(selection, test) : undefined;
    const durationMs = (test?.results ?? []).reduce((total, result) =>
      total + (Number.isFinite(result.duration) ? result.duration : 0), 0);
    return {
      ...selection, outcome, durationMs, ...(external && { obligation: external }),
      ...(matching && !external && (diagnostic || outcome !== "passed") && {
        trace: (test?.results ?? []).map(({status, steps, error, attachments}) => ({
          status, steps: stepTrace(steps),
          submissionObservations: submissionObservations(attachments),
          workspaceReturnObservation: workspaceReturnObservation(attachments),
          logoutObservation: logoutObservation(attachments),
          wizardUnknownPlatformObservation: diagnostic ? wizardPlatformObservation(attachments, "unknown-platform") : undefined,
          wizardSquarespaceObservation: wizardPlatformObservation(attachments, "squarespace"),
          ...(!diagnostic && error?.message && { message: redactSensitive(error.message, secrets).slice(0, 1000) }),
          ...(error?.location && { failureAt: { file: safeFile(error.location.file), line: error.location.line } }),
        })),
      }),
    };
  }), ({projectName}) => projectName);
  return {
    projects: Object.fromEntries(Object.entries(browser).map(([project, rows]) => [project, {
      counts: countOutcomes(rows),
      durationMs: rows.reduce((total, row) => total + row.durationMs, 0),
      rows,
    }])),
    gate: proof.completePass,
    missing: proof.missing.length,
    unexpected: proof.unexpected.length,
    identityMismatches: proof.identityMismatches,
    approvedExternal: proof.approvedExternal,
    runnerErrors: proof.reportErrors,
    evidenceStatus: expectedInventory.length === 0
      ? "not-run"
      : proof.identityMismatches.length ? "identity-mismatch" : "reconciled",
  };
}

function readPhase3(current, secrets) {
  const summary = current && readJson(resolve(root, "reports/phase3-results.json"));
  const sameCommit = summary && summary.runId === runId && summary.appCommit === commit &&
    /^reports\/runs\/phase3-[A-Za-z0-9]+$/.test(summary.artifacts ?? "");
  const selectedBatches = new Set(sameCommit ? summary.selectedBatches ?? [] : []);
  const manifest = readJson(resolve(root, "reports/phase3/manifest.json"));
  let releaseEvidence;
  const results = Object.fromEntries(Object.entries(phase3Reports).map(([batch, [name]]) => {
    const expected = new Set(expectedPhase3Cases(batch, manifest));
    if (level === "functional" && batch === "security" && !selectedBatches.has(batch)) {
      const rows = [...expected].map((caseId) => ({
        caseId, outcome: "not-run", obligation: "Security-specific Phase 3 batch excluded; Unverified",
      }));
      return [batch, {
        status: "unverified",
        durationMs: 0,
        counts: countOutcomes(rows),
        missing: [...expected],
        rows,
      }];
    }
    const report = sameCommit && readJson(resolve(root, summary.artifacts, `${name}-results.json`));
    const batchSummary = sameCommit && summary.batches?.find((row) => row.batch === batch);
    const reported = batchSummary?.status === "passed";
    const rows = report?.commit === commit && Array.isArray(report.cases) ? report.cases.map((row) => ({
      caseId: row.caseId,
      ...phase3Disposition(row),
      ...(row.status === "Fail" && {
        ...(row.defectId && { defectId: row.defectId }),
        ...(row.actualResult && { details: redactSensitive(String(row.actualResult), secrets).slice(0, 1000) }),
      }),
    })) : [];
    const actual = new Set(rows.map(({caseId}) => caseId));
    const missing = [...expected].filter((id) => !actual.has(id));
    const inventoryMatches = expected.size > 0 && actual.size === rows.length && expected.size === actual.size && !missing.length;
    const valid = inventoryMatches && rows.every(({outcome, unexpected}) => outcome !== "failed" && !unexpected) && !report?.defects?.length;
    if (batch === "release") releaseEvidence = { inventoryMatches, batchStatus: batchSummary?.status, defects: report?.defects };
    return [batch, {
      status: valid && reported ? "passed" : rows.length ? "failed" : "not-run",
      durationMs: batchSummary?.durationMs ?? 0,
      counts: countOutcomes([...rows, ...missing.map(() => ({outcome: "not-run"}))]), missing, rows,
    }];
  }));
  return { results, releaseEvidence };
}

function developmentEvidenceDigests(directory) {
  return Object.fromEntries(developmentEvidenceFiles.map((file) => {
    const evidence = resolve(directory, file);
    return [file, existsSync(evidence) ? createHash("sha256").update(readFileSync(evidence)).digest("hex") : undefined];
  }));
}

function verifyRetainedDevelopmentEvidence(directory, runId, commit, conclusion) {
  const verdict = verifyDevelopmentEvidence(
    readJson(resolve(directory, "execution.json")), developmentEvidenceDigests(directory), { runId, commit, conclusion },
  );
  const lines = [
    "## InstantQuote development validation",
    "",
    `Evidence run \`${runId}\` · candidate \`${commit}\``,
    `- Development validation: **${verdict.status}**.`,
    `- Strict Full Regression: **${verdict.releaseResult}**.`,
    ...(verdict.warning ? [`- Warning: ${verdict.warning}`] : []),
    "",
  ];
  console.log(lines.join("\n"));
  if (verdict.warning) console.log(`::warning::${verdict.warning}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
}

function publish() {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const stagesFile = readJson(summaryFile);
  const stages = stagesFile?.runId === runId && stagesFile.commit === commit ? stagesFile.stages : {};
  const stageDurationsMs = stagesFile?.runId === runId && stagesFile.commit === commit
    ? stagesFile.stageDurationsMs ?? {} : {};
  const candidate = readJson(resolve(root, "reports/pipeline-summary.json"));
  const pipeline = candidate?.runId === runId && candidate.commit === commit && candidate.qaCommit === commit ? candidate : undefined;
  const selectionLog = resolve(scratch, "instantquote-select.log");
  const selectionFailure = stages.select === "failed"
    ? publicSelectionFailure(existsSync(selectionLog) ? readFileSync(selectionLog, "utf8") : "")
    : undefined;
  const discovery = readJson(resolve(root, "reports/ci-discovery-private.json"));
  const found = discovery?.runId === runId && discovery.commit === commit ? discovery : undefined;
  if (existsSync(resolve(root, ".env.local"))) process.loadEnvFile(resolve(root, ".env.local"));
  const secrets = collectSensitiveSecrets();
  const browser = readBrowserReport(pipeline, found, secrets);
  const { results: phase3, releaseEvidence } = level === "quick" ? {} : readPhase3(pipeline, secrets);
  const tests = {};
  for (const [name, file, executed] of [
    ["framework", "ci-framework-private.json", Boolean(stages.framework)],
    ["unit", "unit-results.json", Boolean(pipeline?.suites.unit.exitCode != null)],
    ["integration", "integration-results.json", Boolean(pipeline?.suites.integration.exitCode != null && pipeline.suites.integration.status !== "blocked")],
  ]) {
    const report = executed ? readJson(resolve(root, "reports", file)) : undefined;
    const rows = (report?.tests ?? []).map(({name: label, file: path, line, status, durationMs, error, stack}) => ({
      name: redactSensitive(label, secrets), file: safeFile(path), line,
      outcome: ["passed", "failed", "skipped"].includes(status) ? status : "not-run",
      durationMs: Number.isFinite(durationMs) ? durationMs : 0,
      ...(status === "failed" && error && { error: redactSensitive(error, secrets).slice(0, 1000) }),
      ...(status === "failed" && stack && { stack: redactSensitive(stack, secrets).slice(0, 2000) }),
    }));
    const expected = name === "framework" ? [] : readdirSync(resolve(root, "tests"))
      .filter((file) => file.endsWith(name === "unit" ? ".test.ts" : ".integration.mjs")).map((file) => `tests/${file}`);
    const missingFiles = expected.filter((file) => !rows.some((row) => row.file === file));
    tests[name] = {
      status: cleanNodeReport(report, expected) ? "passed" : rows.length ? "failed" : "not-run",
      durationMs: report?.summary?.durationMs ?? 0,
      counts: countOutcomes(rows), missingFiles, rows,
    };
    json(`${name}.json`, tests[name]);
  }
  const manifest = readJson(resolve(root, "tests/automation/traceability/phase4-traceability.json"));
  const excludedCoverage = level === "functional"
    ? found?.excludedCoverage ?? pipeline?.excludedCoverage ?? {
      phase3SecurityBatch: "Unverified",
      browserDiscovery: "Not calculated; selection did not produce discovery evidence.",
      playwrightSecurityVariations: null,
      totalPlaywrightSecurityVariations: null,
      phase4StressAndEndurance: "Unverified; retained as separately opt-in workload suites.",
      productionAndManualGates: "Unverified; local-only tests do not activate external providers or physical devices.",
      fullRegressionGate: "Unverified",
    }
    : undefined;
  const playwrightSecuritySummary = Number.isSafeInteger(excludedCoverage?.totalPlaywrightSecurityVariations)
    ? `**${excludedCoverage.totalPlaywrightSecurityVariations} Unverified** `
      + `(${JSON.stringify(excludedCoverage.playwrightSecurityVariations ?? {})})`
    : "**Not calculated**; Functional Regression discovery did not complete.";
  const phase3Passed = !phase3 || Object.entries(phase3).every(([batch, result]) =>
    level === "functional" && batch === "security"
      ? result.status === "unverified"
      : result.status === "passed");
  const successful = process.env.QA_EXECUTION_OUTCOME === "success"
    && phases.every((name) => stages[name] === "passed")
    && (!packageScripts.lint || stages.lint === "passed") && pipeline?.overallStatus === "passed"
    && browser.gate && Object.values(tests).every(({status}) => status === "passed")
    && phase3Passed;
  const developmentValidation = level === "full" && (process.env.GITHUB_REF_NAME ?? pipeline?.workflowBranch) === "phase4-qa-integration"
    ? assessDevelopmentValidation({
      releasePassed: successful,
      prerequisitesPassed: process.env.QA_EXECUTION_OUTCOME === "failure" && stages.pipeline === "failed" &&
        phases.filter((name) => name !== "pipeline").every((name) => stages[name] === "passed") &&
        (!packageScripts.lint || stages.lint === "passed") &&
        pipeline?.workflowBranch === "phase4-qa-integration" && pipeline.ciLevel === "full" && pipeline.scope === "all" &&
        pipeline.overallStatus === "failed" && browser.evidenceStatus === "reconciled" &&
        pipeline.suites?.playwright?.evidence?.inventoryMatches === true &&
        !browser.missing && !browser.unexpected && !browser.runnerErrors && !browser.identityMismatches.length &&
        ["unit", "integration"].every((name) => pipeline.suites?.[name]?.status === "passed") &&
        ["playwright", "phase4", "phase3"].every((name) => pipeline.suites?.[name]?.status === "failed") &&
        Object.values(tests).every(({status}) => status === "passed"),
      report: readJson(browserResults),
      selected: found?.playwrightSelection,
      identity: { runId, appCommit: commit, qaCommit: commit },
      phase3, releaseEvidence,
      nodeCounts: { unit: tests.unit.counts.passed, integration: tests.integration.counts.passed },
    })
    : undefined;
  const durationMs = pipeline?.durationMs
    ?? Object.values(stageDurationsMs).reduce((total, duration) => total + duration, 0);
  for (const [project, result] of Object.entries(browser.projects)) {
    if (["chromium", "firefox", "webkit"].includes(project)) json(`playwright-${project}.json`, result);
  }
  if (phase3) json("phase3.json", phase3);
  if (developmentValidation && developmentValidation.status !== "blocked") {
    developmentValidation.evidenceHashes = developmentEvidenceDigests(output);
  }
  json("execution.json", {
    runId, commit, level, result: successful ? "passed" : "failed",
    durationMs,
    stages, stageDurationsMs, selectionFailure, developmentValidation,
    browserEvidenceStatus: browser.evidenceStatus,
    approvedExternal: browser.approvedExternal, missingBrowserVariations: browser.missing,
    unexpectedBrowserVariations: browser.unexpected, identityMismatches: browser.identityMismatches,
    openReleaseGates: manifest?.releaseGates,
    ...(excludedCoverage && { excludedCoverage }),
  });
  const captures = resolve(root, "test-results/ci-public");
  if (existsSync(captures)) for (const item of readdirSync(captures, {withFileTypes: true})) {
    if (item.isFile() && /^catalogue-(chromium|firefox|webkit)\.png$/u.test(item.name)) {
      copyFileSync(resolve(captures, item.name), resolve(output, basename(item.name)));
    }
  }
  const lines = [
    "## InstantQuote automated regression",
    "",
    `Candidate \`${commit}\` · run \`${runId}\` · ${level} · **${successful ? "passed" : "failed"}**`,
    `Total pipeline duration: **${durationMs}ms**`,
    "",
    "| Suite | Passed | Failed | Skipped | Blocked | Not run | Deferred |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...Object.entries({ ...tests, ...browser.projects, ...phase3 }).map(([name, {counts}]) =>
      `| ${name} | ${Object.values(counts).join(" | ")} |`),
    "",
    ...phases.map((name) => `- ${name}: ${stages[name] ?? "not-run"} (${stageDurationsMs[name] ?? 0}ms)`),
    ...(selectionFailure ? [`- Selection error: ${selectionFailure}`] : []),
    `- Lint: ${stages.lint ?? (packageScripts.lint ? "not-run" : "no package script")}`,
    `- Browser evidence: ${browser.evidenceStatus}.`,
    ...(developmentValidation ? [`- Development validation: **${developmentValidation.status.replaceAll("-", " ")}**.`,
      ...(developmentValidation.warning ? [`- Development warning: ${developmentValidation.warning}`] : [])] : []),
    ...Object.entries({ ...tests, ...browser.projects, ...phase3 }).map(([name, result]) =>
      `- ${name} suite duration: ${result.durationMs ?? 0}ms`),
    ...(excludedCoverage ? [
      "",
      "### Excluded / unverified coverage",
      "",
      `- Phase 3 security cases: **${phase3?.security?.counts?.["not-run"] ?? 0} Unverified**.`,
      `- Playwright security-tagged variations withheld: ${playwrightSecuritySummary}.`,
      "- Phase 4 stress/endurance: **Unverified**; remains in separate opt-in workload suites.",
      "- Production, manual, physical-device and founder release gates: **Unverified**.",
      "- Full Regression release gate: **Unverified**.",
    ] : []),
    "",
    ...Object.entries({ ...tests, ...browser.projects, ...phase3 }).flatMap(([name, result]) =>
      result.rows.filter(({outcome}) => outcome === "failed").map((row) =>
        `- Failure (${name}): ${row.file ?? row.caseId ?? "unknown"}${row.line ? `:${row.line}` : ""} `
        + `${redactSensitive(row.name ?? row.title ?? row.details ?? row.caseId ?? "", secrets).replace(/[\r\n|]/gu, " ")}`
        + `${row.durationMs ? ` (${row.durationMs}ms)` : ""}`)),
    `- Approved browser exclusions recorded: ${browser.approvedExternal.length}. They do not count as passes.`,
    `- Browser result identity mismatches: ${browser.identityMismatches.length}. Missing: ${browser.missing}. Unexpected: ${browser.unexpected}.`,
    "- Suites without discovery or execution evidence have unknown test totals.",
    "- Manual, physical-device, external, production and founder release gates remain open.",
    "- Download the per-suite and per-browser JSON for safe failure traces. Raw logs, authenticated screenshots and raw Playwright traces stay on the disposable runner.",
    "",
  ];
  writeFileSync(resolve(output, "summary.md"), lines.join("\n"), { mode: 0o600 });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
  if (!successful) process.exitCode = 1;
}

function verifySecurityUpload() {
  if (!isolatedSecurity || runId !== `gha-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-security` ||
    commit !== process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim() !== commit) {
    throw new Error("Security artifact does not match the GitHub run and checkout.");
  }
  const entries = readdirSync(output, { withFileTypes: true });
  if (entries.length !== 2 || entries.some((entry) => !entry.isFile() ||
    !["security-coverage.json", "summary.md"].includes(entry.name))) {
    throw new Error("Security upload must contain only the current sanitized report and summary.");
  }
  validateSecurityArtifact(
    readJson(resolve(output, "security-coverage.json")), readFileSync(resolve(output, "summary.md"), "utf8"),
    readJson(resolve(scratch, "security-selection.json")), { runId, commit },
  );
  console.log(`Verified security artifact for ${runId} at ${commit}.`);
}

function verifyTargetedUpload() {
  if (!targetedRegression || runId !== `gha-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-targeted-regression` ||
    commit !== process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim() !== commit) {
    throw new Error("Targeted regression artifact does not match the GitHub run and checkout.");
  }
  const entries = readdirSync(output, { withFileTypes: true });
  if (entries.length !== 2 || entries.some((entry) => !entry.isFile() ||
    !["targeted-regression.json", "summary.md"].includes(entry.name))) {
    throw new Error("Targeted upload must contain only the current sanitized report and summary.");
  }
  validateTargetedRegressionArtifact(
    readJson(resolve(output, "targeted-regression.json")),
    readFileSync(resolve(output, "summary.md"), "utf8"),
    readJson(resolve(scratch, "targeted-selection.json")),
    { runId, commit },
  );
  console.log(`Verified targeted regression artifact for ${runId} at ${commit}.`);
}

switch (process.argv[2]) {
  case "--verify-security-upload": verifySecurityUpload(); break;
  case "--verify-targeted-upload": verifyTargetedUpload(); break;
  case "--verify-development-evidence": verifyRetainedDevelopmentEvidence(...process.argv.slice(3)); break;
  case "--ready": await ready(); break;
  case "--run": await ready(); await run(); break;
  case "--publish":
    if (firefoxDiagnostic) publishFirefoxDiagnostic();
    else if (widgetDiagnostic) publishWidgetDiagnostic();
    else if (isolatedSecurity) publishDefensiveSecurity();
    else if (targetedRegression) publishTargetedRegression();
    else publish();
    break;
  default: throw new Error("Use --ready, --run, --publish, --verify-security-upload, --verify-targeted-upload or --verify-development-evidence.");
}
