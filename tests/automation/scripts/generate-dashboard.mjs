import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectSensitiveSecrets, redactSensitive } from "../reporters/redact.ts";
import { analyzeIntegrationDatabaseCoverage } from "./analyze-integration-db.mjs";

const CORE_TEST_CATEGORIES = new Set(["Positive", "Negative", "Boundary", "Security", "Concurrency"]);

function resolveRepoRoot() {
  return resolve(import.meta.dirname, "../../..");
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function gitInfo(repoRoot, args, fallback = "unknown") {
  try {
    return execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || fallback;
  } catch {
    return fallback;
  }
}

function moduleLabelForRequirement(requirementId) {
  const prefix = String(requirementId || "").split("-")[0];
  const labels = {
    F21: "2.1 Application Foundation",
    F22: "2.2 Backend & Database",
    F23: "2.3 Authentication & Accounts",
    F24: "2.4 Workspaces & Switching",
    F25: "2.5 Team & Permissions",
    F26: "2.6 Multi-tenant Isolation",
    F27: "2.7 Profile & Branding",
    F28: "2.8 Dashboard & Onboarding",
    F29: "2.9 Persistence & Pricing",
    T01: "2.10 Closure Gates (T01–T09)",
    T02: "2.10 Closure Gates (T01–T09)",
    T03: "2.10 Closure Gates (T01–T09)",
    T04: "2.10 Closure Gates (T01–T09)",
    T05: "2.10 Closure Gates (T01–T09)",
    T06: "2.10 Closure Gates (T01–T09)",
    T07: "2.10 Closure Gates (T01–T09)",
    T08: "2.10 Closure Gates (T01–T09)",
    T09: "2.10 Closure Gates (T01–T09)",
  };
  return labels[prefix] ?? `Module ${prefix || "General"}`;
}

function testingCategoryOf(testType) {
  return CORE_TEST_CATEGORIES.has(testType) ? testType : "Other";
}

function collectPlaywrightLeafTests(pwResults) {
  if (!pwResults?.suites) return [];
  const collected = [];

  function walkSuite(suite) {
    for (const spec of suite.specs ?? []) {
      const file = (spec.file ?? suite.file ?? "").replaceAll("\\", "/");
      const line = spec.line ?? null;
      const layer = file.startsWith("api/") ? "api" : "ui";
      for (const testEntry of spec.tests ?? []) {
        const results = testEntry.results ?? [];
        const latest = results[results.length - 1];
        const annotations = testEntry.annotations ?? latest?.annotations ?? [];
        const blockedNote = annotations.find((a) => a.type === "blocked")?.description;
        const tcAnnotation = annotations.find((a) => a.type === "testCaseId")?.description ?? "";
        const testCaseIds = tcAnnotation
          ? tcAnnotation.split(",").map((id) => id.trim()).filter(Boolean)
          : [...(spec.title.match(/TC-[A-Z0-9.-]+/gu) ?? [])];

        let status = "passed";
        if (blockedNote) status = "blocked";
        else if (testEntry.status === "flaky") status = "flaky";
        else if (testEntry.status === "skipped" || latest?.status === "skipped") status = "skipped";
        else if (latest?.status === "interrupted") status = "interrupted";
        else if (testEntry.status === "unexpected" || latest?.status === "failed" || latest?.status === "timedOut") {
          status = "failed";
        }

        collected.push({
          title: spec.title,
          file: `tests/automation/specs/${file}`,
          line,
          layer,
          status,
          durationMs: Math.round(latest?.duration ?? 0),
          testCaseIds,
          tags: spec.tags ?? [],
        });
      }
    }
    for (const child of suite.suites ?? []) {
      walkSuite(child);
    }
  }

  for (const rootSuite of pwResults.suites) {
    walkSuite(rootSuite);
  }
  return collected;
}

function combineCaseExecutionStatus(statuses) {
  if (!statuses.length) return "not-executed";
  if (statuses.includes("failed")) return "failed";
  if (statuses.includes("interrupted")) return "interrupted";
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("flaky")) return "flaky";
  if (statuses.includes("passed")) return "passed";
  if (statuses.includes("skipped")) return "skipped";
  return "not-executed";
}

function buildBucketStats(items, getKey, getStatus, getAutomatedFlag) {
  const map = new Map();
  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) {
      map.set(key, {
        name: key,
        total: 0,
        automated: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        blocked: 0,
        flaky: 0,
        interrupted: 0,
        notExecuted: 0,
      });
    }
    const bucket = map.get(key);
    bucket.total += 1;
    if (getAutomatedFlag(item)) bucket.automated += 1;
    const status = getStatus(item);
    if (status === "passed") bucket.passed += 1;
    else if (status === "failed") bucket.failed += 1;
    else if (status === "skipped") bucket.skipped += 1;
    else if (status === "blocked") bucket.blocked += 1;
    else if (status === "flaky") bucket.flaky += 1;
    else if (status === "interrupted") bucket.interrupted += 1;
    else bucket.notExecuted += 1;
  }
  return [...map.values()].map((bucket) => {
    const executed = bucket.total - bucket.notExecuted;
    const passRate = executed > 0 ? Number((((bucket.passed + bucket.flaky) / executed) * 100).toFixed(1)) : null;
    const coverageRate = bucket.total > 0 ? Number(((bucket.automated / bucket.total) * 100).toFixed(1)) : 0;
    return { ...bucket, executed, passRate, coverageRate };
  });
}

