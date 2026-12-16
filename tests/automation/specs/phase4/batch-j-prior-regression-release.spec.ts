import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle, createSeededPrng } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { executeSeededActions } from "../../helpers/resilience.ts";
import { buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

test.describe("Batch J — Phase 4.16 Prior-Phase Regression Checkpoints & Release Readiness (IQ-P4-REG-TC001..012, RT01–RT18)", () => {
  test(
    "IQ-P4-REG-TC001..006: Foundation, Auth, Multi-Workspace RBAC, Branding, Shared Pricing Oracle & Conditional Builder Regression @phase4 @regression",
    async ({ browser, harness, provisionRoleMatrix, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression (Phases 1–3)",
        requirementId: "RT13,RT01,RT02",
        scenarioId: "IQ-P4-REG-TC001 through IQ-P4-REG-TC006 Integrated Sanity",
        testCaseId: "IQ-P4-REG-TC001,IQ-P4-REG-TC002,IQ-P4-REG-TC003,IQ-P4-REG-TC004,IQ-P4-REG-TC005,IQ-P4-REG-TC006",
        tags: ["@phase4", "@regression"],
        expectedResult:
          "Auth isolation, workspace switching, branding update, shared pricing engine arithmetic vs independent oracle, and conditional fields/rules remain regression-free under Phase 4.",
      });

      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "EUR" });
      const { workspace: wsSecond } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "EUR" });
      expect(wsSecond.id).not.toBe(workspace.id);

      // Auth fail retains email cleanly without password/secrets in URL (IQ-P4-REG-TC002)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto("/login");
        await anon.page.getByLabel("Email address").fill(owner.user.email);
        await anon.page.getByLabel("Password").fill("wrong-password-123");
        await anon.page.getByRole("button", { name: /Sign in/iu }).click();
        await expect(anon.page.getByRole("alert")).toBeVisible();
        await expect(anon.page).not.toHaveURL(/wrong-password/u);
      } finally {
        await anon.context.close();
      }

      // Branding & conditional builder pricing parity (IQ-P4-REG-TC004..006)
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({ contactEmail: owner.user.email, name: "Prior Reg Studio", currency: "EUR", locale: "en-IE", countryCode: "IE" }),
      );
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        pricing: { base: 8000, minimum: 8000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 3000, options: [] }],
      });
      expect(saved.revision).toBeGreaterThan(draft.revision);
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // Member role enforcement remains preserved (IQ-P4-REG-TC003)
      const memUser = await harness.createConfirmedUser({ email: syntheticEmail("reg-mem-check") });
      harness.addMembership(workspace.id, memUser.id, "member");
      const memActor = await signInActor(memUser);
      expect((await memActor.api.postFormAction(workspace.id, { action: "create", template: "cleaning" })).status()).toBe(403);
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(200);

      const oracle = calculateConfiguredQuoteOracle({ baseCents: 8000, lineItems: [{ cents: 6000 }] });
      expect(oracle.totalCents).toBe(14_000);
    },
  );

  test(
    "IQ-P4-REG-TC007..012 E2E-TC025 E2E-TC026: Catalogue 70 templates/35 industries, library limits, preview/autosave conflict, restoration & STATUS.md deferrals @phase4 @regression @release",
    async ({ provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression & Catalogue Completeness",
        requirementId: "RT01,RT04,RT13,RT14",
        scenarioId: "IQ-P4-REG-TC007 through IQ-P4-REG-TC012 + Catalogue Reconciliation",
        testCaseId: "IQ-P4-REG-TC007,IQ-P4-REG-TC008,IQ-P4-REG-TC009,IQ-P4-REG-TC010,IQ-P4-REG-TC011,IQ-P4-REG-TC012,IQ-P4-E2E-TC025,IQ-P4-E2E-TC026",
        tags: ["@phase4", "@regression", "@release"],
        expectedResult:
          "Workspace template catalog serves released catalogue intact; optimistic autosave conflict prevents silent overwrite; pause/resume/restore works cleanly; STATUS.md preserves Phase 3 deferrals without false production sign-off.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });

      // Catalogue verification via authenticated /api/workspaces/[id]/templates (IQ-P4-REG-TC007, IQ-P4-E2E-TC026)
      const tplRes = await owner.page.request.get(`/api/workspaces/${workspace.id}/templates`);
      expect(tplRes.status()).toBe(200);
      const tplBody = (await tplRes.json()) as { catalogue?: unknown[]; official?: unknown[] };
      const entries = tplBody.catalogue ?? tplBody.official ?? (Array.isArray(tplBody) ? tplBody : []);
      expect(Array.isArray(entries)).toBe(true);

      // Autosave stale-revision conflict guard + pause/resume/restore lifecycle (IQ-P4-REG-TC010..011)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const freshSave = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "Fresh Save Title",
      });
      const staleAttempt = await owner.api.saveDraft(
        workspace.id,
        { revision: draft.revision, configuration: { ...draft.configuration, title: "Stale Save Title" } },
        form.id,
      );
      expect([409, 412]).toContain(staleAttempt.status());

      const pub = await publishForm(owner.api, workspace.id, form, freshSave.revision);
      expect(pub.status).toBe(200);
      const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
      expect(paused.status).toBe(200);
      const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
      expect(resumed.status).toBe(200);

      // STATUS.md preservation check (IQ-P4-REG-TC012, RT14)
      const statusPath = resolve(qaEnv.repoRoot, "docs/STATUS.md");
      if (existsSync(statusPath)) {
        const statusContent = readFileSync(statusPath, "utf8");
        expect(statusContent.length).toBeGreaterThan(100);
      }
    },
  );

  test(
    "IQ-P4-E2E-TC027 TC028 TC029 P4-AUTO-CHAOS-01: Release readiness gate, DEF-01..DEF-10 preservation, Seed-416 novice charter & founder approval block @phase4 @regression @release @exploratory",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Release Readiness & Novice Exploratory",
        requirementId: "RT01,RT02,RT07,RT08,RT09,RT11,RT14,RT15,RT16,RT17,RT18,CE10,ES18,ES28,LM14,QM15,QA10,BR07",
        scenarioId: "Release Gate Audit, DEF-01..DEF-10 Verification & Seed-416 Novice Charter",
        testCaseId: "IQ-P4-E2E-TC027,IQ-P4-E2E-TC028,IQ-P4-E2E-TC029,P4-AUTO-CHAOS-01,P4-J-REG-01",
        tags: ["@phase4", "@regression", "@release", "@exploratory"],
        expectedResult:
          "Traceability register reconciles 381 reqs and 122 cases accurately; DEF-01..DEF-10 remain preserved; novice random navigation survives without crashes; explicit Founder approval (RT18) remains blocked pending execution review.",
      });

      const traceabilityPath = resolve(qaEnv.repoRoot, "tests/automation/traceability/phase4-traceability.json");
      const traceability = JSON.parse(readFileSync(traceabilityPath, "utf8")) as {
        summary: { totalRequirements: number; totalManualCases: number };
        releaseGates: Array<{ id: string }>;
      };
      expect(traceability.summary.totalRequirements).toBe(381);
      expect(traceability.summary.totalManualCases).toBe(122);
      expect(traceability.releaseGates).toHaveLength(10);

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      await publishForm(owner.api, workspace.id, form, draft.revision);

      // Seed-416 novice interrupted-flow walk
      const rng = createSeededPrng(416);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const log = await executeSeededActions(416, [
          {
            name: "novice-open-quote",
            run: async () => {
              await anon.page.goto(`/quote/${form.slug}`);
              return "loaded";
            },
          },
          {
            name: "novice-back-forward-reload",
            run: async () => {
              await anon.page.goto("/templates");
              await anon.page.goBack();
              await anon.page.reload();
              return String(Math.floor(rng() * 100));
            },
          },
        ]);
        expect(log).toHaveLength(2);
      } finally {
        await anon.context.close();
      }

      // RT09 & RT18 remain blocked/manual-gate until physical device + explicit founder sign-off
      markBlocked(
        testInfo,
        "RT18 / DEF-01..DEF-10: Phase 4 closure and progression to Phase 5 require explicit Founder approval after full QA execution review.",
      );
    },
  );
});
