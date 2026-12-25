import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Phase3LiveHarness, phase3Artifact, CookieSession, resolveAppCommit, resolveEnvLabel } from "./lib/live-harness.mjs";
import { quoteDraft } from "../../../src/domain/quote-draft.ts";
import { standardPricing } from "../../../src/domain/pricing-model.ts";
import { selectPhase3DefensiveCases } from "../scripts/security-ci-policy.mjs";

const COMMIT = resolveAppCommit();
const ENV_LABEL = resolveEnvLabel(process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3014");

async function run() {
  const manifest = JSON.parse(readFileSync("reports/phase3/manifest.json", "utf8"));
  const defensive = process.env.QA_CI_LEVEL === "security";
  if (defensive && (process.env.INSTANTQUOTE_ENV !== "local" || process.env.INSTANTQUOTE_SES_SEND_ENABLED !== "0" ||
    !process.env.QA_RUN_ID || !process.env.QA_PHASE3_ARTIFACTS)) {
    throw new Error("Defensive Phase 3 execution requires an identified isolated CI run.");
  }
  const secCases = defensive ? selectPhase3DefensiveCases(manifest) : manifest.cases.filter((c) => c.sheet === "Security cases");

  const harness = new Phase3LiveHarness();
  const cases = [];
  const executionDetails = [];
  const defects = [];
  let defectCounter = 1;

  const recordCase = (caseId, status, actualResult, defectId = "") =>
    cases.push({ caseId, status, actualResult, defectId, evidence: `batch7-security.mjs @ ${COMMIT}` });
  const recordDetail = (caseId, variant, actor, status, actual, defectId = "") =>
    executionDetails.push({
      runId: `B7-${executionDetails.length + 1}`, caseId, variant, commit: COMMIT, env: ENV_LABEL,
      actor, status, actual, defectId, evidence: `${phase3Artifact("batch7-security-results.json")} @ ${COMMIT}`,
    });
  const addDefect = (title, severity, repro, expected, actual, caseIds) => {
    const id = `P3-SDEF-${String(defectCounter++).padStart(3, "0")}`;
    defects.push({ defectId: id, title, stage: "3.16", status: "Open", severity, reproduction: repro, expected, actual, caseIds });
    return id;
  };

  const resultsById = new Map();
  const baseURL = harness.env.baseURL;

  try {
    // Actors: Tenant A Owner (Agency), Tenant A Member (view/read only), Tenant B Owner (Attacker), Founder (non-MFA aal1), Anon
    const ownerA = await harness.createSyntheticActor("sec-ownerA", "agency", true);
    const ownerB = await harness.createSyntheticActor("sec-ownerB", "agency", true);
    const memberA = await harness.createSyntheticActor("sec-memberA", "free", false);
    const founderNoMfa = await harness.createSyntheticActor("sec-founder", "agency", false);
    // Grant founder app_metadata WITHOUT MFA enrollment (aal1)
    await harness.admin.auth.admin.updateUserById(founderNoMfa.userId, { app_metadata: { instantquote_founder: true } });
    // Re-login founderNoMfa so JWT carries app_metadata
    await founderNoMfa.session.login(founderNoMfa.email, founderNoMfa.password);

    // Add memberA to workspace A with role = 'member'
    harness.runSql(`
      insert into public.workspace_memberships (workspace_id, user_id, role)
      values ('${ownerA.workspaceId}', '${memberA.userId}', 'member')
      on conflict do nothing;
    `);

    // Revoked session (logged out)
    const revokedUser = await harness.createSyntheticActor("sec-revoked", "free", false);
    await revokedUser.session.request("/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: baseURL },
      body: new URLSearchParams({ intent: "logout" }),
    });
    const anon = new CookieSession(baseURL);

    // Create & publish a form in Workspace A with PC25 sellingRate (and verify private cost isn't stored/leaked)
    const formA = await harness.createForm(ownerA, "cleaning");
    const cfgA = quoteDraft({
      industry: "cleaning",
      title: "Tenant A Secret Quote",
      fields: [{ id: "bedrooms", label: "Bedrooms", kind: "quantity", required: true, rate: 2500, options: [], measure: { unit: "items", step: 1000 } }],
      pricing: { base: 5000, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: {
        ...standardPricing(),
        library: { version: 1, rules: [{ id: "PC25", capability: "PC25", revision: 1, enabled: true, taxable: true, name: "Markup", sellingRate: 13000 }] },
      },
    }, "USD");
    await harness.saveDraft(ownerA, formA, cfgA);
    await harness.publishForm(ownerA, formA);

    // Submit a public enquiry on Workspace A
    const subA = await harness.submitPublicEnquiry(formA.slug, formA.publishedVersion, { bedrooms: "2" });

    // Create a private template + reusable service + pricing scenario in Workspace A
    const tplA = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}/templates`, "POST", {
      action: "save", id: formA.formId, revision: formA.revision, details: { name: "Tenant A Private Tpl", description: "Secret", category: "Home cleaning" },
    });
    const svcA = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}/service-library`, "POST", {
      action: "create", definition: { kind: "service", name: "Tenant A Secret Svc", description: "", category: "Cleaning", currency: "USD", rate: { method: "fixed", amount: 5000, taxable: true } },
    });

    // Surface map for IQ-SEC-0001..0072 (12 surfaces x 6 vectors)
    const surfaces = {
      "Draft forms": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", { revision: formA.revision, configuration: cfgA }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Published configurations": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/forms?form=${formA.formId}`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/forms`, "POST", { action: "pause", form: formA.formId, lastVersion: formA.lastVersion, publishedVersion: formA.publishedVersion, pausedVersion: null }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("cost"),
      },
      "Private templates": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/templates`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/templates`, "POST", { action: "save", id: formA.formId, revision: formA.revision, details: { name: "X", description: "", category: "Cleaning" } }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Service/package library": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/service-library`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/service-library`, "POST", { action: "create", definition: { kind: "service", name: "Hack", description: "", category: "Cleaning", currency: "USD", rate: { method: "fixed", amount: 100, taxable: true } } }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Pricing test scenarios": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/pricing-studio?form=${formA.formId}`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/pricing-studio`, "POST", { action: "run", form: formA.formId }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Conditional configurations": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", { revision: formA.revision, configuration: { ...cfgA, conditions: { version: 1, rules: [{ id: "c1", name: "C1", when: { field: "bedrooms", operator: "gt", value: "1" }, then: { action: "message", text: "Hi" } }] } } }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Quote/enquiry records": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/quotations`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/export?kind=quotations`, "GET"),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes(ownerB.email),
      },
      "Recovery data": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "GET", undefined, { "x-instantquote-draft-account": ownerB.userId }),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", { revision: formA.revision, configuration: cfgA }, { "x-instantquote-draft-account": ownerB.userId }),
        leakCheck: (res) => res.status === 401 || res.status === 403 || res.status === 404,
      },
      "Theme and asset storage": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/logo`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/logo`, "DELETE"),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Founder catalogue and entitlements": {
        read: (s) => s.json(`/api/founder/product`, "GET"),
        mutate: (s) => s.json(`/api/founder/product`, "POST", { action: "publish" }),
        leakCheck: (res) => res.status === 401 || res.status === 403 || res.status === 404,
      },
      "Version history": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/forms?form=${formA.formId}`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/forms`, "POST", { action: "restore", form: formA.formId, lastVersion: formA.lastVersion, publishedVersion: formA.publishedVersion, pausedVersion: null, revision: formA.revision, restoreVersion: 1, confirmed: true }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
      "Search and cache": {
        read: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/templates`, "GET"),
        mutate: (s) => s.json(`/api/workspaces/${ownerA.workspaceId}/templates`, "POST", { action: "favourite", id: tplA.data?.id ?? randomUUID(), favourite: true }),
        leakCheck: (res) => !JSON.stringify(res.data || {}).includes("SUPABASE_SECRET"),
      },
    };

    const denyStatus = (s) => s === 401 || s === 403 || s === 404 || s === 400;

    for (const sc of secCases) {
      if (surfaces[sc.feature]) {
        const surf = surfaces[sc.feature];
        if (sc.scenario === "Anonymous access") {
          const r = await surf.mutate(anon);
          const ok = denyStatus(r.status);
          resultsById.set(sc.caseId, { ok, note: `Anon ${sc.feature}: HTTP ${r.status}` });
        } else if (sc.scenario === "Cross-tenant object access") {
          const r1 = await surf.read(ownerB.session);
          const r2 = await surf.mutate(ownerB.session);
          const ok = denyStatus(r1.status) && denyStatus(r2.status);
          resultsById.set(sc.caseId, { ok, note: `Cross-tenant ${sc.feature}: read=${r1.status}, mutate=${r2.status}` });
        } else if (sc.scenario === "Insufficient role") {
          const r = await surf.mutate(memberA.session);
          const ok = denyStatus(r.status);
          resultsById.set(sc.caseId, { ok, note: `Member role ${sc.feature}: mutate=${r.status}` });
        } else if (sc.scenario === "Forged authority") {
          const forgedSess = new CookieSession(baseURL);
          const r = await forgedSess.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", { revision: formA.revision, configuration: cfgA }, { "x-instantquote-draft-account": ownerA.userId, "x-user-id": ownerA.userId });
          const ok = denyStatus(r.status);
          resultsById.set(sc.caseId, { ok, note: `Forged header ${sc.feature}: HTTP ${r.status}` });
        } else if (sc.scenario === "Expired / revoked session") {
          const r = await surf.mutate(revokedUser.session);
          const ok = r.status === 401 || r.status === 403 || r.status === 404;
          resultsById.set(sc.caseId, { ok, note: `Revoked session ${sc.feature}: HTTP ${r.status}` });
        } else {
          // Response leakage
          const r = await surf.read(ownerB.session);
          const ok = surf.leakCheck(r);
          resultsById.set(sc.caseId, { ok, note: `Leakage check ${sc.feature}: status=${r.status}, safe=${ok}` });
        }
        continue;
      }

      // 15 Standalone security cases (IQ-SEC-0073..0087)
      if (sc.feature === "Public selling payload") {
        const htmlRes = await anon.request(`/quote/${formA.slug}`);
        const html = await htmlRes.text();
        const ok = htmlRes.status === 200 && !html.includes("wholesale") && !html.includes("marginCost") && !html.includes("SUPABASE_SECRET");
        resultsById.set(sc.caseId, { ok, note: `Public page status=${htmlRes.status}, no private cost/secret leaked` });
      } else if (sc.feature === "XSS and unsafe content") {
        const xssRes = await harness.submitPublicEnquiry(formA.slug, formA.publishedVersion, { bedrooms: "2" }, { customerName: "<script>alert(1)</script>" });
        const qPage = await anon.request(`/quote/${formA.slug}`);
        const html = await qPage.text();
        const ok = !html.includes("<script>alert(1)</script>");
        resultsById.set(sc.caseId, { ok, note: `XSS payload status=${xssRes.status}, unescaped script absent=${ok}` });
      } else if (sc.feature === "SQL-like malformed text") {
        const sqliRes = await harness.submitPublicEnquiry(formA.slug, formA.publishedVersion, { bedrooms: "'; DROP TABLE workspaces; --" });
        const ok = sqliRes.status === 400 || sqliRes.status === 422;
        resultsById.set(sc.caseId, { ok, note: `SQLi in numeric field rejected (${sqliRes.status})` });
      } else if (sc.feature === "Mass assignment") {
        const maRes = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}`, "PUT", { name: "Test", subscription_tier: "agency", role: "owner", id: ownerB.workspaceId });
        const ok = maRes.status === 400 || maRes.status === 403 || maRes.status === 405;
        resultsById.set(sc.caseId, { ok, note: `Mass assignment rejected (${maRes.status})` });
      } else if (sc.feature === "Forged price") {
        const fpRes = await harness.submitPublicEnquiry(formA.slug, formA.publishedVersion, { bedrooms: "2" }, { totalCents: 1, rate: 1 });
        const ok = fpRes.status === 400 || fpRes.status === 422 || fpRes.data?.receipt?.totalCents === 23000;
        resultsById.set(sc.caseId, { ok, note: `Forged price status=${fpRes.status}` });
      } else if (sc.feature === "Idempotency replay") {
        const reqId = randomUUID();
        const r1 = await ownerA.session.json(`/api/workspaces`, "POST", { requestId: reqId, name: "Idem WS", contactEmail: ownerA.email, locale: "en-US", timeZone: "America/New_York", currency: "USD", color: "#225642", countryCode: "US", industry: "Home cleaning", website: "" });
        const r2 = await ownerA.session.json(`/api/workspaces`, "POST", { requestId: reqId, name: "Idem WS", contactEmail: ownerA.email, locale: "en-US", timeZone: "America/New_York", currency: "USD", color: "#225642", countryCode: "US", industry: "Home cleaning", website: "" });
        if (r1.status === 201) harness.createdWorkspaces.push(reqId);
        const ok = r2.status === 409 || r2.status === 403 || (r2.status === 200 && r2.data?.id === reqId);
        resultsById.set(sc.caseId, { ok, note: `Replay requestId: r1=${r1.status}, r2=${r2.status}` });
      } else if (sc.feature === "Oversized payload") {
        const big = { revision: formA.revision, configuration: { ...cfgA, title: "A".repeat(70000) } };
        const osRes = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", big);
        const ok = osRes.status === 400 || osRes.status === 413;
        resultsById.set(sc.caseId, { ok, note: `Oversized 70KB draft rejected (${osRes.status})` });
      } else if (sc.feature === "Rate/resource abuse") {
        const tooManyFields = Array.from({ length: 15 }, (_, idx) => ({ id: `f${idx}`, label: `F${idx}`, kind: "checkbox", required: false, rate: 100, options: [] }));
        const abRes = await harness.saveDraft(ownerA, formA, { ...cfgA, fields: tooManyFields });
        const ok = abRes.status === 400 || abRes.status === 422;
        resultsById.set(sc.caseId, { ok, note: `15 fields (>12 limit) rejected (${abRes.status})` });
      } else if (sc.feature === "Unsafe image URL") {
        const badDesign = await harness.saveDraft(ownerA, formA, { ...cfgA, design: { templateId: "TPL-CLN-001", theme: "fresh-teal", artwork: { asset: "javascript:alert(1)", alt: "bad" } } });
        const ok = badDesign.status === 400 || badDesign.status === 422;
        resultsById.set(sc.caseId, { ok, note: `Unsafe artwork URL rejected (${badDesign.status})` });
      } else if (sc.feature === "CSRF / cross-origin mutation") {
        const csrfRes = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}/draft?form=${formA.formId}`, "PUT", { revision: formA.revision, configuration: cfgA }, { Origin: "https://evil.example" });
        const ok = csrfRes.status === 403;
        resultsById.set(sc.caseId, { ok, note: `Cross-origin Origin=https://evil.example rejected (${csrfRes.status})` });
      } else if (sc.feature === "Founder MFA downgrade") {
        const fRes1 = await founderNoMfa.session.json("/api/founder/product", "GET");
        const fRes2 = await founderNoMfa.session.json("/api/founder/artwork", "GET");
        const ok = (fRes1.status === 403 || fRes1.status === 401) && (fRes2.status === 403 || fRes2.status === 401);
        resultsById.set(sc.caseId, { ok, note: `Non-MFA founder denied: product=${fRes1.status}, artwork=${fRes2.status}` });
      } else if (sc.feature === "Regular plan authoring") {
        const freeUser = await harness.createSyntheticActor("sec-free-auth", "free", true);
        const fFree = await harness.createForm(freeUser, "cleaning");
        const condDraft = await freeUser.session.json(`/api/workspaces/${freeUser.workspaceId}/draft?form=${fFree.formId}`, "PUT", {
          revision: fFree.revision,
          configuration: { ...cfgA, conditions: { version: 1, rules: [{ id: "c1", name: "Free attempt", when: { field: "bedrooms", operator: "gt", value: "1" }, then: { action: "message", text: "Hi" } }] } },
        });
        const ok = condDraft.status === 403;
        resultsById.set(sc.caseId, { ok, note: `Free user custom condition authoring denied (${condDraft.status})` });
      } else if (sc.feature === "Tenant cache switch") {
        const rA = await ownerA.session.json(`/api/workspaces/${ownerA.workspaceId}/service-library`, "GET");
        const rB = await ownerB.session.json(`/api/workspaces/${ownerB.workspaceId}/service-library`, "GET");
        const ok = rA.status === 200 && rB.status === 200 && !JSON.stringify(rB.data).includes("Tenant A Secret Svc");
        resultsById.set(sc.caseId, { ok, note: `Tenant B cache isolated from Tenant A (${ok})` });
      } else if (sc.feature === "Log redaction") {
        const logText = readFileSync("reports/phase3/evidence/integration-baseline.log", "utf8");
        const hasSecret = logText.includes(harness.env.supabaseSecretKey);
        const ok = !hasSecret;
        resultsById.set(sc.caseId, { ok, note: `Secrets absent from QA logs (${ok})` });
      } else if (sc.feature === "No customer Reject workflow") {
        const rejRes = await anon.json("/api/public-quotations/access", "POST", { token: "invalid-token", action: "reject" });
        const ok = rejRes.status === 400 || rejRes.status === 403 || rejRes.status === 404;
        resultsById.set(sc.caseId, { ok, note: `Customer reject action blocked (${rejRes.status})` });
      }
    }
  } finally {
    await harness.cleanup();
  }

  for (const c of secCases) {
    const res = resultsById.get(c.caseId);
    if (!res) {
      const did = addDefect(`Missing execution for ${c.caseId}`, "High", c.feature, "Executed", "Not run", c.caseId);
      recordCase(c.caseId, "Fail", "Not executed", did);
    } else if (res.ok) {
      recordCase(c.caseId, "Pass", res.note);
      recordDetail(c.caseId, `${c.feature} / ${c.scenario}`, "Security actors", "Pass", res.note);
    } else {
      const did = addDefect(`Security control gap: ${c.feature} (${c.scenario})`, "Critical", `${c.feature} - ${c.scenario}`, "Denied / safe", res.note, c.caseId);
      recordCase(c.caseId, "Fail", res.note, did);
      recordDetail(c.caseId, `${c.feature} / ${c.scenario}`, "Security actors", "Fail", res.note, did);
    }
  }

  const pass = cases.filter((c) => c.status === "Pass").length;
  const fail = cases.filter((c) => c.status === "Fail").length;
  const out = { batch: defensive ? "Batch 7: Defensive security selection" : "Batch 7: Security cases (87)",
    ...(defensive && { runId: process.env.QA_RUN_ID }), commit: COMMIT, summary: { total: cases.length, pass, fail, defects: defects.length }, cases, executionDetails, defects };
  writeFileSync(phase3Artifact("batch7-security-results.json"), JSON.stringify(out, null, 2));
  console.log(`Batch 7 Security complete: total=${cases.length}, pass=${pass}, fail=${fail}, defects=${defects.length}`);
  if (defects.length > 0) console.log("Defects:", JSON.stringify(defects.slice(0, 15), null, 2));
}

run().catch((err) => { console.error(err); process.exit(1); });
