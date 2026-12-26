import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { approvedBrowserExclusion, assessDevelopmentValidation, assertCiBrowserSelection, developmentEvidenceFiles, isPublicProgress, phase3Disposition, publicSelectionFailure } from "./ci-policy.mjs";
import { validateSecurityArtifact } from "./security-ci-policy.mjs";
import { isSecurityTaggedVariation, playwrightVariations, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";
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

import { buildPlaywrightSelection } from "./run-qa-pipeline.mjs";

const identity = { runId: "run", appCommit: "candidate", qaCommit: "candidate" };
const metadata = { qaRunId: "run", qaAppCommit: "candidate", qaCommit: "candidate" };
const selection = {
  id: "gate", projectId: "chromium", projectName: "chromium",
  file: "phase4/batch-c-sharing-qr-health.spec.ts", title: "IQ-P4-05-MANUAL-GATES: physical handoff",
};
const staticGate = {
  projectId: "chromium", projectName: "chromium", expectedStatus: "skipped", status: "skipped",
  results: [], annotations: [{ type: "blocked", description: "Physical handoff (DEF-06 / SQ24)." }],
};
function report(testCase, spec = selection) {
  return { config: { metadata }, errors: [], suites: [{ specs: [{ ...spec, tests: [testCase] }] }] };
}

test("CI permits only the approved static external gate and still requires exact execution identity", () => {
  const reconcile = (result) => reconcilePlaywrightEvidence(result, [selection], identity, approvedBrowserExclusion);
  const accepted = reconcile(report(staticGate));
  assert.ok(accepted.completePass);
  assert.deepEqual(accepted.approvedExternal.map(({obligation}) => obligation), ["DEF-06 / SQ24"]);
  assert.equal(reconcile(report({...staticGate, annotations: []})).completePass, false);
  assert.equal(reconcile(report({...staticGate, results: [{status: "failed"}]})).completePass, false);
  const wrongRun = report(staticGate);
  wrongRun.config = { metadata: {...metadata, qaRunId: "stale"} };
  assert.equal(reconcile(wrongRun).completePass, false);
  assert.equal(reconcile({...report(staticGate), suites: []}).completePass, false);
});

test("CI approved external assertions must actually pass once and do not accept substituted skips or retries", () => {
  const checks = {
    ...selection, file: "phase4/batch-g-email-notifications.spec.ts", title: "IQ-P4-13-TC007 & TC008: mail settings",
  };
  const outcome = {
    ...staticGate, expectedStatus: "passed", status: "expected", results: [{status: "passed"}],
    annotations: [{type: "blocked", description: "EN16 (DEF-03): Production provider."}],
  };
  const reconcile = (testCase) => reconcilePlaywrightEvidence(report(testCase, checks), [checks], identity, approvedBrowserExclusion);
  assert.ok(reconcile(outcome).completePass);
  assert.equal(reconcile({...outcome, results: [{status:"failed"},{status:"passed"}]}).completePass, false);
  assert.equal(reconcile({...outcome, status:"skipped", results:[{status:"skipped"}]}).completePass, false);
  assert.equal(reconcile({...outcome, status:"unexpected", results:[{status:"failed"}]}).completePass, false);
});

test("CI rejects missing browsers or suites and unknown Phase 3 blocks", () => {
  assert.throws(() => assertCiBrowserSelection("full", report(staticGate)), /browser project inventory/u);
  assert.throws(() => assertCiBrowserSelection("quick", report(staticGate)), /Phase 2 UI/u);
  assert.deepEqual(phase3Disposition({caseId:"IQ-REL-0004", status:"Blocked"}),
    { outcome:"blocked", obligation:"Native host, accessibility or participant verification" });
  assert.deepEqual(phase3Disposition({caseId:"IQ-REL-0019", status:"Blocked"}), { outcome:"blocked", unexpected: true });
  assert.deepEqual(phase3Disposition({caseId:"IQ-REL-0004", status:"Fail"}), { outcome:"failed" });
});

test("Full discovery requires ordinary specs and keeps diagnostic-only checks out of regression", () => {
  const args = buildPlaywrightSelection("all", { ciLevel: "full", rawGrep: "" }, ["all"]);
  const report = JSON.parse(execFileSync(process.execPath, [
    "node_modules/.bin/playwright", ...args, "--list", "--reporter=json",
  ], {
    cwd: resolve(import.meta.dirname, "../../.."), encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, CI: "1", QA_CI_LEVEL: "full", QA_DISCOVERY_ONLY: "1", PLAYWRIGHT_JSON_OUTPUT_FILE: "" },
  }));
  assert.doesNotThrow(() => assertCiBrowserSelection("full", report));
  const fullInventory = playwrightVariations(report);
  assert.equal(fullInventory.length, 643);
  assert.equal(fullInventory.filter(({test}) => test.expectedStatus === "passed").length, 637);
  assert.equal(fullInventory.filter(({test}) => test.expectedStatus === "skipped").length, 6);

  report.suites.push({ specs: [{
    file: "diagnostics/firefox-lifecycle.spec.ts", title: "Unexpected diagnostic", tests: [{projectName: "chromium"}],
  }] });
  assert.throws(() => assertCiBrowserSelection("full", report), /diagnostic-only/u);
  report.suites.pop();

  function removeRequiredSpec(suite) {
    suite.specs = (suite.specs ?? []).filter(({file}) => file !== "api/auth-and-roles.spec.ts");
    for (const child of suite.suites ?? []) removeRequiredSpec(child);
  }
  for (const suite of report.suites) removeRequiredSpec(suite);
  assert.throws(() => assertCiBrowserSelection("full", report), /Chromium spec api\/auth-and-roles\.spec\.ts/u);
});

