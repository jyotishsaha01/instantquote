import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { isSecurityTaggedVariation, playwrightVariations, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";

export const quickGrep = "@smoke|IQ-P4-01-TC005 P4-B-EXP-02:|IQ-P4-07-TC003 IQ-P4-07-TC005:|RT05 IQ-P4-REG-TC008:";

const browserExclusions = [
  ["batch-c-integrations-popup", "IQ-P4-03-TC009 IQ-P4-03-MANUAL-GATES:", "static-skip", "DEF-04/IE39"],
  ["batch-c-sharing-qr-health", "IQ-P4-05-MANUAL-GATES:", "static-skip", "DEF-06 / SQ24"],
  ["batch-f-acceptance", "IQ-P4-11-TC004:", "executed-blocked", "DEF-06 / QA15"],
  ["batch-g-email-notifications", "IQ-P4-13-TC007 & TC008:", "executed-blocked", "EN16 (DEF-03)"],
  ["batch-j-prior-regression-release", "IQ-P4-E2E-TC028:", "executed-blocked", "RT09 / RT18 / DEF-01..DEF-10"],
];

export function approvedBrowserExclusion(selection, test) {
  const rule = browserExclusions.find(([file, title]) =>
    selection.file === `phase4/${file}.spec.ts` && selection.title.startsWith(title));
  if (!rule || !test.annotations?.some(({type, description}) => type === "blocked" && description?.includes(rule[3]))) {
    return undefined;
  }
  const attempts = test.results ?? [];
  if (rule[2] === "static-skip" && test.expectedStatus === "skipped" && test.status === "skipped"
    && (attempts.length === 0 || (attempts.length === 1 && attempts[0].status === "skipped"))) return rule[3];
  if (rule[2] === "executed-blocked" && test.expectedStatus === "passed" && test.status === "expected"
    && attempts.length === 1 && attempts[0].status === "passed") return rule[3];
  return undefined;
}

const isDiagnosticSpec = (file) => file.startsWith("diagnostics/");

export function assertCiBrowserSelection(level, report) {
  const rows = playwrightVariations(report);
  if (rows.some(({selection}) => isDiagnosticSpec(selection.file))) {
    throw new Error("Regression selected a diagnostic-only Playwright spec.");
  }
  const browsers = level === "quick" ? ["chromium"] : ["chromium", "firefox", "webkit"];
  const groups = Object.groupBy(rows, ({selection}) => selection.projectName);
  if (Object.keys(groups).length !== browsers.length) throw new Error("Unexpected browser project inventory.");
  const needs = (name, predicate) => {
    if (!predicate) throw new Error(`Missing required Playwright selection: ${name}.`);
  };
  if (level === "full") {
    const regressionSpecs = readdirSync(resolve(import.meta.dirname, "../specs"), { recursive: true })
      .filter((file) => file.endsWith(".spec.ts") && !isDiagnosticSpec(file) && file !== "phase4/batch-i-stress-endurance.spec.ts");
    const chromiumFiles = new Set((groups.chromium ?? []).map(({selection}) => selection.file));
    for (const file of regressionSpecs) needs(`Chromium spec ${file}`, chromiumFiles.has(file));
  }
  for (const browser of browsers) {
    const items = groups[browser] ?? [];
    const has = (file, title = "") => items.some(({selection}) =>
      selection.file.startsWith(file) && selection.title.startsWith(title));
    needs(`${browser}: Phase 2 UI`, has("ui/"));
    if (browser === "chromium" && level !== "functional") {
      needs("Phase 2 authorization", has("api/auth-and-roles.spec.ts"));
      needs("Phase 2 tenant isolation", has("api/tenant-isolation.spec.ts"));
    }
    if (level === "quick") {
      needs("Phase 4 publication privacy", has("phase4/batch-b-hosted-pages.spec.ts", "IQ-P4-01-TC005 "));
      needs("Phase 4 enquiry and stale publication", has("phase4/batch-d-enquiry-submission.spec.ts", "IQ-P4-07-TC003 IQ-P4-07-TC005:"));
      needs("Phase 4 subscription entitlements", has("phase4/batch-j-catalogue-pricing-entitlements.spec.ts", "RT05 IQ-P4-REG-TC008:"));
      continue;
    }
    needs(`${browser}: Phase 3 compatibility`, has("phase3/"));
    for (const batch of "abcdefghij") {
      // Security/workload filters can empty batch I; full-inventory reconciliation guards omissions.
      if (level === "functional" && batch === "i") continue;
      needs(`${browser}: Phase 4 batch ${batch}`, has(`phase4/batch-${batch}-`));
    }
    if (level === "functional") {
      if (items.some(isSecurityTaggedVariation)) {
        throw new Error(`${browser}: Functional Regression must not select @security-tagged scenarios.`);
      }
      for (const [file, title] of [
        ["phase4/batch-b-customer-experience.spec.ts", "IQ-P4-02-CE18-PARITY:"],
        ["phase4/batch-c-integrations-popup.spec.ts", "IQ-P4-03-TC006 IQ-P4-03-TC008"],
        ["phase4/batch-c-integrations-popup.spec.ts", "IE25:"],
        ["phase4/batch-c-integrations-popup.spec.ts", "IQ-P4-03-P07-COEXISTENCE-DETECTION-UX:"],
        ["phase4/batch-j-prior-regression-release.spec.ts", "IQ-P4-E2E-TC025:"],
      ]) needs(`${browser}: previous functional regression ${title}`, has(file, title));
      if (browser === "firefox") {
        needs("firefox: previous notification regression", has(
          "phase4/batch-g-email-notifications.spec.ts",
          "IQ-P4-13-TC001:",
        ));
      }
      continue;
    }
    for (const [file, title] of browserExclusions) needs(`${browser}: ${title}`, has(`phase4/${file}.spec.ts`, title));
  }
}

const selectionErrors = [
  /^Missing required Playwright selection: Chromium spec [a-z0-9/_-]{1,150}\.spec\.ts\.$/u,
  /^Missing required Playwright selection: (?:chromium|firefox|webkit): Phase (?:2 UI|3 compatibility|4 batch [a-j])\.$/u,
  /^Functional selection omitted [0-9]+ scenarios not tagged @security\.$/u,
];
const fixedSelectionErrors = new Set([
  "Unexpected browser project inventory.",
  "Regression selected a diagnostic-only Playwright spec.",
  "Playwright selected zero runnable tests for the requested scope, batch, browser and suite.",
]);

export function publicSelectionFailure(log) {
  for (const line of log.split(/\r?\n/u)) {
    if (!line.startsWith("Error: ")) continue;
    const message = line.slice("Error: ".length);
    if (fixedSelectionErrors.has(message) || selectionErrors.some((pattern) => pattern.test(message))) return message;
    if (message.startsWith("Playwright discovery failed:")) {
      return "Playwright discovery failed before producing a usable inventory.";
    }
  }
  return "Selection validation failed. Raw discovery output is private.";
}

export const phase3Reports = {
  pricing: ["batch2-pricing", "Pricing cases"],
  fields: ["batch3-fields", "Field cases"],
  templates: ["batch4-templates", "Template cases"],
  regional: ["batch5-regional", "Regional cases"],
  entitlements: ["batch6-entitlements", "Entitlement cases"],
  security: ["batch7-security", "Security cases"],
  e2e: ["batch8-10-e2e", "E2E and manual"],
  release: ["batch11-release", "Release and quality"],
};

const supplementalPhase3 = {
  regional: ["001","002","003","004","005","006","007","008","009"].map((suffix) => `P3-SRCH-${suffix}`),
  release: ["P3-CB-CHR", "P3-CB-FFX", "P3-CB-WKT", "P3-REL-PERF", "P3-REL-EMBED", "P3-REL-BUILDER", "P3-GOV-STATUS"],
};

export function expectedPhase3Cases(batch, manifest) {
  const cases = (manifest?.cases ?? []).filter(({sheet}) => sheet === phase3Reports[batch]?.[1]);
  if (!cases.length) return [];
  return [...cases.map(({caseId}) => caseId), ...(supplementalPhase3[batch] ?? [])];
}

const priorExclusions = {
  "IQ-ENT-0118": ["Deferred", "DEF-10 billing"],
  "IQ-E2E-0034": ["Blocked", "DEF-01 downgrade policy"],
  "IQ-REL-0021": ["Blocked", "Phase 3 release decision with remaining manual or deferred obligations"],
  ...Object.fromEntries([1,2,3,4,5,6,7,8,9,11,16,17].map((n) => [
    `IQ-REL-${String(n).padStart(4, "0")}`, ["Blocked", "Native host, accessibility or participant verification"],
  ])),
};

export function phase3Disposition({caseId, status}) {
  const permitted = priorExclusions[caseId];
  if (permitted?.[0] === status) return {outcome: status.toLowerCase(), obligation: permitted[1]};
  if (status === "Pass") return {outcome: "passed"};
  if (status === "Fail") return {outcome: "failed"};
  return {outcome: "blocked", unexpected: true};
}

const knownFirefoxTimeout = {
  caseId: "IQ-P4-15-TC003",
  scenario: "P4-AUTO-SEC-01",
  file: "phase4/batch-i-security-authz.spec.ts",
  selectionId: "fb20866be1074032c9d3-021ed0c87674917c0b65",
  timeoutMs: 300_000,
  steps: ["security fixture provisioning", "security owner navigation"],
};
const timeoutReleaseGates = ["IQ-REL-0019", "IQ-REL-0021"];

const developmentTimeoutWarning = `${knownFirefoxTimeout.caseId} / ${knownFirefoxTimeout.scenario} remains Failed after the ${knownFirefoxTimeout.timeoutMs} ms Firefox timeout. SP06–SP09 and both dependent release gates remain open.`;

export const developmentEvidenceFiles = [
  "framework.json", "unit.json", "integration.json", "phase3.json",
  "playwright-chromium.json", "playwright-firefox.json", "playwright-webkit.json",
];

export function verifyDevelopmentEvidence(execution, digests, { runId, commit, conclusion }) {
  const releaseResult = { success: "passed", failure: "failed" }[conclusion];
  if (!/^gha-[1-9][0-9]*-[1-9][0-9]*-full$/u.test(runId) || !/^[a-f0-9]{40}$/u.test(commit) ||
    !releaseResult || execution?.runId !== runId || execution.commit !== commit ||
    execution.level !== "full" || execution.result !== releaseResult) {
    throw new Error("Development evidence does not match the Full Regression run, candidate and conclusion.");
  }

  const expectedStatus = releaseResult === "passed" ? "completed" : "completed-with-known-failure";
  const { developmentValidation } = execution;
  if (developmentValidation?.status !== expectedStatus || execution.browserEvidenceStatus !== "reconciled" ||
    execution.missingBrowserVariations !== 0 || execution.unexpectedBrowserVariations !== 0 ||
    !Array.isArray(execution.identityMismatches) || execution.identityMismatches.length ||
    !["select", "framework", "build", "types"].every((stage) => execution.stages?.[stage] === "passed") ||
    execution.stages.pipeline !== releaseResult) {
    throw new Error("Development validation is blocked by the Full Regression evidence.");
  }
  if (developmentEvidenceFiles.some((file) => !/^[a-f0-9]{64}$/u.test(developmentValidation.evidenceHashes?.[file] ?? "") ||
    developmentValidation.evidenceHashes[file] !== digests[file])) {
    throw new Error("Development validation is blocked by missing or invalid suite evidence.");
  }

  return { status: expectedStatus, releaseResult, ...(releaseResult === "failed" && { warning: developmentTimeoutWarning }) };
}

export function assessDevelopmentValidation({
  releasePassed, prerequisitesPassed, report, selected, identity, phase3, releaseEvidence, nodeCounts,
}) {
  if (releasePassed) return { status: "completed" };
  const blocked = { status: "blocked" };
  if (!prerequisitesPassed || report?.stats?.unexpected !== 1 || releaseEvidence?.inventoryMatches !== true ||
    releaseEvidence.batchStatus !== "failed" ||
    !Object.keys(phase3Reports).every((batch) => phase3?.[batch]?.status === (batch === "release" ? "failed" : "passed"))) return blocked;

  const proof = reconcilePlaywrightEvidence(report, selected, identity, approvedBrowserExclusion);
  if (!proof.inventoryMatches || proof.identityMismatches.length || proof.reportErrors || proof.uncleanResults.length !== 1) return blocked;
  const [failure] = proof.uncleanResults;
  const known = knownFirefoxTimeout;
  if (failure.id !== known.selectionId || failure.file !== known.file ||
    !failure.title.startsWith(`${known.caseId} ${known.scenario}:`) ||
    failure.projectName !== "firefox" || failure.projectId !== "firefox" || failure.blocked ||
    failure.expectedStatus !== "passed" || failure.outcome !== "unexpected" ||
    failure.attempts.length !== 1 || failure.attempts[0] !== "timedOut") return blocked;

  const { test } = playwrightVariations(report).find(({selection}) => selection.id === failure.id && selection.projectName === "firefox");
  const [attempt] = test.results;
  const message = `Test timeout of ${known.timeoutMs}ms exceeded.`;
  if (attempt.error?.message !== message || (attempt.errors ?? []).some((error) => error.message !== message) ||
    !Array.isArray(attempt.steps) || attempt.steps.length !== known.steps.length ||
    attempt.steps.some((step, index) => step.title !== known.steps[index] || step.error ||
      !Number.isFinite(step.duration) || step.duration < 0)) return blocked;

  const releaseRows = phase3?.release?.rows ?? [];
  const failedGates = releaseRows.filter(({outcome}) => outcome === "failed");
  if (releaseRows.some(({unexpected}) => unexpected) || failedGates.length !== timeoutReleaseGates.length ||
    releaseEvidence.defects?.length !== timeoutReleaseGates.length ||
    !timeoutReleaseGates.every((id) => failedGates.some(({caseId}) => caseId === id) &&
      releaseEvidence.defects.some(({caseIds, defectId}) => caseIds === id && defectId === `DEF-${id}`))) return blocked;

  const records = Object.fromEntries(failedGates.map(({caseId, details}) => [caseId, details]));
  const expectedRegression = `pre-verified; unit=${nodeCounts.unit} failed=0; integration=${nodeCounts.integration} failed=0; playwright=${report.stats.expected} unexpected=1; complete current regression=false`;
  if (records["IQ-REL-0019"] !== expectedRegression || records["IQ-REL-0021"] !==
    "Release gate FAILED: openFailures=1 (batchFails=0, selfFails=1); open defect records=0.") return blocked;

  return {
    status: "completed-with-known-failure",
    warning: developmentTimeoutWarning,
  };
}

const publicProgressPatterns = [
  /^QA progress suite=(?:unit|integration|playwright|phase3) (?:started|passed|failed|blocked|interrupted)(?: seconds=[0-9]+)?$/u,
  /^QA progress phase3=(?:pricing|fields|templates|regional|entitlements|security|e2e|release) (?:started|passed|failed) seconds=[0-9]+$/u,
  /^QA progress browser=(?:chromium|firefox|webkit) passed=[0-9]+ failed=[0-9]+ skipped=[0-9]+ remaining=[0-9]+$/u,
];

export function isPublicProgress(line) {
  return publicProgressPatterns.some((pattern) => pattern.test(line));
}
