import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { assertSafeLocalTarget, loadQaEnvironment } from "../config/env.ts";
import { inspectPdfBuffer } from "../helpers/pdf-inspector.ts";
import { decodePngQr, decodeSvgQr } from "../helpers/qr-decoder.ts";
import {
  DEFAULT_PHASE4_SEED,
  calculateConfiguredQuoteOracle,
  calculateConversionRates,
  calculateItemizedQuotation,
  createSeededPrng,
  formatUsdCents,
} from "../helpers/financial-oracle.ts";
import { loadPhase4Traceability } from "../traceability/test-metadata.ts";
import { buildPlaywrightSelection, summarizePlaywrightSelection, validatePhase4BatchInput } from "./run-qa-pipeline.mjs";
import { discoverPlaywrightInventory, reconcilePlaywrightEvidence } from "./playwright-evidence.mjs";
import { phase3BrowserOptions } from "../phase3/lib/live-harness.mjs";
import { percentile95, resolveWorkloadProfile } from "../helpers/workload-profiles.ts";

const repoRoot = resolve(import.meta.dirname, "../../..");

test("env safety blocks production, hosted supabase, and non-loopback targets unless allowlisted", () => {
  assert.throws(() => assertSafeLocalTarget("https://xyz.supabase.co", "supabaseUrl"), /hosted Supabase/u);
  assert.throws(() => assertSafeLocalTarget("https://app.instantquote.example.com", "baseURL"), /loopback/u);
  assert.doesNotThrow(() => assertSafeLocalTarget("http://127.0.0.1:3016", "baseURL"));
  assert.doesNotThrow(() => assertSafeLocalTarget("http://localhost:54324", "mailpitUrl"));

  const prevEnv = process.env.INSTANTQUOTE_ENV;
  try {
    process.env.INSTANTQUOTE_ENV = "production";
    assert.throws(() => loadQaEnvironment({ discoveryOnly: true }), /production/u);
  } finally {
    if (prevEnv === undefined) delete process.env.INSTANTQUOTE_ENV;
    else process.env.INSTANTQUOTE_ENV = prevEnv;
  }
});

test("financial oracle & analytics calculations match independent golden expectations", () => {
  const quote = calculateItemizedQuotation({
    items: [
      { label: "Signature", quantity: 1, unitCents: 149_900 },
      { label: "Film", quantity: 1, unitCents: 65_000 },
      { label: "Album", quantity: 1, unitCents: 20_000 },
    ],
  });
  assert.equal(quote.totalCents, 234_900);
  assert.equal(formatUsdCents(quote.totalCents), "$2,349.00");

  const revised = calculateItemizedQuotation({
    items: [{ label: "Package", quantity: 1, unitCents: 234_900 }],
    discountPercent: 10,
  });
  assert.equal(revised.discountCents, 23_490);
  assert.equal(revised.totalCents, 211_410);
  assert.equal(formatUsdCents(revised.totalCents), "$2,114.10");

  const quarter = calculateItemizedQuotation({
    items: [{ label: "Package", quantity: 1, unitCents: 199_900 }],
    discountPercent: 25,
  });
  assert.equal(quarter.discountCents, 49_975);

  const rates = calculateConversionRates(1350, 187, 74);
  assert.equal(rates.enquiryRatePercent, 13.9);

  const exactTaxDiscount = calculateConfiguredQuoteOracle({
    baseCents: 234_900,
    rules: [{ id: "disc10", name: "10% off", direction: "discount", mode: "percent", value: 1000 }],
    taxes: [{ id: "tax8", name: "Sales Tax", mode: "exclusive", value: 800 }],
  });
  assert.equal(exactTaxDiscount.discountCents, 23_490);
  assert.equal(exactTaxDiscount.taxAddedCents, 16_913);
  assert.equal(exactTaxDiscount.totalCents, 228_323);

  const flooredRange = calculateConfiguredQuoteOracle({
    baseCents: 3000,
    minimumCents: 8000,
    outcome: "range",
    rangeAllowanceCents: 15_000,
  });
  assert.equal(flooredRange.minimumAdjustmentCents, 5000);
  assert.equal(flooredRange.totalCents, 8000);
  assert.equal(flooredRange.upperCents, 23_000);

  // $110 gross includes $10 tax. A second 10% tax is assessed on the $100 net.
  const mixedTaxRange = calculateConfiguredQuoteOracle({
    baseCents: 11_000, outcome: "range", rangeAllowanceCents: 1100,
    taxes: [
      { id: "included", name: "Included tax", mode: "inclusive", value: 1000 },
      { id: "added", name: "Added tax", mode: "exclusive", value: 1000 },
    ],
  });
  assert.equal(mixedTaxRange.taxIncludedCents, 1000);
  assert.equal(mixedTaxRange.taxAddedCents, 1000);
  assert.equal(mixedTaxRange.totalCents, 12_000);
  assert.equal(mixedTaxRange.upperCents, 13_200);

  const manual = calculateConfiguredQuoteOracle({ baseCents: 5000, outcome: "manual" });
  assert.equal(manual.totalCents, null);
  assert.equal(manual.upperCents, null);

  const r1 = createSeededPrng(DEFAULT_PHASE4_SEED);
  const r2 = createSeededPrng(DEFAULT_PHASE4_SEED);
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
});