test("Targeted regression discovers exactly the existing evidence-integrity test in three browsers", () => {
  const discovery = JSON.parse(execFileSync(process.execPath, [
    "node_modules/.bin/playwright", ...targetedRegressionPlaywrightArgs(), "--list", "--reporter=json",
  ], {
    cwd: resolve(import.meta.dirname, "../../.."), encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env, CI: "1", QA_CI_LEVEL: "targeted-regression", QA_DISCOVERY_ONLY: "1",
      PLAYWRIGHT_JSON_OUTPUT_FILE: "",
    },
  }));
  const selected = validateTargetedRegressionSelection(discovery);
  assert.equal(selected.valid, true, selected.error);
  assert.deepEqual(selected.playwrightSelection.map(({projectName}) => projectName), TARGETED_REGRESSION_BROWSERS);
  assert.ok(selected.playwrightSelection.every(({file, title}) =>
    file === TARGETED_REGRESSION_FILE && title === TARGETED_REGRESSION_TITLE));

  const missingBrowser = structuredClone(discovery);
  const firstSpec = playwrightVariations(missingBrowser)[0].selection;
  assert.ok(firstSpec);
  let browserTest;
  function findSpec(suites) {
    for (const suite of suites ?? []) {
      browserTest ??= (suite.specs ?? []).find((spec) => spec.id === firstSpec.id);
      if (!browserTest) findSpec(suite.suites);
    }
  }
  findSpec(missingBrowser.suites);
  assert.ok(browserTest);
  browserTest.tests = browserTest.tests.filter(({projectName}) => projectName !== firstSpec.projectName);
  assert.equal(validateTargetedRegressionSelection(missingBrowser).valid, false);

  const extraCase = structuredClone(discovery);
  extraCase.suites[0].specs ??= [];
  extraCase.suites[0].specs.push({
    id: "injected-extra-target", file: TARGETED_REGRESSION_FILE, title: TARGETED_REGRESSION_TITLE,
    tests: [{
      id: "injected-extra-target", projectId: "chromium", projectName: "chromium",
      expectedStatus: "passed", annotations: [{type: "tag", description: "@security"}],
    }],
  });
  assert.equal(validateTargetedRegressionSelection(extraCase).valid, false);
});

