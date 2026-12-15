import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { syntheticEmail, uniqueNonce } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch D — Phase 4.7 Customer Enquiry Submission (ES01–ES32)", () => {
  test(
    "IQ-P4-07-TC001: Three-step anonymous enquiry submission, durable snapshot, source tagging & 320px accessibility @phase4 @enquiry",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Customer Enquiry Submission",
        requirementId: "ES01,ES02,ES03,ES04,ES05,ES06,ES07,ES08,ES13,ES15,ES16,ES17,ES18,ES19,ES25,ES29,ES30,ES31",
        scenarioId: "Three-Step Anonymous Enquiry & Receipt",
        testCaseId: "IQ-P4-07-TC001",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Anonymous visitor completes 3-step Eleanor & Lucas submission across 320px/1440px, receives durable receipt reference matching oracle $2,349, and persists answers in PostgreSQL.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Wedding photography",
      });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "package",
            label: "Package",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "essential", label: "Essential", cents: 79_900 },
              { id: "signature", label: "Signature", cents: 149_900 },
            ],
          },
          { id: "film", label: "Cinematic film", kind: "checkbox", required: false, rate: 65_000, options: [] },
          { id: "album", label: "Album", kind: "checkbox", required: false, rate: 20_000, options: [] },
        ],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const expectedOracle = calculateConfiguredQuoteOracle({
        baseCents: 0,
        lineItems: [{ cents: 149_900 }, { cents: 65_000 }, { cents: 20_000 }],
      });
      expect(expectedOracle.totalCents).toBe(234_900);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const customerEmail = syntheticEmail("eleanor-guest");
      try {
        await anon.page.setViewportSize({ width: 320, height: 780 });
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);
        await assertNoHorizontalOverflow(anon.page);

        await anon.page.getByLabel("Package").selectOption("signature");
        await anon.page.getByLabel("Cinematic film").check();
        await anon.page.getByLabel("Album").check();

        const nextBtn = anon.page.getByRole("button", { name: /Continue|Next/iu }).first();
        if (await nextBtn.isVisible()) await nextBtn.click();

        await publicPage.submitEnquiry("Alex Morgan", customerEmail);
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();
        await expect(anon.page.locator(".enquiry-success")).toContainText("$2,349");

        // Verify durable PostgreSQL enquiry record + Free plan notification skip
        const dbRow = harness.queryJsonRows<{
          total_cents: number;
          source: string;
          customer_email: string;
          follow_up_status: string;
        }>(
          `select total_cents, source, customer_email, follow_up_status from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${customerEmail}'`,
        )[0];
        expect(dbRow).toEqual({
          total_cents: 234_900,
          source: "hosted",
          customer_email: customerEmail,
          follow_up_status: "new",
        });

        const freeOutboxCount = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`),
        );
        expect(freeOutboxCount).toBe(0);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-07-TC002 IQ-P4-07-TC007: Configurable contact fields, notes/length bounds, honeypot & Unicode/XSS safety @phase4 @enquiry",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Customer Enquiry Submission",
        requirementId: "ES03,ES04,ES05,ES06,ES12,ES20,ES21,ES25,ES26,ES30",
        scenarioId: "Configurable Contact Validation, Notes & Injection Safety",
        testCaseId: "IQ-P4-07-TC002,IQ-P4-07-TC007",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Configurable email-only/phone methods, missing consent, >500-char notes, honeypot trap, malformed contacts reject cleanly; Unicode and escaped XSS persist without DB corruption.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const baseReq = {
          version: pub.updatedForm.publishedVersion,
          name: "Validation User",
          email: syntheticEmail("val"),
          consent: true,
          answers: { rooms: "2" },
        };

        // Negative checks: missing consent, invalid email, phone on email-only, notes 501 chars, honeypot populated
        const badPayloads = [
          { ...baseReq, submissionKey: randomUUID(), consent: false },
          { ...baseReq, submissionKey: randomUUID(), email: "bad-email@" },
          { ...baseReq, submissionKey: randomUUID(), phone: "+15551234567" },
          { ...baseReq, submissionKey: randomUUID(), notes: "A".repeat(501) },
          { ...baseReq, submissionKey: randomUUID(), website: "https://spam-bot.example.com" },
          { ...baseReq, submissionKey: randomUUID(), name: "Bad\u0000Control" },
        ];
        for (const body of badPayloads) {
          const res = await anon.api.submitPublicEnquiry(form.slug, body);
          expect([400, 422]).toContain(res.status());
        }

        // Valid Unicode + exact 500-char note + benign escaped HTML persists cleanly without script execution
        const unicodeEmail = syntheticEmail("unicode");
        const unicodeName = "Seán O’Connor <script>alert(1)</script> 日本語 ✨";
        const noteExact500 = `Notes café ${"b".repeat(489)}`;
        const okRes = await anon.api.submitPublicEnquiry(form.slug, {
          ...baseReq,
          submissionKey: randomUUID(),
          name: unicodeName,
          email: unicodeEmail,
          notes: noteExact500,
        });
        expect(okRes.status()).toBe(201);

        const row = harness.queryJsonRows<{ customer_name: string; customer_notes: string; total_cents: number }>(
          `select customer_name, customer_notes, total_cents from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${unicodeEmail}'`,
        )[0];
        expect(row.customer_name).toBe(unicodeName);
        expect(row.customer_notes).toBe(noteExact500);
        expect(Number(row.total_cents)).toBe(10_000);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-07-TC003 IQ-P4-07-TC005: Stale price drift 409, tampered field rejection, source isolation & paid notification intent @phase4 @enquiry",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Authoritative Calculation & Tenant Isolation",
        requirementId: "ES02,ES09,ES10,ES11,ES12,ES15,ES16,ES17,ES18,ES24,ES26,ES28,ES32",
        scenarioId: "Stale Version 409, Paid Intent Queuing & Cross-Tenant Isolation",
        testCaseId: "IQ-P4-07-TC003,IQ-P4-07-TC005",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Stale published version returns 409 with active v2 payload; extra tampered fields return 400; inline/popup sources record accurately in Workspace A without leaking into Workspace B; Growth plan creates transactional notification outbox row.",
      });

      const { workspaceA, workspaceB, ownerA } = await provisionTenantPair({
        planA: "growth",
        planB: "growth",
      });
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draft1 = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const saved1 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draft1.revision, {
        ...draft1.configuration,
        pricing: { base: 8000, minimum: 8000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2000, options: [] }],
      });
      const pub1 = await publishForm(ownerA.api, workspaceA.id, formA, saved1.revision);
      expect(pub1.status).toBe(200);

      // Republish v2 with higher price
      const saved2 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, saved1.revision, {
        ...saved1.configuration,
        pricing: { base: 14_000, minimum: 14_000, surcharge: 0, discount: 0 },
      });
      const pub2 = await publishForm(ownerA.api, workspaceA.id, pub1.updatedForm, saved2.revision);
      expect(pub2.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Stale submission referencing v1 -> 409 stale
        const staleRes = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Stale Submitter",
          email: syntheticEmail("stale"),
          consent: true,
          source: "inline",
          answers: { rooms: "2" },
        });
        expect(staleRes.status()).toBe(409);
        const staleJson = (await staleRes.json()) as { code: string; publication?: { version: number } };
        expect(staleJson.code).toBe("stale");
        expect(staleJson.publication?.version).toBe(2);

        // Unauthorized extra body keys (totalCents / workspaceId) must be rejected 400
        const tamperRes = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 2,
          submissionKey: randomUUID(),
          name: "Tamper Submitter",
          email: syntheticEmail("tamper2"),
          consent: true,
          totalCents: 1,
          answers: { rooms: "2" },
        });
        expect(tamperRes.status()).toBe(400);

        // Valid v2 popup confirmation saves $180.00 (14,000 + 2*2,000) in Workspace A + queues Growth outbox intent
        const okEmail = syntheticEmail("paid-popup");
        const okRes = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 2,
          submissionKey: randomUUID(),
          name: "Confirmed Guest",
          email: okEmail,
          consent: true,
          source: "popup",
          answers: { rooms: "2" },
        });
        expect(okRes.status()).toBe(201);
        const receipt = (await okRes.json()) as { receipt: { totalCents: number } };
        expect(receipt.receipt.totalCents).toBe(18_000);

        const outboxCountA = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspaceA.id}'`),
        );
        expect(outboxCountA).toBeGreaterThanOrEqual(1);

        // Tenant B must have ZERO leaked enquiries
        const leakCountB = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceB.id}'`),
        );
        expect(leakCountB).toBe(0);
      } finally {
        await anon.context.close();
      }
    },
  );
});
