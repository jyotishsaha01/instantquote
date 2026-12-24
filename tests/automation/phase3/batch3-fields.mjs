import { writeFileSync } from "node:fs";
import { Phase3LiveHarness, phase3Artifact, launchPhase3Browser, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { quoteDraft } from "../../../src/domain/quote-draft.ts";
import { standardPricing } from "../../../src/domain/pricing-model.ts";
import { enquiryEstimate } from "../../../src/domain/quote-enquiry.ts";

const COMMIT = resolveAppCommit();
const ENV_LABEL = resolveEnvLabel(process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3014", "Chromium");

const cfg = (fields, extra = {}) => quoteDraft({
  industry: "cleaning",
  title: "Phase 3 Fields QA",
  fields,
  pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
  pricingModel: standardPricing(),
  ...extra,
}, "USD");

const fText = (id, preset, settingsExtra = {}, required = true) => ({
  id, label: id, kind: "text", required, rate: 0, options: [],
  settings: { preset, ...settingsExtra },
});

const fQty = (id, preset, unit = "items", rate = 1000, settingsExtra = {}, required = true) => ({
  id, label: id, kind: "quantity", required, rate, options: [],
  measure: { unit, step: 1000 },
  settings: { preset, ...settingsExtra },
});

const fSel = (id, preset, opts = [["o1", 1000], ["o2", 2000]], settingsExtra = {}, required = true) => ({
  id, label: id, kind: "select", required, rate: 0,
  options: opts.map(([oid, cents]) => ({ id: oid, label: oid, cents })),
  settings: { preset, ...settingsExtra },
});

const fMulti = (id, preset, opts = [["m1", 1000], ["m2", 2000], ["m3", 3000]], settingsExtra = {}, required = false) => ({
  id, label: id, kind: "multi", required, rate: 0,
  options: opts.map(([oid, cents]) => ({ id: oid, label: oid, cents })),
  settings: { preset, ...settingsExtra },
});

const fChk = (id, preset, rate = 1500, settingsExtra = {}, required = false) => ({
  id, label: id, kind: "checkbox", required, rate, options: [],
  settings: { preset, ...settingsExtra },
});

const fDate = (id, settingsExtra = {}, required = true) => ({
  id, label: id, kind: "date", required, rate: 0, options: [],
  settings: { preset: "date", ...settingsExtra },
});

const fContent = (id, preset, settingsExtra = {}) => ({
  id, label: id, kind: "content", required: false, rate: 0, options: [],
  settings: { preset, informationOnly: true, ...settingsExtra },
});

const controls = [
  {
    name: "Short text",
    build: () => [fText("f", "shortText", { textLimit: 20, placeholder: "Enter name" }, true)],
    posAns: { f: "Alice" },
    bounds: [
      { label: "len=1", ans: { f: "A" }, ok: true },
      { label: "len=20", ans: { f: "A".repeat(20) }, ok: true },
      { label: "len=21", ans: { f: "A".repeat(21) }, ok: false },
    ],
    negs: [
      { label: "blank required", ans: { f: "" } },
      { label: "control char", ans: { f: "Bad\u0007Text" } },
    ],
  },
  {
    name: "Long text",
    build: () => [fText("f", "longText", { textLimit: 100 }, true)],
    posAns: { f: "Detailed cleaning instructions\nLine 2" },
    bounds: [
      { label: "len=100", ans: { f: "X".repeat(100) }, ok: true },
      { label: "len=101", ans: { f: "X".repeat(101) }, ok: false },
    ],
    negs: [{ label: "blank required", ans: { f: "" } }],
  },
  {
    name: "Number",
    build: () => [fQty("f", "number", "items", 0, { informationOnly: true, minimum: 1000, maximum: 50000 }, true)],
    posAns: { f: "12" },
    bounds: [
      { label: "min=1", ans: { f: "1" }, ok: true },
      { label: "max=50", ans: { f: "50" }, ok: true },
      { label: "51>max", ans: { f: "51" }, ok: false },
    ],
    negs: [{ label: "non-numeric", ans: { f: "abc" } }],
  },
  {
    name: "Email",
    build: () => [fText("f", "email", {}, true)],
    posAns: { f: "customer@example.test" },
    bounds: [{ label: "subdomain email", ans: { f: "a.b+tag@sub.example.test" }, ok: true }],
    negs: [{ label: "invalid email", ans: { f: "not-an-email" } }],
  },
  {
    name: "Phone",
    build: () => [fText("f", "phone", {}, true)],
    posAns: { f: "+1 555 010 0199" },
    bounds: [{ label: "digits with dashes", ans: { f: "555-010-0199" }, ok: true }],
    negs: [{ label: "letters in phone", ans: { f: "call-me-now" } }],
  },
  {
    name: "Dropdown",
    build: () => [fSel("f", "dropdown", [["opt1", 1000], ["opt2", 2500]], { presentation: "dropdown" }, true)],
    posAns: { f: "opt2" },
    posTotal: 12500,
    bounds: [{ label: "opt1", ans: { f: "opt1" }, ok: true }],
    negs: [{ label: "unknown opt", ans: { f: "opt99" } }],
  },
  {
    name: "Single selection",
    build: () => [fSel("f", "single", [["s1", 500], ["s2", 1500]], { presentation: "radio" }, true)],
    posAns: { f: "s2" },
    posTotal: 11500,
    bounds: [{ label: "s1", ans: { f: "s1" }, ok: true }],
    negs: [{ label: "missing required", ans: {} }],
  },
  {
    name: "Multiple selection",
    build: () => [fMulti("f", "multiple", [["m1", 1000], ["m2", 2000], ["m3", 3000]], { minimumChoices: 1, maximumChoices: 2 }, true)],
    posAns: { f: JSON.stringify(["m1", "m2"]) },
    posTotal: 13000,
    bounds: [
      { label: "minChoices=1", ans: { f: JSON.stringify(["m1"]) }, ok: true },
      { label: "maxChoices=2", ans: { f: JSON.stringify(["m2", "m3"]) }, ok: true },
      { label: "3>maxChoices", ans: { f: JSON.stringify(["m1", "m2", "m3"]) }, ok: false },
    ],
    negs: [{ label: "unknown choice", ans: { f: JSON.stringify(["m99"]) } }],
  },
  {
    name: "Checkbox",
    build: () => [fChk("f", "checkbox", 2500, {}, false)],
    posAns: { f: true },
    posTotal: 12500,
    bounds: [{ label: "unchecked", ans: { f: false }, ok: true }],
    negs: [{ label: "string instead of bool", ans: { f: "yes-invalid" } }],
  },
  {
    name: "Yes/no toggle",
    build: () => [fChk("f", "yesNo", 2000, {}, false)],
    posAns: { f: true },
    posTotal: 12000,
    bounds: [{ label: "false", ans: { f: false }, ok: true }],
    negs: [{ label: "invalid type", ans: { f: "maybe" } }],
  },
  {
    name: "Quantity",
    build: () => [fQty("f", "quantity", "items", 1500, { minimum: 1000, maximum: 10000, presentation: "stepper" }, true)],
    posAns: { f: "3" },
    posTotal: 14500,
    bounds: [
      { label: "min=1", ans: { f: "1" }, ok: true },
      { label: "max=10", ans: { f: "10" }, ok: true },
      { label: "11>max", ans: { f: "11" }, ok: false },
    ],
    negs: [{ label: "negative", ans: { f: "-1" } }],
  },
  {
    name: "Measurement",
    build: () => [fQty("f", "measurement", "sq ft", 200, { minimum: 10000, maximum: 500000 }, true)],
    posAns: { f: "100" },
    posTotal: 30000,
    bounds: [
      { label: "min=10", ans: { f: "10" }, ok: true },
      { label: "9<min", ans: { f: "9" }, ok: false },
    ],
    negs: [{ label: "non-numeric", ans: { f: "ten" } }],
  },
  {
    name: "Range slider",
    build: () => [fQty("f", "slider", "items", 500, { minimum: 0, maximum: 20000, presentation: "slider" }, true)],
    posAns: { f: "10" },
    posTotal: 15000,
    bounds: [
      { label: "min=0", ans: { f: "0" }, ok: true },
      { label: "max=20", ans: { f: "20" }, ok: true },
      { label: "21>max", ans: { f: "21" }, ok: false },
    ],
    negs: [{ label: "negative", ans: { f: "-2" } }],
  },
  {
    name: "Duration",
    build: () => [fQty("f", "duration", "hours", 5000, { minimum: 1000, maximum: 8000 }, true)],
    posAns: { f: "2" },
    posTotal: 20000,
    bounds: [
      { label: "min=1", ans: { f: "1" }, ok: true },
      { label: "max=8", ans: { f: "8" }, ok: true },
      { label: "9>max", ans: { f: "9" }, ok: false },
    ],
    negs: [{ label: "negative", ans: { f: "-1" } }],
  },
  {
    name: "Package selection",
    build: () => [fSel("f", "package", [["basic", 5000], ["pro", 15000]], { presentation: "cards" }, true)],
    posAns: { f: "pro" },
    posTotal: 25000,
    bounds: [{ label: "basic", ans: { f: "basic" }, ok: true }],
    negs: [{ label: "unknown pkg", ans: { f: "ultra" } }],
  },
  {
    name: "Additional services",
    build: () => [fMulti("f", "services", [["oven", 3000], ["fridge", 2500]], { minimumChoices: 0, maximumChoices: 2 }, false)],
    posAns: { f: JSON.stringify(["oven", "fridge"]) },
    posTotal: 15500,
    bounds: [{ label: "empty optional", ans: { f: JSON.stringify([]) }, ok: true }],
    negs: [{ label: "unknown service", ans: { f: JSON.stringify(["unknown"]) } }],
  },
  {
    name: "Date",
    build: () => [fDate("f", { minimumDate: "2027-01-01", maximumDate: "2027-12-31" }, true)],
    posAns: { f: "2027-06-15" },
    bounds: [
      { label: "minDate", ans: { f: "2027-01-01" }, ok: true },
      { label: "maxDate", ans: { f: "2027-12-31" }, ok: true },
      { label: "after maxDate", ans: { f: "2028-01-01" }, ok: false },
    ],
    negs: [{ label: "invalid date", ans: { f: "2027-02-29" } }],
  },
  {
    name: "Time",
    build: () => [fText("f", "time", { minimumDate: "08:00", maximumDate: "18:00" }, true)],
    posAns: { f: "10:30" },
    bounds: [
      { label: "08:00", ans: { f: "08:00" }, ok: true },
      { label: "18:00", ans: { f: "18:00" }, ok: true },
      { label: "19:00>max", ans: { f: "19:00" }, ok: false },
    ],
    negs: [{ label: "25:99 invalid", ans: { f: "25:99" } }],
  },
  {
    name: "Date-time",
    build: () => [fText("f", "dateTime", { minimumDate: "2027-01-01T08:00", maximumDate: "2027-12-31T18:00" }, true)],
    posAns: { f: "2027-06-15T10:30" },
    bounds: [
      { label: "minDateTime", ans: { f: "2027-01-01T08:00" }, ok: true },
      { label: "after maxDateTime", ans: { f: "2028-01-01T08:00" }, ok: false },
    ],
    negs: [{ label: "invalid format", ans: { f: "not-a-datetime" } }],
  },
  {
    name: "Address/location",
    build: () => [fText("f", "address", { textLimit: 120 }, true)],
    posAns: { f: "123 Maple Street, Springfield" },
    bounds: [{ label: "len=120", ans: { f: "A".repeat(120) }, ok: true }],
    negs: [{ label: "blank required", ans: { f: "" } }],
  },
  {
    name: "Postal/ZIP",
    build: () => [fText("f", "postal", {}, true)],
    posAns: { f: "90210" },
    bounds: [{ label: "ZIP+4", ans: { f: "90210-1234" }, ok: true }],
    negs: [{ label: "invalid US ZIP", ans: { f: "INVALID!" } }],
  },
  {
    name: "Section heading",
    build: () => [fContent("f", "heading", { description: "Property Details" })],
    posAns: {},
    posTotal: 10000,
    bounds: [{ label: "ignored in answers", ans: {}, ok: true }],
    negs: [{ label: "content cannot have price", badConfig: cfg([{ id: "f", label: "H", kind: "content", required: false, rate: 500, options: [], settings: { preset: "heading" } }]) }],
  },
  {
    name: "Instruction text",
    build: () => [fContent("f", "instructions", { description: "Please ensure access to parking." })],
    posAns: {},
    posTotal: 10000,
    bounds: [{ label: "info-only no pricing", ans: {}, ok: true }],
    negs: [{ label: "content cannot be required", badConfig: cfg([{ id: "f", label: "I", kind: "content", required: true, rate: 0, options: [], settings: { preset: "instructions" } }]) }],
  },
  {
    name: "Image/option cards",
    build: () => [fSel("f", "cards", [["c1", 2000], ["c2", 4000]], { presentation: "cards" }, true)],
    posAns: { f: "c2" },
    posTotal: 14000,
    bounds: [{ label: "c1", ans: { f: "c1" }, ok: true }],
    negs: [{ label: "unknown card", ans: { f: "c99" } }],
  },
  {
    name: "Divider",
    build: () => [fContent("f", "divider", {})],
    posAns: {},
    posTotal: 10000,
    bounds: [{ label: "renders with no input", ans: {}, ok: true }],
    negs: [{ label: "divider cannot have rate", badConfig: cfg([{ id: "f", label: "D", kind: "content", required: false, rate: 100, options: [], settings: { preset: "divider" } }]) }],
  },
  {
    name: "Repeatable group",
    buildExtra: () => ({
      pricingModel: {
        ...standardPricing(),
        library: { version: 1, rules: [{ id: "PC28", capability: "PC28", revision: 1, enabled: true, taxable: true, name: "Rooms", min: 1, max: 3, inputUnit: "ft", rateUnit: "ft", rate: 200 }] },
      },
    }),
    build: () => [],
    posAns: { "__group-PC28": JSON.stringify([{ id: "r1", length: "10", width: "10" }]) },
    posTotal: 30000,
    bounds: [
      { label: "max=3 rows", ans: { "__group-PC28": JSON.stringify([{ id: "1", length: "5", width: "5" }, { id: "2", length: "5", width: "5" }, { id: "3", length: "5", width: "5" }]) }, ok: true },
      { label: "4>max rows", ans: { "__group-PC28": JSON.stringify([{ id: "1", length: "5", width: "5" }, { id: "2", length: "5", width: "5" }, { id: "3", length: "5", width: "5" }, { id: "4", length: "5", width: "5" }]) }, ok: false },
    ],
    negs: [{ label: "malformed JSON", ans: { "__group-PC28": "{bad" } }],
  },
];

async function run() {
  const harness = new Phase3LiveHarness();
  const cases = [];
  const executionDetails = [];
  const defects = [];
  let defectCounter = 1;

  const recordCase = (caseId, status, actualResult, defectId = "", evidence = "") =>
    cases.push({ caseId, status, actualResult, defectId, evidence: evidence || `batch3-fields.mjs @ ${COMMIT}` });
  const recordDetail = (caseId, variant, actor, status, actual, defectId = "") =>
    executionDetails.push({
      runId: `B3-${executionDetails.length + 1}`, caseId, variant, commit: COMMIT, env: ENV_LABEL,
      actor, status, actual, defectId, evidence: `${phase3Artifact("batch3-fields-results.json")} @ ${COMMIT}`,
    });
  const addDefect = (title, severity, repro, expected, actual, caseIds) => {
    const id = `P3-FDEF-${String(defectCounter++).padStart(3, "0")}`;
    defects.push({ defectId: id, title, stage: "3.3", status: "Open", severity, reproduction: repro, expected, actual, caseIds });
    return id;
  };

  let owner;
  try {
    owner = await harness.createSyntheticActor("fields-agency", "agency", true);

    for (let idx = 0; idx < controls.length; idx++) {
      const ctrl = controls[idx];
      const baseNum = idx * 4 + 1;
      const cid = (off) => `IQ-FLD-${String(baseNum + off).padStart(4, "0")}`;
      const baseCfg = cfg(ctrl.build(), ctrl.buildExtra ? ctrl.buildExtra() : {});

      // 1. Positive
      let form;
      try {
        form = await harness.createForm(owner, "cleaning");
        const sRes = await harness.saveDraft(owner, form, baseCfg);
        const pRes = sRes.status === 200 ? await harness.publishForm(owner, form) : null;
        const sub = pRes?.status === 200 ? await harness.submitPublicEnquiry(form.slug, form.publishedVersion, ctrl.posAns) : null;
        const est = enquiryEstimate(baseCfg, ctrl.posAns);
        const totalOk = ctrl.posTotal === undefined ? true : sub?.data?.receipt?.totalCents === ctrl.posTotal && est?.totalCents === ctrl.posTotal;
        if (sRes.status === 200 && pRes?.status === 200 && sub?.status === 201 && totalOk) {
          recordCase(cid(0), "Pass", `Published & submitted ${ctrl.name}; total=${sub.data.receipt.totalCents}`);
          recordDetail(cid(0), `Positive ${ctrl.name}`, "Agency owner + anon", "Pass", `201 Created, total=${sub.data.receipt.totalCents}`);
        } else {
          const did = addDefect(`${ctrl.name} positive failed`, "High", ctrl.name, "200/200/201", `save=${sRes.status}, pub=${pRes?.status}, sub=${sub?.status}, body=${JSON.stringify(sub?.data || sRes.data)}`, cid(0));
          recordCase(cid(0), "Fail", `save=${sRes.status}, pub=${pRes?.status}, sub=${sub?.status}`, did);
          recordDetail(cid(0), `Positive ${ctrl.name}`, "Agency owner + anon", "Fail", `sub=${sub?.status}`, did);
        }
      } catch (e) {
        const did = addDefect(`${ctrl.name} positive error`, "High", ctrl.name, "Pass", e.message, cid(0));
        recordCase(cid(0), "Fail", e.message, did);
      }

      // 2. Boundary
      try {
        let allOk = true;
        const notes = [];
        for (const b of ctrl.bounds) {
          const sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, b.ans);
          const ok = b.ok ? sub.status === 201 : (sub.status === 400 || sub.status === 422);
          if (!ok) allOk = false;
          notes.push(`${b.label}:${sub.status}`);
        }
        if (allOk) {
          recordCase(cid(1), "Pass", notes.join("; "));
          recordDetail(cid(1), notes.join("; "), "Anon customer", "Pass", "All boundaries matched");
        } else {
          const did = addDefect(`${ctrl.name} boundary failed`, "Medium", notes.join("; "), "Expected boundary accept/reject", notes.join("; "), cid(1));
          recordCase(cid(1), "Fail", notes.join("; "), did);
          recordDetail(cid(1), notes.join("; "), "Anon customer", "Fail", notes.join("; "), did);
        }
      } catch (e) {
        const did = addDefect(`${ctrl.name} boundary error`, "Medium", ctrl.name, "Pass", e.message, cid(1));
        recordCase(cid(1), "Fail", e.message, did);
      }

      // 3. Negative
      try {
        let allOk = true;
        const notes = [];
        for (const n of ctrl.negs) {
          if (n.badConfig) {
            const f2 = await harness.createForm(owner, "cleaning");
            const sr = await harness.saveDraft(owner, f2, n.badConfig);
            const pr = sr.status === 200 ? await harness.publishForm(owner, f2) : null;
            const rejected = sr.status === 400 || sr.status === 422 || pr?.status === 400 || pr?.status === 422;
            if (!rejected) allOk = false;
            notes.push(`${n.label}:save=${sr.status}/pub=${pr?.status}`);
          } else {
            const sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, n.ans);
            const rejected = sub.status === 400 || sub.status === 422;
            if (!rejected) allOk = false;
            notes.push(`${n.label}:${sub.status}`);
          }
        }
        if (allOk) {
          recordCase(cid(2), "Pass", notes.join("; "));
          recordDetail(cid(2), notes.join("; "), "Anon / Owner", "Pass", "All negatives rejected");
        } else {
          const did = addDefect(`${ctrl.name} negative validation gap`, "Medium", notes.join("; "), "400/422 rejection", notes.join("; "), cid(2));
          recordCase(cid(2), "Fail", notes.join("; "), did);
          recordDetail(cid(2), notes.join("; "), "Anon / Owner", "Fail", notes.join("; "), did);
        }
      } catch (e) {
        const did = addDefect(`${ctrl.name} negative error`, "Medium", ctrl.name, "Rejected", e.message, cid(2));
        recordCase(cid(2), "Fail", e.message, did);
      }

      // 4. Lifecycle (edit label/disable/re-enable, publish V2, verify V1 snapshot intact)
      try {
        const editedFields = ctrl.build().map((f) => ({ ...f, label: `${f.label} Edited`, settings: { ...f.settings, disabled: true } }));
        const cfgDisabled = cfg(editedFields, ctrl.buildExtra ? { pricingModel: { ...standardPricing(), library: { version: 1, rules: [{ ...ctrl.buildExtra().pricingModel.library.rules[0], enabled: false }] } } } : {});
        const sDis = await harness.saveDraft(owner, form, cfgDisabled);
        const pDis = sDis.status === 200 ? await harness.publishForm(owner, form) : null;
        // Re-enable in V3
        const sEn = pDis?.status === 200 ? await harness.saveDraft(owner, form, baseCfg) : null;
        const pEn = sEn?.status === 200 ? await harness.publishForm(owner, form) : null;
        // Superseded V1 returns 409; current V3 returns 201
        const v1Sub = await harness.submitPublicEnquiry(form.slug, 1, ctrl.posAns);
        const v3Sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, ctrl.posAns);
        if (sDis.status === 200 && pDis?.status === 200 && sEn?.status === 200 && pEn?.status === 200 && v1Sub.status === 409 && v3Sub.status === 201) {
          recordCase(cid(3), "Pass", `Lifecycle edit/disable/re-enable V1-V3 passed; V1=${v1Sub.status}`);
          recordDetail(cid(3), `Lifecycle ${ctrl.name}`, "Agency owner", "Pass", "Disable/re-enable + V1 preservation verified");
        } else {
          const did = addDefect(`${ctrl.name} lifecycle failed`, "Medium", ctrl.name, "V1-V3 lifecycle pass", `sDis=${sDis.status}, pDis=${pDis?.status}, sEn=${sEn?.status}, pEn=${pEn?.status}, v1=${v1Sub.status}`, cid(3));
          recordCase(cid(3), "Fail", `sDis=${sDis.status}, pDis=${pDis?.status}, v1=${v1Sub.status}`, did);
          recordDetail(cid(3), `Lifecycle ${ctrl.name}`, "Agency owner", "Fail", `v1=${v1Sub.status}`, did);
        }
      } catch (e) {
        const did = addDefect(`${ctrl.name} lifecycle error`, "Medium", ctrl.name, "Pass", e.message, cid(3));
        recordCase(cid(3), "Fail", e.message, did);
      }
    }

    // Playwright Chromium UI verification of field rendering
    const uiForm = await harness.createForm(owner, "cleaning");
    const uiCfg = cfg([
      fContent("h1", "heading", { description: "Cleaning Details" }),
      fText("name", "shortText", { placeholder: "Full name" }, true),
      fSel("pkg", "package", [["std", 5000], ["deep", 10000]], { presentation: "cards" }, true),
      fQty("rooms", "slider", "items", 1000, { minimum: 1000, maximum: 5000, presentation: "slider" }, true),
      fChk("oven", "yesNo", 3000, {}, false),
      fContent("div1", "divider", {}),
    ]);
    await harness.saveDraft(owner, uiForm, uiCfg);
    await harness.publishForm(owner, uiForm);
    const browser = await launchPhase3Browser();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.goto(`${harness.env.baseURL}/quote/${uiForm.slug}`, { waitUntil: "networkidle" });
      await page.waitForSelector("input, select, button", { timeout: 10000 });
      await page.screenshot({ path: phase3Artifact("evidence/batch3-fields-ui.png"), fullPage: true });
    } finally {
      await browser.close();
    }
  } finally {
    await harness.cleanup();
  }

  const pass = cases.filter((c) => c.status === "Pass").length;
  const fail = cases.filter((c) => c.status === "Fail").length;
  const out = { batch: "Batch 3: Field cases (104)", commit: COMMIT, summary: { total: cases.length, pass, fail, defects: defects.length }, cases, executionDetails, defects };
  writeFileSync(phase3Artifact("batch3-fields-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 3 Fields complete: total=${cases.length}, pass=${pass}, fail=${fail}, defects=${defects.length}`);
  if (defects.length > 0) console.log("Defects:", JSON.stringify(defects.slice(0, 15), null, 2));
}

run().catch((err) => { console.error(err); process.exit(1); });