test("Targeted evidence requires three reconciled passes and never evaluates release approval", () => {
  const projects = Object.fromEntries(TARGETED_REGRESSION_BROWSERS.map((projectName) => [projectName, {
    rows: [{
      file: TARGETED_REGRESSION_FILE, title: TARGETED_REGRESSION_TITLE, outcome: "passed",
      durationMs: 125, trace: [],
    }],
  }]));
  const browser = {
    evidenceStatus: "reconciled", gate: true, missing: 0, unexpected: 0,
    identityMismatches: [], runnerErrors: 0, projects,
  };
  assert.equal(targetedRegressionEvidencePasses(browser), true);
  assert.equal(targetedRegressionEvidencePasses({...browser, missing: 1}), false);
  assert.deepEqual(targetedRegressionRows({...projects, webkit: {rows: []}})
    .find(({projectName}) => projectName === "webkit").status, "Not Run");

  const runId = "gha-123-1-targeted-regression";
  const commit = "a".repeat(40);
  const summaryLine = `Candidate \`${commit}\` · ${runId} · targeted-regression · **passed**`;
  const report = {
    runId, commit, mode: "targeted-regression", result: "passed",
    expected: {
      caseIds: TARGETED_REGRESSION_CASE_IDS, browsers: TARGETED_REGRESSION_BROWSERS,
      file: TARGETED_REGRESSION_FILE, title: TARGETED_REGRESSION_TITLE,
    },
    tests: targetedRegressionRows(projects),
    selection: {status: "Passed"},
    releaseGateDependencies: {
      "IQ-REL-0019": {status: "Not Run"},
      "IQ-REL-0021": {status: "Not Run"},
    },
    specialistSecurity: {caseId: "IQ-P4-15-TC003", status: "Unverified"},
    securityBaseline: {selectedChecks: 127, unverifiedInstances: 91},
    fullRegression: {status: "Not Run", releaseApproval: "Unverified"},
    stages: {select: "passed", framework: "passed", build: "passed", types: "passed", application: "passed", pipeline: "passed"},
    setup: {tools: "Passed", backend: "Passed"},
    browserEvidence: {completePass: true},
  };
  const selected = {
    runId, commit,
    playwrightSelection: TARGETED_REGRESSION_BROWSERS.map((projectName) => ({
      id: projectName, projectId: projectName, projectName,
      file: TARGETED_REGRESSION_FILE, title: TARGETED_REGRESSION_TITLE,
    })),
  };
  assert.doesNotThrow(() => validateTargetedRegressionArtifact(report, summaryLine, selected, {runId, commit}));
  assert.throws(() => validateTargetedRegressionArtifact({
    ...report, fullRegression: {status: "Not Run", releaseApproval: "Passed"},
  }, summaryLine, undefined, {runId, commit}), /release gates Not Run/u);

  const failed = {
    ...report, result: "failed",
    tests: report.tests.map((row, index) => index === 0 ? {
      ...row, status: "Failed", failureLocation: {file: TARGETED_REGRESSION_FILE, line: 1041},
      diagnostics: [{message: "Sanitized assertion mismatch"}],
    } : row),
    browserEvidence: {completePass: false},
  };
  assert.doesNotThrow(() => validateTargetedRegressionArtifact(
    failed, summaryLine.replace("**passed**", "**failed**"), selected, {runId, commit},
  ));
});

test("Selection evidence reports safe inventory errors without raw discovery text", () => {
  const error = "Missing required Playwright selection: Chromium spec diagnostics/firefox-lifecycle.spec.ts.";
  assert.equal(publicSelectionFailure(`Error: ${error}\n    at /private/runner/path`), error);
  assert.equal(publicSelectionFailure("Error: Playwright discovery failed: synthetic-private-data"),
    "Playwright discovery failed before producing a usable inventory.");
  assert.equal(publicSelectionFailure("Error: synthetic-private-data"),
    "Selection validation failed. Raw discovery output is private.");
});

