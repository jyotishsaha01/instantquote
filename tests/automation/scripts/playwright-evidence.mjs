export function playwrightVariations(report) {
  const variations = [];
  function visit(suite) {
    for (const spec of Array.isArray(suite?.specs) ? suite.specs : []) {
      for (const test of Array.isArray(spec?.tests) ? spec.tests : []) {
        variations.push({
          selection: { id: spec.id, file: spec.file, title: spec.title, projectId: test?.projectId, projectName: test?.projectName },
          test: test ?? {},
        });
      }
    }
    for (const child of Array.isArray(suite?.suites) ? suite.suites : []) visit(child);
  }
  for (const suite of Array.isArray(report?.suites) ? report.suites : []) visit(suite);
  return variations;
}

function inventory(entries) {
  const selected = new Map();
  const duplicates = [];
  let malformed = 0;
  for (const entry of entries) {
    if (!entry || ["id", "file", "title", "projectId", "projectName"].some((key) => typeof entry[key] !== "string" || !entry[key].trim())) {
      malformed += 1;
      continue;
    }
    const key = JSON.stringify([entry.id, entry.projectId, entry.projectName]);
    if (selected.has(key)) duplicates.push(entry);
    else selected.set(key, entry);
  }
  return { selected, duplicates, malformed };
}

export function discoverPlaywrightInventory(report) {
  const entries = playwrightVariations(report).map(({ selection }) => selection);
  const { duplicates, malformed } = inventory(entries);
  if (malformed || duplicates.length || report?.errors?.length) {
    throw new Error(`Invalid Playwright discovery inventory: ${malformed} malformed, ${duplicates.length} duplicate, ${report?.errors?.length ?? 0} runner errors.`);
  }
  return entries;
}

export function reconcilePlaywrightEvidence(report, expectedEntries, identity) {
  const expected = inventory(expectedEntries ?? []);
  const rows = playwrightVariations(report);
  const actual = inventory(rows.map(({ selection }) => selection));
  const metadata = report?.config?.metadata;
  const identityMismatches = [
    ["runId", "qaRunId"],
    ["appCommit", "qaAppCommit"],
    ["qaCommit", "qaCommit"],
  ].filter(([key, field]) => typeof identity[key] !== "string" || !identity[key].trim() || identity[key] === "unknown"
    || metadata?.[field] !== identity[key]).map(([key]) => key);
  const missing = [];
  const unexpected = [];
  const mismatched = [];
  for (const [key, entry] of expected.selected) {
    const found = actual.selected.get(key);
    if (!found) missing.push(entry);
    else if (found.file !== entry.file || found.title !== entry.title) mismatched.push({ expected: entry, actual: found });
  }
  for (const [key, entry] of actual.selected) {
    if (!expected.selected.has(key)) unexpected.push(entry);
  }
  const inventoryMatches = expected.selected.size > 0
    && !expected.duplicates.length && !actual.duplicates.length && !expected.malformed && !actual.malformed
    && !missing.length && !unexpected.length && !mismatched.length;
  const reportErrors = Array.isArray(report?.errors) ? report.errors.length : Number(report?.errors != null);
  const uncleanResults = rows.map(({ selection, test }) => ({
    ...selection,
    expectedStatus: test.expectedStatus,
    outcome: test.status,
    attempts: Array.isArray(test.results) ? test.results.map((attempt) => attempt?.status) : [],
    blocked: Array.isArray(test.annotations) && test.annotations.some((annotation) => annotation?.type === "blocked"),
  })).filter(({ expectedStatus, outcome, attempts, blocked }) =>
    expectedStatus !== "passed" || outcome !== "expected" || attempts.length !== 1 || attempts[0] !== "passed" || blocked);

  return {
    inventoryMatches,
    identityMismatches,
    missing,
    unexpected,
    mismatched,
    duplicateExpected: expected.duplicates,
    duplicateActual: actual.duplicates,
    malformedExpected: expected.malformed,
    malformedActual: actual.malformed,
    reportErrors,
    uncleanResults,
    completePass: inventoryMatches && !identityMismatches.length && !reportErrors && !uncleanResults.length,
  };
}
