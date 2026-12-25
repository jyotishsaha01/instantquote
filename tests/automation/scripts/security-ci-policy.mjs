import { expectedPhase3Cases } from "./ci-policy.mjs";
import { discoverPlaywrightInventory, isSecurityTaggedVariation, playwrightVariations } from "./playwright-evidence.mjs";

// Reviewed whole scenarios only. Do not select the security tag for execution.
const approvedChecks = [
  ["phase4/batch-a-foundation.spec.ts", "P4-FND-ENV-01:"],
  ["phase4/batch-b-hosted-pages.spec.ts", "IQ-P4-01-TC005 P4-B-EXP-02:"],
  ["phase4/batch-i-compatibility-a11y.spec.ts", "IQ-P4-15-TC006:"],
  ["api/tenant-isolation.spec.ts", "TC-F26-01-01 TC-F24-05-02 ", ["chromium"]],
  ["api/tenant-isolation.spec.ts", "TC-F26-06-01 ", ["chromium"]],
  ["ui/permissions.spec.ts", "TC-F25-01-01 TC-F25-05-02 TC-F25-05-03 TC-F28-04-01 ", ["chromium"]],
  ["ui/permissions.spec.ts", "TC-F25-02-01 ", ["chromium"]],
  ["phase4/batch-e-quotations-revisions.spec.ts", "IQ-P4-09-TC003 IQ-P4-09-TC004 IQ-P4-09-TC005:"],
  ["phase4/batch-f-acceptance.spec.ts", "IQ-P4-11-TC002 IQ-P4-11-TC005:"],
  ["phase4/batch-h-analytics.spec.ts", "IQ-P4-14-TC003:"],
  ["phase4/batch-i-security-authz.spec.ts", "IQ-P4-15-TC001 P4-AUTO-SEC-02:"],
  ["phase4/batch-j-catalogue-pricing-entitlements.spec.ts", "RT05 IQ-P4-REG-TC008: Free/Starter/"],
  ["phase4/batch-j-e2e-journeys.spec.ts", "IQ-P4-E2E-TC015 TC019 RT06:"],
  ["phase4/batch-b-customer-experience.spec.ts", "IQ-P4-02-CE07-VALIDATION:"],
  ["phase4/batch-d-concurrency-exploratory.spec.ts", "IQ-P4-08-TC004 P4-D-EXP-02:"],
  ["phase4/batch-d-lead-management.spec.ts", "IQ-P4-08-P14-SOURCES-ENTITLEMENTS-MOBILE-RECOVERY:"],
  ["phase4/batch-e-pdf-generation.spec.ts", "IQ-P4-10-TC002 P4-E-EXP-02:"],
  ["phase4/batch-e-pdf-generation.spec.ts", "IQ-P4-10-P16:"],
  ["phase4/batch-e-quotations-revisions.spec.ts", "IQ-P4-09-P15-POPULATE-CURRENCIES-PREVIEW-APPROVAL-STATUS-MOBILE:"],
  ["phase4/batch-f-booking-requests.spec.ts", "IQ-P4-12-P18:"],
  ["phase4/batch-h-analytics-exploratory.spec.ts", "P4-H-EXP-01:"],
  ["phase4/batch-h-analytics.spec.ts", "IQ-P4-14-P20:"],
  ["phase4/batch-j-prior-regression-release.spec.ts", "IQ-P4-REG-TC001..004:"],
  ["phase4/batch-j-prior-regression-release.spec.ts", "IQ-P4-REG-TC012:"],
];
const browsers = ["chromium", "firefox", "webkit"];
export const defensiveGrep = approvedChecks.map(([, prefix]) => RegExp.escape(prefix)).join("|");
const key = ({ id, projectName }) => JSON.stringify([id, projectName]);

