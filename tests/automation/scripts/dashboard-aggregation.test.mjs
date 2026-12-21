import assert from "node:assert/strict";
import { existsSync, cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { generateDashboard } from "./generate-dashboard.mjs";

const realRepoRoot = resolve(import.meta.dirname, "../../..");

function createTempDashboardWorkspace({ copyBatchResults = false, copyPhase4 = false } = {}) {
  const dir = mkdtempSync(resolve(tmpdir(), "iq-dash-test-"));
  mkdirSync(resolve(dir, "tests/automation/traceability"), { recursive: true });
  mkdirSync(resolve(dir, "tests/automation/reporters"), { recursive: true });
  mkdirSync(resolve(dir, "reports/phase3"), { recursive: true });

  cpSync(
    resolve(realRepoRoot, "tests/automation/traceability/coverage-matrix.json"),
    resolve(dir, "tests/automation/traceability/coverage-matrix.json"),
  );
  cpSync(
    resolve(realRepoRoot, "tests/automation/traceability/phase3-requirement-evidence-map.json"),
    resolve(dir, "tests/automation/traceability/phase3-requirement-evidence-map.json"),
  );
  cpSync(
    resolve(realRepoRoot, "reports/phase3/manifest.json"),
    resolve(dir, "reports/phase3/manifest.json"),
  );
  if (copyPhase4) {
    cpSync(
      resolve(realRepoRoot, "tests/automation/traceability/phase4-traceability.json"),
      resolve(dir, "tests/automation/traceability/phase4-traceability.json"),
    );
  }

  if (copyBatchResults) {
    for (const fn of [
      "batch2-pricing-results.json",
      "batch3-fields-results.json",
      "batch4-templates-results.json",
      "batch5-regional-results.json",
      "batch6-entitlements-results.json",
      "batch7-security-results.json",
      "batch8-10-e2e-results.json",
      "batch11-release-results.json",
    ]) {
      cpSync(resolve(realRepoRoot, "reports/phase3", fn), resolve(dir, "reports/phase3", fn));
    }
  }
  return dir;
}

function assertCleanHtml(htmlPath) {
  const html = readFileSync(htmlPath, "utf8");
  const visible = html.split('<script id="qa-dashboard-data"')[0];
  assert.equal(visible.includes("NaN"), false, "HTML must not contain NaN");
  assert.equal(visible.includes("undefined%"), false, "HTML must not contain undefined%");
  assert.equal(visible.includes(">undefined<"), false, "HTML must not contain >undefined<");
  return visible;
}

test("empty execution produces zero NaN/undefined and marks suites not-run", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: false });
  try {
    const { outPath, model } = generateDashboard({ repoRoot: dir });
    assertCleanHtml(outPath);
    assert.equal(model.meta.isCompleteRegression, false);
    assert.equal(model.workbookSummary.total, 1224);
    assert.equal(model.workbookSummary.phase3Supplemental, 0);
    assert.equal(model.workbookSummary.phase3Requirements, 654);
    assert.equal(model.workbookSummary.executed, 0);
    assert.equal(model.workbookSummary.executionPassRate, null);
    assert.equal(model.phase3Summary.stageBreakdown.length, 17);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("complete Phase 1-3 execution reconciles 1,233 granular + 654 reqs + 17 stages without double counting", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: true });
  try {
    writeFileSync(
      resolve(dir, "reports/pipeline-summary.json"),
      JSON.stringify({
        runId: "test-complete",
        scope: "all",
        pwGrep: "@all",
        phase3Batch: "all",
        startedAt: "2026-12-09T17:00:00Z",
        finishedAt: "2026-12-09T17:05:00Z",
        durationMs: 300000,
        branch: "HEAD",
        workflowBranch: "qa-automation",
        commit: "5581847",
        qaCommit: "3da6363",
        overallStatus: "passed",
        suites: {
          unit: { status: "passed", durationMs: 4000 },
          integration: { status: "passed", durationMs: 60000 },
          playwright: { status: "passed", durationMs: 100000 },
          phase3: { status: "passed", durationMs: 110000 },
        },
      }),
    );
    writeFileSync(
      resolve(dir, "reports/phase3-results.json"),
      JSON.stringify({
        runId: "test-complete",
        appCommit: "5581847",
        generatedAt: "2026-12-09T17:05:00Z",
        selectedBatches: ["pricing", "fields", "templates", "regional", "entitlements", "security", "e2e", "release"],
        totals: { total: 1101, pass: 1088, fail: 0, blocked: 12, deferred: 1 },
        defects: [],
        batches: [],
      }),
    );
    writeFileSync(resolve(dir, "reports/results.json"), JSON.stringify({
      config: { metadata: { qaRunId: "test-complete", qaAppCommit: "5581847", qaCommit: "3da6363" } },
      suites: [],
    }));
    const { outPath, model } = generateDashboard({ repoRoot: dir });
    const visible = assertCleanHtml(outPath);
    assert.equal(model.meta.isCompleteRegression, true);
    assert.equal(model.workbookSummary.phase2Total, 132);
    assert.equal(model.workbookSummary.phase3GranularOriginal, 1092);
    assert.equal(model.workbookSummary.phase3Supplemental, 16);
    assert.equal(model.workbookSummary.phase3Requirements, 654);
    assert.equal(model.workbookSummary.parameterizedVariations, 1108);
    assert.equal(model.phase3Summary.stageBreakdown.length, 17);
    assert.ok(model.phase3Summary.stageBreakdown.some((s) => s.stage === "3.8.1"));
    // Without unit-results.json / integration-results.json, stage-mapped requirements stay UNVERIFIED (zero stage auto-pass!)
    assert.ok(model.phase3Summary.reqVerdictCounts.UNVERIFIED > 0, "Stage auto-pass must be disabled when unit/integration evidence is absent");
    assert.equal(model.phase3Summary.reqVerdictCounts.BLOCKED, 5);
    assert.equal(model.phase3Summary.reqVerdictCounts.PARTIAL, 7);
    assert.ok(visible.includes("Complete Phase 1–3 Regression"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("partial batch execution ignores stale unselected batch JSON files", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: true });
  try {
    writeFileSync(
      resolve(dir, "reports/pipeline-summary.json"),
      JSON.stringify({
        runId: "test-partial",
        scope: "phase3",
        pwGrep: "@phase3",
        phase3Batch: "pricing",
        overallStatus: "passed",
        suites: {
          unit: { status: "passed", durationMs: 4000 },
          integration: { status: "passed", durationMs: 60000 },
          playwright: { status: "passed", durationMs: 50000 },
          phase3: { status: "passed", durationMs: 10000 },
        },
      }),
    );
    writeFileSync(
      resolve(dir, "reports/phase3-results.json"),
      JSON.stringify({
        generatedAt: "2026-12-09T17:05:00Z",
        selectedBatches: ["pricing"],
        totals: { total: 140, pass: 140, fail: 0, blocked: 0, deferred: 0 },
        defects: [],
        batches: [{ batch: "pricing", status: "passed", total: 140, pass: 140, fail: 0 }],
      }),
    );
    const { outPath, model } = generateDashboard({ repoRoot: dir });
    const visible = assertCleanHtml(outPath);
    assert.equal(model.meta.isCompleteRegression, false);
    const p3Layer = model.runnerSummary.layers.find((l) => l.key === "phase3");
    assert.equal(p3Layer.total, 140);
    assert.equal(p3Layer.passed, 140);
    const fieldsBatch = model.phase3Summary.batches.find((b) => b.key === "fields");
    assert.equal(fieldsBatch.status, "not-run");
    assert.equal(fieldsBatch.total, 0);
    assert.ok(visible.includes("Partial / Targeted Execution"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("failed, blocked, and deferred statuses are tracked separately and never counted as passed", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: false });
  try {
    writeFileSync(
      resolve(dir, "reports/pipeline-summary.json"),
      JSON.stringify({
        runId: "test-mixed",
        scope: "all",
        pwGrep: "@all",
        phase3Batch: "entitlements",
        overallStatus: "failed",
        suites: {
          unit: { status: "failed", durationMs: 1000 },
          integration: { status: "blocked", reason: "Missing .env.local", durationMs: 0 },
          playwright: { status: "passed", durationMs: 1000 },
          phase3: { status: "failed", durationMs: 1000 },
        },
      }),
    );
    writeFileSync(
      resolve(dir, "reports/unit-results.json"),
      JSON.stringify({
        summary: { total: 1, passed: 0, failed: 1, skipped: 0, durationMs: 1000 },
        tests: [{ name: "broken unit test", file: "tests/environment.test.ts", status: "failed", durationMs: 50, error: "boom" }],
      }),
    );
    writeFileSync(
      resolve(dir, "reports/phase3/batch6-entitlements-results.json"),
      JSON.stringify({
        batch: "entitlements",
        cases: [
          { caseId: "IQ-ENT-0001", status: "Pass", actualResult: "ok" },
          { caseId: "IQ-ENT-0002", status: "Fail", actualResult: "limit bypass", defectId: "DEF-X" },
          { caseId: "IQ-ENT-0118", status: "Deferred", actualResult: "Deferred billing" },
        ],
        defects: [{ defectId: "DEF-X", caseIds: "IQ-ENT-0002", title: "Limit bypass", expected: "403", actual: "200" }],
      }),
    );
    writeFileSync(
      resolve(dir, "reports/phase3-results.json"),
      JSON.stringify({
        selectedBatches: ["entitlements"],
        totals: { total: 3, pass: 1, fail: 1, blocked: 0, deferred: 1 },
        defects: [{ defectId: "DEF-X", caseIds: "IQ-ENT-0002", title: "Limit bypass", expected: "403", actual: "200" }],
      }),
    );
    const { outPath, model } = generateDashboard({ repoRoot: dir });
    assertCleanHtml(outPath);
    assert.equal(model.meta.overallStatus, "failed");
    const p3Layer = model.runnerSummary.layers.find((l) => l.key === "phase3");
    assert.equal(p3Layer.passed, 1);
    assert.equal(p3Layer.failed, 1);
    assert.equal(p3Layer.deferred, 1);
    assert.equal(p3Layer.passRate, 50.0);
    assert.ok(model.failures.length >= 3);
    assert.ok(model.nonPassedEntries.some((e) => e.testCaseId === "IQ-ENT-0118" && e.status === "deferred"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 4 manifest keeps all 122 cases Not Run, 381 reqs UNVERIFIED, and preserves DEF-01..DEF-10", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: false, copyPhase4: true });
  try {
    const { outPath, model } = generateDashboard({ repoRoot: dir });
    const visible = assertCleanHtml(outPath);
    assert.ok(model.phase4Summary);
    assert.equal(model.phase4Summary.totalRequirements, 381);
    assert.equal(model.phase4Summary.totalManualCases, 122);
    assert.equal(model.phase4Summary.qaExecutionCounts.notRun, 122);
    assert.equal(model.phase4Summary.qaExecutionCounts.pass, 0);
    assert.equal(model.phase4Summary.reqVerdictCounts.UNVERIFIED, 381);
    assert.equal(model.phase4Summary.codexDispositionCounts.PriorityTotal, 61);
    assert.equal(model.phase4Summary.releaseGates.length, 10);
    assert.ok(visible.includes("DEF-01"));
    assert.ok(visible.includes("DEF-10"));
    assert.ok(visible.includes("Phase 4 QA Traceability"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stale Phase 4 results for mismatched commit SHA are rejected and forced back to Not Run", () => {
  const dir = createTempDashboardWorkspace({ copyBatchResults: false, copyPhase4: true });
  try {
    writeFileSync(
      resolve(dir, "reports/pipeline-summary.json"),
      JSON.stringify({
        runId: "test-stale-p4",
        scope: "phase4",
        pwGrep: "@phase4",
        phase4Batch: "A",
        commit: "d53fc4d",
        overallStatus: "not-run",
        suites: {
          unit: { status: "not-run", durationMs: 0 },
          integration: { status: "not-run", durationMs: 0 },
          playwright: { status: "not-run", durationMs: 0 },
          phase3: { status: "not-run", durationMs: 0 },
          phase4: { status: "not-run", durationMs: 0 },
        },
      }),
    );
    writeFileSync(
      resolve(dir, "reports/phase4-results.json"),
      JSON.stringify({
        appCommit: "old0000",
        cases: [{ testCaseId: "IQ-P4-01-TC001", status: "Pass", actualResult: "stale pass" }],
      }),
    );
    const { model } = generateDashboard({ repoRoot: dir });
    assert.ok(model.phase4Summary.staleMismatchWarning);
    assert.equal(model.phase4Summary.qaExecutionCounts.pass, 0);
    assert.equal(model.phase4Summary.qaExecutionCounts.notRun, 122);
    assert.equal(model.phase4Summary.layerSummary.suiteStatus, "stale");
    assert.equal(model.runnerSummary.layers.find((l) => l.key === "phase4").suiteStatus, "stale");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 4 linked runner results are counted once and cannot pass an entire workbook case", () => {
  const dir = createTempDashboardWorkspace({ copyPhase4: true });
  try {
    writeFileSync(resolve(dir, "reports/pipeline-summary.json"), JSON.stringify({
      runId: "current", commit: "application", qaCommit: "framework", scope: "phase4",
      suites: { phase4: { status: "passed" }, playwright: { status: "passed" } },
    }));
    const browserReport = {
      config: { metadata: { qaRunId: "current", qaAppCommit: "application", qaCommit: "framework" } },
      suites: [{ specs: [{
        file: "phase4/batch-b-hosted-pages.spec.ts",
        title: "Synthetic linked check",
        tests: [{ results: [{ status: "passed" }],
          annotations: [{ type: "testCaseId", description: "IQ-P4-01-TC001" }] }],
      }] }],
    };
    const result = resolve(dir, "reports/results.json");
    writeFileSync(result, JSON.stringify(browserReport));
    const current = generateDashboard({ repoRoot: dir }).model;
    assert.equal(current.runnerSummary.layers.find((layer) => layer.key === "ui").passed, 1);
    assert.equal(current.phase4Summary.qaExecutionCounts.pass, 0);
    assert.equal(current.phase4Summary.qaExecutionCounts.notRun, 122);
    assert.equal(current.phase4Summary.reqVerdictCounts.UNVERIFIED, 381);

    browserReport.config.metadata.qaRunId = "older";
    writeFileSync(result, JSON.stringify(browserReport));
    const stale = generateDashboard({ repoRoot: dir }).model;
    assert.equal(stale.runnerSummary.layers.find((layer) => layer.key === "ui").passed, 0);
    assert.equal(stale.phase4Summary.qaExecutionCounts.notRun, 122);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dashboard refuses a matching-run passing subset as complete release evidence", () => {
  const dir = createTempDashboardWorkspace({ copyPhase4: true });
  try {
    const runId = "current";
    const commit = "application";
    const qaCommit = "framework";
    const selected = { id: "selection", file: "phase4/batch-b-hosted-pages.spec.ts", title: "Selected", projectId: "chromium", projectName: "chromium" };
    const missing = { ...selected, id: "absent", projectId: "webkit", projectName: "webkit" };
    writeFileSync(resolve(dir, "reports/pipeline-summary.json"), JSON.stringify({
      runId, commit, qaCommit, scope: "all", phase4Batch: "all", overallStatus: "passed",
      playwrightSelection: [selected, missing],
      suites: { phase4: { status: "passed" }, playwright: { status: "passed" } },
    }));
    const { id, file, title, projectId, projectName } = selected;
    writeFileSync(resolve(dir, "reports/results.json"), JSON.stringify({
      config: { metadata: { qaRunId: runId, qaAppCommit: commit, qaCommit } },
      suites: [{ specs: [{ id, file, title, tests: [{
        projectId, projectName, status: "expected", expectedStatus: "passed", results: [{ status: "passed" }],
      }] }] }],
    }));
    const { model } = generateDashboard({ repoRoot: dir, writePhase4Evidence: true });
    assert.equal(model.meta.overallStatus, "blocked");
    assert.equal(model.meta.isCompleteRegression, false);
    assert.equal(model.runnerSummary.layers.find(({ key }) => key === "ui").passed, 0);
    assert.ok(model.meta.completenessReasons.includes("browser execution evidence does not establish a complete pass"));
    assert.equal(existsSync(resolve(dir, "reports/phase4-results.json")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
