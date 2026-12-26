import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { approvedBrowserExclusion, assertCiBrowserSelection, isPublicProgress, phase3Disposition, publicSelectionFailure } from "./ci-policy.mjs";
import { validateSecurityArtifact } from "./security-ci-policy.mjs";
import { isSecurityTaggedVariation, playwrightVariations, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";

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

test("Selection evidence reports safe inventory errors without raw discovery text", () => {
  const error = "Missing required Playwright selection: Chromium spec diagnostics/firefox-lifecycle.spec.ts.";
  assert.equal(publicSelectionFailure(`Error: ${error}\n    at /private/runner/path`), error);
  assert.equal(publicSelectionFailure("Error: Playwright discovery failed: synthetic-private-data"),
    "Playwright discovery failed before producing a usable inventory.");
  assert.equal(publicSelectionFailure("Error: synthetic-private-data"),
    "Selection validation failed. Raw discovery output is private.");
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