const defensiveAccess = new Set([
  "Anonymous access", "Cross-tenant object access", "Insufficient role", "Expired / revoked session", "Response leakage",
]);
const defensiveSurfaces = new Set([
  "Draft forms", "Published configurations", "Private templates", "Service/package library", "Pricing test scenarios",
  "Conditional configurations", "Quote/enquiry records", "Theme and asset storage", "Founder catalogue and entitlements",
  "Version history", "Search and cache",
]);
const defensiveStandalone = new Map([
  ["IQ-SEC-0073", "Public selling payload"], ["IQ-SEC-0078", "Idempotency replay"], ["IQ-SEC-0083", "Founder MFA downgrade"],
  ["IQ-SEC-0079", "Oversized payload"], ["IQ-SEC-0080", "Rate/resource abuse"], ["IQ-SEC-0084", "Regular plan authoring"], ["IQ-SEC-0085", "Tenant cache switch"], ["IQ-SEC-0087", "No customer Reject workflow"],
]);

export function selectPhase3DefensiveCases(manifest) {
  const scope = manifest.cases.filter(({sheet, caseId, feature, scenario}) => sheet === "Security cases" &&
    (defensiveStandalone.get(caseId) === feature || (defensiveSurfaces.has(feature) && defensiveAccess.has(scenario))));
  const access = new Set(scope.filter(({caseId}) => !defensiveStandalone.has(caseId))
    .map(({feature, scenario}) => JSON.stringify([feature, scenario])));
  const expectedAccess = defensiveSurfaces.size * defensiveAccess.size;
  const expectedTotal = expectedAccess + defensiveStandalone.size;
  if (scope.length !== expectedTotal || access.size !== expectedAccess ||
    new Set(scope.map(({caseId}) => caseId)).size !== expectedTotal ||
    [...defensiveStandalone].some(([id, feature]) => !scope.some((row) => row.caseId === id && row.feature === feature))) {
    throw new Error("Phase 3 defensive case selection does not match the reviewed manifest.");
  }
  return scope;
}

export function reconcilePhase3DefensiveResults(expected, report, runId, commit) {
  const actual = new Map();
  const duplicates = new Set();
  const exactRun = report?.runId === runId && report?.commit === commit;
  const expectedIds = new Set(expected);
  let unexpected = 0;
  for (const row of exactRun && Array.isArray(report.cases) ? report.cases : []) {
    if (!expectedIds.has(row?.caseId)) {
      unexpected++;
      continue;
    }
    if (actual.has(row.caseId)) duplicates.add(row.caseId);
    actual.set(row.caseId, row.status);
  }
  const outcomes = new Map([["Pass", "Passed"], ["Fail", "Failed"], ["Blocked", "Blocked"], ["Skipped", "Skipped"]]);
  const rows = expected.map((caseId) => ({
    caseId, outcome: duplicates.has(caseId) ? "Unverified" : outcomes.get(actual.get(caseId)) ?? "Unverified",
  }));
  return {
    rows, unexpected, duplicates: [...duplicates], exactRun,
    gate: exactRun && expected.length > 0 && !unexpected && !duplicates.size && rows.every(({outcome}) => outcome === "Passed"),
  };
}

function unverifiedBrowserReason({file, title}) {
  if (title.startsWith("IQ-P4-13-TC007 & TC008:")) return "Live SES verification still requires production access and approved sender infrastructure (DEF-03)";
  if (file === "phase4/batch-g-queue-ses-exploratory.spec.ts") return "Mixed provider-webhook scenario outside this defensive scope; live SES/SNS obligations remain open";
  if (file === "phase4/batch-c-security-exploratory.spec.ts" || /SSRF|CSRF|spoof|forged|metadata escalation|XSS\/SQLi/u.test(title) ||
    /^IQ-P4-03-P04-|^IQ-P4-08-TC003:|^IQ-P4-15-P21-RBAC/u.test(title)) {
    return "Contains active exploit-reproduction checks; mixed scenario is not executed as a whole";
  }
  if (/^IQ-P4-06-P(?:10|11)-/u.test(title)) {
    return "Mixed website and plugin verification; live installation and external evidence remain separate";
  }
  return "Whole scenario outside the reviewed defensive allowlist; no partial result is claimed";
}