test("Development verdict keeps the exact Firefox timeout failed and accepts only its evidenced release cascade", () => {
  const timeoutSelection = {
    id: "fb20866be1074032c9d3-021ed0c87674917c0b65", projectId: "firefox", projectName: "firefox",
    file: "phase4/batch-i-security-authz.spec.ts", title: "IQ-P4-15-TC003 P4-AUTO-SEC-01: Synthetic timeout evidence",
  };
  const other = { ...selection, file: "ui/dashboard-onboarding.spec.ts", title: "Existing validation" };
  const timeout = {
    projectId: "firefox", projectName: "firefox", expectedStatus: "passed", status: "unexpected",
    results: [{
      status: "timedOut", error: {message: "Test timeout of 300000ms exceeded."},
      steps: [{title: "security fixture provisioning", duration: 931}, {title: "security owner navigation", duration: 158}],
    }],
  };
  const otherTest = { projectId: "chromium", projectName: "chromium", expectedStatus: "passed", status: "expected", results: [{status: "passed"}] };
  const input = {
    releasePassed: false, prerequisitesPassed: true, identity, selected: [timeoutSelection, other],
    report: {
      ...report(timeout, timeoutSelection), stats: {expected: 1, unexpected: 1},
      suites: [{specs: [{...timeoutSelection, tests: [timeout]}, {...other, tests: [otherTest]}]}],
    },
    phase3: Object.fromEntries(["pricing", "fields", "templates", "regional", "entitlements", "security", "e2e", "release"].map((batch) =>
      [batch, {status: batch === "release" ? "failed" : "passed"}])),
    releaseEvidence: {
      inventoryMatches: true, batchStatus: "failed",
      defects: [{caseIds: "IQ-REL-0019", defectId: "DEF-IQ-REL-0019"}, {caseIds: "IQ-REL-0021", defectId: "DEF-IQ-REL-0021"}],
    },
    nodeCounts: {unit: 248, integration: 153},
  };
  input.phase3.release.rows = [
    {caseId: "IQ-REL-0019", outcome: "failed",
      details: "pre-verified; unit=248 failed=0; integration=153 failed=0; playwright=1 unexpected=1; complete current regression=false"},
    {caseId: "IQ-REL-0021", outcome: "failed",
      details: "Release gate FAILED: openFailures=1 (batchFails=0, selfFails=1); open defect records=0."},
  ];
  const snapshot = structuredClone(input);
  const verdict = assessDevelopmentValidation(input);
  assert.equal(verdict.status, "completed-with-known-failure");
  assert.match(verdict.warning, /remains Failed.*SP06–SP09/u);
  assert.deepEqual(input, snapshot);
  assert.equal(reconcilePlaywrightEvidence(input.report, input.selected, identity).completePass, false);
  const cases = {
    "ordinary assertion in the same scenario": (fixture, attempt) => { attempt.error.message = "Assertion failed"; },
    "different timeout": (fixture, attempt) => { attempt.error.message = "Test timeout of 290000ms exceeded."; },
    "different stall signature": (fixture, attempt) => { attempt.steps.pop(); },
    "additional error within the attempt": (fixture, attempt) => { attempt.errors = [{message: "Browser crashed"}]; },
    "second attempt": (fixture, attempt, test) => { test.results.push({status: "passed"}); },
    "Chromium or WebKit": (fixture, attempt, test) => {
      Object.assign(test, {projectId: "webkit", projectName: "webkit"});
      Object.assign(fixture.selected[0], {projectId: "webkit", projectName: "webkit"});
    },
    "second browser failure": (fixture) => {
      fixture.report.suites[0].specs[1].tests[0].results[0].status = "failed";
    },
    "missing browser result": (fixture) => { fixture.report.suites[0].specs.pop(); },
    "duplicate result": (fixture) => { fixture.report.suites[0].specs.push(fixture.report.suites[0].specs[1]); },
    "wrong run": (fixture) => { fixture.report.config.metadata.qaRunId = "stale"; },
    "wrong candidate": (fixture) => { fixture.report.config.metadata.qaAppCommit = "stale"; },
    "runner error": (fixture) => { fixture.report.errors = [{message: "Runner failure"}]; },
    "missing Phase 3 batch": (fixture) => { delete fixture.phase3.security; },
    "new Phase 3 security failure": (fixture) => { fixture.phase3.security.status = "failed"; },
    "unrelated release failure": (fixture) => { fixture.phase3.release.rows.push({caseId: "IQ-REL-0020", outcome: "failed"}); },
    "unrelated release defect": (fixture) => { fixture.releaseEvidence.defects.push({caseIds: "IQ-REL-0020"}); },
    "missing release evidence": (fixture) => { fixture.releaseEvidence.inventoryMatches = false; },
    "different dependent failure": (fixture) => { fixture.phase3.release.rows[1].details = "Different cause"; },
    "build or unit suite did not pass": (fixture) => { fixture.prerequisitesPassed = false; },
  };
  for (const [name, change] of Object.entries(cases)) {
    const fixture = structuredClone(input);
    const [test] = fixture.report.suites[0].specs[0].tests;
    change(fixture, test.results[0], test);
    assert.equal(assessDevelopmentValidation(fixture).status, "blocked", name);
  }
});