function summarizeLayerTests(tests, suiteRecord) {
  const passed = tests.filter((t) => t.status === "passed").length;
  const failed = tests.filter((t) => t.status === "failed").length;
  const skipped = tests.filter((t) => t.status === "skipped").length;
  const flaky = tests.filter((t) => t.status === "flaky").length;
  const blocked = tests.filter((t) => t.status === "blocked").length;
  const interrupted = tests.filter((t) => t.status === "interrupted").length;
  const total = tests.length;
  const executed = total - skipped;
  const durationMs = tests.reduce((sum, t) => sum + (t.durationMs || 0), 0);
  let suiteStatus = suiteRecord?.status ?? (total > 0 ? (failed > 0 || interrupted > 0 ? "failed" : "passed") : "not-run");
  if (suiteStatus === "passed" && (failed > 0 || interrupted > 0)) suiteStatus = "failed";
  const passRate = executed > 0 ? Number((((passed + flaky) / executed) * 100).toFixed(1)) : null;
  return { suiteStatus, total, passed, failed, skipped, flaky, blocked, interrupted, durationMs, passRate };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function generateDashboard(options = {}) {
  const repoRoot = options.repoRoot ?? resolveRepoRoot();
  const reportsDir = resolve(repoRoot, "reports");
  mkdirSync(reportsDir, { recursive: true });
  const secrets = collectSensitiveSecrets();

  const coverageMatrix = readJsonIfExists(
    resolve(repoRoot, "tests/automation/traceability/coverage-matrix.json"),
  );
  if (!coverageMatrix) {
    throw new Error("Missing tests/automation/traceability/coverage-matrix.json.");
  }

  const pipelineSummary = readJsonIfExists(resolve(reportsDir, "pipeline-summary.json"));
  const unitResults = readJsonIfExists(resolve(reportsDir, "unit-results.json"));
  const integrationResults = readJsonIfExists(resolve(reportsDir, "integration-results.json"));
  const playwrightResults = readJsonIfExists(resolve(reportsDir, "results.json"));
  const playwrightFailures = readJsonIfExists(resolve(reportsDir, "failed-tests.json"));
  const phase3Results = readJsonIfExists(resolve(reportsDir, "phase3-results.json"));

  const dbAnalysis = analyzeIntegrationDatabaseCoverage(repoRoot);
  const playwrightLeafTests = collectPlaywrightLeafTests(playwrightResults);

  // Split executed integration tests cleanly into mutually exclusive Database vs Integration layers
  const unitTests = (unitResults?.tests ?? []).map((t) => ({ ...t, layer: "unit" }));
  const integrationAll = (integrationResults?.tests ?? []).map((t) => {
    const info = dbAnalysis.testsByName[t.name];
    return { ...t, layer: info?.primaryLayer ?? "integration", dbInfo: info ?? null };
  });
  const databaseTests = integrationAll.filter((t) => t.layer === "database");
  const appIntegrationTests = integrationAll.filter((t) => t.layer === "integration");
  const apiTests = playwrightLeafTests.filter((t) => t.layer === "api");
  const uiTests = playwrightLeafTests.filter((t) => t.layer === "ui");

  const layerBreakdown = [
    { key: "unit", label: "Unit", ...summarizeLayerTests(unitTests, pipelineSummary?.suites?.unit) },
    {
      key: "database",
      label: "Database (SQL / RLS / RPC)",
      ...summarizeLayerTests(databaseTests, pipelineSummary?.suites?.integration),
    },
    {
      key: "integration",
      label: "Integration (App / HTTP / Mail)",
      ...summarizeLayerTests(appIntegrationTests, pipelineSummary?.suites?.integration),
    },
    { key: "api", label: "API (Playwright)", ...summarizeLayerTests(apiTests, pipelineSummary?.suites?.playwright) },
    { key: "ui", label: "UI (Playwright)", ...summarizeLayerTests(uiTests, pipelineSummary?.suites?.playwright) },
    ...(phase3Results?.totals
      ? [
          {
            key: "phase3",
            label: "Phase 3 Comprehensive Suite",
            total: phase3Results.totals.total ?? 0,
            passed: phase3Results.totals.pass ?? 0,
            failed: phase3Results.totals.fail ?? 0,
            skipped: (phase3Results.totals.blocked ?? 0) + (phase3Results.totals.deferred ?? 0),
            status: pipelineSummary?.suites?.phase3?.status ?? ((phase3Results.totals.fail ?? 0) > 0 ? "failed" : "passed"),
            durationMs: pipelineSummary?.suites?.phase3?.durationMs ?? 0,
          },
        ]
      : []),
  ];

  // Index executed test outcomes for workbook traceability lookup
  const pwByCaseId = new Map();
  for (const pwTest of playwrightLeafTests) {
    for (const tcId of pwTest.testCaseIds) {
      if (!pwByCaseId.has(tcId)) pwByCaseId.set(tcId, []);
      pwByCaseId.get(tcId).push(pwTest.status);
    }
  }
  const unitByFile = new Map();
  for (const ut of unitTests) {
    if (!unitByFile.has(ut.file)) unitByFile.set(ut.file, []);
    unitByFile.get(ut.file).push(ut.status);
  }
  const intByName = new Map();
  for (const it of integrationAll) {
    intByName.set(it.name, it.status);
  }

  const enrichedCases = coverageMatrix.cases.map((entry) => {
    const matchedStatuses = [...(pwByCaseId.get(entry.testCaseId) ?? [])];
    for (const ref of entry.automationReferences ?? []) {
      if (ref.startsWith("tests/") && ref.endsWith(".test.ts")) {
        matchedStatuses.push(...(unitByFile.get(ref) ?? []));
      } else if (ref.startsWith("tests/") && ref.includes(".integration.mjs#")) {
        const testName = ref.split("#").slice(1).join("#");
        const status = intByName.get(testName);
        if (status) matchedStatuses.push(status);
      } else if (ref === "tests/foundation.integration.mjs" && integrationAll.length > 0) {
        matchedStatuses.push(integrationAll.some((t) => t.status === "failed") ? "failed" : "passed");
      }
    }

    let executionStatus = combineCaseExecutionStatus(matchedStatuses);
    if (
      executionStatus === "not-executed" &&
      pipelineSummary?.suites?.integration?.status === "blocked" &&
      (entry.automationReferences ?? []).some((ref) => ref.includes(".integration.mjs")) &&
      matchedStatuses.length === 0
    ) {
      executionStatus = "blocked";
    }

    const moduleName = moduleLabelForRequirement(entry.requirementId);
    const testingCategory = testingCategoryOf(entry.testType);
    const isAutomated = entry.coverageStatus === "Automated" || entry.coverageStatus === "Partially automated";

    return {
      ...entry,
      moduleName,
      testingCategory,
      isAutomated,
      executionStatus,
    };
  });

  const totalCases = enrichedCases.length;
  const passedCases = enrichedCases.filter((c) => c.executionStatus === "passed").length;
  const failedCases = enrichedCases.filter((c) => c.executionStatus === "failed").length;
  const skippedCases = enrichedCases.filter((c) => c.executionStatus === "skipped").length;
  const blockedCases = enrichedCases.filter((c) => c.executionStatus === "blocked").length;
  const flakyCases = enrichedCases.filter((c) => c.executionStatus === "flaky").length;
  const interruptedCases = enrichedCases.filter((c) => c.executionStatus === "interrupted").length;
  const notExecutedCases = enrichedCases.filter((c) => c.executionStatus === "not-executed").length;
  const executedCaseCount = totalCases - notExecutedCases - blockedCases;
  const executionPassRate =
    executedCaseCount > 0 ? Number((((passedCases + flakyCases) / executedCaseCount) * 100).toFixed(1)) : null;

  const fullyAutomatedCount = enrichedCases.filter((c) => c.coverageStatus === "Automated").length;
  const partiallyAutomatedCount = enrichedCases.filter((c) => c.coverageStatus === "Partially automated").length;
  const automationCoverageRate =
    totalCases > 0 ? Number((((fullyAutomatedCount + partiallyAutomatedCount) / totalCases) * 100).toFixed(1)) : 0;

  const phaseBreakdown = buildBucketStats(
    enrichedCases,
    (c) => `Phase ${c.phase}`,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );
  const moduleBreakdown = buildBucketStats(
    enrichedCases,
    (c) => c.moduleName,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );
  const testTypeBreakdown = buildBucketStats(
    enrichedCases,
    (c) => c.testType,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );
  const testingCategoryBreakdown = buildBucketStats(
    enrichedCases,
    (c) => c.testingCategory,
    (c) => c.executionStatus,
    (c) => c.isAutomated,
  );

  // Consolidate failures/issues from Playwright + Unit + Integration + Blocked suites
  const failures = [...(playwrightFailures?.issues ?? [])];
  for (const runnerTest of [...unitTests, ...integrationAll]) {
    if (runnerTest.status !== "failed") continue;
    failures.push({
      runId: pipelineSummary?.runId ?? "local",
      timestamp: pipelineSummary?.finishedAt ?? new Date().toISOString(),
      gitCommit: pipelineSummary?.commit ?? gitInfo(repoRoot, ["rev-parse", "--short", "HEAD"]),
      module: runnerTest.layer,
      requirementId: "Runner suite",
      scenarioId: runnerTest.file,
      testCaseId: runnerTest.name,
      failedTestStep: null,
      expectedResult: null,
      actualResult: null,
      assertionError: redactSensitive(runnerTest.error, secrets),
      stackTrace: redactSensitive(runnerTest.stack, secrets),
      scriptReference: runnerTest.line ? `${runnerTest.file}:${runnerTest.line}` : runnerTest.file,
      durationMs: runnerTest.durationMs,
      finalStatus: "failed",
    });
  }

  for (const p3d of phase3Results?.defects ?? []) {
    failures.push({
      runId: pipelineSummary?.runId ?? null,
      timestamp: phase3Results.generatedAt ?? pipelineSummary?.finishedAt,
      gitCommit: pipelineSummary?.commit ?? null,
      module: `phase3 (${p3d.stage ?? "3.x"})`,
      requirementId: p3d.defectId ?? "Phase 3",
      scenarioId: p3d.caseIds ?? p3d.defectId,
      testCaseId: `${p3d.defectId}: ${p3d.title}`,
      failedTestStep: p3d.reproduction ?? null,
      expectedResult: p3d.expected ?? null,
      actualResult: p3d.actual ?? null,
      assertionError: redactSensitive(`${p3d.title} — expected: ${p3d.expected}, actual: ${p3d.actual}`, secrets),
      stackTrace: null,
      scriptReference: "tests/automation/phase3/run-phase3.mjs",
      durationMs: 0,
      finalStatus: "failed",
    });
  }

  for (const [suiteKey, suiteMeta] of Object.entries(pipelineSummary?.suites ?? {})) {
    if (suiteMeta.status === "blocked" || suiteMeta.status === "interrupted") {
      failures.push({
        runId: pipelineSummary.runId,
        timestamp: pipelineSummary.finishedAt,
        gitCommit: pipelineSummary.commit,
        module: suiteKey,
        requirementId: "Pipeline execution",
        scenarioId: suiteKey,
        testCaseId: `Suite: ${suiteKey}`,
        failedTestStep: null,
        expectedResult: "Suite executes cleanly against isolated test environment.",
        actualResult: suiteMeta.reason ?? `Suite ${suiteMeta.status}`,
        assertionError: suiteMeta.reason ?? `Suite exited with status ${suiteMeta.status}`,
        stackTrace: null,
        scriptReference: suiteMeta.command ?? suiteKey,
        durationMs: suiteMeta.durationMs ?? 0,
        finalStatus: suiteMeta.status,
      });
    }
  }

  const coverageGaps = enrichedCases
    .filter((c) => ["Not automated", "Partially automated", "Blocked"].includes(c.coverageStatus))
    .map((c) => ({
      testCaseId: c.testCaseId,
      requirementId: c.requirementId,
      phase: c.phase,
      priority: c.priority,
      coverageStatus: c.coverageStatus,
      title: c.title,
      notes: c.notes,
    }));

  const releaseBlockers = enrichedCases
    .filter((c) => c.scopeGate === "Release gate" || c.coverageStatus === "Manual only" || c.executionStatus === "blocked")
    .map((c) => ({
      testCaseId: c.testCaseId,
      requirementId: c.requirementId,
      scopeGate: c.scopeGate,
      priority: c.priority,
      executionStatus: c.executionStatus,
      title: c.title,
      notes: c.notes || "Manual verification / external release gate required.",
    }));

  const reportLinks = [
    { label: "Playwright HTML Report", href: "./html/index.html", exists: existsSync(resolve(reportsDir, "html/index.html")) },
    { label: "Playwright JSON", href: "./results.json", exists: existsSync(resolve(reportsDir, "results.json")) },
    { label: "JUnit XML", href: "./junit.xml", exists: existsSync(resolve(reportsDir, "junit.xml")) },
    { label: "Failed Tests JSON", href: "./failed-tests.json", exists: existsSync(resolve(reportsDir, "failed-tests.json")) },
    { label: "Failed Tests CSV", href: "./failed-tests.csv", exists: existsSync(resolve(reportsDir, "failed-tests.csv")) },
    { label: "Pipeline Summary JSON", href: "./pipeline-summary.json", exists: existsSync(resolve(reportsDir, "pipeline-summary.json")) },
    { label: "Unit Results JSON", href: "./unit-results.json", exists: existsSync(resolve(reportsDir, "unit-results.json")) },
    { label: "Integration Results JSON", href: "./integration-results.json", exists: existsSync(resolve(reportsDir, "integration-results.json")) },
  ];

  const totalRunnerTests = layerBreakdown.reduce((sum, l) => sum + l.total, 0);
  const totalRunnerPassed = layerBreakdown.reduce((sum, l) => sum + l.passed + l.flaky, 0);
  const totalRunnerFailed = layerBreakdown.reduce((sum, l) => sum + l.failed + l.interrupted, 0);
  const totalDurationMs =
    pipelineSummary?.durationMs ??
    (playwrightResults?.stats?.duration ?? 0) + (unitResults?.summary?.durationMs ?? 0) + (integrationResults?.summary?.durationMs ?? 0);

  const meta = {
    runId: pipelineSummary?.runId ?? playwrightFailures?.runId ?? randomUUID(),
    generatedAt: new Date().toISOString(),
    branch: pipelineSummary?.branch ?? gitInfo(repoRoot, ["rev-parse", "--abbrev-ref", "HEAD"]),
    commit: pipelineSummary?.commit ?? playwrightFailures?.gitCommit ?? gitInfo(repoRoot, ["rev-parse", "--short", "HEAD"]),
    environment: pipelineSummary?.environment ?? {
      runner: process.env.GITHUB_ACTIONS ? "GitHub Actions (ubuntu-latest)" : "Local macOS/host",
      appOrigin: process.env.PW_BASE_URL ?? "http://127.0.0.1:3016",
      nodeVersion: process.version,
      isolatedBackend: existsSync(resolve(repoRoot, ".env.local")),
    },
    durationMs: Math.round(totalDurationMs),
    overallStatus:
      pipelineSummary?.overallStatus ??
      (totalRunnerFailed > 0 || failedCases > 0 ? "failed" : totalRunnerTests > 0 ? "passed" : "partial"),
  };

  const dashboardModel = {
    meta,
    workbookSummary: {
      total: totalCases,
      passed: passedCases,
      failed: failedCases,
      skipped: skippedCases,
      blocked: blockedCases,
      flaky: flakyCases,
      interrupted: interruptedCases,
      notExecuted: notExecutedCases,
      executed: executedCaseCount,
      executionPassRate,
      fullyAutomated: fullyAutomatedCount,
      partiallyAutomated: partiallyAutomatedCount,
      automationCoverageRate,
    },
    runnerSummary: {
      total: totalRunnerTests,
      passed: totalRunnerPassed,
      failed: totalRunnerFailed,
      layers: layerBreakdown,
    },
    databaseTesting: {
      layerStats: layerBreakdown.find((l) => l.key === "database"),
      analysis: dbAnalysis.summary,
      tests: databaseTests.map((t) => ({
        name: t.name,
        status: t.status,
        durationMs: t.durationMs,
        file: t.file,
        line: t.line,
        assertions: t.dbInfo?.assertions ?? null,
      })),
    },
    breakdowns: {
      phase: phaseBreakdown,
      module: moduleBreakdown,
      testingCategory: testingCategoryBreakdown,
      testType: testTypeBreakdown,
    },
    failures,
    coverageGaps,
    releaseBlockers,
    reportLinks,
    cases: enrichedCases,
  };

  const html = renderDashboardHtml(dashboardModel);
  const outPath = resolve(reportsDir, "dashboard.html");
  writeFileSync(outPath, html, "utf8");
  return { outPath, model: dashboardModel };
}

function renderSummaryRows(rows) {
  return rows
    .map((r) => {
      const passText = r.passRate === null ? "N/A" : `${r.passRate}%`;
      return `<tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td>${r.total}</td>
        <td>${r.automated} <span class="muted">(${r.coverageRate}%)</span></td>
        <td class="num-pass">${r.passed}</td>
        <td class="num-fail">${r.failed}</td>
        <td>${r.skipped}</td>
        <td>${r.blocked}</td>
        <td>${r.flaky}</td>
        <td>${r.notExecuted}</td>
        <td><strong>${passText}</strong></td>
      </tr>`;
    })
    .join("\n");
}

function renderDashboardHtml(model) {
  const { meta, workbookSummary, runnerSummary, databaseTesting, breakdowns, failures, coverageGaps, releaseBlockers, reportLinks } =
    model;
  const embeddedJson = JSON.stringify(model).replaceAll("<", "\\u003c");
  const statusBadgeClass =
    meta.overallStatus === "passed" ? "badge-pass" : meta.overallStatus === "failed" ? "badge-fail" : "badge-warn";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>InstantQuote QA Execution & Traceability Dashboard</title>
  <style>
    :root {
      --bg: #f4f7f5;
      --surface: #ffffff;
      --border: #dce4df;
      --text: #16241d;
      --muted: #5a6c62;
      --brand: #1b4d38;
      --pass: #157347;
      --pass-bg: #e7f5ee;
      --fail: #b42318;
      --fail-bg: #feeceb;
      --warn: #9a5b00;
      --warn-bg: #fff5e5;
      --info: #1d4ed8;
      --info-bg: #eff4ff;
      --neutral-bg: #eef2ef;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.45; }
    .container { max-width: 1360px; margin: 0 auto; padding: 24px; }
    header.hero { background: var(--brand); color: #fff; border-radius: 12px; padding: 22px 26px; margin-bottom: 20px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; align-items: center; }
    header.hero h1 { margin: 0 0 6px; font-size: 1.45rem; }
    .meta-grid { display: flex; flex-wrap: wrap; gap: 10px 18px; font-size: 0.86rem; opacity: 0.94; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 0.78rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
    .badge-pass { background: var(--pass-bg); color: var(--pass); }
    .badge-fail { background: var(--fail-bg); color: var(--fail); }
    .badge-warn { background: var(--warn-bg); color: var(--warn); }
    .badge-info { background: var(--info-bg); color: var(--info); }
    .badge-neutral { background: var(--neutral-bg); color: var(--muted); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .kpi .label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .value { font-size: 1.65rem; font-weight: 700; margin: 4px 0 2px; }
    .kpi .sub { font-size: 0.78rem; color: var(--muted); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; margin-bottom: 20px; }
    section.card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 18px 20px; margin-bottom: 20px; overflow-x: auto; }
    section.card h2 { margin: 0 0 6px; font-size: 1.08rem; }
    section.card p.desc { margin: 0 0 14px; font-size: 0.85rem; color: var(--muted); }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: #fafcfb; }
    .num-pass { color: var(--pass); font-weight: 600; }
    .num-fail { color: var(--fail); font-weight: 600; }
    .muted { color: var(--muted); font-size: 0.8rem; }
    .links-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .report-link { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); background: #fafcfb; color: var(--brand); text-decoration: none; font-size: 0.84rem; font-weight: 500; }
    .report-link:hover { background: #eef4f0; }
    .report-link.disabled { color: var(--muted); pointer-events: none; opacity: 0.55; }
    .filters { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    .filters input, .filters select, .filters button { padding: 7px 10px; border: 1px solid var(--border); border-radius: 7px; font-size: 0.85rem; background: #fff; color: var(--text); }
    .filters input { flex: 1 1 240px; }
    .filters button { cursor: pointer; background: var(--neutral-bg); font-weight: 600; }
    pre.err { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; font-size: 0.76rem; background: #faf7f7; border: 1px solid #f0d7d5; padding: 8px; border-radius: 6px; max-height: 160px; overflow: auto; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; }
    .pill-grid { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .stat-pill { background: var(--neutral-bg); border-radius: 8px; padding: 8px 12px; font-size: 0.83rem; }
  </style>
</head>
<body>
  <div class="container">
    <header class="hero">
      <div>
        <h1>InstantQuote QA Execution & Traceability Dashboard</h1>
        <div class="meta-grid">
          <span><strong>Run ID:</strong> <code>${escapeHtml(meta.runId)}</code></span>
          <span><strong>Date:</strong> ${escapeHtml(meta.generatedAt)}</span>
          <span><strong>Branch:</strong> <code>${escapeHtml(meta.branch)}</code></span>
          <span><strong>Commit:</strong> <code>${escapeHtml(meta.commit)}</code></span>
          <span><strong>Duration:</strong> ${formatDuration(meta.durationMs)}</span>
          <span><strong>Environment:</strong> ${escapeHtml(meta.environment.runner)} · <code>${escapeHtml(meta.environment.appOrigin)}</code></span>
        </div>
      </div>
      <div>
        <span class="badge ${statusBadgeClass}">Overall: ${escapeHtml(meta.overallStatus)}</span>
      </div>
    </header>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Workbook Cases</div><div class="value">${workbookSummary.total}</div><div class="sub">Baseline requirements matrix</div></div>
      <div class="kpi"><div class="label">Execution Pass Rate</div><div class="value">${workbookSummary.executionPassRate === null ? "N/A" : `${workbookSummary.executionPassRate}%`}</div><div class="sub">${workbookSummary.passed + workbookSummary.flaky} passed of ${workbookSummary.executed} executed</div></div>
      <div class="kpi"><div class="label">Automation Coverage</div><div class="value">${workbookSummary.automationCoverageRate}%</div><div class="sub">${workbookSummary.fullyAutomated} automated · ${workbookSummary.partiallyAutomated} partial</div></div>
      <div class="kpi"><div class="label">Passed</div><div class="value num-pass">${workbookSummary.passed}</div><div class="sub">Flaky: ${workbookSummary.flaky}</div></div>
      <div class="kpi"><div class="label">Failed / Interrupted</div><div class="value num-fail">${workbookSummary.failed + workbookSummary.interrupted}</div><div class="sub">Skipped: ${workbookSummary.skipped} · Blocked: ${workbookSummary.blocked}</div></div>
      <div class="kpi"><div class="label">Not Executed</div><div class="value">${workbookSummary.notExecuted}</div><div class="sub">Unrun / Manual / Deferred</div></div>
    </div>

    <section class="card">
      <h2>Detailed Reports & Artifacts</h2>
      <p class="desc">Direct links to Playwright, runner JSON, JUnit XML, and failure CSV artifacts in <code>reports/</code>.</p>
      <div class="links-row">
        ${reportLinks
          .map((link) =>
            link.exists
              ? `<a class="report-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>`
              : `<span class="report-link disabled">${escapeHtml(link.label)} (not generated)</span>`,
          )
          .join("")}
      </div>
    </section>

    <section class="card">
      <h2>Execution Layer Results (Mutually Exclusive — No Double-Counting)</h2>
      <p class="desc">Total runner tests executed/reported: <strong>${runnerSummary.total}</strong> (${runnerSummary.passed} passed, ${runnerSummary.failed} failed). Each test is assigned to exactly one layer.</p>
      <table>
        <thead><tr><th>Layer</th><th>Suite Status</th><th>Total Tests</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Flaky</th><th>Blocked</th><th>Pass Rate</th><th>Duration</th></tr></thead>
        <tbody>
          ${runnerSummary.layers
            .map(
              (l) => `<tr>
                <td><strong>${escapeHtml(l.label)}</strong></td>
                <td><span class="badge ${l.suiteStatus === "passed" ? "badge-pass" : l.suiteStatus === "failed" ? "badge-fail" : "badge-warn"}">${escapeHtml(l.suiteStatus)}</span></td>
                <td>${l.total}</td>
                <td class="num-pass">${l.passed}</td>
                <td class="num-fail">${l.failed + l.interrupted}</td>
                <td>${l.skipped}</td>
                <td>${l.flaky}</td>
                <td>${l.blocked}</td>
                <td><strong>${l.passRate === null ? "N/A" : `${l.passRate}%`}</strong></td>
                <td>${formatDuration(l.durationMs)}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>Database Testing Category (SQL, RLS, RPC & Data Integrity)</h2>
      <p class="desc">Derived from actual SQL, RLS, RPC, persistence, and data-integrity assertions inside <code>tests/*.integration.mjs</code> test blocks. Fixture setup and <code>after()</code> cleanup hooks are explicitly excluded.</p>
      <div class="pill-grid">
        <div class="stat-pill"><strong>DB Leaf Tests Defined:</strong> ${databaseTesting.analysis.databaseTests}</div>
        <div class="stat-pill"><strong>DB Tests Executed:</strong> ${databaseTesting.layerStats?.total ?? 0}</div>
        <div class="stat-pill"><strong>SQL Assertions:</strong> ${databaseTesting.analysis.dbAssertions.sql}</div>
        <div class="stat-pill"><strong>RLS / Storage Policy Assertions:</strong> ${databaseTesting.analysis.dbAssertions.rls}</div>
        <div class="stat-pill"><strong>RPC Assertions:</strong> ${databaseTesting.analysis.dbAssertions.rpc}</div>
        <div class="stat-pill"><strong>Persistence / Integrity Assertions:</strong> ${databaseTesting.analysis.dbAssertions.persistenceIntegrity}</div>
        <div class="stat-pill"><strong>Excluded Cleanup Hooks / Setup SQL:</strong> ${databaseTesting.analysis.excludedFixtureCalls.afterHooks} hooks · ${databaseTesting.analysis.excludedFixtureCalls.fixtureAdminAndSeedSql} setup/teardown calls</div>
      </div>
      ${
        databaseTesting.tests.length
          ? `<table>
              <thead><tr><th>Database Integration Test</th><th>Status</th><th>SQL</th><th>RLS</th><th>RPC</th><th>Persistence</th><th>Duration</th></tr></thead>
              <tbody>
                ${databaseTesting.tests
                  .map(
                    (t) => `<tr>
                      <td><code>${escapeHtml(t.file)}${t.line ? `:${t.line}` : ""}</code><br/>${escapeHtml(t.name)}</td>
                      <td><span class="badge ${t.status === "passed" ? "badge-pass" : "badge-fail"}">${escapeHtml(t.status)}</span></td>
                      <td>${t.assertions?.sql ?? 0}</td>
                      <td>${t.assertions?.rls ?? 0}</td>
                      <td>${t.assertions?.rpc ?? 0}</td>
                      <td>${t.assertions?.persistenceIntegrity ?? 0}</td>
                      <td>${formatDuration(t.durationMs)}</td>
                    </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>`
          : `<p class="muted">No database integration execution results available for this run (integration suite status: ${escapeHtml(databaseTesting.layerStats?.suiteStatus ?? "not-run")}).</p>`
      }
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>Phase-wise Breakdown</h2>
        <p class="desc">Aggregated dynamically from traceability matrix phases.</p>
        <table>
          <thead><tr><th>Phase</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.phase)}</tbody>
        </table>
      </section>

      <section class="card">
        <h2>Testing Categories (Workbook Classification)</h2>
        <p class="desc">Positive, Negative, Boundary, Security, Concurrency, and Other categories.</p>
        <table>
          <thead><tr><th>Category</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.testingCategory)}</tbody>
        </table>
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Module-wise Results</h2>
        <p class="desc">Grouped by requirement module baseline.</p>
        <table>
          <thead><tr><th>Module</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.module)}</tbody>
        </table>
      </section>

      <section class="card">
        <h2>Detailed Test Types</h2>
        <p class="desc">Workbook test types without double counting.</p>
        <table>
          <thead><tr><th>Test Type</th><th>Total</th><th>Automated</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Block</th><th>Flaky</th><th>Not Run</th><th>Pass Rate</th></tr></thead>
          <tbody>${renderSummaryRows(breakdowns.testType)}</tbody>
        </table>
      </section>
    </div>

    <section class="card">
      <h2>Failures, Blocked & Interrupted Details (${failures.length})</h2>
      <p class="desc">Redacted diagnostic records from failed Playwright tests, unit/integration runners, and blocked suites.</p>
      ${
        failures.length === 0
          ? `<p class="num-pass">No failures, blocked suites, or interrupted runs in the current evidence.</p>`
          : `<table>
              <thead><tr><th>Status</th><th>Test Case / Suite</th><th>Module / Req</th><th>Failed Step</th><th>Expected vs Actual & Error</th><th>Reference</th></tr></thead>
              <tbody>
                ${failures
                  .map(
                    (f) => `<tr>
                      <td><span class="badge ${f.finalStatus === "failed" || f.finalStatus === "interrupted" ? "badge-fail" : "badge-warn"}">${escapeHtml(f.finalStatus)}</span></td>
                      <td><strong>${escapeHtml(f.testCaseId)}</strong><br/><span class="muted">${formatDuration(f.durationMs)}</span></td>
                      <td>${escapeHtml(f.module)}<br/><span class="muted">${escapeHtml(f.requirementId)} / ${escapeHtml(f.scenarioId)}</span></td>
                      <td>${escapeHtml(f.failedTestStep ?? "—")}</td>
                      <td>
                        ${f.expectedResult ? `<div><strong>Expected:</strong> ${escapeHtml(f.expectedResult)}</div>` : ""}
                        ${f.actualResult ? `<div><strong>Actual:</strong> ${escapeHtml(f.actualResult)}</div>` : ""}
                        ${f.assertionError ? `<pre class="err">${escapeHtml(f.assertionError)}</pre>` : ""}
                      </td>
                      <td><code>${escapeHtml(f.scriptReference)}</code></td>
                    </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>`
      }
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>Coverage Gaps (${coverageGaps.length})</h2>
        <p class="desc">Workbook cases classified as Not automated, Partially automated, or Blocked.</p>
        <table>
          <thead><tr><th>Test Case</th><th>Priority</th><th>Automation</th><th>Gap Notes</th></tr></thead>
          <tbody>
            ${coverageGaps
              .map(
                (g) => `<tr>
                  <td><code>${escapeHtml(g.testCaseId)}</code><br/><span class="muted">${escapeHtml(g.title)}</span></td>
                  <td>${escapeHtml(g.priority)}</td>
                  <td><span class="badge badge-warn">${escapeHtml(g.coverageStatus)}</span></td>
                  <td>${escapeHtml(g.notes || "Pending automation implementation.")}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </section>

      <section class="card">
        <h2>Release Gates & Blockers (${releaseBlockers.length})</h2>
        <p class="desc">Release-gate, manual governance, and blocked execution items tracked separately from local pass status.</p>
        <table>
          <thead><tr><th>ID</th><th>Scope / Gate</th><th>Exec Status</th><th>Details</th></tr></thead>
          <tbody>
            ${releaseBlockers
              .map(
                (b) => `<tr>
                  <td><code>${escapeHtml(b.testCaseId)}</code><br/><span class="muted">${escapeHtml(b.title)}</span></td>
                  <td>${escapeHtml(b.scopeGate)} (${escapeHtml(b.priority)})</td>
                  <td><span class="badge ${b.executionStatus === "blocked" ? "badge-fail" : "badge-neutral"}">${escapeHtml(b.executionStatus)}</span></td>
                  <td>${escapeHtml(b.notes)}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </section>
    </div>

    <section class="card">
      <h2>Traceability Matrix & Test Case Explorer</h2>
      <p class="desc">Search and filter all ${model.cases.length} requirements-mapped test cases.</p>
      <div class="filters">
        <input id="searchInput" type="search" placeholder="Search by TC ID, Requirement, Scenario, Title, or Script…" aria-label="Search test cases" />
        <select id="phaseFilter" aria-label="Filter by phase"><option value="">All phases</option></select>
        <select id="categoryFilter" aria-label="Filter by category"><option value="">All categories</option></select>
        <select id="coverageFilter" aria-label="Filter by automation status"><option value="">All automation statuses</option></select>
        <select id="statusFilter" aria-label="Filter by execution status"><option value="">All execution statuses</option></select>
        <button id="resetFilters" type="button">Reset</button>
      </div>
      <p class="muted" id="matchCount"></p>
      <table>
        <thead>
          <tr><th>Phase</th><th>Req / Scenario</th><th>Test Case ID</th><th>Title</th><th>Category</th><th>Automation</th><th>Layer</th><th>Execution</th><th>Script References</th></tr>
        </thead>
        <tbody id="casesBody"></tbody>
      </table>
    </section>
  </div>

  <script id="qa-dashboard-data" type="application/json">${embeddedJson}</script>
  <script>
    (function () {
      const model = JSON.parse(document.getElementById("qa-dashboard-data").textContent);
      const cases = model.cases || [];
      const searchEl = document.getElementById("searchInput");
      const phaseEl = document.getElementById("phaseFilter");
      const catEl = document.getElementById("categoryFilter");
      const covEl = document.getElementById("coverageFilter");
      const statusEl = document.getElementById("statusFilter");
      const resetEl = document.getElementById("resetFilters");
      const bodyEl = document.getElementById("casesBody");
      const countEl = document.getElementById("matchCount");

      function populate(select, values) {
        for (const value of [...new Set(values)].sort()) {
          const opt = document.createElement("option");
          opt.value = value;
          opt.textContent = value;
          select.appendChild(opt);
        }
      }

      populate(phaseEl, cases.map((c) => c.phase));
      populate(catEl, cases.map((c) => c.testingCategory));
      populate(covEl, cases.map((c) => c.coverageStatus));
      populate(statusEl, cases.map((c) => c.executionStatus));

      function esc(value) {
        return String(value || "")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;");
      }

      function badgeClass(status) {
        if (status === "passed" || status === "Automated") return "badge-pass";
        if (status === "failed" || status === "blocked" || status === "interrupted") return "badge-fail";
        if (status === "flaky" || status === "Partially automated") return "badge-warn";
        if (status === "Deferred") return "badge-info";
        return "badge-neutral";
      }

      function render() {
        const q = searchEl.value.trim().toLowerCase();
        const phase = phaseEl.value;
        const cat = catEl.value;
        const cov = covEl.value;
        const status = statusEl.value;

        const filtered = cases.filter((c) => {
          if (phase && c.phase !== phase) return false;
          if (cat && c.testingCategory !== cat) return false;
          if (cov && c.coverageStatus !== cov) return false;
          if (status && c.executionStatus !== status) return false;
          if (!q) return true;
          const haystack = [c.testCaseId, c.requirementId, c.scenarioId, c.title, c.moduleName, ...(c.automationReferences || [])]
            .join(" ")
            .toLowerCase();
          return haystack.includes(q);
        });

        countEl.textContent = "Showing " + filtered.length + " of " + cases.length + " test cases";
        bodyEl.innerHTML = filtered
          .map((c) => {
            const refs = (c.automationReferences || []).map((r) => "<code>" + esc(r) + "</code>").join("<br/>") || '<span class="muted">—</span>';
            return "<tr>" +
              "<td>" + esc(c.phase) + "</td>" +
              "<td><code>" + esc(c.requirementId) + "</code><br/><span class='muted'>" + esc(c.scenarioId) + "</span></td>" +
              "<td><code>" + esc(c.testCaseId) + "</code></td>" +
              "<td>" + esc(c.title) + "</td>" +
              "<td>" + esc(c.testingCategory) + " <span class='muted'>(" + esc(c.testType) + ")</span></td>" +
              "<td><span class='badge " + badgeClass(c.coverageStatus) + "'>" + esc(c.coverageStatus) + "</span></td>" +
              "<td>" + esc(c.executionLayer) + "</td>" +
              "<td><span class='badge " + badgeClass(c.executionStatus) + "'>" + esc(c.executionStatus) + "</span></td>" +
              "<td>" + refs + "</td>" +
            "</tr>";
          })
          .join("");
      }

      for (const el of [searchEl, phaseEl, catEl, covEl, statusEl]) {
        el.addEventListener("input", render);
        el.addEventListener("change", render);
      }
      resetEl.addEventListener("click", () => {
        searchEl.value = "";
        phaseEl.value = "";
        catEl.value = "";
        covEl.value = "";
        statusEl.value = "";
        render();
      });
      render();
    })();
  </script>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { outPath, model } = generateDashboard();
  console.log(
    `Dashboard generated at ${outPath} (cases: ${model.workbookSummary.total}, executed tests: ${model.runnerSummary.total}, status: ${model.meta.overallStatus}).`,
  );
}