test("phase4 traceability manifest preserves 381 reqs, 122 Not Run cases, Section 14.4 Batch B (30 reqs / 11 cases), HC17, DEF-01..DEF-10, unresolved validation", () => {
  const manifest = loadPhase4Traceability(repoRoot);
  assert.ok(manifest);
  assert.equal(manifest.summary.totalRequirements, 381);
  assert.equal(manifest.summary.totalManualCases, 122);
  assert.equal(manifest.summary.e2eJourneysCount, 25);
  assert.equal(manifest.summary.priorPhaseRegressionCount, 12);
  assert.equal(manifest.summary.codexDispositionCounts.PriorityTotal, 61);
  assert.equal(manifest.summary.qaExecutionCounts["Not Run"], 122);
  assert.equal(manifest.releaseGates.length, 10);

  const batchB = manifest.batches.find((b) => b.batch === "B");
  assert.ok(batchB);
  assert.equal(batchB.manualCaseCount, 11);
  assert.equal(batchB.requirementCount, 30);
  assert.equal(batchB.plannedAdditionalCount, 5);

  const batchC = manifest.batches.find((b) => b.batch === "C");
  assert.ok(batchC);
  assert.equal(batchC.manualCaseCount, 22);
  assert.equal(batchC.requirementCount, 145);
  assert.equal(batchC.plannedAdditionalCount, 3);

  const batchD = manifest.batches.find((b) => b.batch === "D");
  assert.ok(batchD);
  assert.equal(batchD.manualCaseCount, 11);
  assert.equal(batchD.requirementCount, 50);
  assert.equal(batchD.plannedAdditionalCount, 2);

  const batchE = manifest.batches.find((b) => b.batch === "E");
  assert.ok(batchE);
  assert.equal(batchE.manualCaseCount, 9);
  assert.equal(batchE.requirementCount, 38);
  assert.equal(batchE.plannedAdditionalCount, 2);

  const batchF = manifest.batches.find((b) => b.batch === "F");
  assert.ok(batchF);
  assert.equal(batchF.manualCaseCount, 10);
  assert.equal(batchF.requirementCount, 40);
  assert.equal(batchF.plannedAdditionalCount, 2);

  const batchG = manifest.batches.find((b) => b.batch === "G");
  assert.ok(batchG);
  assert.equal(batchG.manualCaseCount, 8);
  assert.equal(batchG.requirementCount, 20);
  assert.equal(batchG.plannedAdditionalCount, 2);

  const batchH = manifest.batches.find((b) => b.batch === "H");
  assert.ok(batchH);
  assert.equal(batchH.manualCaseCount, 3);
  assert.equal(batchH.requirementCount, 16);
  assert.equal(batchH.plannedAdditionalCount, 2);

  const batchI = manifest.batches.find((b) => b.batch === "I");
  assert.ok(batchI);
  assert.equal(batchI.manualCaseCount, 7);
  assert.equal(batchI.requirementCount, 24);
  assert.equal(batchI.plannedAdditionalCount, 7);

  const batchJ = manifest.batches.find((b) => b.batch === "J");
  assert.ok(batchJ);
  assert.equal(batchJ.manualCaseCount, 41);
  assert.equal(batchJ.requirementCount, 18);
  assert.equal(batchJ.plannedAdditionalCount, 3);

  assert.ok(Array.isArray(manifest.unresolvedValidationItems));
  assert.ok(manifest.unresolvedValidationItems.some((u) => u.id === "UNRESOLVED-TSC-NEXT-TYPES"));

  const hc17 = manifest.requirements.find((r) => r.requirementId === "HC17");
  assert.equal(hc17?.codexDisposition, "Unverified");
  assert.equal(hc17?.isHc17Priority, true);
  assert.equal(hc17?.plannedBatch, "C");
  assert.ok(manifest.cases.every((c) => c.executionStatus === "Not Run"));
});

