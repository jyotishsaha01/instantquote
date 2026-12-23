import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedBrowserExclusion, assertCiBrowserSelection, phase3Disposition } from "./ci-policy.mjs";
import { reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";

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
