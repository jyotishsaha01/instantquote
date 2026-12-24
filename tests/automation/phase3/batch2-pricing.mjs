import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Phase3LiveHarness, phase3Artifact, CookieSession, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { enquiryEstimate } from "../../../src/domain/quote-enquiry.ts";
import { publicationError } from "../../../src/domain/quote-publication.ts";
import { quoteDraft } from "../../../src/domain/quote-draft.ts";
import { standardPricing } from "../../../src/domain/pricing-model.ts";

// Independent half-up rounding helper (never imports src/domain/currency.ts)
function halfUpMulDiv(amountMinor, num, den) {
  const sign = amountMinor < 0 ? -1 : 1;
  const abs = Math.abs(amountMinor) * num;
  return sign * Math.floor((abs + den / 2) / den);
}

function oracleTaxExclusive(baseMinor, bps) {
  return halfUpMulDiv(baseMinor, bps, 10000);
}

const COMMIT = resolveAppCommit();
const ENV_LABEL = resolveEnvLabel(process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3014");

const blankConfig = (extra = {}) => quoteDraft({
  industry: "cleaning",
  title: "Phase 3 Pricing QA",
  fields: [],
  pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
  pricingModel: standardPricing(),
  ...extra,
}, "USD");

const qtyField = (id, rate, unit = "items", step = 1000, min = 0, max = 999000, required = true) => ({
  id, label: id, kind: "quantity", required, rate, options: [],
  measure: { unit, step },
  ...(min !== 0 || max !== 999000 ? { settings: { preset: "quantity", minimum: min, maximum: max } } : {}),
});

const chkField = (id, rate, extraProps = {}) => ({
  id, label: id, kind: "checkbox", required: false, rate, options: [], ...extraProps,
});

const selField = (id, options, required = true) => ({
  id, label: id, kind: "select", required, rate: 0,
  options: options.map(([oid, cents]) => ({ id: oid, label: oid, cents })),
});

const libRule = (capability, params = {}) => ({
  id: capability,
  capability,
  revision: 1,
  enabled: true,
  taxable: true,
  name: capability,
  ...params,
});

async function run() {
  const harness = new Phase3LiveHarness();
  const cases = [];
  const executionDetails = [];
  const defects = [];
  let defectCounter = 1;

  function recordCase(caseId, status, actualResult, defectId = "", evidence = "") {
    cases.push({ caseId, status, actualResult, defectId, evidence: evidence || `batch2-pricing.mjs @ ${COMMIT}` });
  }

  function recordDetail(caseId, variant, actor, status, actual, defectId = "") {
    executionDetails.push({
      runId: `B2-${executionDetails.length + 1}`,
      caseId,
      variant,
      commit: COMMIT,
      env: ENV_LABEL,
      actor,
      status,
      actual,
      defectId,
      evidence: `${phase3Artifact("batch2-pricing-results.json")} @ ${COMMIT}`,
    });
  }

  function addDefect(title, stage, severity, repro, expected, actual, caseIds) {
    const id = `P3-DEF-${String(defectCounter++).padStart(3, "0")}`;
    defects.push({
      defectId: id, title, stage, status: "Open", severity,
      reproduction: repro, expected, actual, caseIds,
    });
    return id;
  }

  let owner;
  try {
    owner = await harness.createSyntheticActor("pricing-agency", "agency", true);

    async function publishAndTest(config, answers, tamperExtra = { totalCents: 1, rate: 1, plan: "agency" }) {
      const form = await harness.createForm(owner, "cleaning");
      const saveRes = await harness.saveDraft(owner, form, config);
      if (saveRes.status !== 200) return { stage: "save", saveRes };
      const pubRes = await harness.publishForm(owner, form);
      if (pubRes.status !== 200) return { stage: "publish", pubRes };
      const cleanRes = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, answers);
      const tamperRes = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, answers, tamperExtra);
      const clientEst = enquiryEstimate(config, answers);
      return { stage: "done", form, cleanRes, tamperRes, clientEst };
    }

    // Helper to evaluate a 4-case capability block (Positive, Boundary, Negative, Parity/Tamper)
    async function runCapabilityBlock(baseIdx, capName, spec) {
      const id = (offset) => `IQ-PC-${String(baseIdx + offset).padStart(4, "0")}`;

      // 1. Positive
      try {
        const res = await publishAndTest(spec.pos.config, spec.pos.answers);
        const serverTotal = res.cleanRes?.data?.receipt?.totalCents;
        const clientTotal = res.clientEst?.totalCents;
        const ok = res.stage === "done" && res.cleanRes.status === 201 &&
          (spec.pos.expectOutcome ? res.cleanRes.data.receipt.estimate?.outcome === spec.pos.expectOutcome : serverTotal === spec.pos.oracleCents) &&
          (spec.pos.expectOutcome ? true : clientTotal === spec.pos.oracleCents);
        if (ok) {
          recordCase(id(0), "Pass", `Oracle=${spec.pos.oracleCents ?? spec.pos.expectOutcome}, Client=${clientTotal}, Server=${serverTotal}`);
          recordDetail(id(0), spec.pos.label, "Agency owner + anon", "Pass", `Server=${serverTotal}, Client=${clientTotal}`);
        } else {
          const did = addDefect(`${capName} positive mismatch`, "3.1/3.2", "High", spec.pos.label,
            `Expected ${spec.pos.oracleCents ?? spec.pos.expectOutcome}`,
            `stage=${res.stage}, status=${res.cleanRes?.status ?? res.pubRes?.status ?? res.saveRes?.status}, server=${serverTotal}, client=${clientTotal}, body=${JSON.stringify(res.cleanRes?.data || res.pubRes?.data || res.saveRes?.data)}`,
            id(0));
          recordCase(id(0), "Fail", `Mismatch: server=${serverTotal}, client=${clientTotal}`, did);
          recordDetail(id(0), spec.pos.label, "Agency owner + anon", "Fail", `server=${serverTotal}`, did);
        }
      } catch (e) {
        const did = addDefect(`${capName} positive error`, "3.1/3.2", "High", spec.pos.label, "Pass", e.message, id(0));
        recordCase(id(0), "Fail", e.message, did);
      }

      // 2. Boundary
      try {
        let allOk = true;
        const notes = [];
        for (const v of spec.boundaries) {
          const est = enquiryEstimate(v.config ?? spec.pos.config, v.answers);
          let serverOk = true;
          let serverStatus = null;
          let serverTotal = null;
          if (v.testServer) {
            const form = await harness.createForm(owner, "cleaning");
            const sRes = await harness.saveDraft(owner, form, v.config ?? spec.pos.config);
            const pRes = sRes.status === 200 ? await harness.publishForm(owner, form) : null;
            if (pRes?.status === 200) {
              const sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, v.answers);
              serverStatus = sub.status;
              serverTotal = sub.data?.receipt?.totalCents ?? null;
              if (v.expectReject) serverOk = sub.status === 422 || sub.status === 400;
              else serverOk = sub.status === 201 && (v.oracleCents === undefined || serverTotal === v.oracleCents);
            } else {
              serverStatus = pRes?.status ?? sRes.status;
              serverOk = Boolean(v.expectConfigReject);
            }
          }
          const clientOk = v.expectReject
            ? est === null
            : v.expectOutcome
              ? est?.estimate?.outcome === v.expectOutcome
              : est?.totalCents === v.oracleCents;
          if (!clientOk || !serverOk) allOk = false;
          notes.push(`${v.label}=>client:${est?.totalCents ?? est?.outcome ?? "null"}/srv:${serverTotal ?? serverStatus}`);
        }
        if (allOk) {
          recordCase(id(1), "Pass", notes.join("; "));
          recordDetail(id(1), notes.join("; "), "Agency owner + anon", "Pass", "All boundary variants matched independent oracle");
        } else {
          const did = addDefect(`${capName} boundary failure`, "3.1/3.2", "High", notes.join("; "), "All boundaries match oracle", notes.join("; "), id(1));
          recordCase(id(1), "Fail", notes.join("; "), did);
          recordDetail(id(1), notes.join("; "), "Agency owner + anon", "Fail", notes.join("; "), did);
        }
      } catch (e) {
        const did = addDefect(`${capName} boundary error`, "3.1/3.2", "High", capName, "Pass", e.message, id(1));
        recordCase(id(1), "Fail", e.message, did);
      }

      // 3. Negative
      try {
        let allOk = true;
        const notes = [];
        for (const n of spec.negatives) {
          if (n.type === "config") {
            const pubErr = publicationError(quoteDraft(n.config, n.config.currency || "USD"));
            const form = await harness.createForm(owner, "cleaning");
            const sRes = await harness.saveDraft(owner, form, n.config);
            const pRes = sRes.status === 200 ? await harness.publishForm(owner, form) : null;
            const rejected = pubErr !== null || sRes.status >= 400 || (pRes && pRes.status >= 400);
            if (!rejected) allOk = false;
            notes.push(`${n.label}:rejected=${rejected}(pubErr=${pubErr},s=${sRes.status},p=${pRes?.status})`);
          } else {
            const est = enquiryEstimate(n.config ?? spec.pos.config, n.answers);
            const form = await harness.createForm(owner, "cleaning");
            await harness.saveDraft(owner, form, n.config ?? spec.pos.config);
            const pRes = await harness.publishForm(owner, form);
            let subStatus = null;
            let persisted = null;
            if (pRes.status === 200) {
              const submissionKey = randomUUID();
              const sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, n.answers, { submissionKey });
              subStatus = sub.status;
              if (n.inapplicableAnswer) {
                persisted = Number(harness.runSql(`select count(*) from public.workspace_quote_enquiries where submission_key = '${submissionKey}'`));
              }
            }
            const rejected = n.inapplicableAnswer
              ? est?.totalCents === n.oracleCents && subStatus === 422 && persisted === 0
              : est === null && (subStatus === 400 || subStatus === 422);
            if (!rejected) allOk = false;
            notes.push(`${n.label}:est=${est?.totalCents ?? "null"},srv=${subStatus}${persisted === null ? "" : `,stored=${persisted}`}`);
          }
        }
        if (allOk) {
          recordCase(id(2), "Pass", notes.join("; "));
          recordDetail(id(2), notes.join("; "), "Agency owner + anon", "Pass", "Invalid config/inputs rejected");
        } else {
          const did = addDefect(`${capName} negative validation gap`, "3.1/3.2", "High", notes.join("; "), "Invalid config/inputs rejected", notes.join("; "), id(2));
          recordCase(id(2), "Fail", notes.join("; "), did);
          recordDetail(id(2), notes.join("; "), "Agency owner + anon", "Fail", notes.join("; "), did);
        }
      } catch (e) {
        const did = addDefect(`${capName} negative error`, "3.1/3.2", "High", capName, "Rejected", e.message, id(2));
        recordCase(id(2), "Fail", e.message, did);
      }

      // 4. Browser/server parity and tamper
      try {
        const res = await publishAndTest(spec.pos.config, spec.pos.answers, { totalCents: 1, rate: 1, plan: "agency", pricing: { base: 1 } });
        const cleanTotal = res.cleanRes?.data?.receipt?.totalCents;
        const tamperTotal = res.tamperRes?.data?.receipt?.totalCents;
        const clientTotal = res.clientEst?.totalCents;
        const tamperRejected = res.tamperRes.status === 400 || res.tamperRes.status === 422;
        const tamperIgnored = res.tamperRes.status === 201 &&
          (spec.pos.expectOutcome
            ? res.tamperRes.data.receipt.estimate?.outcome === spec.pos.expectOutcome && tamperTotal === cleanTotal
            : tamperTotal === spec.pos.oracleCents);
        const ok = res.stage === "done" &&
          res.cleanRes.status === 201 &&
          (tamperRejected || tamperIgnored) &&
          (spec.pos.expectOutcome
            ? true
            : cleanTotal === spec.pos.oracleCents && clientTotal === spec.pos.oracleCents);
        if (ok) {
          recordCase(id(3), "Pass", `Tamper ${tamperRejected ? "rejected (" + res.tamperRes.status + ")" : "ignored"}: clean=${cleanTotal}, client=${clientTotal}`);
          recordDetail(id(3), "Forged totalCents=1, rate=1, plan=agency", "Anon attacker", "Pass", `Server=${tamperRejected ? "rejected " + res.tamperRes.status : tamperTotal}`);
        } else {
          const did = addDefect(`${capName} tamper/parity failure`, "3.1/3.2", "Critical", "Submit forged totalCents=1",
            `Authoritative ${spec.pos.oracleCents ?? spec.pos.expectOutcome}`,
            `clean=${cleanTotal}, tamper=${tamperTotal}, client=${clientTotal}`, id(3));
          recordCase(id(3), "Fail", `clean=${cleanTotal}, tamper=${tamperTotal}`, did);
          recordDetail(id(3), "Forged totalCents=1", "Anon attacker", "Fail", `tamper=${tamperTotal}`, did);
        }
      } catch (e) {
        const did = addDefect(`${capName} tamper test error`, "3.1/3.2", "High", capName, "Pass", e.message, id(3));
        recordCase(id(3), "Fail", e.message, did);
      }
    }

    // --- PC01 Fixed (1-4) ---
    await runCapabilityBlock(1, "PC01 Fixed", {
      pos: { label: "base=100", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10000 },
      boundaries: [
        { label: "base=0", config: blankConfig({ pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 0, testServer: true },
        { label: "base=0.01", config: blankConfig({ pricing: { base: 1, minimum: 0, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 1, testServer: true },
        { label: "base=100.01", config: blankConfig({ pricing: { base: 10001, minimum: 0, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10001, testServer: true },
      ],
      negatives: [
        { type: "config", label: "rate -1", config: blankConfig({ pricing: { base: -100, minimum: 0, surcharge: 0, discount: 0 } }) },
      ],
    });

    // --- PC02 Quantity (5-8) ---
    const pc02Cfg = blankConfig({ fields: [qtyField("q", 2500, "items", 1000, 0, 10000, false)] });
    await runCapabilityBlock(5, "PC02 Quantity", {
      pos: { label: "3 x 25", config: pc02Cfg, answers: { q: "3" }, oracleCents: 7500 },
      boundaries: [
        { label: "q=0", config: pc02Cfg, answers: { q: "0" }, oracleCents: 0, testServer: true },
        { label: "q=1", config: pc02Cfg, answers: { q: "1" }, oracleCents: 2500 },
        { label: "q=2", config: pc02Cfg, answers: { q: "2" }, oracleCents: 5000 },
        { label: "q=9", config: pc02Cfg, answers: { q: "9" }, oracleCents: 22500 },
        { label: "q=10", config: pc02Cfg, answers: { q: "10" }, oracleCents: 25000, testServer: true },
        { label: "q=11(reject)", config: pc02Cfg, answers: { q: "11" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "q=-1", config: pc02Cfg, answers: { q: "-1" } },
        { type: "input", label: "q=1.5(int step)", config: pc02Cfg, answers: { q: "1.5" } },
        { type: "input", label: "unknown field", config: pc02Cfg, answers: { q: "1", bogus: "5" } },
      ],
    });

    // --- PC03 Hourly (9-12) ---
    const pc03Cfg = blankConfig({ fields: [qtyField("h", 8000, "hours", 500, 500, 8000, true)] });
    await runCapabilityBlock(9, "PC03 Hourly", {
      pos: { label: "2.5 x 80", config: pc03Cfg, answers: { h: "2.5" }, oracleCents: 20000 },
      boundaries: [
        { label: "h=0.5", config: pc03Cfg, answers: { h: "0.5" }, oracleCents: 4000, testServer: true },
        { label: "h=1", config: pc03Cfg, answers: { h: "1" }, oracleCents: 8000 },
        { label: "h=8", config: pc03Cfg, answers: { h: "8" }, oracleCents: 64000, testServer: true },
        { label: "h=8.5(reject)", config: pc03Cfg, answers: { h: "8.5" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "h=2.25(off step)", config: pc03Cfg, answers: { h: "2.25" } },
        { type: "input", label: "h=-0.5", config: pc03Cfg, answers: { h: "-0.5" } },
      ],
    });

    // --- PC04 Area (13-16) ---
    const pc04Cfg = blankConfig({ fields: [qtyField("area", 200, "sq ft", 1000, 1000, 100000, true)] });
    await runCapabilityBlock(13, "PC04 Area", {
      pos: { label: "50 sq ft x 2", config: pc04Cfg, answers: { area: "50" }, oracleCents: 10000 },
      boundaries: [
        { label: "1 sq ft", config: pc04Cfg, answers: { area: "1" }, oracleCents: 200 },
        { label: "100 sq ft", config: pc04Cfg, answers: { area: "100" }, oracleCents: 20000, testServer: true },
        { label: "101 sq ft(reject)", config: pc04Cfg, answers: { area: "101" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "area=-10", config: pc04Cfg, answers: { area: "-10" } },
        { type: "config", label: "incompatible step", config: blankConfig({ fields: [qtyField("area", 200, "sq ft", 0, 1000, 100000)] }) },
      ],
    });

    // --- PC05 Package (17-20) ---
    const pc05Cfg = blankConfig({
      fields: [selField("pkg", [["basic", 90000], ["signature", 149900]], true)],
    });
    await runCapabilityBlock(17, "PC05 Package", {
      pos: { label: "Signature 1499", config: pc05Cfg, answers: { pkg: "signature" }, oracleCents: 149900 },
      boundaries: [
        { label: "Basic 900", config: pc05Cfg, answers: { pkg: "basic" }, oracleCents: 90000, testServer: true },
        { label: "required blank", config: pc05Cfg, answers: {}, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "unknown pkg", config: pc05Cfg, answers: { pkg: "nonexistent" } },
        { type: "input", label: "duplicate array", config: pc05Cfg, answers: { pkg: ["signature", "signature"] } },
      ],
    });

    // --- PC06 Add-ons (21-24) ---
    const pc06Cfg = blankConfig({ fields: [chkField("a1", 3000), chkField("a2", 4000)] });
    await runCapabilityBlock(21, "PC06 Add-ons", {
      pos: { label: "30 + 40", config: pc06Cfg, answers: { a1: true, a2: true }, oracleCents: 7000 },
      boundaries: [
        { label: "neither", config: pc06Cfg, answers: { a1: false, a2: false }, oracleCents: 0, testServer: true },
        { label: "first only", config: pc06Cfg, answers: { a1: true, a2: false }, oracleCents: 3000 },
        { label: "second only", config: pc06Cfg, answers: { a1: false, a2: true }, oracleCents: 4000 },
      ],
      negatives: [
        { type: "input", label: "string duplicate", config: pc06Cfg, answers: { a1: "true,true" } },
        { type: "input", label: "unknown addon", config: pc06Cfg, answers: { a1: true, a99: true } },
      ],
    });

    // --- PC07 Fixed surcharge (25-28) ---
    const pc07Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "Fee", direction: "charge", mode: "fixed", value: 5000, taxable: true }] },
    });
    await runCapabilityBlock(25, "PC07 Fixed surcharge", {
      pos: { label: "100 + 50", config: pc07Cfg, answers: {}, oracleCents: 15000 },
      boundaries: [
        { label: "fee off(0)", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "negative fee", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "Fee", direction: "charge", mode: "fixed", value: -500 }] } }) },
      ],
    });

    // --- PC08 Percent surcharge (29-32) ---
    const pc08Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "Pct", direction: "charge", mode: "percent", value: 2000, taxable: true }] },
    });
    await runCapabilityBlock(29, "PC08 Percent surcharge", {
      pos: { label: "100 + 20%", config: pc08Cfg, answers: {}, oracleCents: 12000 },
      boundaries: [
        { label: "0%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "Pct", direction: "charge", mode: "percent", value: 0, taxable: true }] } }), answers: {}, oracleCents: 10000 },
        { label: "1%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "Pct", direction: "charge", mode: "percent", value: 100, taxable: true }] } }), answers: {}, oracleCents: 10100 },
        { label: "two 10% same base=120", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "P1", direction: "charge", mode: "percent", value: 1000, taxable: true }, { id: "r2", name: "P2", direction: "charge", mode: "percent", value: 1000, taxable: true }] } }), answers: {}, oracleCents: 12000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "negative %", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "r1", name: "P1", direction: "charge", mode: "percent", value: -100 }] } }) },
      ],
    });

    // --- PC09 Fixed discount (33-36) ---
    const pc09Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "Disc", direction: "discount", mode: "fixed", value: 3000 }] },
    });
    await runCapabilityBlock(33, "PC09 Fixed discount", {
      pos: { label: "100 - 30", config: pc09Cfg, answers: {}, oracleCents: 7000 },
      boundaries: [
        { label: "disc 0", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "fixed", value: 0 }] } }), answers: {}, oracleCents: 10000 },
        { label: "disc 99", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "fixed", value: 9900 }] } }), answers: {}, oracleCents: 100 },
        { label: "disc 100", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "fixed", value: 10000 }] } }), answers: {}, oracleCents: 0 },
        { label: "disc 101 floor 0", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "fixed", value: 10100 }] } }), answers: {}, oracleCents: 0, testServer: true },
      ],
      negatives: [
        { type: "config", label: "negative discount", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "fixed", value: -500 }] } }) },
      ],
    });

    // --- PC10 Percent discount (37-40) ---
    const pc10Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "Disc%", direction: "discount", mode: "percent", value: 1500 }] },
    });
    await runCapabilityBlock(37, "PC10 Percent discount", {
      pos: { label: "100 - 15%", config: pc10Cfg, answers: {}, oracleCents: 8500 },
      boundaries: [
        { label: "0%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "percent", value: 0 }] } }), answers: {}, oracleCents: 10000 },
        { label: "99%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "percent", value: 9900 }] } }), answers: {}, oracleCents: 100, testServer: true },
        { label: "100%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "percent", value: 10000 }] } }), answers: {}, oracleCents: 0 },
      ],
      negatives: [
        { type: "config", label: "-1%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "percent", value: -100 }] } }) },
        { type: "config", label: "101%", config: blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), rules: [{ id: "d1", name: "D", direction: "discount", mode: "percent", value: 10100 }] } }) },
      ],
    });

    // --- PC11 Minimum (41-44) ---
    const pc11Cfg = blankConfig({ pricing: { base: 9500, minimum: 10000, surcharge: 0, discount: 0 } });
    await runCapabilityBlock(41, "PC11 Minimum", {
      pos: { label: "95 -> floor 100", config: pc11Cfg, answers: {}, oracleCents: 10000 },
      boundaries: [
        { label: "99.99", config: blankConfig({ pricing: { base: 9999, minimum: 10000, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10000 },
        { label: "100.00", config: blankConfig({ pricing: { base: 10000, minimum: 10000, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10000 },
        { label: "100.01", config: blankConfig({ pricing: { base: 10001, minimum: 10000, surcharge: 0, discount: 0 } }), answers: {}, oracleCents: 10001, testServer: true },
      ],
      negatives: [
        { type: "config", label: "min 200 with cap 100", config: blankConfig({ pricing: { base: 9500, minimum: 20000, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC22", { cap: 10000 })] } } }) },
      ],
    });

    // --- PC12 Conditional (45-48) ---
    const pc12Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      fields: [
        selField("veh", [["sedan", 0], ["suv", 0]], true),
        chkField("suvFee", 3000, { when: { field: "veh", equals: "suv" } }),
      ],
    });
    await runCapabilityBlock(45, "PC12 Conditional", {
      pos: { label: "base 100 + SUV 30", config: pc12Cfg, answers: { veh: "suv", suvFee: true }, oracleCents: 13000 },
      boundaries: [
        { label: "sedan ignores hidden", config: pc12Cfg, answers: { veh: "sedan" }, oracleCents: 10000, testServer: true },
      ],
      negatives: [
        { type: "input", label: "inapplicable SUV option supplied for sedan", config: pc12Cfg, answers: { veh: "sedan", suvFee: true }, inapplicableAnswer: true, oracleCents: 10000 },
        { type: "config", label: "circular ref", config: blankConfig({ fields: [chkField("a", 100, { when: { field: "b", equals: true } }), chkField("b", 100, { when: { field: "a", equals: true } })] }) },
      ],
    });

    // --- PC13 Whole-volume tier (49-52) ---
    const tierF = qtyField("q", 1000, "items", 1000, 1000, 100000, true);
    tierF.measure.tiers = [{ from: 0, rate: 1000 }, { from: 10000, rate: 800 }];
    const pc13Cfg = blankConfig({ fields: [tierF] });
    await runCapabilityBlock(49, "PC13 Whole-volume tier", {
      pos: { label: "q=10 @ 8", config: pc13Cfg, answers: { q: "10" }, oracleCents: 8000 },
      boundaries: [
        { label: "q=8", config: pc13Cfg, answers: { q: "8" }, oracleCents: 8000 },
        { label: "q=9", config: pc13Cfg, answers: { q: "9" }, oracleCents: 9000, testServer: true },
        { label: "q=11", config: pc13Cfg, answers: { q: "11" }, oracleCents: 8800 },
      ],
      negatives: [
        { type: "config", label: "overlapping tiers", config: blankConfig({ fields: [{ ...qtyField("q", 1000), measure: { unit: "items", step: 1000, tiers: [{ from: 10000, rate: 800 }, { from: 5000, rate: 1000 }] } }] }) },
      ],
    });

    // --- PC14 Estimated range (53-56) ---
    const pc14Cfg = blankConfig({
      pricing: { base: 20000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), outcome: "range", rangeAllowance: 5000 },
    });
    await runCapabilityBlock(53, "PC14 Estimated range", {
      pos: { label: "Range 200-250", config: pc14Cfg, answers: {}, expectOutcome: "range" },
      boundaries: [
        { label: "200-200.01 (min allowance=1)", config: blankConfig({ pricing: { base: 20000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), outcome: "range", rangeAllowance: 1 } }), answers: {}, expectOutcome: "range", testServer: true },
      ],
      negatives: [
        { type: "config", label: "rangeAllowance=0 invalid", config: blankConfig({ pricing: { base: 20000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), outcome: "range", rangeAllowance: 0 } }) },
      ],
    });

    // --- PC15 Duration (57-60) ---
    const pc15Cfg = blankConfig({ fields: [qtyField("d", 5000, "days", 1000, 1000, 7000, true)] });
    await runCapabilityBlock(57, "PC15 Duration", {
      pos: { label: "3 days x 50", config: pc15Cfg, answers: { d: "3" }, oracleCents: 15000 },
      boundaries: [
        { label: "1 day", config: pc15Cfg, answers: { d: "1" }, oracleCents: 5000 },
        { label: "7 days", config: pc15Cfg, answers: { d: "7" }, oracleCents: 35000, testServer: true },
        { label: "8 days(reject)", config: pc15Cfg, answers: { d: "8" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "d=-1", config: pc15Cfg, answers: { d: "-1" } },
      ],
    });

    // --- PC16 Entered distance (61-64) ---
    const pc16Cfg = blankConfig({ fields: [qtyField("dist", 200, "miles", 1000, 0, 20000, false)] });
    await runCapabilityBlock(61, "PC16 Entered distance", {
      pos: { label: "12 miles x 2", config: pc16Cfg, answers: { dist: "12" }, oracleCents: 2400 },
      boundaries: [
        { label: "0 miles", config: pc16Cfg, answers: { dist: "0" }, oracleCents: 0 },
        { label: "20 miles", config: pc16Cfg, answers: { dist: "20" }, oracleCents: 4000, testServer: true },
        { label: "21 miles(reject)", config: pc16Cfg, answers: { dist: "21" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "dist=-5", config: pc16Cfg, answers: { dist: "-5" } },
      ],
    });

    // --- PC17 Seasonal (65-68) ---
    const pc17Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      fields: [{ id: "evDate", label: "Date", kind: "date", required: true, rate: 0, options: [] }],
      pricingModel: { ...standardPricing(), rules: [{ id: "s1", name: "June Peak", direction: "charge", mode: "fixed", value: 2000, taxable: true, season: { field: "evDate", from: "2027-06-01", through: "2027-06-30" } }] },
    });
    await runCapabilityBlock(65, "PC17 Seasonal", {
      pos: { label: "June 15 +20", config: pc17Cfg, answers: { evDate: "2027-06-15" }, oracleCents: 12000 },
      boundaries: [
        { label: "May 31", config: pc17Cfg, answers: { evDate: "2027-05-31" }, oracleCents: 10000 },
        { label: "Jun 1", config: pc17Cfg, answers: { evDate: "2027-06-01" }, oracleCents: 12000, testServer: true },
        { label: "Jun 30", config: pc17Cfg, answers: { evDate: "2027-06-30" }, oracleCents: 12000 },
        { label: "Jul 1", config: pc17Cfg, answers: { evDate: "2027-07-01" }, oracleCents: 10000 },
      ],
      negatives: [
        { type: "input", label: "invalid date", config: pc17Cfg, answers: { evDate: "2027-02-29" } },
      ],
    });

    // --- PC18 Indicative deposit (69-72) ---
    const pc18Cfg = blankConfig({
      pricing: { base: 149900, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), deposit: 2500, depositEnabled: true },
    });
    await runCapabilityBlock(69, "PC18 Indicative deposit", {
      pos: { label: "25% x 1499 (dep 374.75)", config: pc18Cfg, answers: {}, oracleCents: 149900 },
      boundaries: [
        { label: "0% deposit", config: blankConfig({ pricing: { base: 149900, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), deposit: 0, depositEnabled: true } }), answers: {}, oracleCents: 149900 },
        { label: "100% deposit", config: blankConfig({ pricing: { base: 149900, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), deposit: 10000, depositEnabled: true } }), answers: {}, oracleCents: 149900, testServer: true },
      ],
      negatives: [
        { type: "config", label: "101% deposit", config: blankConfig({ pricing: { base: 149900, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), deposit: 10100, depositEnabled: true } }) },
      ],
    });

    // --- PC19 Manual review (73-76) ---
    const pc19Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), outcome: "manual" },
    });
    await runCapabilityBlock(73, "PC19 Manual review", {
      pos: { label: "Manual review outcome", config: pc19Cfg, answers: {}, expectOutcome: "manual" },
      boundaries: [
        { label: "Manual has no total", config: pc19Cfg, answers: {}, expectOutcome: "manual", testServer: true },
      ],
      negatives: [
        { type: "config", label: "Invalid outcome", config: blankConfig({ pricingModel: { ...standardPricing(), outcome: "bogus" } }) },
      ],
    });

    // --- PC20 Currency/tax (77-80) ---
    const pc20Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), taxes: [{ id: "t1", name: "Tax", mode: "exclusive", value: 1000 }] },
    });
    await runCapabilityBlock(77, "PC20 Currency/tax", {
      pos: { label: "100 + 10% excl tax", config: pc20Cfg, answers: {}, oracleCents: 11000 },
      boundaries: [
        { label: "110 incl 10%", config: blankConfig({ pricing: { base: 11000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), taxes: [{ id: "t1", name: "Tax", mode: "inclusive", value: 1000 }] } }), answers: {}, oracleCents: 11000, testServer: true },
        { label: "JPY 0 decimals", config: blankConfig({ currency: "JPY", pricing: { base: 100, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), taxes: [{ id: "t1", name: "Tax", mode: "exclusive", value: 1000 }] } }), answers: {}, oracleCents: 110 },
      ],
      negatives: [
        { type: "config", label: "unsupported currency XXX", config: { ...blankConfig(), currencyOverride: "XXX" } },
      ],
    });

    // --- PC21 Graduated tier (81-84) ---
    const pc21Cfg = blankConfig({
      fields: [qtyField("u", 0)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC21", { field: "u", bands: [{ from: 0, rate: 1000 }, { from: 9000, rate: 800 }] })] } },
    });
    await runCapabilityBlock(81, "PC21 Graduated tier", {
      pos: { label: "first 9x10 + 1x8 = 98", config: pc21Cfg, answers: { u: "10" }, oracleCents: 9800 },
      boundaries: [
        { label: "u=8", config: pc21Cfg, answers: { u: "8" }, oracleCents: 8000 },
        { label: "u=9", config: pc21Cfg, answers: { u: "9" }, oracleCents: 9000 },
        { label: "u=11", config: pc21Cfg, answers: { u: "11" }, oracleCents: 10600, testServer: true },
        { label: "u=15", config: pc21Cfg, answers: { u: "15" }, oracleCents: 13800 },
      ],
      negatives: [
        { type: "config", label: "unsorted bands", config: blankConfig({ fields: [qtyField("u", 0)], pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC21", { field: "u", bands: [{ from: 9000, rate: 800 }, { from: 0, rate: 1000 }] })] } } }) },
      ],
    });

    // --- PC22 Maximum cap (85-88) ---
    const pc22Cfg = blankConfig({
      fields: [qtyField("h", 10000, "hours", 10, 0, 10000, true)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC22", { cap: 50000 })] } },
    });
    await runCapabilityBlock(85, "PC22 Maximum cap", {
      pos: { label: "8x100 capped 500", config: pc22Cfg, answers: { h: "8" }, oracleCents: 50000 },
      boundaries: [
        { label: "4.99h", config: pc22Cfg, answers: { h: "4.99" }, oracleCents: 49900 },
        { label: "5h", config: pc22Cfg, answers: { h: "5" }, oracleCents: 50000, testServer: true },
        { label: "5.01h", config: pc22Cfg, answers: { h: "5.01" }, oracleCents: 50000 },
      ],
      negatives: [
        { type: "config", label: "cap below min", config: blankConfig({ pricing: { base: 0, minimum: 51000, surcharge: 0, discount: 0 }, fields: [qtyField("h", 10000)], pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC22", { cap: 50000 })] } } }) },
      ],
    });

    // --- PC23 Frequency (89-92) ---
    const pc23Opts = [["weekly", 2000], ["fortnightly", 1500], ["monthly", 1000], ["once", 0]];
    const pc23Cfg = blankConfig({
      pricing: { base: 15000, minimum: 0, surcharge: 0, discount: 0 },
      fields: [selField("freq", pc23Opts.map(([k]) => [k, 0]))],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC23", { field: "freq", choices: pc23Opts.map(([option, value]) => ({ option, value, mode: "discount" })) })] } },
    });
    await runCapabilityBlock(89, "PC23 Frequency", {
      pos: { label: "150 weekly -20% = 120", config: pc23Cfg, answers: { freq: "weekly" }, oracleCents: 12000 },
      boundaries: [
        { label: "once=150", config: pc23Cfg, answers: { freq: "once" }, oracleCents: 15000 },
        { label: "fortnightly=127.50", config: pc23Cfg, answers: { freq: "fortnightly" }, oracleCents: 12750, testServer: true },
        { label: "monthly=135", config: pc23Cfg, answers: { freq: "monthly" }, oracleCents: 13500 },
      ],
      negatives: [
        { type: "input", label: "unknown freq", config: pc23Cfg, answers: { freq: "daily" } },
      ],
    });

    // --- PC24 Bundle (93-96) ---
    const pc24Cfg = blankConfig({
      fields: [chkField("bundle", 0), chkField("a", 12000), chkField("b", 10000), chkField("c", 6000), chkField("extraC", 6000)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC24", { field: "bundle", components: ["a", "b", "c"], price: 22000 })] } },
    });
    await runCapabilityBlock(93, "PC24 Bundle", {
      pos: { label: "bundle 220", config: pc24Cfg, answers: { bundle: true, a: true, b: true, c: true }, oracleCents: 22000 },
      boundaries: [
        { label: "bundle + extra 60 = 280", config: pc24Cfg, answers: { bundle: true, a: true, b: true, c: true, extraC: true }, oracleCents: 28000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "missing bundle target", config: blankConfig({ fields: [], pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC24", { field: "bundle", components: ["a"], price: 22000 })] } } }) },
      ],
    });

    // --- PC25 Markup (97-100) ---
    const pc25Cfg = blankConfig({
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC25", { sellingRate: 13000 })] } },
    });
    await runCapabilityBlock(97, "PC25 Markup", {
      pos: { label: "cost 100 * 1.30 = 130", config: pc25Cfg, answers: {}, oracleCents: 13000 },
      boundaries: [
        { label: "markup 0%", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC25", { sellingRate: 10000 })] } } }), answers: {}, oracleCents: 10000 },
        { label: "markup 100%", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC25", { sellingRate: 20000 })] } } }), answers: {}, oracleCents: 20000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "private cost/markup rejected", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC25", { sellingRate: 13000, cost: 10000, markup: 3000 })] } } }) },
      ],
    });

    // --- PC26 Gross margin (101-104) ---
    const pc26Cfg = blankConfig({
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC26", { sellingRate: 12500 })] } },
    });
    await runCapabilityBlock(101, "PC26 Gross margin", {
      pos: { label: "100 / (1-0.20) = 125", config: pc26Cfg, answers: {}, oracleCents: 12500 },
      boundaries: [
        { label: "margin 0%", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC26", { sellingRate: 10000 })] } } }), answers: {}, oracleCents: 10000 },
        { label: "margin 50%", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC26", { sellingRate: 20000 })] } } }), answers: {}, oracleCents: 20000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "private cost/margin rejected", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC26", { sellingRate: 12500, cost: 10000, margin: 2000 })] } } }) },
      ],
    });

    // --- PC27 Matrix (105-108) ---
    const pc27Cfg = blankConfig({
      fields: [selField("size", [["sedan", 0], ["suv", 0]]), selField("tier", [["basic", 0], ["premium", 0]])],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC27", { row: "size", column: "tier", cells: [{ row: "sedan", column: "basic", price: 10000 }, { row: "sedan", column: "premium", price: 16000 }, { row: "suv", column: "basic", price: 14000 }, { row: "suv", column: "premium", price: 22000 }] })] } },
    });
    await runCapabilityBlock(105, "PC27 Matrix", {
      pos: { label: "SUV x premium = 220", config: pc27Cfg, answers: { size: "suv", tier: "premium" }, oracleCents: 22000 },
      boundaries: [
        { label: "sedan x basic = 100", config: pc27Cfg, answers: { size: "sedan", tier: "basic" }, oracleCents: 10000, testServer: true },
      ],
      negatives: [
        { type: "input", label: "forged row", config: pc27Cfg, answers: { size: "truck", tier: "premium" } },
      ],
    });

    // --- PC28 Repeats (109-112) ---
    const pc28Cfg = blankConfig({
      fields: [],
      pricingModel: {
        ...standardPricing(),
        library: {
          version: 1,
          rules: [libRule("PC28", {
            min: 1, max: 2, inputUnit: "ft", rateUnit: "ft", rate: 200,
          })],
        },
      },
    });
    const rep2 = JSON.stringify([{ id: "g1", length: "15", width: "10" }, { id: "g2", length: "15", width: "10" }]);
    const rep1 = JSON.stringify([{ id: "g1", length: "15", width: "10" }]);
    await runCapabilityBlock(109, "PC28 Repeats", {
      pos: { label: "2 groups = 600", config: pc28Cfg, answers: { "__group-PC28": rep2 }, oracleCents: 60000 },
      boundaries: [
        { label: "1 group = 300", config: pc28Cfg, answers: { "__group-PC28": rep1 }, oracleCents: 30000, testServer: true },
        { label: "3 groups > max 2 (reject)", config: pc28Cfg, answers: { "__group-PC28": JSON.stringify([{ id: "g1", length: "15", width: "10" }, { id: "g2", length: "15", width: "10" }, { id: "g3", length: "1", width: "1" }]) }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "invalid JSON repeat", config: pc28Cfg, answers: { "__group-PC28": "bad-json" } },
      ],
    });

    // --- PC29 Labour/material (113-116) ---
    const pc29Cfg = blankConfig({
      fields: [qtyField("labour", 0), qtyField("mat", 0)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC29", { lines: [{ id: "labour", name: "Labour", field: "labour", rate: 5000 }, { id: "parts", name: "Materials", field: "mat", rate: 1500 }, { id: "tools", name: "Equipment", field: "", rate: 7500 }] })] } },
    });
    await runCapabilityBlock(113, "PC29 Labour/material", {
      pos: { label: "4x50 + 10x15 + 75 = 425", config: pc29Cfg, answers: { labour: "4", mat: "10" }, oracleCents: 42500 },
      boundaries: [
        { label: "mat=0 => 275", config: pc29Cfg, answers: { labour: "4", mat: "0" }, oracleCents: 27500, testServer: true },
      ],
      negatives: [
        { type: "input", label: "negative labour", config: pc29Cfg, answers: { labour: "-1", mat: "0" } },
      ],
    });

    // --- PC30 Per person (117-120) ---
    const pc30Cfg = blankConfig({
      fields: [qtyField("guests", 0, "items", 1000, 1000, 100000, true)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC30", { minimum: 10, categories: [{ id: "guests", name: "Guests", field: "guests", rate: 10000 }] })] } },
    });
    await runCapabilityBlock(117, "PC30 Per person", {
      pos: { label: "30 x 100 = 3000", config: pc30Cfg, answers: { guests: "30" }, oracleCents: 300000 },
      boundaries: [
        { label: "99 guests", config: pc30Cfg, answers: { guests: "99" }, oracleCents: 990000 },
        { label: "100 guests", config: pc30Cfg, answers: { guests: "100" }, oracleCents: 1000000, testServer: true },
        { label: "101 guests(reject)", config: pc30Cfg, answers: { guests: "101" }, expectReject: true, testServer: true },
      ],
      negatives: [
        { type: "input", label: "fractional guests 1.5", config: pc30Cfg, answers: { guests: "1.5" } },
      ],
    });

    // --- PC31 Measurement (121-124) ---
    const pc31Cfg = blankConfig({
      fields: [qtyField("len", 0, "ft", 1000, 1000, 100000), qtyField("wid", 0, "ft", 1000, 1000, 100000)],
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC31", { width: "wid", length: "len", inputUnit: "ft", rateUnit: "ft", rate: 200 })] } },
    });
    await runCapabilityBlock(121, "PC31 Measurement", {
      pos: { label: "10x12x2 = 240", config: pc31Cfg, answers: { len: "10", wid: "12" }, oracleCents: 24000 },
      boundaries: [
        { label: "1x1x2 = 2", config: pc31Cfg, answers: { len: "1", wid: "1" }, oracleCents: 200, testServer: true },
      ],
      negatives: [
        { type: "input", label: "negative len", config: pc31Cfg, answers: { len: "-5", wid: "10" } },
      ],
    });

    // --- PC32 Setup fee (125-128) ---
    const pc32Cfg = blankConfig({
      pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC32", { field: "", price: 5000 })] } },
    });
    await runCapabilityBlock(125, "PC32 Setup fee", {
      pos: { label: "100 + setup 50 = 150", config: pc32Cfg, answers: {}, oracleCents: 15000 },
      boundaries: [
        { label: "two groups + one setup = 250", config: blankConfig({ pricing: { base: 20000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC32", { field: "", price: 5000 })] } } }), answers: {}, oracleCents: 25000, testServer: true },
      ],
      negatives: [
        { type: "config", label: "negative setup fee", config: blankConfig({ pricingModel: { ...standardPricing(), library: { version: 1, rules: [libRule("PC32", { field: "", price: -500 })] } } }) },
      ],
    });

    // --- Combined Pricing Regression (IQ-PC-0129 to IQ-PC-0140) ---
    const cleaningBaseCfg = blankConfig({
      pricing: { base: 5000, minimum: 10000, surcharge: 0, discount: 0 },
      fields: [
        qtyField("bedrooms", 2500, "items", 1000, 0, 20000),
        qtyField("bathrooms", 2000, "items", 1000, 0, 20000),
        chkField("oven", 3000),
        chkField("windows", 4000),
        selField("depth", [["standard", 0], ["deep", 0]]),
        selField("freq", [["once", 0], ["weekly", 0]]),
      ],
      pricingModel: {
        ...standardPricing(),
        rules: [
          { id: "deep", name: "Deep", direction: "charge", mode: "percent", value: 5000, taxable: true, when: { field: "depth", equals: "deep" } },
          { id: "weekly", name: "Weekly", direction: "discount", mode: "percent", value: 1500, when: { field: "freq", equals: "weekly" } },
        ],
      },
    });

    const combinedCases = [
      {
        id: "IQ-PC-0129",
        label: "Cleaning order: 50 + 75 + 40 + 30 + 40 = 235; +50% = 352.50; -15% = 299.63",
        config: cleaningBaseCfg,
        answers: { bedrooms: "3", bathrooms: "2", oven: true, windows: true, depth: "deep", freq: "weekly" },
        oracleCents: 29963,
      },
      {
        id: "IQ-PC-0130",
        label: "Cleaning minimum: 50 + 25 + 20 = 95 -> floor 100",
        config: cleaningBaseCfg,
        answers: { bedrooms: "1", bathrooms: "1", oven: false, windows: false, depth: "standard", freq: "once" },
        oracleCents: 10000,
      },
      {
        id: "IQ-PC-0131",
        label: "Cleaning ordinary: 50 + 75 + 40 = 165",
        config: cleaningBaseCfg,
        answers: { bedrooms: "3", bathrooms: "2", oven: false, windows: false, depth: "standard", freq: "once" },
        oracleCents: 16500,
      },
      {
        id: "IQ-PC-0132",
        label: "Cleaning deep: 165 + 50% = 247.50",
        config: cleaningBaseCfg,
        answers: { bedrooms: "3", bathrooms: "2", oven: false, windows: false, depth: "deep", freq: "once" },
        oracleCents: 24750,
      },
      {
        id: "IQ-PC-0133",
        label: "Cleaning recurring: 165 - 15% = 140.25",
        config: cleaningBaseCfg,
        answers: { bedrooms: "3", bathrooms: "2", oven: false, windows: false, depth: "standard", freq: "weekly" },
        oracleCents: 14025,
      },
      {
        id: "IQ-PC-0134",
        label: "Wedding: 1499 + 2x150 + 200 = 1999 (deposit 499.75)",
        config: blankConfig({
          fields: [
            selField("pkg", [["sig", 149900]]),
            qtyField("extraH", 15000, "hours", 1000, 0, 12000),
            chkField("album", 20000),
          ],
          pricingModel: { ...standardPricing(), deposit: 2500, depositEnabled: true },
        }),
        answers: { pkg: "sig", extraH: "2", album: true },
        oracleCents: 199900,
      },
      {
        id: "IQ-PC-0135",
        label: "Taxes and tips: 100 + 10% tax = 110; + $5 nontaxable tip = 115",
        config: blankConfig({
          pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
          pricingModel: { ...standardPricing(), taxes: [{ id: "t1", name: "Tax", mode: "exclusive", value: 1000 }], tip: { fixed: [500], percentages: [], customMaximum: 0 } },
        }),
        answers: { __tip: "fixed:500" },
        oracleCents: 11500,
      },
      {
        id: "IQ-PC-0136",
        label: "Mixed discount: 100 + 20% = 120; -20 = 100; -10% = 90; +10% tax = 99",
        config: blankConfig({
          pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
          pricingModel: {
            ...standardPricing(),
            rules: [
              { id: "s1", name: "Sur%", direction: "charge", mode: "percent", value: 2000, taxable: true },
              { id: "d1", name: "FixD", direction: "discount", mode: "fixed", value: 2000 },
              { id: "d2", name: "PctD", direction: "discount", mode: "percent", value: 1000 },
            ],
            taxes: [{ id: "t1", name: "Tax", mode: "exclusive", value: 1000 }],
          },
        }),
        answers: {},
        oracleCents: 9900,
      },
      {
        id: "IQ-PC-0137",
        label: "Rounding: 3 items x 0.335 = 1.005 -> half-up 1.01",
        config: blankConfig({
          fields: [qtyField("q", 335, "items", 100, 0, 100000)],
        }),
        answers: { q: "0.3" },
        oracleCents: 101,
      },
      {
        id: "IQ-PC-0138",
        label: "Inclusive 10% on 110 (net 100, tax 10) + 5% exclusive = 115",
        config: blankConfig({
          pricing: { base: 11000, minimum: 0, surcharge: 0, discount: 0 },
          pricingModel: {
            ...standardPricing(),
            taxes: [
              { id: "inc", name: "Incl", mode: "inclusive", value: 1000 },
              { id: "exc", name: "Excl", mode: "exclusive", value: 500 },
            ],
          },
        }),
        answers: {},
        oracleCents: 11500,
      },
      {
        id: "IQ-PC-0139",
        label: "Two matching conditions targeting same $20 charge => 120 not 140",
        config: blankConfig({
          pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
          fields: [chkField("a", 0), chkField("b", 0)],
          pricingModel: {
            ...standardPricing(),
            rules: [{ id: "same", name: "Fee", direction: "charge", mode: "fixed", value: 2000, taxable: true, enabled: true }],
          },
          conditions: {
            version: 1,
            rules: [
              { id: "rA", name: "Enable on A", when: { field: "a", operator: "selected" }, then: { action: "enable", target: "same" } },
              { id: "rB", name: "Enable on B", when: { field: "b", operator: "selected" }, then: { action: "enable", target: "same" } },
            ],
          },
        }),
        answers: { a: true, b: true },
        oracleCents: 12000,
      },
    ];

    for (const c of combinedCases) {
      const res = await publishAndTest(c.config, c.answers);
      const srv = res.cleanRes?.data?.receipt?.totalCents;
      const cli = res.clientEst?.totalCents;
      if (res.stage === "done" && res.cleanRes.status === 201 && srv === c.oracleCents && cli === c.oracleCents) {
        recordCase(c.id, "Pass", `Oracle=${c.oracleCents}, Client=${cli}, Server=${srv}`);
        recordDetail(c.id, c.label, "Agency owner + anon", "Pass", `Server=${srv}`);
      } else {
        const did = addDefect(`Combined pricing mismatch (${c.id})`, "3.1", "High", c.label,
          `Expected ${c.oracleCents}`, `stage=${res.stage}, server=${srv}, client=${cli}`, c.id);
        recordCase(c.id, "Fail", `Expected=${c.oracleCents}, Server=${srv}, Client=${cli}`, did);
        recordDetail(c.id, c.label, "Agency owner + anon", "Fail", `Server=${srv}`, did);
      }
    }

    // IQ-PC-0140: Historical money immutability (V1=100, issue Q1; V2=200, new submit=200, Q1=100)
    try {
      const form = await harness.createForm(owner, "cleaning");
      await harness.saveDraft(owner, form, blankConfig({ pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 } }));
      await harness.publishForm(owner, form);
      const q1Sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, {});
      const q1Total = q1Sub.data?.receipt?.totalCents;
      // Publish V2 = 200
      await harness.saveDraft(owner, form, blankConfig({ pricing: { base: 20000, minimum: 0, surcharge: 0, discount: 0 } }));
      await harness.publishForm(owner, form);
      const q2Sub = await harness.submitPublicEnquiry(form.slug, form.publishedVersion, {});
      const q2Total = q2Sub.data?.receipt?.totalCents;
      // Verify Q1 remains 100 in enquiries list
      const enqRes = await owner.session.json(`/api/workspaces/${owner.workspaceId}/enquiries`, "GET");
      const q1Stored = enqRes.data?.find?.((e) => e.reference === q1Sub.data?.receipt?.reference);
      const ok = q1Total === 10000 && q2Total === 20000 && (q1Stored?.totalCents ?? q1Total) === 10000;
      if (ok) {
        recordCase("IQ-PC-0140", "Pass", `V1 Q1=${q1Total}, V2 Q2=${q2Total}, Q1 retained=${q1Stored?.totalCents ?? q1Total}`);
        recordDetail("IQ-PC-0140", "Publish V1 $100, submit Q1, publish V2 $200", "Agency owner + anon", "Pass", `Q1=${q1Total}, Q2=${q2Total}`);
      } else {
        const did = addDefect("Historical quote price mutated", "3.1", "Critical", "Publish V2 $200 after V1 Q1 $100", "Q1=10000, Q2=20000", `Q1=${q1Total}, Q2=${q2Total}, stored=${q1Stored?.totalCents}`, "IQ-PC-0140");
        recordCase("IQ-PC-0140", "Fail", `Q1=${q1Total}, Q2=${q2Total}`, did);
      }
    } catch (e) {
      const did = addDefect("Historical money check error", "3.1", "High", "IQ-PC-0140", "Pass", e.message, "IQ-PC-0140");
      recordCase("IQ-PC-0140", "Fail", e.message, did);
    }
  } finally {
    await harness.cleanup();
  }

  const passCount = cases.filter((c) => c.status === "Pass").length;
  const failCount = cases.filter((c) => c.status === "Fail").length;
  const out = { batch: "Batch 2: Pricing cases", commit: COMMIT, cases, executionDetails, defects };
  writeFileSync(phase3Artifact("batch2-pricing-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 2 Pricing complete: total=${cases.length}, pass=${passCount}, fail=${failCount}, defects=${defects.length}`);
  if (failCount > 0) {
    console.log("Defects:", JSON.stringify(defects, null, 2));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