test("independent QR decoder rejects malformed SVGs/PNGs safely", async () => {
  assert.throws(() => decodeSvgQr("<svg></svg>"), /viewBox/u);
  await assert.rejects(() => decodePngQr(Buffer.from("not-a-png")), /Input|PNG|dimensions/iu);
});

test("independent PDF inspector validates PDF headers, rejects malformed bytes, and parses synthetic pages/text", () => {
  assert.throws(() => inspectPdfBuffer(Buffer.from("not-a-pdf")), /Invalid PDF header/u);
  const samplePdf = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Page /Contents 3 0 R >>\nendobj\n2 0 obj\n<< /Title (Draft quotation) >>\nendobj\n3 0 obj\n<< /Length 36 >>\nstream\nBT ($2,349.00 · Page 1 of 1) Tj ET\nendstream\nendobj\n%%EOF\n",
    "latin1",
  );
  const inspected = inspectPdfBuffer(samplePdf);
  assert.equal(inspected.hasEof, true);
  assert.equal(inspected.pageCount, 1);
  assert.equal(inspected.infoTitle, "Draft quotation");
  assert.ok(inspected.fullText.includes("$2,349.00"));

  const withIndirectTitle = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Title 2 0 R >>\nendobj\n2 0 obj\n(Draft quotation)\nendobj\ntrailer\n<< /Info 1 0 R >>\n%%EOF\n",
    "latin1",
  );
  assert.equal(inspectPdfBuffer(withIndirectTitle).infoTitle, "Draft quotation");
});

test("pipeline CLI --validate-selection rejects invalid scope, invalid batch, and zero Playwright tests", () => {
  const runner = resolve(repoRoot, "tests/automation/scripts/run-qa-pipeline.mjs");
  const cliEnv = { ...process.env };
  delete cliEnv.QA_CI_LEVEL;
  delete cliEnv.QA_RUN_ID;
  delete cliEnv.QA_APP_COMMIT;

  const badScope = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...cliEnv, QA_SCOPE: "invalid-phase" },
  });
  assert.notEqual(badScope.status, 0);

  const badBatch = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...cliEnv, QA_SCOPE: "phase4", QA_PHASE4_BATCH: "Z" },
  });
  assert.notEqual(badBatch.status, 0);

  const emptyGrep = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...cliEnv, QA_SCOPE: "phase4", QA_PW_GREP: "@definitely-nonexistent-tag-999" },
  });
  assert.notEqual(emptyGrep.status, 0);

  const validPhase4 = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...cliEnv, QA_SCOPE: "phase4", QA_PHASE4_BATCH: "all", QA_PW_GREP: "@all" },
  });
  assert.equal(validPhase4.status, 0, validPhase4.stderr);
  assert.match(validPhase4.stdout, /Discovery preflight found [1-9]\d* runnable Playwright variations/u);
});