export function accountForSecuritySelection(full, scoped, manifest) {
  const phase3 = expectedPhase3Cases("security", manifest);
  if (phase3.length !== 87 || new Set(phase3).size !== phase3.length) {
    throw new Error("The Phase 3 security inventory differs from the reviewed 87 cases.");
  }

  const phase3Selection = selectPhase3DefensiveCases(manifest).map(({caseId}) => caseId);
  const selectedPhase3 = new Set(phase3Selection);
  const phase3Manifest = new Map(manifest.cases.filter(({sheet}) => sheet === "Security cases").map((row) => [row.caseId, row]));
  discoverPlaywrightInventory(full);
  const security = playwrightVariations(full).filter(isSecurityTaggedVariation);
  const totals = Object.fromEntries(browsers.map((browser) => [
    browser, security.filter(({selection}) => selection.projectName === browser).length,
  ]));
  if (security.length !== 131 || totals.chromium !== 47 || totals.firefox !== 42 || totals.webkit !== 42) {
    throw new Error("The browser security inventory differs from the reviewed 131 variations.");
  }
  const supported = security.filter(({selection}) =>
    approvedChecks.some(([file, prefix, projects = browsers]) => selection.file === file && selection.title.startsWith(prefix)
      && projects.includes(selection.projectName)));
  for (const [file, prefix, projects = browsers] of approvedChecks) {
    for (const browser of projects) {
      if (supported.filter(({selection}) => selection.file === file && selection.title.startsWith(prefix)
        && selection.projectName === browser).length !== 1) {
        throw new Error("An approved defensive check does not match exactly one variation per browser.");
      }
    }
  }
  const expected = new Map(supported.map(({selection}) => [key(selection), selection]));
  const selected = discoverPlaywrightInventory(scoped);
  if (selected.length !== expected.size || selected.some((row) => {
    const entry = expected.get(key(row));
    return !entry || entry.file !== row.file || entry.title !== row.title || entry.projectId !== row.projectId;
  }) || playwrightVariations(scoped).some(({test}) => test.expectedStatus !== "passed")) {
    throw new Error("The execution selection does not match the reviewed defensive security scope.");
  }
  return {
    totals,
    playwrightSelection: selected,
    phase3Selection,
    unverifiedBrowser: security.filter(({selection}) => !expected.has(key(selection)))
      .map(({selection}) => ({ ...selection, outcome: "Unverified", reason: unverifiedBrowserReason(selection) })),
    unverifiedPhase3: phase3.filter((caseId) => !selectedPhase3.has(caseId)).map((caseId) => {
      const { feature, scenario } = phase3Manifest.get(caseId);
      const reason = caseId === "IQ-SEC-0086" ? "Historical log check does not verify current-run redaction"
        : scenario === "Forged authority" || feature === "Recovery data" ? "Uses authority or recovery-header spoofing"
        : "Standalone case outside the reviewed defensive selection";
      return { caseId, feature, scenario, outcome: "Unverified", reason };
    }),
  };
}

// A failed current-run artifact is useful evidence, but a passing artifact must prove
// every selected identity before it can leave the disposable runner.
export function validateSecurityArtifact(report, summary, selection, { runId, commit }) {
  if (report?.runId !== runId || report.commit !== commit || !["passed", "failed"].includes(report.result) ||
    !summary.split("\n").includes(`Candidate \`${commit}\` · ${runId} · selected checks **${report.result}**`)) {
    throw new Error("The security report or summary does not match the current run, candidate and outcome.");
  }
  if (report.result === "failed") return;

  function exactPasses(expected, actual, keyFor, passed) {
    if (!Array.isArray(expected) || !expected.length || expected.length !== actual.length) return false;
    const keys = new Set(expected.map(keyFor));
    return keys.size === expected.length && actual.every((row) => passed(row) && keys.delete(keyFor(row)));
  }

  const phase3 = report.phase3?.rows ?? [];
  const browser = Object.values(report.projects ?? {}).flatMap(({rows}) => rows ?? []);
  if (selection?.runId !== runId || selection.commit !== commit || report.inventoryStatus !== "reconciled" ||
    !exactPasses(selection.phase3Selection?.map((caseId) => ({caseId})), phase3, ({caseId}) => caseId,
      ({outcome}) => outcome === "Passed") ||
    !exactPasses(selection.playwrightSelection, browser, key, ({outcome}) => outcome === "passed")) {
    throw new Error("A passing security artifact is missing exact selected results.");
  }
}
