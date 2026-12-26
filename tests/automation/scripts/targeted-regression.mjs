import { discoverPlaywrightInventory, isSecurityTaggedVariation, playwrightVariations } from "./playwright-evidence.mjs";

export const TARGETED_REGRESSION_BROWSERS = ["chromium", "firefox", "webkit"];
export const TARGETED_REGRESSION_CASE_IDS = [
  "IQ-P4-E2E-TC027",
  "IQ-P4-E2E-TC029",
  "P4-AUTO-CHAOS-01",
  "P4-J-REG-01",
];
export const TARGETED_REGRESSION_FILE = "phase4/batch-j-prior-regression-release.spec.ts";
export const TARGETED_REGRESSION_TITLE =
  "IQ-P4-E2E-TC027 TC029 P4-AUTO-CHAOS-01 P4-J-REG-01: Semantic DEF-01..DEF-10 & STATUS evidence integrity + Seed-416 novice charter @phase4 @regression @release @exploratory";

const selectionStatuses = ["Passed", "Failed", "Not Run"];

export function targetedRegressionPlaywrightArgs() {
  return [
    "test",
    "--config=tests/automation/playwright.config.ts",
    TARGETED_REGRESSION_FILE,
    "--workers=1",
    "--retries=0",
    "--grep",
    RegExp.escape(TARGETED_REGRESSION_TITLE),
    "--grep-invert",
    "@security|@stress|@endurance",
  ];
}

function exactSelection(entries) {
  return Array.isArray(entries) && entries.length === TARGETED_REGRESSION_BROWSERS.length &&
    TARGETED_REGRESSION_BROWSERS.every((browser) => entries.filter((entry) =>
      entry?.projectName === browser &&
      entry.file === TARGETED_REGRESSION_FILE &&
      entry.title === TARGETED_REGRESSION_TITLE &&
      typeof entry.id === "string" &&
      typeof entry.projectId === "string").length === 1);
}

export function validateTargetedRegressionSelection(report) {
  const variations = playwrightVariations(report);
  const discovered = variations.map(({ selection }) => selection);
  const issues = [];

  if (report?.errors?.length) issues.push("Playwright discovery reported runner errors.");
  try {
    discoverPlaywrightInventory(report);
  } catch {
    issues.push("Playwright discovery inventory is malformed or contains duplicate identities.");
  }
  if (!exactSelection(discovered)) {
    issues.push("Discovery must contain exactly the expected evidence-integrity test once per browser.");
  }
  if (variations.some(({ test, titlePath }) =>
    test.expectedStatus !== "passed" ||
    isSecurityTaggedVariation({ test, titlePath }) ||
    /@(?:stress|endurance)\b/u.test(titlePath.join(" ")))) {
    issues.push("The selected test is skipped, security-tagged, stress, or endurance coverage.");
  }

  return {
    valid: issues.length === 0,
    ...(issues.length && { error: issues.join(" ") }),
    playwrightSelection: [...discovered].sort((a, b) => a.projectName.localeCompare(b.projectName)),
  };
}

function statusFor(outcome) {
  if (outcome === "passed") return "Passed";
  if (outcome === "failed") return "Failed";
  if (outcome === "blocked") return "Blocked";
  return "Not Run";
}

export function targetedRegressionRows(projects = {}) {
  return TARGETED_REGRESSION_BROWSERS.map((projectName) => {
    const rows = projects[projectName]?.rows ?? [];
    const row = rows.length === 1 ? rows[0] : undefined;
    const identityMatches = row?.file === TARGETED_REGRESSION_FILE && row.title === TARGETED_REGRESSION_TITLE;
    const outcome = identityMatches ? statusFor(row.outcome) : "Not Run";
    const traces = identityMatches && Array.isArray(row.trace) ? row.trace : [];
    const failure = traces.find(({ failureAt }) => failureAt)?.failureAt ?? null;
    return {
      caseIds: TARGETED_REGRESSION_CASE_IDS,
      file: TARGETED_REGRESSION_FILE,
      title: TARGETED_REGRESSION_TITLE,
      projectName,
      ...(identityMatches && { selectionId: row.id, projectId: row.projectId }),
      status: rows.length > 1 ? "Failed" : outcome,
      durationMs: identityMatches && Number.isFinite(row.durationMs) ? row.durationMs : 0,
      failureLocation: failure,
      diagnostics: traces,
    };
  });
}

