import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { assertSafeLocalTarget, loadQaEnvironment } from "../config/env.ts";
import {
  DEFAULT_PHASE4_SEED,
  calculateConversionRates,
  calculateItemizedQuotation,
  createSeededPrng,
  formatUsdCents,
} from "../helpers/financial-oracle.ts";
import { loadPhase4Traceability } from "../traceability/test-metadata.ts";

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

  const r1 = createSeededPrng(DEFAULT_PHASE4_SEED);
  const r2 = createSeededPrng(DEFAULT_PHASE4_SEED);
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
});

test("phase4 traceability manifest preserves 381 reqs, 122 Not Run cases, 61 priority reqs, HC17, DEF-01..DEF-10", () => {
  const manifest = loadPhase4Traceability(repoRoot);
  assert.ok(manifest);
  assert.equal(manifest.summary.totalRequirements, 381);
  assert.equal(manifest.summary.totalManualCases, 122);
  assert.equal(manifest.summary.e2eJourneysCount, 25);
  assert.equal(manifest.summary.priorPhaseRegressionCount, 12);
  assert.equal(manifest.summary.codexDispositionCounts.PriorityTotal, 61);
  assert.equal(manifest.summary.qaExecutionCounts["Not Run"], 122);
  assert.equal(manifest.releaseGates.length, 10);
  const hc17 = manifest.requirements.find((r) => r.requirementId === "HC17");
  assert.equal(hc17?.codexDisposition, "Unverified");
  assert.equal(hc17?.isHc17Priority, true);
  assert.ok(manifest.cases.every((c) => c.executionStatus === "Not Run"));
});

test("pipeline CLI --validate-selection rejects invalid scope, invalid batch, and zero Playwright tests", () => {
  const runner = resolve(repoRoot, "tests/automation/scripts/run-qa-pipeline.mjs");

  const badScope = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, QA_SCOPE: "invalid-phase" },
  });
  assert.notEqual(badScope.status, 0);

  const badBatch = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, QA_SCOPE: "phase4", QA_PHASE4_BATCH: "Z" },
  });
  assert.notEqual(badBatch.status, 0);

  const emptyGrep = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, QA_SCOPE: "phase4", QA_PW_GREP: "@definitely-nonexistent-tag-999" },
  });
  assert.notEqual(emptyGrep.status, 0);

  const validPhase4 = spawnSync(process.execPath, [runner, "--validate-selection"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, QA_SCOPE: "phase4", QA_PHASE4_BATCH: "all", QA_PW_GREP: "@all" },
  });
  assert.equal(validPhase4.status, 0, validPhase4.stderr);
  assert.match(validPhase4.stdout, /Discovery preflight passed:/u);
});