test("Development evidence command succeeds only for a complete, matching and accepted Full artifact", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "instantquote-development-evidence-"));
  const runId = "gha-123-1-full";
  const sha = "a".repeat(40);
  const contents = JSON.stringify({ fixture: "sanitized suite evidence" });
  const digest = createHash("sha256").update(contents).digest("hex");
  const evidenceHashes = Object.fromEntries(developmentEvidenceFiles.map((file) => [file, digest]));
  try {
    for (const file of developmentEvidenceFiles) writeFileSync(resolve(directory, file), contents);
    const verdict = (result, status, { conclusion = "success", commit = sha, ...changes } = {}) => {
      writeFileSync(resolve(directory, "execution.json"), JSON.stringify({
        runId, commit: sha, level: "full", result, browserEvidenceStatus: "reconciled",
        missingBrowserVariations: 0, unexpectedBrowserVariations: 0, identityMismatches: [],
        stages: {select:"passed", framework:"passed", build:"passed", types:"passed", pipeline:result},
        developmentValidation: {status, evidenceHashes},
        ...changes,
      }));
      return spawnSync(process.execPath, [
        resolve(import.meta.dirname, "ci-regression.mjs"), "--verify-development-evidence", directory, runId, commit, conclusion,
      ], { encoding: "utf8", env: {...process.env, QA_CI_LEVEL:"", GITHUB_STEP_SUMMARY:""} });
    };
    const passing = verdict("passed", "completed");
    assert.equal(passing.status, 0);
    assert.match(passing.stdout, /Full Regression: \*\*passed/u);
    const known = verdict("failed", "completed-with-known-failure", {conclusion:"failure"});
    assert.equal(known.status, 0);
    assert.match(known.stdout, /completed-with-known-failure.*Full Regression: \*\*failed/su);
    assert.match(known.stdout, /::warning::.*remains Failed/u);
    assert.equal(verdict("failed", "blocked", {conclusion:"failure"}).status, 1);
    assert.equal(verdict("failed", "completed-with-known-failure", {conclusion:"cancelled"}).status, 1);
    assert.equal(verdict("passed", "completed", {commit:"b".repeat(40)}).status, 1);
    assert.equal(verdict("passed", "completed", {missingBrowserVariations:1}).status, 1);
    rmSync(resolve(directory, "playwright-firefox.json"));
    assert.equal(verdict("failed", "completed-with-known-failure", {conclusion:"failure"}).status, 1);
    writeFileSync(resolve(directory, "playwright-firefox.json"), "{}");
    assert.equal(verdict("passed", "completed").status, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function functionalReport({security = false, missing = ""} = {}) {
  const specs = [];
  let id = 0;
  const add = (projectName, file, title) => specs.push({
    id: `functional-${id++}`, file, title,
    tests: [{projectId: projectName, projectName, expectedStatus: "passed"}],
  });
  for (const browser of ["chromium", "firefox", "webkit"]) {
    add(browser, "ui/dashboard-onboarding.spec.ts", "Phase 2 functional onboarding");
    add(browser, "phase3/phase3-suite.spec.ts", "Phase 3 functional coverage");
    for (const batch of "abcdefghj") {
      add(browser, `phase4/batch-${batch}-functional.spec.ts`, `Phase 4 batch ${batch}`);
    }
    add(browser, "phase4/batch-b-customer-experience.spec.ts", "IQ-P4-02-CE18-PARITY:");
    add(browser, "phase4/batch-c-integrations-popup.spec.ts", "IQ-P4-03-TC006 IQ-P4-03-TC008");
    add(browser, "phase4/batch-c-integrations-popup.spec.ts", "IE25:");
    add(browser, "phase4/batch-c-integrations-popup.spec.ts", "IQ-P4-03-P07-COEXISTENCE-DETECTION-UX:");
    add(browser, "phase4/batch-j-prior-regression-release.spec.ts", "IQ-P4-E2E-TC025:");
    if (browser === "firefox") {
      add(browser, "phase4/batch-g-email-notifications.spec.ts", "IQ-P4-13-TC001:");
    }
    if (security) add(browser, "phase4/batch-i-security-authz.spec.ts", "P4-AUTO-SEC-01 @security");
  }
  if (missing) {
    const index = specs.findIndex((spec) => spec.title.startsWith(missing));
    if (index >= 0) specs.splice(index, 1);
  }
  return {suites: [{specs}]};
}

test("Functional Regression selects all browser suites, retains prior functional failures, and excludes security tags", () => {
  assert.doesNotThrow(() => assertCiBrowserSelection("functional", functionalReport()));
  assert.throws(() => assertCiBrowserSelection("functional", functionalReport({security: true})), /@security-tagged/u);
  assert.throws(() => assertCiBrowserSelection("functional", functionalReport({missing: "IQ-P4-03-TC006"})), /previous functional regression/u);
});

test("Functional security tags inherited from parent suites are classified as security", () => {
  const [variation] = playwrightVariations({ suites: [{
    title: "Security cases @security",
    specs: [{
      id: "security-case", file: "phase4/batch-i-security.spec.ts", title: "Authorization boundary",
      tests: [{projectId: "chromium", projectName: "chromium", annotations: []}],
    }],
  }] });
  assert.equal(isSecurityTaggedVariation(variation), true);
});


test("CI console progress accepts only fixed labels and numeric counters", () => {
  for (const line of [
    "QA progress suite=integration started",
    "QA progress suite=playwright blocked seconds=30",
    "QA progress phase3=fields passed seconds=8",
    "QA progress browser=webkit passed=15 failed=2 skipped=1 remaining=7",
  ]) assert.equal(isPublicProgress(line), true);
  for (const line of [
    "QA progress browser=webkit passed=1 failed=0 skipped=0 remaining=2 extra=synthetic-private-data",
    "QA progress suite=user@example.test failed",
    "::error::synthetic-private-data",
    "QA progress browser=firefox passed=-1 failed=2 skipped=1 remaining=7",
  ]) assert.equal(isPublicProgress(line), false);
});

test("Security upload rejects stale identity and missing or duplicate selected results", () => {
  const identity = { runId: "gha-123-2-security", commit: "a".repeat(40) };
  const variation = { id: "scope-1", projectName: "webkit", outcome: "passed" };
  const chosen = { ...identity, phase3Selection: ["IQ-SEC-0073"], playwrightSelection: [variation] };
  const report = {
    ...identity, inventoryStatus: "reconciled", result: "passed",
    phase3: { rows: [{ caseId: "IQ-SEC-0073", outcome: "Passed" }] },
    projects: { webkit: { rows: [variation] } },
  };
  const summary = "Candidate `" + identity.commit + "` · " + identity.runId + " · selected checks **passed**";
  validateSecurityArtifact(report, summary, chosen, identity);
  assert.throws(() => validateSecurityArtifact({ ...report, runId: "gha-123-1-security" }, summary, chosen, identity), /match/);
  assert.throws(() => validateSecurityArtifact({ ...report, commit: "b".repeat(40) }, summary, chosen, identity), /match/);
  assert.throws(() => validateSecurityArtifact(report, summary.replace("-2-", "-1-"), chosen, identity), /match/);
  assert.throws(() => validateSecurityArtifact({ ...report, phase3: { rows: [] } }, summary, chosen, identity), /missing/);
  assert.throws(() => validateSecurityArtifact(report, summary, { ...chosen, runId: "gha-123-1-security" }, identity), /missing/);
  assert.throws(() => validateSecurityArtifact(
    { ...report, projects: { webkit: { rows: [variation, variation] } } }, summary,
    { ...chosen, playwrightSelection: [variation, { ...variation, id: "scope-2" }] }, identity,
  ), /missing/);
  validateSecurityArtifact({ ...identity, result: "failed" }, summary.replace("**passed**", "**failed**"), undefined, identity);
});
