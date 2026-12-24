export function playwrightVariations(report) {
  const variations = [];
  function visit(suite, parentTitles = []) {
    const suitePath = suite?.title ? [...parentTitles, suite.title] : parentTitles;
    for (const spec of Array.isArray(suite?.specs) ? suite.specs : []) {
      const titlePath = spec?.title ? [...suitePath, spec.title] : suitePath;
      for (const test of Array.isArray(spec?.tests) ? spec.tests : []) {
        variations.push({
          selection: { id: spec.id, file: spec.file, title: spec.title, projectId: test?.projectId, projectName: test?.projectName },
          test: test ?? {},
          titlePath,
        });
      }
    }
    for (const child of Array.isArray(suite?.suites) ? suite.suites : []) visit(child, suitePath);
  }
  for (const suite of Array.isArray(report?.suites) ? report.suites : []) visit(suite);
  return variations;
}

export function isSecurityTaggedVariation({titlePath, test}) {
  const title = Array.isArray(titlePath) ? titlePath.join(" ") : "";
  const annotations = Array.isArray(test?.annotations) ? test.annotations : [];
  const tags = Array.isArray(test?.tags) ? test.tags : [];
  return /@security\b/u.test(title)
    || tags.some((tag) => /@security\b/u.test(String(tag)))
    || annotations.some((annotation) => /@security\b/u.test(annotation?.description ?? ""));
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

export function reconcilePlaywrightEvidence(report, expectedEntries, identity, approveExternal = () => undefined) {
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
  const approvedExternal = [];
  const uncleanResults = [];
  for (const { selection, test } of rows) {
    const attempts = Array.isArray(test.results) ? test.results.map((attempt) => attempt?.status) : [];
    const blocked = Array.isArray(test.annotations) && test.annotations.some((annotation) => annotation?.type === "blocked");
    if (test.expectedStatus === "passed" && test.status === "expected" && attempts.length === 1 && attempts[0] === "passed" && !blocked) continue;
    const obligation = approveExternal(selection, test);
    if (obligation) approvedExternal.push({ ...selection, obligation });
    else uncleanResults.push({ ...selection, expectedStatus: test.expectedStatus, outcome: test.status, attempts, blocked });
  }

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
    approvedExternal,
    uncleanResults,
    completePass: inventoryMatches && !identityMismatches.length && !reportErrors && !uncleanResults.length,
  };
}