test("workload profiles enforce bounded limits and accurate p95 latency calculation", () => {
  const light = resolveWorkloadProfile("light");
  const moderate = resolveWorkloadProfile("moderate");
  const heavy = resolveWorkloadProfile("heavy");
  assert.ok(light.seedRows < moderate.seedRows && moderate.seedRows <= heavy.seedRows);
  assert.ok(heavy.seedRows <= 5000 && heavy.pdfIterations <= 25 && heavy.enduranceCycles <= 50);
  assert.throws(() => resolveWorkloadProfile("extreme"), /Unsupported QA_WORKLOAD_PROFILE/u);
  assert.equal(percentile95([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]), 100);
  assert.equal(percentile95([]), 0);
});

test("selection intersects batches, browser and tags and excludes opt-in workloads by default", () => {
  const args = buildPlaywrightSelection("phase4", { rawGrep: "@regression", browser: "webkit", headed: true }, validatePhase4BatchInput("B,J,b"));
  assert.ok(args.includes("specs/phase4/batch-[bj]-"));
  assert.deepEqual(args.slice(-7), ["--grep", "@regression", "--grep-invert", "@stress|@endurance", "--project", "webkit", "--headed"]);
  assert.throws(() => validatePhase4BatchInput("all,B"), /cannot combine/u);
  const stress = buildPlaywrightSelection("phase4", { rawGrep: "@stress" }, ["i"]);
  assert.ok(stress.includes("@stress"));
  assert.ok(!stress.includes("--grep-invert"));
  const phase2 = buildPlaywrightSelection("phase2", { rawGrep: "@security" }, []);
  const grep = new RegExp(phase2[phase2.indexOf("--grep") + 1]);
  assert.ok(grep.test("@phase2 @security"));
  assert.ok(!grep.test("@phase4 @security"));
});

test("Phase 4 evidence is blocked when selected checks are skipped, unstarted, flaky, or interrupted", () => {
  const outcome = summarizePlaywrightSelection({ suites: [{ specs: [
    { file: "phase4/batch-c-sharing.spec.ts", tests: [
      { expectedStatus: "skipped", status: "skipped", results: [{ status: "skipped" }] },
      { expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] },
      { expectedStatus: "passed", status: "expected", results: [] },
      { expectedStatus: "passed", status: "interrupted", results: [{ status: "interrupted" }] },
      { expectedStatus: "passed", status: "flaky", results: [{ status: "failed" }, { status: "passed" }] },
    ] },
    { file: "ui/other.spec.ts", tests: [{ expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] }] },
  ] }] });
  assert.deepEqual(outcome, {
    variations: 5,
    skippedVariations: 1,
    unstartedVariations: 1,
    flakyVariations: 1,
    blockedVariations: 0,
    failedVariations: 0,
    interruptedVariations: 1,
    executed: 3,
    status: "interrupted",
    phase4Variations: 4,
    phase4SkippedVariations: 1,
    phase4UnstartedVariations: 1,
    phase4FlakyVariations: 1,
    phase4BlockedVariations: 0,
    phase4FailedVariations: 0,
    phase4InterruptedVariations: 1,
    phase4Executed: 2,
    phase4Status: "interrupted",
  });
});

const evidenceIdentity = { runId: "r01-run", appCommit: "d53fc4d", qaCommit: "r01-qa" };
const evidenceMetadata = {
  qaRunId: evidenceIdentity.runId, qaAppCommit: evidenceIdentity.appCommit, qaCommit: evidenceIdentity.qaCommit,
};
const cleanBrowserTest = { expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] };
const browserSpec = (id, projectName, test = cleanBrowserTest) => ({
  id, file: "phase4/batch-j-evidence.spec.ts", title: "Synthetic evidence case",
  tests: [{ projectId: projectName, projectName, ...test }],
});
const browserReport = (specs, metadata = evidenceMetadata, errors = []) => ({
  config: { metadata }, errors, suites: [{ suites: [{ specs }] }],
});

