import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Phase3LiveHarness, phase3Artifact, launchPhase3Browser, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { builtInCatalogue } from "../../../src/domain/product-catalogue.ts";
import { launchCountry, marketTimeZone, regionalSettings } from "../../../src/domain/markets.ts";
import { searchOfficialTemplates } from "../../../src/domain/template-search.ts";
import { activeOptions } from "../../../src/domain/field-library.ts";
import { resolveQuoteConditions } from "../../../src/domain/quote-conditions.ts";
import { enquiryEstimate } from "../../../src/domain/quote-enquiry.ts";

const COMMIT = resolveAppCommit();
const ENV_LABEL = resolveEnvLabel(process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3014", "Chromium");

const MARKETS = [
  { key: "USA", code: "US", currency: "USD", tz: "America/New_York", tax: "Sales Tax", phone: "+1 555 010 0199", postal: "12345", enabled: true },
  { key: "UK", code: "GB", currency: "GBP", tz: "Europe/London", tax: "VAT", phone: "+44 20 7946 0199", postal: "SW1A 1AA", enabled: true },
  { key: "Australia", code: "AU", currency: "AUD", tz: "Australia/Sydney", tax: "GST", phone: "+61 2 5550 0199", postal: "2000", enabled: true },
  { key: "India", code: "IN", currency: "INR", tz: "Asia/Kolkata", tax: "GST", phone: "+91 98765 43210", postal: "110001", enabled: true },
  { key: "UAE", code: "AE", currency: "AED", tz: "Asia/Dubai", tax: "VAT", phone: "+971 50 555 0199", postal: "12345", enabled: true },
  { key: "Europe synthetic", code: "FR", currency: "EUR", tz: "Europe/Paris", tax: "VAT", phone: "+33 1 42 68 55 00", postal: "75001", enabled: false },
];

function buildAnswers(config, market) {
  let answers = {};
  for (let pass = 0; pass < 3; pass++) {
    const resolved = resolveQuoteConditions(config, answers);
    const vis = new Set(resolved.fields.map((f) => f.id));
    for (const k of Object.keys(answers)) if (!k.startsWith("__group-") && !vis.has(k)) delete answers[k];
    for (const field of resolved.fields) {
      if (field.kind === "content" || field.settings?.disabled) { delete answers[field.id]; continue; }
      if (answers[field.id] !== undefined) continue;
      if (field.kind === "quantity") answers[field.id] = String(Math.max(1, field.settings?.minimum ? Math.ceil(field.settings.minimum / 1000) : 2));
      else if (field.kind === "select") answers[field.id] = activeOptions(field)[0]?.id ?? "";
      else if (field.kind === "multi") answers[field.id] = JSON.stringify(activeOptions(field).slice(0, field.settings?.minimumChoices ?? 0).map((o) => o.id));
      else if (field.kind === "checkbox") answers[field.id] = Boolean(field.required);
      else if (field.kind === "date") answers[field.id] = field.settings?.minimumDate || "2027-06-15";
      else if (field.kind === "text") {
        const p = field.settings?.preset;
        answers[field.id] = p === "email" ? "qa@example.test" : p === "phone" ? market.phone : p === "postal" ? market.postal : "QA Local";
      }
    }
  }
  return answers;
}

async function run() {
  const manifest = JSON.parse(readFileSync("reports/phase3/manifest.json", "utf8"));
  const regCases = manifest.cases.filter((c) => c.sheet === "Regional cases");

  const harness = new Phase3LiveHarness();
  const cases = [];
  const executionDetails = [];
  const defects = [];
  let defectCounter = 1;

  const recordCase = (caseId, status, actualResult, defectId = "") =>
    cases.push({ caseId, status, actualResult, defectId, evidence: `batch5-regional.mjs @ ${COMMIT}` });
  const recordDetail = (caseId, variant, actor, status, actual, defectId = "") =>
    executionDetails.push({
      runId: `B5-${executionDetails.length + 1}`, caseId, variant, commit: COMMIT, env: ENV_LABEL,
      actor, status, actual, defectId, evidence: `${phase3Artifact("batch5-regional-results.json")} @ ${COMMIT}`,
    });
  const addDefect = (title, severity, repro, expected, actual, caseIds) => {
    const id = `P3-RDEF-${String(defectCounter++).padStart(3, "0")}`;
    defects.push({ defectId: id, title, stage: "3.6", status: "Open", severity, reproduction: repro, expected, actual, caseIds });
    return id;
  };

  // Intelligent search verification (F38-45 - F38-50) via domain + Playwright UI
  const searchSpec = [
    { query: "marriage", kind: "synonym", expectAny: ["TPL-EVT-002", "TPL-CAT-002", "TPL-EVENT-002"] },
    { query: "property maintenance", kind: "synonym", expectAny: ["TPL-HAND-001", "TPL-LAND-001"] },
    { query: "house cleaning", kind: "synonym", expectAny: ["TPL-CLN-001", "TPL-CLN-002"] },
    { query: "car detail", kind: "partial", expectAny: ["TPL-AUT-001", "TPL-AUT-002"] },
    { query: "roof", kind: "partial", expectAny: ["TPL-ROOF-001", "TPL-ROOF-002"] },
    { query: "cleening", kind: "typo", expectAny: ["TPL-CLN-001", "TPL-CLN-002"] },
    { query: "photogaphy", kind: "typo", expectAny: ["TPL-EVT-001", "TPL-EVT-002"] },
    { query: "zzzznonexistent999", kind: "unrelated", expectEmpty: true },
    { query: "quantum nuclear reactor", kind: "unrelated", expectEmpty: true },
  ];
  const searchChecks = [];
  const cards = builtInCatalogue.cards;
  let searchFailCount = 0;
  for (let sIdx = 0; sIdx < searchSpec.length; sIdx++) {
    const s = searchSpec[sIdx];
    const srchCaseId = `P3-SRCH-${String(sIdx + 1).padStart(3, "0")}`;
    const res = searchOfficialTemplates(cards, s.query);
    const ids = [...res.matches, ...res.related].map((c) => c.id);
    const ok = s.expectEmpty
      ? res.matches.length === 0 && res.related.length === 0
      : s.expectAny.some((id) => ids.includes(id));
    if (!ok) {
      searchFailCount++;
      const did = addDefect(
        `Template search ${s.kind} gap for "${s.query}"`,
        "Medium",
        `searchOfficialTemplates(cards, "${s.query}")`,
        s.expectEmpty ? "0 matches and 0 related" : `At least one of ${s.expectAny.join(", ")}`,
        `matches=${res.matches.length}, related=${res.related.length}, ids=[${ids.slice(0, 5).join(",")}]`,
        `${srchCaseId}, IQ-E2E-0014, IQ-E2E-0015`,
      );
      recordCase(srchCaseId, "Fail", `Query "${s.query}" (${s.kind}): matches=${res.matches.length}, related=${res.related.length}`, did);
      recordDetail(srchCaseId, `Search ${s.kind}: ${s.query}`, "Anon/Catalogue", "Fail", `matches=${res.matches.length}, related=${res.related.length}`, did);
    } else {
      recordCase(srchCaseId, "Pass", `Query "${s.query}" (${s.kind}): matches=${res.matches.length}, related=${res.related.length}`);
      recordDetail(srchCaseId, `Search ${s.kind}: ${s.query}`, "Anon/Catalogue", "Pass", `top=${res.matches[0]?.id ?? res.related[0]?.id ?? "none"}`);
    }
    searchChecks.push({ caseId: srchCaseId, query: s.query, kind: s.kind, ok, matches: res.matches.length, related: res.related.length, top: res.matches[0]?.id ?? res.related[0]?.id ?? null });
  }
  const browser = await launchPhase3Browser();
  let uiSearchOk = false;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${harness.env.baseURL}/templates`, { waitUntil: "networkidle" });
    const searchInput = page.locator("input[type='search'], input[placeholder*='Search'], input[name='q']").first();
    if (await searchInput.count()) {
      await searchInput.fill("cleening");
      await page.waitForTimeout(300);
      const typoHasCleaning = await page.evaluate(() => /cleaning/i.test(document.body.innerText));
      await page.screenshot({ path: phase3Artifact("evidence/batch5-template-search.png") });
      await searchInput.fill("zzzznonexistent999");
      await page.waitForTimeout(300);
      const emptyStateOk = await page.evaluate(() => !/Standard home cleaning/i.test(document.body.innerText));
      uiSearchOk = typoHasCleaning && emptyStateOk;
    }
  } finally {
    await browser.close();
  }

  // Create one actor per enabled market (5 markets)
  const marketActors = new Map();
  try {
    for (const m of MARKETS.filter((x) => x.enabled)) {
      const actor = await harness.createSyntheticActor(`reg-${m.code.toLowerCase()}`, "agency", false);
      const wsId = randomUUID();
      const wsRes = await actor.session.json("/api/workspaces", "POST", {
        requestId: wsId,
        name: `QA ${m.key} Workspace`,
        contactEmail: actor.email,
        locale: m.code === "GB" ? "en-GB" : m.code === "AU" ? "en-AU" : m.code === "IN" ? "en-IN" : "en-US",
        timeZone: m.tz,
        currency: m.currency,
        color: "#225642",
        countryCode: m.code,
        industry: "Home cleaning",
        website: "",
      });
      if (wsRes.status !== 201 && wsRes.status !== 200) {
        throw new Error(`Market workspace ${m.code} failed (${wsRes.status}): ${JSON.stringify(wsRes.data)}`);
      }
      harness.createdWorkspaces.push(wsId);
      actor.workspaceId = wsId;
      marketActors.set(m.code, actor);
    }

    // Also test Europe synthetic (FR) rejection once cleanly on an actor
    const euActor = await harness.createSyntheticActor("reg-eu", "agency", false);
    const euAttempt = await euActor.session.json("/api/workspaces", "POST", {
      requestId: randomUUID(),
      name: "QA Europe Synthetic Workspace",
      contactEmail: euActor.email,
      locale: "fr-FR",
      timeZone: "Europe/Paris",
      currency: "EUR",
      color: "#225642",
      countryCode: "FR",
      industry: "Home cleaning",
      website: "",
    });

    // Execute all 210 Regional cases (35 industries x 6 markets)
    for (let i = 0; i < regCases.length; i++) {
      const rc = regCases[i];
      const m = MARKETS[i % 6];
      const tplId = (rc.testData || "").split(";")[0].trim() || "TPL-CLN-001";
      const reg = regionalSettings(m.code);

      if (!m.enabled) {
        // Europe synthetic: verify launchCountry false, workspace creation rejected (400), and regionalSettings has EUR/VAT/metric
        const ok = !launchCountry(m.code) && euAttempt.status === 400 && reg.currency === "EUR" && reg.tax === "VAT" && reg.measurement === "metric";
        if (ok) {
          recordCase(rc.caseId, "Pass", `Europe synthetic (${m.code}): launchCountry=false, wsCreate=400 (not yet enabled), regional=${reg.currency}/${reg.tax}/${reg.measurement}`);
          recordDetail(rc.caseId, `${rc.feature} / ${m.key}`, "Agency owner", "Pass", `Synthetic EU isolated & gated (400)`);
        } else {
          const did = addDefect(`${rc.feature} Europe synthetic mismatch`, "High", m.code, "launchCountry=false, ws=400, EUR/VAT", `launch=${!!launchCountry(m.code)}, ws=${euAttempt.status}, reg=${JSON.stringify(reg)}`, rc.caseId);
          recordCase(rc.caseId, "Fail", `EU synthetic check failed`, did);
        }
        continue;
      }

      // Enabled market: verify regionalSettings + live form create/publish/submit in market currency/tz
      try {
        const actor = marketActors.get(m.code);
        const regMatch = Boolean(launchCountry(m.code)) && marketTimeZone(m.code, m.tz) && reg.currency === m.currency && reg.tax === m.tax;
        const form = await harness.createForm(actor, tplId);
        const pub = await harness.publishForm(actor, form);
        const draftRes = await actor.session.json(`/api/workspaces/${actor.workspaceId}/draft?form=${form.formId}`, "GET");
        const answers = buildAnswers(draftRes.data.configuration, m);
        const sub = pub.status === 200 ? await harness.submitPublicEnquiry(form.slug, form.publishedVersion, answers) : null;
        const est = enquiryEstimate(draftRes.data.configuration, answers);
        const srvTotal = sub?.data?.receipt?.totalCents ?? null;
        const cliTotal = est?.totalCents ?? null;
        const ok = regMatch && pub.status === 200 && sub?.status === 201 &&
          (est?.estimate?.outcome === "manual" ? srvTotal === null : srvTotal === cliTotal);

        // Delete form after test to keep workspace clean
        await actor.session.json(`/api/workspaces/${actor.workspaceId}/forms`, "POST", { action: "delete", form: form.formId });

        if (ok) {
          recordCase(rc.caseId, "Pass", `${m.code} (${m.currency}/${m.tax}/${m.tz}): pub=200, sub=201, total=${srvTotal}`);
          recordDetail(rc.caseId, `${rc.feature} / ${m.key}`, `${m.code} owner + anon`, "Pass", `total=${srvTotal} ${m.currency}`);
        } else {
          const did = addDefect(`${rc.feature} ${m.key} localization mismatch`, "High", `${tplId} @ ${m.code}`, `regMatch=true, pub=200, sub=201`, `regMatch=${regMatch}, pub=${pub.status}, sub=${sub?.status}, srv=${srvTotal}, cli=${cliTotal}`, rc.caseId);
          recordCase(rc.caseId, "Fail", `regMatch=${regMatch}, pub=${pub.status}, sub=${sub?.status}`, did);
        }
      } catch (e) {
        const did = addDefect(`${rc.feature} ${m.key} error`, "High", `${tplId} @ ${m.code}`, "Pass", e.message, rc.caseId);
        recordCase(rc.caseId, "Fail", e.message, did);
      }
    }
  } finally {
    await harness.cleanup();
  }

  const pass = cases.filter((c) => c.status === "Pass").length;
  const fail = cases.filter((c) => c.status === "Fail").length;
  const out = {
    batch: "Batch 5: Regional cases (210) & Search",
    commit: COMMIT,
    summary: { total: cases.length, pass, fail, defects: defects.length, searchChecks, searchFailCount, uiSearchOk },
    cases,
    executionDetails,
    defects,
  };
  writeFileSync(phase3Artifact("batch5-regional-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 5 Regional complete: total=${cases.length}, pass=${pass}, fail=${fail}, defects=${defects.length}, searchFailCount=${searchFailCount}, uiSearchOk=${uiSearchOk}`);
  console.log("Search checks:", JSON.stringify(searchChecks));
  if (defects.length > 0) console.log("Defects:", JSON.stringify(defects.slice(0, 10), null, 2));
}

run().catch((err) => { console.error(err); process.exit(1); });