export function targetedRegressionEvidencePasses(browser) {
  const rows = targetedRegressionRows(browser?.projects);
  return browser?.evidenceStatus === "reconciled" &&
    browser?.gate === true &&
    browser.missing === 0 &&
    browser.unexpected === 0 &&
    Array.isArray(browser.identityMismatches) && browser.identityMismatches.length === 0 &&
    browser.runnerErrors === 0 &&
    rows.length === TARGETED_REGRESSION_BROWSERS.length &&
    rows.every(({ status }) => status === "Passed");
}

function exactValues(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length &&
    actual.every((value, index) => value === expected[index]);
}

export function validateTargetedRegressionArtifact(report, summary, selection, { runId, commit }) {
  const summaryLine = `Candidate \`${commit}\` · ${runId} · targeted-regression · **${report?.result}**`;
  if (report?.runId !== runId || report.commit !== commit ||
    report.mode !== "targeted-regression" || !["passed", "failed"].includes(report.result) ||
    !summary.split("\n").includes(summaryLine)) {
    throw new Error("Targeted regression evidence does not match the current run, candidate, mode and result.");
  }

  if (!exactValues(report.expected?.caseIds, TARGETED_REGRESSION_CASE_IDS) ||
    !exactValues(report.expected?.browsers, TARGETED_REGRESSION_BROWSERS) ||
    report.expected?.file !== TARGETED_REGRESSION_FILE ||
    report.expected?.title !== TARGETED_REGRESSION_TITLE ||
    !Array.isArray(report.tests) || report.tests.length !== TARGETED_REGRESSION_BROWSERS.length ||
    !exactValues(report.tests.map(({ projectName }) => projectName), TARGETED_REGRESSION_BROWSERS) ||
    report.tests.some(({ caseIds, file, title, status }) =>
      !exactValues(caseIds, TARGETED_REGRESSION_CASE_IDS) || file !== TARGETED_REGRESSION_FILE ||
      title !== TARGETED_REGRESSION_TITLE ||
      !["Passed", "Failed", "Blocked", "Unverified", "Not Run"].includes(status))) {
    throw new Error("Targeted regression evidence is missing or substituted an expected browser identity.");
  }

  if (!selectionStatuses.includes(report.selection?.status) ||
    report.releaseGateDependencies?.["IQ-REL-0019"]?.status !== "Not Run" ||
    report.releaseGateDependencies?.["IQ-REL-0021"]?.status !== "Not Run" ||
    report.specialistSecurity?.caseId !== "IQ-P4-15-TC003" ||
    report.specialistSecurity.status !== "Unverified" ||
    report.securityBaseline?.selectedChecks !== 127 ||
    report.securityBaseline?.unverifiedInstances !== 91 ||
    report.fullRegression?.status !== "Not Run" ||
    report.fullRegression?.releaseApproval !== "Unverified") {
    throw new Error("Targeted evidence must leave release gates Not Run and specialist security Unverified.");
  }

  if (report.selection.status === "Passed" &&
    (selection?.runId !== runId || selection.commit !== commit || !exactSelection(selection.playwrightSelection))) {
    throw new Error("A passing targeted selection must match the current run and exact browser inventory.");
  }

  if (report.result === "passed") {
    const requiredStages = ["select", "framework", "build", "types", "application", "pipeline"];
    if (requiredStages.some((name) => report.stages?.[name] !== "passed") ||
      report.setup?.tools !== "Passed" || report.setup?.backend !== "Passed" ||
      report.selection.status !== "Passed" || report.browserEvidence?.completePass !== true ||
      report.tests.some(({ status }) => status !== "Passed")) {
      throw new Error("A passing targeted artifact must prove every selected result and required stage.");
    }
  }
  return true;
}