test("release evidence matches the exact selected spec and browser list independently of row order", () => {
  const chromium = browserSpec("case-chromium", "chromium");
  const firefox = browserSpec("case-firefox", "firefox");
  const expected = discoverPlaywrightInventory(browserReport([chromium, firefox]));
  const reconcile = (specs) => reconcilePlaywrightEvidence(browserReport(specs), expected, evidenceIdentity);
  assert.equal(reconcile([firefox, chromium]).completePass, true);

  const missing = reconcile([chromium]);
  assert.equal(missing.completePass, false);
  assert.deepEqual(missing.missing.map(({ projectName }) => projectName), ["firefox"]);

  const substituted = reconcile([chromium, browserSpec("case-firefox", "webkit")]);
  assert.equal(substituted.completePass, false);
  assert.deepEqual(substituted.unexpected.map(({ projectName }) => projectName), ["webkit"]);
  assert.deepEqual(substituted.missing.map(({ projectName }) => projectName), ["firefox"]);

  const extra = reconcile([chromium, firefox, browserSpec("unselected", "webkit")]);
  assert.equal(extra.completePass, false);
  assert.equal(extra.unexpected.length, 1);

  const duplicate = reconcile([chromium, firefox, firefox]);
  assert.equal(duplicate.completePass, false);
  assert.equal(duplicate.duplicateActual.length, 1);
  assert.throws(() => discoverPlaywrightInventory(browserReport([chromium, chromium])), /duplicate/u);

  const changedTitle = reconcile([chromium, { ...firefox, title: "Another test" }]);
  assert.equal(changedTitle.completePass, false);
  assert.equal(changedTitle.mismatched.length, 1);

  const malformed = reconcile([chromium, { ...firefox, id: undefined }]);
  assert.equal(malformed.completePass, false);
  assert.equal(malformed.malformedActual, 1);
  assert.throws(() => discoverPlaywrightInventory(browserReport([{ ...firefox, id: undefined }])), /malformed/u);
});

test("release evidence rejects missing or mismatched run identity, commits, and report-level errors", () => {
  const specs = [browserSpec("case", "chromium")];
  const expected = discoverPlaywrightInventory(browserReport(specs));
  for (const [metadataKey, identityKey] of [["qaRunId", "runId"], ["qaAppCommit", "appCommit"], ["qaCommit", "qaCommit"]]) {
    for (const value of [undefined, "stale"]) {
      const result = reconcilePlaywrightEvidence(browserReport(specs, { ...evidenceMetadata, [metadataKey]: value }), expected, evidenceIdentity);
      assert.equal(result.completePass, false);
      assert.deepEqual(result.identityMismatches, [identityKey]);
    }
  }
  const unavailable = reconcilePlaywrightEvidence(null, expected, evidenceIdentity);
  assert.equal(unavailable.completePass, false);
  assert.equal(unavailable.missing.length, 1);
  const errors = reconcilePlaywrightEvidence(browserReport(specs, evidenceMetadata, [{ message: "setup failed" }]), expected, evidenceIdentity);
  assert.equal(errors.completePass, false);
  assert.equal(errors.reportErrors, 1);
});

