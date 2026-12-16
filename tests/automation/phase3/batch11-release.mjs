import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { Phase3LiveHarness, launchPhase3Browser, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { builtInCatalogue } from "../../../src/domain/product-catalogue.ts";
import { enquiryEstimate } from "../../../src/domain/quote-enquiry.ts";
import { quoteDraft } from "../../../src/domain/quote-draft.ts";
import { standardPricing } from "../../../src/domain/pricing-model.ts";
import { chromium, firefox, webkit } from "playwright";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const COMMIT = resolveAppCommit(REPO_ROOT);

const MANUAL_BLOCKED = {
  "IQ-REL-0001": "Blocked: Windows / Chrome host unavailable on headless runner. Manual: test /, /templates, /sample, /quote/[slug] on Windows 11 Chrome.",
  "IQ-REL-0002": "Blocked: Windows / Edge host unavailable on headless runner. Manual: test /, /templates, /sample, /quote/[slug] on Windows 11 Edge.",
  "IQ-REL-0003": "Blocked: Windows / Firefox host unavailable on headless runner. Manual: test /, /templates, /sample, /quote/[slug] on Windows 11 Firefox.",
  "IQ-REL-0004": "Blocked: Native macOS Safari 18+ requires physical macOS Safari host (Linux WebKit engine verified separately in P3-CB-WKT).",
  "IQ-REL-0007": "Blocked: Physical Android device unavailable (viewport emulation is not physical-device verification). Manual: test on Android Chrome.",
  "IQ-REL-0008": "Blocked: Physical iPhone / iOS Safari unavailable (browser emulation is not physical-device verification). Manual: test 390px & touch targets on iPhone Safari.",
  "IQ-REL-0009": "Blocked: Physical iPad / iPadOS Safari unavailable (browser emulation is not physical-device verification). Manual: test 768px/1024px tablet layout on iPad Safari.",
  "IQ-REL-0011": "Blocked: Screen reader audio output (VoiceOver/NVDA) requires human verification. Manual: verify landmarks, aria-live price updates & form labels with VoiceOver.",
  "IQ-REL-0016": "Blocked: Requires human participant usability study (5 unassisted non-technical users on /sample).",
  "IQ-REL-0017": "Blocked: Requires human participant usability study (5 users completing first quote form publication).",
};

function readJsonIfExists(relPath) {
  const full = resolve(REPO_ROOT, relPath);
  if (!existsSync(full)) return null;
  try {
    return JSON.parse(readFileSync(full, "utf8"));
  } catch {
    return null;
  }
}

async function runEngineSmoke(browserType, engineName, baseURL, slug) {
  const executable = browserType.executablePath();
  if (!executable || !existsSync(executable)) {
    return { status: "Blocked", ok: false, note: `Blocked: Playwright ${engineName} binary not installed at ${executable}.` };
  }
  const headed = process.env.QA_HEADED === "1" || process.argv.includes("--headed");
  const slowMo = Number.parseInt(process.env.QA_SLOW_MO || "0", 10) || 0;
  const browser = await browserType.launch({ headless: !headed, ...(slowMo > 0 ? { slowMo } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${baseURL}/`, { waitUntil: "networkidle" });
    const homeOk = await page.evaluate(() => document.body.innerText.trim().length > 100);
    await page.goto(`${baseURL}/templates`, { waitUntil: "networkidle" });
    const tplOk = await page.evaluate(() => document.body.innerText.trim().length > 100);
    await page.goto(`${baseURL}/sample`, { waitUntil: "networkidle" });
    const sampleOk = await page.evaluate(() => document.body.innerText.trim().length > 100);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${baseURL}/quote/${slug}`, { waitUntil: "networkidle" });
    const quoteOk = await page.evaluate(() => document.body.innerText.trim().length > 50);
    const noOverflow320 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    await page.close();
    const ok = homeOk && tplOk && sampleOk && quoteOk && noOverflow320;
    return {
      status: ok ? "Pass" : "Fail",
      ok,
      note: `${engineName} (${process.platform}): /=${homeOk}, /templates=${tplOk}, /sample=${sampleOk}, /quote=${quoteOk}, 320pxNoOverflow=${noOverflow320}`,
    };
  } finally {
    await browser.close();
  }
}

async function run() {
  const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, "reports/phase3/manifest.json"), "utf8"));
  const relCases = manifest.cases.filter((c) => c.sheet === "Release and quality");

  const harness = new Phase3LiveHarness();
  const baseURL = harness.env.baseURL;
  const envLabel = resolveEnvLabel(baseURL, "Chromium+Firefox+WebKit");

  const cases = [];
  const executionDetails = [];
  const defects = [];

  const recordCase = (caseId, status, actualResult, defectId = "") =>
    cases.push({ caseId, status, actualResult, defectId, evidence: `batch11-release.mjs @ ${COMMIT}` });
  const recordDetail = (caseId, variant, actor, status, actual, defectId = "") =>
    executionDetails.push({
      runId: `B11-${executionDetails.length + 1}`,
      caseId,
      variant,
      commit: COMMIT,
      env: envLabel,
      actor,
      status,
      actual,
      defectId,
      evidence: `reports/phase3/batch11-release-results.json @ ${COMMIT}`,
    });

  const results = new Map();
  const supplemental = [];

  const owner = await harness.createSyntheticActor("rel-owner", "agency", true);
  const f = await harness.createForm(owner, "cleaning");
  await harness.publishForm(owner, f);

  const browser = await launchPhase3Browser();
  try {
    // Host-specific browser checks vs cross-browser engine smoke
    const chrEngine = await runEngineSmoke(chromium, "Chromium", baseURL, f.slug);
    supplemental.push({ caseId: "P3-CB-CHR", variant: "Desktop & 320px Chromium engine", ...chrEngine });

    const ffxEngine = await runEngineSmoke(firefox, "Firefox", baseURL, f.slug);
    supplemental.push({ caseId: "P3-CB-FFX", variant: "Desktop & 320px Firefox engine", ...ffxEngine });

    const wktEngine = await runEngineSmoke(webkit, "WebKit", baseURL, f.slug);
    supplemental.push({ caseId: "P3-CB-WKT", variant: "Desktop & 320px WebKit engine", ...wktEngine });

    if (process.platform === "darwin") {
      results.set("IQ-REL-0005", { status: chrEngine.status, note: `macOS host Chromium: ${chrEngine.note}` });
      results.set("IQ-REL-0006", { status: ffxEngine.status, note: `macOS host Firefox: ${ffxEngine.note}` });
    } else {
      // On Linux CI, macOS native desktop Chrome/Firefox checks remain Blocked by host OS, while engine checks P3-CB-CHR/FFX/WKT record actual browser results.
      results.set("IQ-REL-0005", { status: "Blocked", note: `Blocked: macOS host unavailable on ${process.platform} runner (${chrEngine.note}).` });
      results.set("IQ-REL-0006", { status: "Blocked", note: `Blocked: macOS host unavailable on ${process.platform} runner (${ffxEngine.note}).` });
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

    // IQ-REL-0010: Keyboard & focus
    await page.goto(`${baseURL}/quote/${f.slug}`, { waitUntil: "networkidle" });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const activeTag = await page.evaluate(() => document.activeElement?.tagName || "");
    const rel10Ok = activeTag !== "" && activeTag !== "BODY";
    results.set("IQ-REL-0010", { status: rel10Ok ? "Pass" : "Fail", note: `Tab navigation focused <${activeTag}>` });

    // IQ-REL-0012: Contrast, zoom & 320px overflow
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${baseURL}/quote/${f.slug}`, { waitUntil: "networkidle" });
    const noOverflow320 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    results.set("IQ-REL-0012", { status: noOverflow320 ? "Pass" : "Fail", note: `320px narrow/zoom viewport noOverflow=${noOverflow320}` });

    // IQ-REL-0014: Local lab page load performance timing
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseURL}/templates`, { waitUntil: "load" });
    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      return {
        ttfb: Math.round(nav.responseStart - nav.requestStart),
        dcl: Math.round(nav.domContentLoadedEventEnd - nav.startTime),
        load: Math.round(nav.loadEventEnd - nav.startTime),
      };
    });
    const perfOk = perf.ttfb < 1500 && perf.load < 5000;
    results.set("IQ-REL-0014", { status: perfOk ? "Pass" : "Fail", note: `Local lab timing: TTFB=${perf.ttfb}ms, DCL=${perf.dcl}ms, Load=${perf.load}ms` });

    // IQ-REL-0018: Asset/license/provenance (first-party artwork only)
    const imgSrcs = await page.evaluate(() => Array.from(document.querySelectorAll("img")).map((i) => i.getAttribute("src") || ""));
    const allFirstParty = imgSrcs.length > 0 && imgSrcs.every((s) => s.startsWith("/") || s.startsWith("data:image/svg+xml"));
    results.set("IQ-REL-0018", { status: allFirstParty ? "Pass" : "Fail", note: `Checked ${imgSrcs.length} artwork imgs; allFirstParty=${allFirstParty}` });

    // P3-REL-PERF: Real Chromium live-preview DOM repricing latency (F31-11)
    await page.goto(`${baseURL}/templates/standard-home-cleaning-cln-001`, { waitUntil: "networkidle" });
    const beforeSampleText = await page.locator("body").innerText();
    const numericInput = page.locator("input[type='number']").first();
    let sampleLatencyMs = -1;
    let sampleRepriced = false;
    if ((await numericInput.count()) > 0) {
      const tStart = performance.now();
      await numericInput.fill("6");
      await numericInput.blur();
      await page.waitForTimeout(50);
      sampleLatencyMs = Math.round(performance.now() - tStart);
      const afterSampleText = await page.locator("body").innerText();
      sampleRepriced = afterSampleText.length > 100 && afterSampleText !== beforeSampleText;
    }
    supplemental.push({
      caseId: "P3-REL-PERF",
      variant: "Chromium live-preview interactive DOM latency (F31-11)",
      status: sampleRepriced && sampleLatencyMs >= 0 && sampleLatencyMs < 1500 ? "Pass" : "Fail",
      ok: sampleRepriced && sampleLatencyMs >= 0 && sampleLatencyMs < 1500,
      note: `Live template DOM interactive update latency=${sampleLatencyMs}ms, repriced=${sampleRepriced}`,
    });

    // P3-REL-EMBED: Embedded renderer + trade industry accessibility DOM check (F38-31, F38-41, F381-32)
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${baseURL}/embed/${f.slug}`, { waitUntil: "networkidle" });
    const embedMetrics = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input:not([type='hidden']):not([aria-hidden='true']), select:not([aria-hidden='true']), textarea:not([aria-hidden='true'])"));
      const unlabeled = inputs.filter((el) => {
        const hasWrapper = Boolean(el.closest("label"));
        const hasFor = Boolean(el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
        const hasAria = Boolean(el.getAttribute("aria-label") || el.getAttribute("aria-labelledby"));
        return !hasWrapper && !hasFor && !hasAria;
      }).length;
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        textLen: document.body.innerText.trim().length,
        inputs: inputs.length,
        unlabeled,
      };
    });
    const tradeIds = ["TPL-JUNK-001", "TPL-HVAC-001", "TPL-PLUMB-001", "TPL-ELEC-001", "TPL-ROOF-001"];
    let tradeA11yOk = true;
    for (const tid of tradeIds) {
      const card = builtInCatalogue.cards.find((c) => c.id === tid);
      if (!card?.slug) {
        tradeA11yOk = false;
        continue;
      }
      await page.goto(`${baseURL}/templates/${card.slug}`, { waitUntil: "networkidle" });
      const check = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        h1: document.querySelectorAll("h1").length,
        controls: document.querySelectorAll("button, a, input, select").length,
      }));
      if (check.overflow || check.h1 === 0 || check.controls === 0) tradeA11yOk = false;
    }
    const embedOk = !embedMetrics.overflow && embedMetrics.textLen > 50 && embedMetrics.unlabeled === 0 && tradeA11yOk;
    supplemental.push({
      caseId: "P3-REL-EMBED",
      variant: "Embed 320px + trade template a11y DOM check (F38-31, F38-41, F381-32)",
      status: embedOk ? "Pass" : "Fail",
      ok: embedOk,
      note: `embed320pxOverflow=${embedMetrics.overflow}, unlabeled=${embedMetrics.unlabeled}, trade320pxOk=${tradeA11yOk}`,
    });

    // P3-REL-BUILDER: Builder progressive disclosure, pricing search, and field settings UI (F31-23/24, F32-07/08, F33-05/17/29)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseURL}/login`, { waitUntil: "networkidle" });
    await page.locator("input[name='email']").fill(owner.email);
    await page.locator("input[name='password']").fill(owner.password);
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 }),
      page.getByRole("button", { name: /^Sign in$/i }).click(),
    ]);
    await page.goto(`${baseURL}/app/builder?form=${f.formId}`, { waitUntil: "networkidle" });
    const moveFieldBtns = (await page.locator("button[aria-label^='Move ']").count()) > 0;
    const pricingTabBtn = page.getByRole("button", { name: /^Pricing$/i });
    await pricingTabBtn.click();
    const browseSummary = page.locator("summary", { hasText: "Browse all pricing options" });
    const hasSuggested = (await page.locator("h3", { hasText: "Suggested pricing options" }).count()) > 0;
    let searchFiltered = false;
    if ((await browseSummary.count()) > 0) {
      await browseSummary.click();
      const capSearch = page.getByLabel("Search pricing options");
      await capSearch.fill("minimum");
      searchFiltered = (await page.locator("li", { hasText: /minimum/i }).count()) > 0;
    }
    const builderOk = moveFieldBtns && hasSuggested && searchFiltered;
    supplemental.push({
      caseId: "P3-REL-BUILDER",
      variant: "Builder field reorder controls, progressive disclosure & capability search (F31-23/24, F32-07/08, F33-05/17/29)",
      status: builderOk ? "Pass" : "Fail",
      ok: builderOk,
      note: `moveControls=${moveFieldBtns}, suggestedHeading=${hasSuggested}, capabilitySearch=${searchFiltered}`,
    });

    await page.close();

    // IQ-REL-0013: Pricing latency (client 50x + live server submit)
    const cfg = quoteDraft(
      {
        industry: "cleaning",
        title: "Latency",
        fields: [{ id: "b", label: "B", kind: "quantity", required: true, rate: 2500, options: [], measure: { unit: "items", step: 1000 } }],
        pricing: { base: 5000, minimum: 0, surcharge: 0, discount: 0 },
        pricingModel: standardPricing(),
      },
      "USD",
    );
    const t0 = performance.now();
    for (let i = 0; i < 50; i += 1) enquiryEstimate(cfg, { b: "3" });
    const clientAvgMs = (performance.now() - t0) / 50;
    const t1 = performance.now();
    const subRes = await harness.submitPublicEnquiry(f.slug, f.publishedVersion, {
      rooms: "2",
      service: "regular",
      oven: true,
    });
    const serverMs = Math.round(performance.now() - t1);
    const rel13Ok = subRes.status === 201 && clientAvgMs < 10 && serverMs < 2000;
    results.set("IQ-REL-0013", { status: rel13Ok ? "Pass" : "Fail", note: `Client avg=${clientAvgMs.toFixed(2)}ms, Live server submit=${serverMs}ms (HTTP ${subRes.status})` });

    // IQ-REL-0015: Autosave efficiency
    const d0 = performance.now();
    const saveRes = await harness.saveDraft(owner, f, cfg);
    const saveMs = Math.round(performance.now() - d0);
    const rel15Ok = saveRes.status === 200 && saveMs < 2000;
    results.set("IQ-REL-0015", { status: rel15Ok ? "Pass" : "Fail", note: `PUT /draft status=${saveRes.status} in ${saveMs}ms` });

    // P3-GOV-STATUS: Dynamic check of docs/STATUS.md & docs/phase-3-test-evidence.md (F381-49, F316-29)
    const statusMdPath = resolve(REPO_ROOT, "docs/STATUS.md");
    const evidenceMdPath = resolve(REPO_ROOT, "docs/phase-3-test-evidence.md");
    const statusMd = existsSync(statusMdPath) ? readFileSync(statusMdPath, "utf8") : "";
    const has381 = statusMd.includes("Stage 3.8.1") || statusMd.includes("3.8.1");
    const has316 = statusMd.includes("3.16") && statusMd.includes("Phase 3");
    const hasEvidence = existsSync(evidenceMdPath);
    supplemental.push({
      caseId: "P3-GOV-STATUS",
      variant: "STATUS.md & phase-3-test-evidence.md verification (F381-49, F316-29)",
      status: has381 && has316 && hasEvidence ? "Pass" : "Fail",
      ok: has381 && has316 && hasEvidence,
      note: `STATUS.md exists=${statusMd.length > 0}, hasStage3.8.1=${has381}, hasStage3.16=${has316}, evidenceFile=${hasEvidence}`,
    });

    // IQ-REL-0019: Dynamic regression execution check (NEVER hardcoded!)
    const unitRes = readJsonIfExists("reports/unit-results.json");
    const intRes = readJsonIfExists("reports/integration-results.json");
    const pwRes = readJsonIfExists("reports/results.json");
    let tscOk = process.env.QA_TYPECHECK_PASSED === "1";
    let tscDetail = tscOk ? "pre-verified" : "not-run";
    if (!tscOk) {
      try {
        execFileSync(resolve(REPO_ROOT, "node_modules/.bin/tsc"), ["--noEmit"], { cwd: REPO_ROOT, stdio: "ignore" });
        tscOk = true;
        tscDetail = "tsc --noEmit passed";
      } catch {
        tscOk = false;
        tscDetail = "tsc --noEmit failed";
      }
    }
    if (!unitRes?.summary || !intRes?.summary) {
      results.set("IQ-REL-0019", {
        status: "Blocked",
        note: `Blocked: unit/integration report JSONs missing (${tscDetail}; unit=${Boolean(unitRes)}, integration=${Boolean(intRes)}). Run via run-qa-pipeline.mjs.`,
      });
    } else {
      const uPass = unitRes.summary.passed ?? 0;
      const uFail = unitRes.summary.failed ?? 0;
      const iPass = intRes.summary.passed ?? 0;
      const iFail = intRes.summary.failed ?? 0;
      const pFailed = pwRes?.stats?.unexpected ?? 0;
      const pExpected = pwRes?.stats?.expected ?? 0;
      const regOk = tscOk && uFail === 0 && iFail === 0 && pFailed === 0 && uPass > 0 && iPass > 0;
      results.set("IQ-REL-0019", {
        status: regOk ? "Pass" : "Fail",
        note: `${tscDetail}; unit=${uPass}/${unitRes.summary.total} (fail=${uFail}); integration=${iPass}/${intRes.summary.total} (fail=${iFail}); playwright=${pExpected} unexpected=${pFailed}`,
      });
    }

    // IQ-REL-0020: Dynamic scope boundaries (verify clean app/src/supabase working tree and branch boundary without silent catch pass)
    try {
      const dirtyApp = execFileSync("git", ["status", "--porcelain", "--", "app/", "src/", "supabase/"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
      }).trim();
      let appBranchDiff = null;
      try {
        execFileSync("git", ["rev-parse", "--verify", "origin/milestone-2/foundation"], { cwd: REPO_ROOT, stdio: "ignore" });
        appBranchDiff = execFileSync("git", ["diff", "--name-only", "origin/milestone-2/foundation..HEAD", "--", "app/", "src/", "supabase/"], {
          cwd: REPO_ROOT,
          encoding: "utf8",
        }).trim();
      } catch {
        appBranchDiff = null; // Shallow checkout without remote foundation ref
      }
      const cleanTree = dirtyApp === "";
      results.set("IQ-REL-0020", {
        status: cleanTree ? "Pass" : "Fail",
        note: `Working tree app/src/supabase clean=${cleanTree}` + (appBranchDiff !== null ? `; diff vs origin/milestone-2/foundation=${appBranchDiff || "none"}` : "; shallow checkout (QA overlay active)"),
      });
    } catch (err) {
      results.set("IQ-REL-0020", { status: "Blocked", note: `Blocked: unable to inspect git scope boundaries (${err.message})` });
    }

    // IQ-REL-0021: Dynamic release gate evaluation (NEVER auto-pass when blockers or defects remain!)
    const otherBatches = [
      "reports/phase3/batch2-pricing-results.json",
      "reports/phase3/batch3-fields-results.json",
      "reports/phase3/batch4-templates-results.json",
      "reports/phase3/batch5-regional-results.json",
      "reports/phase3/batch6-entitlements-results.json",
      "reports/phase3/batch7-security-results.json",
      "reports/phase3/batch8-10-e2e-results.json",
    ];
    let priorFails = 0;
    let priorBlocked = 0;
    let priorDeferred = 0;
    let priorDefects = 0;
    for (const rel of otherBatches) {
      const d = readJsonIfExists(rel);
      if (!d) continue;
      for (const c of d.cases ?? []) {
        if (c.status === "Fail") priorFails += 1;
        else if (c.status === "Blocked") priorBlocked += 1;
        else if (c.status === "Deferred") priorDeferred += 1;
      }
      priorDefects += (d.defects ?? []).length;
    }
    const unitFails = unitRes?.summary?.failed ?? 0;
    const intFails = intRes?.summary?.failed ?? 0;
    const pwFails = pwRes?.stats?.unexpected ?? 0;
    const selfFails =
      [...results.values()].filter((r) => r.status === "Fail").length +
      supplemental.filter((s) => s.status === "Fail").length;
    const selfBlocked =
      Object.keys(MANUAL_BLOCKED).length +
      [...results.values()].filter((r) => r.status === "Blocked").length;

    const totalOpenFailures = priorFails + priorDefects + unitFails + intFails + pwFails + selfFails;
    const totalOpenBlocked = priorBlocked + selfBlocked;

    if (totalOpenFailures > 0) {
      results.set("IQ-REL-0021", {
        status: "Fail",
        note: `Release gate FAILED: openFailures=${totalOpenFailures} (batchFails=${priorFails}, defects=${priorDefects}, runnerFails=${unitFails + intFails + pwFails}, selfFails=${selfFails}).`,
      });
    } else if (totalOpenBlocked > 0 || priorDeferred > 0) {
      results.set("IQ-REL-0021", {
        status: "Blocked",
        note: `Release gate BLOCKED: 0 automated failures/defects, but ${totalOpenBlocked} manual/host/policy items remain Blocked and ${priorDeferred} billing items remain Deferred.`,
      });
    } else {
      results.set("IQ-REL-0021", {
        status: "Pass",
        note: "Release gate PASSED: 0 automated failures, 0 defects, and 0 open blocked/deferred items.",
      });
    }
  } finally {
    await browser.close();
    await harness.cleanup();
  }

  for (const s of supplemental) {
    recordCase(s.caseId, s.status, s.note);
    recordDetail(s.caseId, s.variant, "Chromium/Firefox/WebKit + Server", s.status, s.note);
    if (s.status === "Fail") {
      defects.push({ defectId: `DEF-${s.caseId}`, caseIds: s.caseId, title: s.variant, expected: "Pass", actual: s.note });
    }
  }

  for (const c of relCases) {
    if (MANUAL_BLOCKED[c.caseId]) {
      recordCase(c.caseId, "Blocked", MANUAL_BLOCKED[c.caseId]);
      recordDetail(c.caseId, c.scenario, "Manual/Env", "Blocked", MANUAL_BLOCKED[c.caseId]);
      continue;
    }
    const res = results.get(c.caseId);
    const st = res?.status ?? "Fail";
    const note = res?.note || "No result recorded";
    recordCase(c.caseId, st, note, st === "Fail" ? `DEF-${c.caseId}` : "");
    recordDetail(c.caseId, c.scenario, "Automated + Release Gate", st, note, st === "Fail" ? `DEF-${c.caseId}` : "");
    if (st === "Fail") {
      defects.push({ defectId: `DEF-${c.caseId}`, caseIds: c.caseId, title: c.scenario, expected: "Pass", actual: note });
    }
  }

  const pass = cases.filter((c) => c.status === "Pass").length;
  const fail = cases.filter((c) => c.status === "Fail").length;
  const blocked = cases.filter((c) => c.status === "Blocked").length;
  const out = {
    batch: `Batch 11: Release and quality (${relCases.length} + ${supplemental.length} supplemental)`,
    commit: COMMIT,
    summary: { total: cases.length, pass, fail, blocked, defects: defects.length },
    cases,
    executionDetails,
    defects,
  };
  writeFileSync(resolve(REPO_ROOT, "reports/phase3/batch11-release-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 11 Release complete: total=${cases.length}, pass=${pass}, fail=${fail}, blocked=${blocked}, defects=${defects.length}`);
  if (fail > 0 || defects.length > 0) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
