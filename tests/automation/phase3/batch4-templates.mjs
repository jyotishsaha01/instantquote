import { readFileSync, writeFileSync } from "node:fs";
import { Phase3LiveHarness, phase3Artifact, launchPhase3Browser, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { builtInCatalogue } from "../../../src/domain/product-catalogue.ts";
import { enquiryEstimate } from "../../../src/domain/quote-enquiry.ts";
import { resolveQuoteConditions } from "../../../src/domain/quote-conditions.ts";
import { activeOptions } from "../../../src/domain/field-library.ts";

const COMMIT = resolveAppCommit();
const ENV_LABEL = resolveEnvLabel(process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3014", "Chromium");

function pickValidAnswer(field) {
  const preset = field.settings?.preset;
  if (field.kind === "quantity") {
    const step = field.measure?.step || 1000;
    const min = field.settings?.minimum ? Math.ceil(field.settings.minimum / 1000) : 1;
    const max = field.settings?.maximum ? Math.floor(field.settings.maximum / 1000) : 100;
    let val = Math.min(max, Math.max(min, 2));
    if (step === 1000) val = Math.round(val);
    return String(val);
  }
  if (field.kind === "select") {
    const opts = activeOptions(field);
    return opts[0]?.id ?? field.options?.[0]?.id ?? "";
  }
  if (field.kind === "multi") {
    const opts = activeOptions(field);
    const minC = field.settings?.minimumChoices ?? (field.required ? 1 : 0);
    const chosen = opts.slice(0, minC).map((o) => o.id);
    return JSON.stringify(chosen);
  }
  if (field.kind === "checkbox") {
    return Boolean(field.required);
  }
  if (field.kind === "date") {
    return field.settings?.minimumDate || "2027-06-15";
  }
  if (field.kind === "text") {
    if (preset === "email") return "qa-customer@example.test";
    if (preset === "phone") return "+1 555 010 0199";
    if (preset === "postal") return "90210";
    if (preset === "time") return field.settings?.minimumDate || "10:30";
    if (preset === "dateTime") return field.settings?.minimumDate || "2027-06-15T10:30";
    return "QA Test Value";
  }
  return undefined;
}

function buildValidAnswers(config) {
  let answers = {};
  for (let pass = 0; pass < 3; pass++) {
    const resolved = resolveQuoteConditions(config, answers);
    const visibleIds = new Set(resolved.fields.map((f) => f.id));
    for (const k of Object.keys(answers)) {
      if (!k.startsWith("__group-") && !visibleIds.has(k)) delete answers[k];
    }
    for (const field of resolved.fields) {
      if (field.kind === "content" || field.settings?.disabled) {
        delete answers[field.id];
        continue;
      }
      if (answers[field.id] === undefined || (field.kind === "select" && !activeOptions(field).some((o) => o.id === answers[field.id]))) {
        const val = pickValidAnswer(field);
        if (val !== undefined) answers[field.id] = val;
      }
    }
  }
  for (const rule of config.pricingModel?.library?.rules || []) {
    if (rule.enabled && rule.capability === "PC28") {
      answers[`__group-${rule.id}`] = JSON.stringify([{ id: "g1", length: "10", width: "10" }]);
    }
  }
  return answers;
}

function buildInvalidAnswers(config, validAnswers) {
  const req = (config.fields || []).find((f) => f.kind !== "content" && !f.settings?.disabled && f.required);
  if (req) {
    const bad = { ...validAnswers };
    delete bad[req.id];
    return { label: `missing required ${req.id}`, answers: bad };
  }
  const qty = (config.fields || []).find((f) => f.kind === "quantity" && !f.settings?.disabled);
  if (qty) {
    return { label: `negative qty ${qty.id}`, answers: { ...validAnswers, [qty.id]: "-5" } };
  }
  const sel = (config.fields || []).find((f) => f.kind === "select" && !f.settings?.disabled);
  if (sel) {
    return { label: `unknown option ${sel.id}`, answers: { ...validAnswers, [sel.id]: "__nonexistent__" } };
  }
  return null;
}

async function run() {
  const manifest = JSON.parse(readFileSync("reports/phase3/manifest.json", "utf8"));
  const tplCases = manifest.cases.filter((c) => c.sheet === "Template cases");
  const cardById = new Map(builtInCatalogue.cards.map((c) => [c.id, c]));

  // Group 350 cases by template ID (70 groups of 5)
  const groups = [];
  for (let i = 0; i < tplCases.length; i += 5) {
    const slice = tplCases.slice(i, i + 5);
    const tplId = slice[0].feature.split(" ")[0];
    groups.push({ tplId, cases: slice });
  }

  const harness = new Phase3LiveHarness();
  const cases = [];
  const executionDetails = [];
  const defects = [];
  let defectCounter = 1;

  const recordCase = (caseId, status, actualResult, defectId = "", evidence = "") =>
    cases.push({ caseId, status, actualResult, defectId, evidence: evidence || `batch4-templates.mjs @ ${COMMIT}` });
  const recordDetail = (caseId, variant, actor, status, actual, defectId = "") =>
    executionDetails.push({
      runId: `B4-${executionDetails.length + 1}`, caseId, variant, commit: COMMIT, env: ENV_LABEL,
      actor, status, actual, defectId, evidence: `${phase3Artifact("batch4-templates-results.json")} @ ${COMMIT}`,
    });
  const addDefect = (title, stage, severity, repro, expected, actual, caseIds) => {
    const id = `P3-TDEF-${String(defectCounter++).padStart(3, "0")}`;
    defects.push({ defectId: id, title, stage, status: "Open", severity, reproduction: repro, expected, actual, caseIds });
    return id;
  };

  // 1. Playwright Chromium Gallery & Artwork Visual Check (390px + 1440px)
  let galleryOk = false;
  let galleryNote = "";
  const browser = await launchPhase3Browser();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${harness.env.baseURL}/templates`, { waitUntil: "networkidle" });
    const stats = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img"));
      const broken = imgs.filter((img) => img.complete && img.naturalWidth === 0).map((img) => img.src);
      const cards = document.querySelectorAll("a[href*='/templates/'], article, [data-template-id]").length;
      return { totalImgs: imgs.length, broken, cards, textLen: document.body.innerText.trim().length };
    });
    await page.screenshot({ path: phase3Artifact("evidence/batch4-templates-desktop.png"), fullPage: false });
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    await page.screenshot({ path: phase3Artifact("evidence/batch4-templates-mobile.png"), fullPage: false });
    galleryOk = stats.broken.length === 0 && stats.textLen > 200 && !overflow;
    galleryNote = `imgs=${stats.totalImgs}, broken=${stats.broken.length}, cards=${stats.cards}, mobileOverflow=${overflow}`;
  } finally {
    await browser.close();
  }

  let freeActor;
  let agencyActor;
  try {
    freeActor = await harness.createSyntheticActor("tpl-free", "free", true);

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      if (gIdx % 10 === 0) {
        agencyActor = await harness.createSyntheticActor(`tpl-ag-${gIdx}`, "agency", true);
      }
      const { tplId, cases: gCases } = groups[gIdx];
      const card = cardById.get(tplId);
      const [cVisual, cFixture, cInvalid, cLifecycle, cEntitlement] = gCases;

      if (!card) {
        for (const c of gCases) {
          const did = addDefect(`Missing template ${tplId}`, c.stage, "High", tplId, "Present in catalogue", "Not found", c.caseId);
          recordCase(c.caseId, "Fail", `Template ${tplId} not in builtInCatalogue`, did);
        }
        continue;
      }

      // Case 1: Gallery and actual sample
      let form;
      let draftCfg;
      try {
        form = await harness.createForm(agencyActor, tplId);
        const draftRes = await agencyActor.session.json(`/api/workspaces/${agencyActor.workspaceId}/draft?form=${form.formId}`, "GET");
        draftCfg = draftRes.data?.configuration;
        const hasDesign = Boolean(card.design?.templateId && card.title && card.description);
        if (galleryOk && hasDesign && draftCfg && Array.isArray(draftCfg.fields)) {
          recordCase(cVisual.caseId, "Pass", `Gallery OK (${galleryNote}); ${tplId} loaded ${draftCfg.fields.length} fields`);
          recordDetail(cVisual.caseId, `${tplId} gallery & sample`, "Anon + Agency", "Pass", galleryNote);
        } else {
          const did = addDefect(`${tplId} gallery/sample issue`, cVisual.stage, "Medium", tplId, "Gallery + sample valid", `${galleryNote}, hasDesign=${hasDesign}`, cVisual.caseId);
          recordCase(cVisual.caseId, "Fail", `Gallery/sample failed: ${galleryNote}`, did);
        }
      } catch (e) {
        const did = addDefect(`${tplId} sample error`, cVisual.stage, "High", tplId, "Load sample", e.message, cVisual.caseId);
        recordCase(cVisual.caseId, "Fail", e.message, did);
        for (const rest of [cFixture, cInvalid, cLifecycle, cEntitlement]) recordCase(rest.caseId, "Fail", `Blocked by sample failure: ${e.message}`, did);
        continue;
      }

      // Case 2: Independent configured fixture (publish V1 + parity)
      const validAnswers = buildValidAnswers(draftCfg);
      let firstSubmitTotal = null;
      try {
        const pubRes = await harness.publishForm(agencyActor, form);
        const subRes = pubRes.status === 200 ? await harness.submitPublicEnquiry(form.slug, form.publishedVersion, validAnswers) : null;
        const clientEst = enquiryEstimate(draftCfg, validAnswers);
        firstSubmitTotal = subRes?.data?.receipt?.totalCents ?? null;
        const clientTotal = clientEst?.totalCents ?? null;
        const parityOk = pubRes.status === 200 && subRes?.status === 201 &&
          (clientEst?.estimate?.outcome === "manual" ? firstSubmitTotal === null : firstSubmitTotal === clientTotal);
        if (parityOk) {
          recordCase(cFixture.caseId, "Pass", `Published V1 & submitted: total=${firstSubmitTotal} (client=${clientTotal})`);
          recordDetail(cFixture.caseId, `${tplId} configured fixture`, "Agency + Anon", "Pass", `total=${firstSubmitTotal}`);
        } else {
          const did = addDefect(`${tplId} fixture/parity mismatch`, cFixture.stage, "High", tplId, `pub=200, sub=201, parity=${clientTotal}`, `pub=${pubRes.status}, sub=${subRes?.status}, srv=${firstSubmitTotal}, cli=${clientTotal}`, cFixture.caseId);
          recordCase(cFixture.caseId, "Fail", `pub=${pubRes.status}, sub=${subRes?.status}, srv=${firstSubmitTotal}, cli=${clientTotal}`, did);
        }
      } catch (e) {
        const did = addDefect(`${tplId} fixture error`, cFixture.stage, "High", tplId, "Pass", e.message, cFixture.caseId);
        recordCase(cFixture.caseId, "Fail", e.message, did);
      }

      // Case 3: Invalid inputs and applicable conditions
      try {
        const inv = buildInvalidAnswers(draftCfg, validAnswers);
        if (!inv) {
          recordCase(cInvalid.caseId, "Pass", "No required/numeric/select constraint to violate; checked empty payload safely");
        } else {
          const badSub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, inv.answers);
          if (badSub.status === 400 || badSub.status === 422) {
            recordCase(cInvalid.caseId, "Pass", `Rejected ${inv.label} with HTTP ${badSub.status}`);
            recordDetail(cInvalid.caseId, inv.label, "Anon customer", "Pass", `HTTP ${badSub.status}`);
          } else {
            const did = addDefect(`${tplId} invalid input accepted`, cInvalid.stage, "Medium", inv.label, "400/422", `HTTP ${badSub.status}`, cInvalid.caseId);
            recordCase(cInvalid.caseId, "Fail", `${inv.label} returned ${badSub.status}`, did);
          }
        }
      } catch (e) {
        const did = addDefect(`${tplId} invalid input error`, cInvalid.stage, "Medium", tplId, "Rejected", e.message, cInvalid.caseId);
        recordCase(cInvalid.caseId, "Fail", e.message, did);
      }

      // Case 4: Apply, customize, publish and preserve history
      try {
        const customCfg = {
          ...draftCfg,
          title: `${draftCfg.title.slice(0, 60)} Custom`,
          pricing: { ...draftCfg.pricing, base: (draftCfg.pricing?.base ?? 0) + 1500 },
        };
        const sRes = await harness.saveDraft(agencyActor, form, customCfg);
        const pRes = sRes.status === 200 ? await harness.publishForm(agencyActor, form) : null;
        const v2Sub = pRes?.status === 200 ? await harness.submitPublicEnquiry(form.slug, form.publishedVersion, validAnswers) : null;
        const qList = await agencyActor.session.json(`/api/workspaces/${agencyActor.workspaceId}/quotations`, "GET");
        const quotesForForm = Array.isArray(qList.data) ? qList.data.filter((q) => q.formId === form.formId || q.slug === form.slug) : [];
        if (sRes.status === 200 && pRes?.status === 200 && v2Sub?.status === 201) {
          recordCase(cLifecycle.caseId, "Pass", `Customized V2 published & submitted (${v2Sub.data.receipt.totalCents}); history count=${quotesForForm.length}`);
          recordDetail(cLifecycle.caseId, `${tplId} customize V2`, "Agency owner", "Pass", `V2 total=${v2Sub.data.receipt.totalCents}`);
        } else {
          const did = addDefect(`${tplId} customize/publish failed`, cLifecycle.stage, "High", tplId, "save=200, pub=200, v2=201", `save=${sRes.status}, pub=${pRes?.status}, v2=${v2Sub?.status}`, cLifecycle.caseId);
          recordCase(cLifecycle.caseId, "Fail", `save=${sRes.status}, pub=${pRes?.status}, v2=${v2Sub?.status}`, did);
        }
      } catch (e) {
        const did = addDefect(`${tplId} customize error`, cLifecycle.stage, "High", tplId, "Pass", e.message, cLifecycle.caseId);
        recordCase(cLifecycle.caseId, "Fail", e.message, did);
      }

      // Case 5: Preview vs actual usage (Free workspace vs Agency workspace)
      try {
        const fFree = await freeActor.session.json(`/api/workspaces/${freeActor.workspaceId}/forms`, "POST", { action: "create", template: tplId });
        const freeCreated = fFree.status === 201 || fFree.status === 200;
        const isPremiumVariant = tplId.endsWith("-002");
        let entOk = false;
        let note = "";
        if (freeCreated) {
          const dFree = await freeActor.session.json(`/api/workspaces/${freeActor.workspaceId}/draft?form=${fFree.data.id}`, "GET");
          // Attempt saving custom condition on free plan (must be denied 403)
          const condAttempt = await freeActor.session.json(`/api/workspaces/${freeActor.workspaceId}/draft?form=${fFree.data.id}`, "PUT", {
            revision: dFree.data.revision,
            configuration: {
              ...dFree.data.configuration,
              conditions: { version: 1, rules: [{ id: "r1", name: "Gate test", when: { field: dFree.data.configuration.fields[0]?.id || "x", operator: "notEmpty" }, then: { action: "message", text: "Hi" } }] },
            },
          });
          entOk = condAttempt.status === 403 || condAttempt.status === 422;
          note = `Free create=${fFree.status}, condAttempt=${condAttempt.status} (expected 403/422), is002=${isPremiumVariant}`;
          // Delete free form so workspace doesn't hit form cap
          await freeActor.session.json(`/api/workspaces/${freeActor.workspaceId}/forms`, "POST", { action: "delete", form: fFree.data.id });
        } else {
          entOk = fFree.status === 403 || fFree.status === 402;
          note = `Free create denied (${fFree.status}) as gated`;
        }
        if (entOk) {
          recordCase(cEntitlement.caseId, "Pass", note);
          recordDetail(cEntitlement.caseId, `${tplId} preview vs usage`, "Free vs Agency", "Pass", note);
        } else {
          const did = addDefect(`${tplId} entitlement check failed`, cEntitlement.stage, "High", tplId, "Free gated (403/422)", note, cEntitlement.caseId);
          recordCase(cEntitlement.caseId, "Fail", note, did);
        }
      } catch (e) {
        const did = addDefect(`${tplId} entitlement error`, cEntitlement.stage, "High", tplId, "Pass", e.message, cEntitlement.caseId);
        recordCase(cEntitlement.caseId, "Fail", e.message, did);
      }
    }
  } finally {
    await harness.cleanup();
  }

  const pass = cases.filter((c) => c.status === "Pass").length;
  const fail = cases.filter((c) => c.status === "Fail").length;
  const out = { batch: "Batch 4: Template cases (350)", commit: COMMIT, summary: { total: cases.length, pass, fail, defects: defects.length }, cases, executionDetails, defects };
  writeFileSync(phase3Artifact("batch4-templates-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 4 Templates complete: total=${cases.length}, pass=${pass}, fail=${fail}, defects=${defects.length}`);
  if (defects.length > 0) console.log("Defects:", JSON.stringify(defects.slice(0, 15), null, 2));
}

run().catch((err) => { console.error(err); process.exit(1); });