test("release evidence rejects every nonclean outcome even if every selected identity is present", () => {
  const passing = browserSpec("case", "chromium");
  const expected = discoverPlaywrightInventory(browserReport([passing]));
  const cases = [
    { status: "skipped", expectedStatus: "skipped", results: [] },
    { status: "skipped", results: [{ status: "skipped" }] },
    { annotations: [{ type: "blocked" }] },
    { status: "unexpected", results: [{ status: "failed" }] },
    { status: "unexpected", results: [{ status: "timedOut" }] },
    { status: "unexpected", results: [{ status: "interrupted" }] },
    { status: "flaky", results: [{ status: "failed" }, { status: "passed" }] },
    { status: "expected", results: [{ status: "interrupted" }, { status: "passed" }] },
    { status: "expected", results: [] },
    { expectedStatus: "failed", results: [{ status: "failed" }] },
  ];
  for (const result of cases) {
    const spec = browserSpec("case", "chromium", { ...cleanBrowserTest, ...result });
    const reconciliation = reconcilePlaywrightEvidence(browserReport([spec]), expected, evidenceIdentity);
    assert.equal(reconciliation.inventoryMatches, true);
    assert.equal(reconciliation.completePass, false, JSON.stringify(result));
    assert.equal(reconciliation.uncleanResults.length, 1);
  }
});

test("only a complete clean execution of every selected variation can be reported as passed", () => {
  const report = (tests) => summarizePlaywrightSelection({ suites: [{ specs: [
    { file: "phase4/batch-j-release.spec.ts", tests },
  ] }] });
  const pass = report([
    { expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] },
    { expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] },
  ]);
  assert.equal(pass.status, "passed");
  assert.equal(pass.phase4Status, "passed");
  const empty = report([]);
  assert.equal(empty.status, "blocked");
  assert.equal(empty.phase4Status, "blocked");

  for (const incomplete of [
    [{ expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] }, { expectedStatus: "skipped", status: "skipped", results: [{ status: "skipped" }] }],
    [{ expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] }, { expectedStatus: "passed", status: "expected", results: [] }],
    [{ expectedStatus: "passed", status: "expected", results: [{ status: "passed" }] }, { expectedStatus: "passed", status: "skipped", results: [{ status: "skipped" }] }],
    [{ expectedStatus: "passed", status: "flaky", results: [{ status: "failed" }, { status: "passed" }] }],
    [{ expectedStatus: "passed", status: "expected", annotations: [{ type: "blocked", description: "Founder review pending." }], results: [{ status: "passed" }] }],
  ]) {
    const result = report(incomplete);
    assert.notEqual(result.status, "passed");
    assert.notEqual(result.phase4Status, "passed");
  }

  const failure = report([{ expectedStatus: "passed", status: "unexpected", results: [{ status: "failed" }] }]);
  assert.equal(failure.status, "failed");
  assert.equal(failure.phase4Status, "failed");
});

test("PDF inspection resolves per-page font maps with colliding glyph IDs", () => {
  const cmap = (hex) => `<< >>\nstream\n1 beginbfrange\n<0001> <0001> [<${hex}>]\nendbfrange\nendstream`;
  const ligatureCmap = "<< >>\nstream\n1 beginbfrange\n<0001> <0003> [<0024> <0066 0069> <0032>]\nendbfrange\nendstream";
  const objects = [
    "<< /Type /Page /Contents 2 0 R /Resources 3 0 R >>",
    "<< >>\nstream\nBT /F1 10 Tf [<000100020003>] TJ /F2 11 Tf [<0001>] TJ ET\nendstream",
    "<< /Font << /F1 4 0 R /F2 5 0 R >> >>",
    "<< /Type /Font /ToUnicode 6 0 R >>",
    "<< /Type /Font /ToUnicode 7 0 R >>",
    ligatureCmap,
    cmap("0032"),
    "<< /Type /Page /Contents 8 0 R /Resources 3 0 R >>",
  ];
  const pdf = Buffer.from("%PDF-1.4\n" + objects.map((body, i) =>
    `${i + 1} 0 obj\n${body}\nendobj\n`).join("") + "%%EOF\n");
  assert.deepEqual(inspectPdfBuffer(pdf).pagesText, ["$fi2 2", ""]);
});

test("Phase 3 launch options preserve pipeline headed mode and validated slow motion", () => {
  assert.deepEqual(phase3BrowserOptions({}, []), { headless: true });
  assert.deepEqual(phase3BrowserOptions({ QA_HEADED: "1", QA_SLOW_MO: "40" }, []), { headless: false, slowMo: 40 });
  assert.deepEqual(phase3BrowserOptions({}, ["--headed", "--slow-mo=60"]), { headless: false, slowMo: 60 });
  assert.throws(() => phase3BrowserOptions({ QA_SLOW_MO: "-1" }, []), /slow motion/u);
});

test("continuation register classifies every pinned requirement and preserves unrun application evidence", () => {
  const traceDir = resolve(repoRoot, "tests/automation/traceability");
  const original = JSON.parse(readFileSync(resolve(traceDir, "phase4-traceability.json"), "utf8"));
  const audited = JSON.parse(readFileSync(resolve(traceDir, "phase4-assertion-audit.json"), "utf8"));
  const allowed = new Set(["Complete automated assertion coverage", "Partial", "Manual-only", "External", "Deferred", "Missing"]);
  for (const [rows, expected, key] of [
    [audited.requirements, original.requirements, "requirementId"],
    [audited.workbookCases, original.cases, "testCaseId"],
    [audited.exploratoryScenarioLinks, original.plannedAdditionalScenarios, "id"],
  ]) {
    assert.deepEqual(rows.map((row) => row.id), expected.map((row) => row[key]));
    for (const row of rows) {
      assert.ok(allowed.has(row.coverage), row.id + " must have a reviewed classification");
      const retainedR05bEvidence = row.id === "RT13"
        && row.execution === "R05-B: Phase 3 PC21..PC32 runtime matrix passed 48/48 cases. Full Phase 1–4 automation was not run.";
      const completedR05cScenario = ["IQ-P4-E2E-TC016", "IQ-P4-REG-TC009", "IQ-P4-REG-TC010", "IQ-P4-REG-TC011"].includes(row.id)
        && row.execution.startsWith("Passed headed and headless: r05-c-j-");
      if (retainedR05bEvidence) assert.match(row.execution, /Full Phase 1–4 automation was not run\./u);
      else if (completedR05cScenario) assert.match(row.execution, /^Passed headed and headless: r05-c-j-/u);
      else assert.equal(row.execution, "Not Run", row.id + " must retain the application execution restriction");
      assert.ok(row.assessment?.length, row.id + " must describe the assertion or gap");
      if (row.coverage === "Complete automated assertion coverage") assert.ok(row.candidateTests.length, row.id);
    }
  }
  for (const id of ["IE34", "IE47", "SQ24"]) {
    assert.ok(["Manual-only", "External"].includes(audited.requirements.find((r) => r.id === id).coverage));
  }
  const priority = audited.requirements.filter((r) => r.priority);
  const mandatory = audited.workbookCases.filter((r) => {
    const number = /^IQ-P4-E2E-TC(\d{3})$/u.exec(r.id)?.[1];
    return number !== undefined && Number(number) <= original.summary.e2eJourneysCount;
  });
  assert.equal(priority.length, 61);
  assert.equal(mandatory.length, original.summary.e2eJourneysCount);

  for (const [key, rows] of [
    ["continuationCoverage", audited.requirements],
    ["priorityCoverage", priority],
    ["workbookCoverage", audited.workbookCases],
    ["mandatoryJourneyCoverage", mandatory],
    ["supplementalCoverage", audited.exploratoryScenarioLinks],
  ]) {
    const counts = {};
    for (const { coverage } of rows) counts[coverage] = (counts[coverage] ?? 0) + 1;
    assert.deepEqual(audited.counts[key], counts, key);
  }

  assert.deepEqual(original.releaseGates.map((r) => r.id),
    Array.from({ length: 10 }, (_, i) => "DEF-" + String(i + 1).padStart(2, "0")));
});
