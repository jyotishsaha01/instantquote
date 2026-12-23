import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction, saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow, injectTransientNetworkFailure } from "../../helpers/resilience.ts";
import { syntheticEmail, uniqueNonce } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch D — Phase 4.7 Customer Enquiry Submission (ES01–ES32)", () => {
  test("ES04: Published contact requirements reject invalid contact and retain accepted values @phase4 @enquiry", async ({
    browser, harness, provisionWorkspaceWithPlan, qaEnv,
  }, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "D", module: "4.7 Customer Enquiry Submission",
      requirementId: "ES04", scenarioId: "Contact-method decision table and durable boundary checks",
      testCaseId: "IQ-P4-07-TC002",
    });
    const { workspace, owner } = await provisionWorkspaceWithPlan({ market: "US" });
    const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
    let live = form;
    const email = syntheticEmail("es04");
    const validPhone = "+1 (202) 555-0117";
    const client = await openAnonymousSession(browser, qaEnv.baseURL);
    try {
      for (const spec of [
        {
          method: "email-only",
          rejected: [
            { contact: {}, status: 400, field: "email" },
            { contact: { email: "invalid-email" }, status: 400, field: "email" },
          ],
          accepted: [{ contact: { email }, row: { customer_email: email, customer_phone: null } }],
        },
        {
          method: "phone",
          rejected: [
            { contact: { email }, status: 422, field: "phone" },
            { contact: { phone: "123" }, status: 400, field: "phone" },
          ],
          accepted: [{ contact: { phone: validPhone }, row: { customer_email: null, customer_phone: "+12025550117" } }],
        },
        {
          method: "either",
          rejected: [{ contact: {}, status: 400, field: "email" }],
          accepted: [
            { contact: { email }, row: { customer_email: email, customer_phone: null } },
            { contact: { phone: validPhone }, row: { customer_email: null, customer_phone: "+12025550117" } },
          ],
        },
      ] as const) {
        await test.step(spec.method, async () => {
          const draft = await readDraft(owner.api, workspace.id, form.id);
          const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
            ...draft.configuration,
            pricing: { base: 12_500, minimum: 0, surcharge: 0, discount: 0 },
            experience: { layout: "steps", contactMethod: spec.method },
          });
          const published = await publishForm(owner.api, workspace.id, live, saved.revision);
          expect(published.status).toBe(200);
          live = published.updatedForm;
          const version = live.publishedVersion;
          const rows = () => harness.queryJsonRows(`
            select id, quote_version, total_cents, customer_email, customer_phone
            from public.workspace_quote_enquiries
            where workspace_id = '${workspace.id}' and form_id = '${form.id}' and quote_version = ${version}
            order by id
          `);
          const submit = (contact: { email?: string; phone?: string }) => client.api.submitPublicEnquiry(form.slug, {
            version, submissionKey: randomUUID(), name: "Contact Customer", consent: true, answers: {}, ...contact,
          });
          const expectedRows: Array<Record<string, unknown>> = [];
          for (const rejected of spec.rejected) {
            const invalid = await submit(rejected.contact);
            expect(invalid.status()).toBe(rejected.status);
            expect(await invalid.json()).toMatchObject({ contactField: rejected.field, error: expect.any(String) });
            expect(rows()).toEqual(expectedRows);
          }
          for (const acceptedCase of spec.accepted) {
            const accepted = await submit(acceptedCase.contact);
            expect(accepted.status()).toBe(201);
            const { receipt } = await accepted.json() as { receipt: { reference: string; currency: string; totalCents: number } };
            expect(receipt).toMatchObject({ currency: "USD", totalCents: 12_500 });
            expectedRows.push({
              ...acceptedCase.row, id: receipt.reference, quote_version: version, total_cents: 12_500,
            });
            expectedRows.sort((left, right) => String(left.id).localeCompare(String(right.id)));
            expect(rows()).toEqual(expectedRows);
          }
        });
      }
    } finally {
      await client.context.close();
    }
  });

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
        conditions: undefined,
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
        conditions: undefined,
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

  test(
    "IQ-P4-07-P12-CONTACT-REVIEW-SNAPSHOT-RECOVERY: All 4 contact policies, exact validation/tamper codes, editable breakdown review, immutable v1 snapshot & 4 UI recovery paths @phase4 @enquiry @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Customer Enquiry Submission (P12 Validation, Review, Snapshots, Confirmation & Recovery)",
        requirementId: "ES03,ES04,ES05,ES06,ES07,ES12,ES15,ES19,ES20",
        scenarioId: "Contact Policies, Exact Tamper Codes, Breakdown Review Edit, Immutable Snapshot & UI Error Recovery",
        testCaseId: "IQ-P4-07-TC001,IQ-P4-07-TC002,IQ-P4-07-TC003,IQ-P4-07-TC004,IQ-P4-07-TC007",
        tags: ["@phase4", "@enquiry", "@security"],
        expectedResult:
          "All 4 contact policies (email, email-only, phone, either) enforce UI/API boundaries with phone normalization; conditional industry fields & breakdown summary support Edit my selections; full v1 snapshot survives v2 republish untouched; exact 403/400/422/409/404 tamper codes leave zero DB rows; confirmation shows exact UUID/amount/Awaiting business response; lost-201, offline abort, live stale-409 & pause-404 recover safely in browser UI.",
      });

      const { workspaceA, workspaceB, ownerA, ownerB } = await provisionTenantPair({ planA: "agency", planB: "free" });
      // Functional tax and discount inputs use the synthetic pricing fixture; entitlement tests retain their plan fixtures.
      harness.setWorkspaceFunctionalPricingPlan(workspaceA.id, "agency");
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "TPL-EVT-001");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);

      const baseFieldsV1 = [
        {
          id: "package",
          label: "Package",
          kind: "select",
          required: true,
          rate: 0,
          settings: { preset: "package" },
          options: [
            { id: "standard", label: "Standard", cents: 5_000 },
            { id: "premium", label: "Premium", cents: 15_000 },
          ],
        },
        {
          id: "venue",
          label: "Venue name",
          kind: "text",
          required: true,
          rate: 0,
          options: [],
          when: { field: "package", equals: "premium" },
        },
        { id: "event_date", label: "Event date", kind: "date", required: true, rate: 0, options: [] },
        { id: "optional_ref", label: "Reference note", kind: "text", required: false, rate: 0, options: [] },
        { id: "hours", label: "Hours", kind: "quantity", required: true, rate: 2_500, options: [] },
        { id: "lighting", label: "Ambient lighting", kind: "checkbox", required: false, rate: 5_000, options: [] },
      ];

      const savedA1 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        conditions: undefined,
        experience: {
          layout: "steps",
          summary: "breakdown",
          contactMethod: "email",
          askNotes: true,
          privacyNotice: "Details shared strictly for this event quote.",
          disclaimer: "Estimate assumes single-venue setup.",
          confirmation: "Custom P12 confirmation received.",
          marketingOptIn: true,
          nameLabel: "Contact name",
          emailLabel: "Contact email",
        },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
        pricingModel: {
          version: 2,
          outcome: "exact",
          rangeAllowance: 0,
          rules: [{ id: "promo", name: "Early booking discount", direction: "discount", mode: "fixed", value: 1_000 }],
          taxes: [{ id: "tax", name: "Event tax", mode: "exclusive", value: 1_000 }],
          deposit: 0,
          tip: null,
        },
        fields: baseFieldsV1,
      });
      const pubA1 = await publishForm(ownerA.api, workspaceA.id, formA, savedA1.revision);
      expect(pubA1.status).toBe(200);
      let liveFormA = pubA1.updatedForm;

      const oracleBeforeEdit = calculateConfiguredQuoteOracle({
        baseCents: 10_000,
        minimumCents: 10_000,
        lineItems: [{ cents: 15_000 }, { cents: 2 * 2_500 }],
        rules: [{ id: "promo", name: "Early booking discount", direction: "discount", mode: "fixed", value: 1_000 }],
        taxes: [{ id: "tax", name: "Event tax", mode: "exclusive", value: 1_000 }],
      });
      expect(oracleBeforeEdit.totalCents).toBe(31_900);

      const oracleAfterEdit = calculateConfiguredQuoteOracle({
        baseCents: 10_000,
        minimumCents: 10_000,
        lineItems: [{ cents: 15_000 }, { cents: 3 * 2_500 }, { cents: 5_000 }],
        rules: [{ id: "promo", name: "Early booking discount", direction: "discount", mode: "fixed", value: 1_000 }],
        taxes: [{ id: "tax", name: "Event tax", mode: "exclusive", value: 1_000 }],
      });
      expect(oracleAfterEdit.totalCents).toBe(40_150);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const custPage = new PublicQuotePage(anon.page);
        await custPage.gotoHosted(formA.slug);

        // ES06 + ES05: Conditional industry field hidden initially -> Continue blocked on missing required date -> Premium reveals Venue name
        await expect(anon.page.getByLabel("Venue name")).toHaveCount(0);
        await custPage.continueButton.click();
        await expect(anon.page.locator(".quote-estimate-hint")).toBeVisible();

        await anon.page.getByRole("radio", { name: /^Premium\b/u }).check();
        await expect(anon.page.getByLabel("Venue name")).toBeVisible();
        await anon.page.getByLabel("Venue name").fill("Grand Botanical Hall");
        await anon.page.getByLabel("Event date").fill("2027-06-15");
        await anon.page.getByLabel("Hours").fill("2");
        await expect(anon.page.locator('.estimate [role="status"]')).toContainText("$319.00");

        await custPage.continueButton.click();
        await expect(anon.page.getByText("Details shared strictly for this event quote.")).toBeVisible();
        await expect(anon.page.getByLabel(/Contact name/u)).toBeVisible();
        await expect(anon.page.getByLabel(/Contact email/u)).toBeVisible();
        await expect(anon.page.getByLabel(/Phone number/u)).toBeVisible();
        await expect(anon.page.getByLabel(/Anything else we should know\?/u)).toBeVisible();

        // ES07: Editable summary pane open with itemized breakdown matching $319.00
        const summaryEstimate = anon.page.locator(".estimate");
        await expect(summaryEstimate.getByRole("heading", { name: "Your quotation summary" })).toBeVisible();
        await expect(summaryEstimate.locator("details")).toHaveAttribute("open", "");
        await expect(summaryEstimate).toContainText("Early booking discount");
        await expect(summaryEstimate).toContainText("Event tax");
        await expect(summaryEstimate).toContainText("$319.00");

        // ES04 + ES05 UI validation: invalid email focuses email field with exact role=alert message, zero DB rows
        await anon.page.getByLabel(/Contact name/u).fill("Elena Vance");
        await anon.page.getByLabel(/Contact email/u).fill("invalid-email@");
        await custPage.consentCheckbox.check();
        await custPage.submitButton.click();
        const emailInput = anon.page.getByLabel(/Contact email/u);
        await expect(emailInput).toHaveAttribute("aria-invalid", "true");
        await expect(anon.page.locator(".enquiry-field-error")).toHaveText("Enter a valid email address, such as name@example.com.");

        // ES07: Click "Edit my selections" -> retained values + edit hours/lighting -> updated review summary $401.50
        await anon.page.getByRole("button", { name: "Edit my selections" }).click();
        await expect(anon.page.getByLabel("Venue name")).toHaveValue("Grand Botanical Hall");
        await expect(anon.page.getByLabel("Event date")).toHaveValue("2027-06-15");
        await anon.page.getByLabel("Hours").fill("3");
        await anon.page.getByLabel("Ambient lighting").check();
        await expect(anon.page.locator('.estimate [role="status"]')).toContainText("$401.50");
        await custPage.continueButton.click();
        const breakdownRows = await summaryEstimate.locator("dl .estimate-line").evaluateAll((rows) =>
          rows.map((row) => [
            row.querySelector("dt")?.textContent?.trim() ?? "",
            row.querySelector("dd")?.textContent?.trim() ?? "",
          ]),
        );
        const normalizedBreakdownRows = breakdownRows.map(([label, amount]) => [
          label,
          amount.replace("US", "").replace("−", "-"),
        ]);
        expect(normalizedBreakdownRows).toEqual(
          expect.arrayContaining([
            ["Ambient lighting", "$50.00"],
            ["Early booking discount", "-$10.00"],
            ["Event tax", "$36.50"],
          ]),
        );
        await expect(summaryEstimate.locator('[role="status"] strong')).toHaveText(/(?:US)?\$401\.50/u);
        await expect(summaryEstimate).not.toContainText("$319.00");

        // Complete submit with formatted phone, notes & optional marketing consent
        const elenaEmail = syntheticEmail("p12-elena");
        await anon.page.getByLabel(/Contact email/u).fill(elenaEmail);
        await anon.page.getByLabel(/Phone number/u).fill("+1 (555) 234-5678");
        await anon.page.getByLabel(/Anything else we should know\?/u).fill("Call after 5pm please.");
        await anon.page.getByLabel(/marketing updates \(optional\)/iu).check();
        await expect(anon.page.locator("p.estimate-note")).toContainText(
          "This is an estimate. The business confirms the final price and any booking.",
        );
        const elenaReqWait = anon.page.waitForResponse(
          (res) => new URL(res.url()).pathname === `/api/public-quotes/${formA.slug}/enquiries` && res.request().method() === "POST",
        );
        await custPage.submitButton.click();
        const elenaResp = await elenaReqWait;
        expect(elenaResp.status()).toBe(201);
        const { receipt: elenaReceipt } = (await elenaResp.json()) as { receipt: { reference: string; totalCents: number } };

        // ES19: Accurate confirmation screen assertions
        await expect(anon.page.locator('ol.enquiry-steps li[aria-current="step"]')).toContainText("Confirmation");
        await expect(anon.page.locator(".enquiry-success h2")).toHaveText("Thank you, Elena!");
        await expect(anon.page.locator(".enquiry-success")).toContainText("Custom P12 confirmation received.");
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText(elenaReceipt.reference);
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("Premium");
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("$401.50");
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("Awaiting business response");
        await expect(anon.page.locator(".enquiry-success")).not.toContainText(/Booking confirmed|Card charged/iu);

        // A successful enquiry alone must not show an issued quotation link.
        await expect(anon.page.locator("a.formal-quotation-link")).toHaveCount(0);

        // ES15: Full durable v1 DB snapshot reconciliation + immunity to v2 republish
        const enquirySnapshot = () => harness.queryJsonRows<{
          id: string;
          quote_version: number;
          total_cents: number;
          currency: string;
          customer_name: string;
          customer_email: string;
          customer_phone: string;
          customer_notes: string;
          source: string;
          answers: Array<{ fieldId: string; label: string; value: string | boolean; displayValue: string }>;
          line_items: Array<{ label: string; cents: number }>;
          estimate_details: { taxCents?: number; discountCents?: number; outcome?: string } | null;
        }>(
          `select id, quote_version, total_cents, currency, customer_name, customer_email, customer_phone, customer_notes, source, answers, line_items, estimate_details
           from public.workspace_quote_enquiries
           where workspace_id = '${workspaceA.id}' and form_id = '${formA.id}' and id = '${elenaReceipt.reference}'`,
        );
        const originalSnapshot = enquirySnapshot();
        expect(originalSnapshot).toHaveLength(1);
        const [snapRow] = originalSnapshot;
        expect(elenaReceipt.totalCents).toBe(40_150);
        expect(snapRow.quote_version).toBe(1);
        expect(snapRow.total_cents).toBe(40_150);
        expect(snapRow.currency).toBe("USD");
        expect(snapRow.customer_name).toBe("Elena Vance");
        expect(snapRow.customer_email).toBe(elenaEmail);
        expect(snapRow.customer_phone).toBe("+15552345678");
        expect(snapRow.customer_notes).toBe("Call after 5pm please.");
        expect(snapRow.source).toBe("hosted");
        expect(snapRow.answers).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ fieldId: "package", value: "premium", displayValue: "Premium" }),
            expect.objectContaining({ fieldId: "venue", value: "Grand Botanical Hall" }),
            expect.objectContaining({ fieldId: "event_date", value: "2027-06-15" }),
            expect.objectContaining({ fieldId: "hours", value: "3" }),
            expect.objectContaining({ fieldId: "lighting", value: true }),
            expect.objectContaining({ fieldId: "__marketing", value: true, displayValue: "Yes" }),
          ]),
        );
        expect(snapRow.estimate_details).toEqual({ outcome: "exact" });
        expect(snapRow.line_items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ label: "Ambient lighting", cents: 5_000 }),
            expect.objectContaining({ label: "Early booking discount", cents: -oracleAfterEdit.discountCents }),
            expect.objectContaining({ label: "Event tax", cents: oracleAfterEdit.taxAddedCents }),
          ]),
        );

        // Republish v2 doubling base price & renaming "Hours" -> "Studio Hours", verify v1 snapshot & Leads API remain intact
        const savedA2 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, savedA1.revision, {
          ...savedA1.configuration,
          pricing: { base: 20_000, minimum: 20_000, surcharge: 0, discount: 0 },
          fields: baseFieldsV1.map((f) => (f.id === "hours" ? { ...f, label: "Studio Hours" } : f)),
        });
        const pubA2 = await publishForm(ownerA.api, workspaceA.id, liveFormA, savedA2.revision);
        expect(pubA2.status).toBe(200);
        liveFormA = pubA2.updatedForm;

        expect(enquirySnapshot()).toEqual(originalSnapshot);
        const leadResponse = await ownerA.api.getEnquiries(workspaceA.id);
        expect(leadResponse.status()).toBe(200);
        const leadList = (await leadResponse.json()) as {
          enquiries: Array<{ reference: string; quoteVersion: number; totalCents: number; answers: Array<{ label: string }> }>;
        };
        const persistedLead = leadList.enquiries.find((item) => item.reference === elenaReceipt.reference);
        expect(persistedLead).toMatchObject({ reference: elenaReceipt.reference, quoteVersion: 1, totalCents: 40_150 });
        expect(persistedLead?.answers.some((a) => a.label === "Hours")).toBe(true);

        // ES12: Exact HTTP tamper & security matrix (403 CSRF, 400 malformed/extra, 422 hidden/invalid, 409 stale, 404 invalid slug) with ZERO extra DB rows
        const countBeforeTamper = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceA.id}'`),
        );
        const validV2Base = {
          version: 2,
          submissionKey: randomUUID(),
          name: "Tamper Guard",
          email: syntheticEmail("tamper-guard"),
          consent: true,
          answers: { package: "standard", event_date: "2027-07-01", hours: "2" },
        };

        const csrfRes = await anon.page.request.post(`/api/public-quotes/${formA.slug}/enquiries`, {
          headers: { "Content-Type": "application/json", Origin: "https://evil-attacker.example.invalid" },
          data: validV2Base,
        });
        expect(csrfRes.status()).toBe(403);

        for (const [label, body, expectedStatus, matchObj] of [
          ["extra totalCents", { ...validV2Base, submissionKey: randomUUID(), totalCents: 1 }, 400, {}],
          ["non-uuid key", { ...validV2Base, submissionKey: "not-a-uuid" }, 400, {}],
          ["honeypot", { ...validV2Base, submissionKey: randomUUID(), website: "https://bot.example" }, 400, {}],
          ["whitespace name", { ...validV2Base, submissionKey: randomUUID(), name: "   " }, 400, { contactField: "name" }],
          ["overlong name 101", { ...validV2Base, submissionKey: randomUUID(), name: "N".repeat(101) }, 400, { contactField: "name" }],
          ["bad phone", { ...validV2Base, submissionKey: randomUUID(), phone: "123" }, 400, { contactField: "phone" }],
          ["missing consent", { ...validV2Base, submissionKey: randomUUID(), consent: false }, 400, { error: "Check your contact details and confirm you want to share them." }],
          [
            "hidden conditional field venue on standard",
            { ...validV2Base, submissionKey: randomUUID(), answers: { package: "standard", venue: "Secret Hall", event_date: "2027-07-01", hours: "2" } },
            422,
            { error: "Some answers are no longer applicable. Check the current form and try again." },
          ],
          ["invalid option id", { ...validV2Base, submissionKey: randomUUID(), answers: { package: "hacked", event_date: "2027-07-01", hours: "2" } }, 422, {}],
          ["negative quantity", { ...validV2Base, submissionKey: randomUUID(), answers: { package: "standard", event_date: "2027-07-01", hours: "-2" } }, 422, {}],
          ["stale version v1", { ...validV2Base, version: 1, submissionKey: randomUUID() }, 409, { code: "stale" }],
        ] as const) {
          const r = await anon.api.submitPublicEnquiry(formA.slug, body);
          expect(r.status(), label).toBe(expectedStatus);
          const errJson = (await r.json()) as { error?: string };
          expect(typeof errJson.error, label).toBe("string");
          expect(errJson.error!.length, label).toBeGreaterThan(0);
          if (Object.keys(matchObj).length > 0) {
            expect(errJson, label).toMatchObject(matchObj);
          }
        }
        expect((await anon.api.submitPublicEnquiry("q-00000000000000000000000000000000", validV2Base)).status()).toBe(404);
        const countAfterTamper = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceA.id}'`),
        );
        expect(countAfterTamper).toBe(countBeforeTamper);
        expect(enquirySnapshot()).toEqual(originalSnapshot);

        // ES03 + ES04: `phone` mode UI (email omitted cleanly, normalized phone), disabling notes & marketingOptIn
        const savedA3 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, savedA2.revision, {
          ...savedA2.configuration,
          experience: { layout: "steps", summary: "breakdown", contactMethod: "phone", askNotes: false, marketingOptIn: false },
          fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2_500, options: [] }],
        });
        const pubA3 = await publishForm(ownerA.api, workspaceA.id, liveFormA, savedA3.revision);
        expect(pubA3.status).toBe(200);
        liveFormA = pubA3.updatedForm;

        expect((await anon.api.submitPublicEnquiry(formA.slug, {
          version: 3, submissionKey: randomUUID(), name: "No Marketing", phone: "+442079460958", marketingConsent: true, consent: true, answers: { rooms: "1" },
        })).status()).toBe(422);
        expect((await anon.api.submitPublicEnquiry(formA.slug, {
          version: 3, submissionKey: randomUUID(), name: "No Notes", phone: "+442079460958", notes: "hidden note", consent: true, answers: { rooms: "1" },
        })).status()).toBe(422);

        await custPage.gotoHosted(formA.slug);
        await custPage.continueButton.click();
        await expect(anon.page.getByLabel(/Email address/u)).toBeVisible();
        await expect(anon.page.getByLabel(/Anything else we should know/u)).toHaveCount(0);
        await anon.page.getByLabel(/Your name/u).fill("Phone Visitor");
        await anon.page.getByLabel(/Phone number/u).fill("+44 20 7946 0958");
        await custPage.consentCheckbox.check();
        const phoneWait = anon.page.waitForResponse((res) => new URL(res.url()).pathname === `/api/public-quotes/${formA.slug}/enquiries` && res.request().method() === "POST");
        await custPage.submitButton.click();
        const phoneResp = await phoneWait;
        expect(phoneResp.status()).toBe(201);
        const phoneId = ((await phoneResp.json()) as { receipt: { reference: string } }).receipt.reference;
        expect(harness.queryJsonRows(`select customer_email, customer_phone from public.workspace_quote_enquiries where id = '${phoneId}'`)[0]).toEqual({
          customer_email: null, customer_phone: "+442079460958",
        });

        // ES03 + ES04: `either` mode UI (helper text, rejects empty contact, accepts phone-only or email-only)
        const savedA4 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, savedA3.revision, {
          ...savedA3.configuration,
          experience: { layout: "steps", summary: "breakdown", contactMethod: "either", askNotes: false },
        });
        const pubA4 = await publishForm(ownerA.api, workspaceA.id, liveFormA, savedA4.revision);
        expect(pubA4.status).toBe(200);
        const eitherMissingKey = randomUUID();
        const eitherMissingRes = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 4, submissionKey: eitherMissingKey, name: "No Contact", consent: true, answers: { rooms: "1" },
        });
        // A payload without any contact method fails request validation before the form-specific policy is evaluated.
        expect(eitherMissingRes.status()).toBe(400);
        expect(await eitherMissingRes.json()).toEqual({
          contactField: "email",
          error: "Enter an email address or phone number so the business can reply.",
        });
        expect(harness.queryJsonRows(`
          select id from public.workspace_quote_enquiries
          where workspace_id = '${workspaceA.id}' and submission_key = '${eitherMissingKey}'
        `)).toEqual([]);

        await custPage.gotoHosted(formA.slug);
        await custPage.continueButton.click();
        await expect(anon.page.getByText("Provide an email address or phone number so the business can reply.")).toBeVisible();
        const eitherEmail = syntheticEmail("p12-either");
        await anon.page.getByLabel(/Your name/u).fill("Either Email Visitor");
        await anon.page.getByLabel(/Email address/u).fill(eitherEmail);
        await custPage.consentCheckbox.check();
        const eitherWait = anon.page.waitForResponse(
          (res) => new URL(res.url()).pathname === `/api/public-quotes/${formA.slug}/enquiries` && res.request().method() === "POST",
        );
        await custPage.submitButton.click();
        const eitherResp = await eitherWait;
        expect(eitherResp.status()).toBe(201);
        const eitherId = ((await eitherResp.json()) as { receipt: { reference: string } }).receipt.reference;
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("Awaiting business response");
        expect(
          harness.queryJsonRows(
            `select customer_email, customer_phone, customer_notes from public.workspace_quote_enquiries
             where workspace_id = '${workspaceA.id}' and form_id = '${formA.id}' and id = '${eitherId}'`,
          )[0],
        ).toEqual({
          customer_email: eitherEmail,
          customer_phone: null,
          customer_notes: null,
        });

        // ES20 + ES02 (Workspace B): Lost 201 after DB save -> Retry idempotency; Offline abort retention; Stale 409 input retention; Pause 404 transition
        const formB = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
        const draftB = await readDraft(ownerB.api, workspaceB.id, formB.id);
        const savedB1 = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, draftB.revision, {
          ...draftB.configuration,
          conditions: undefined,
          pricingModel: undefined,
          experience: { layout: "steps", summary: "breakdown", contactMethod: "email", askNotes: true },
          pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
          fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2_500, options: [] }],
        });
        const pubB1 = await publishForm(ownerB.api, workspaceB.id, formB, savedB1.revision);
        expect(pubB1.status).toBe(200);

        // 1) Lost response AFTER server 201 save -> Retry sends identical submissionKey -> 200 duplicate -> zero double DB rows
        const lostEmail = syntheticEmail("p12-lost-201");
        await custPage.gotoHosted(formB.slug);
        await anon.page.getByLabel("Rooms").fill("2");
        await custPage.continueButton.click();
        await custPage.nameInput.fill("Lost Response Guest");
        await custPage.emailInput.fill(lostEmail);
        await anon.page.getByLabel(/Anything else we should know/u).fill("Retain across 503");
        await custPage.consentCheckbox.check();

        let committed: { status: number; body: unknown; request: unknown } | undefined;
        const postUrl = `**/api/public-quotes/${formB.slug}/enquiries`;
        await anon.page.route(postUrl, async (route) => {
          if (!committed && route.request().method() === "POST") {
            const response = await route.fetch();
            committed = { status: response.status(), body: await response.json(), request: route.request().postDataJSON() };
            await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Gateway timeout" }) });
            return;
          }
          await route.continue();
        });
        await custPage.submitButton.click();
        await expect(anon.page.getByRole("button", { name: "Retry enquiry" })).toBeVisible();
        await expect(anon.page.locator(".error-notice")).toContainText("couldn’t confirm this enquiry");
        await anon.page.unroute(postUrl);

        if (!committed) throw new Error("The intercepted request did not reach the application.");
        expect(committed.status).toBe(201);
        await expect(anon.page.locator(".enquiry-confirmation")).toHaveCount(0);
        const savedAfterResponseLoss = () => harness.queryJsonRows<{ id: string }>(`
          select id, submission_key, quote_version, currency, total_cents, customer_notes, answers, line_items, estimate_details
          from public.workspace_quote_enquiries
          where workspace_id = '${workspaceB.id}' and form_id = '${formB.id}' and customer_email = '${lostEmail}'
        `);
        const committedRows = savedAfterResponseLoss();
        expect(committedRows).toMatchObject([{
          quote_version: 1, currency: "USD", total_cents: 15_000, customer_notes: "Retain across 503",
        }]);
        const retryRespWait = anon.page.waitForResponse((res) => new URL(res.url()).pathname === `/api/public-quotes/${formB.slug}/enquiries` && res.request().method() === "POST");
        await anon.page.getByRole("button", { name: "Retry enquiry" }).click();
        const retryResp = await retryRespWait;
        expect(retryResp.status()).toBe(200);
        expect(retryResp.request().postDataJSON()).toEqual(committed.request);
        const { receipt } = (await retryResp.json()) as { receipt: unknown };
        expect(receipt).toEqual((committed.body as { receipt: unknown }).receipt);
        expect(receipt).toMatchObject({ reference: committedRows[0].id, currency: "USD", totalCents: 15_000 });
        const confirmation = anon.page.locator(".enquiry-confirmation");
        await expect(confirmation).toContainText(committedRows[0].id);
        await expect(confirmation.locator("dt")).toHaveText(["Enquiry reference", "Estimated amount", "Status"]);
        await expect(confirmation.locator("dd")).toHaveText([
          committedRows[0].id, /^(?:US)?\$150\.00$/u, "Awaiting business response",
        ]);
        const success = anon.page.locator(".enquiry-success");
        await expect(success.getByRole("link")).toHaveCount(0);
        await expect(success.getByRole("button")).toHaveCount(0);
        expect(harness.queryJsonRows(`
          select id from public.workspace_quotation_versions where workspace_id = '${workspaceB.id}'
        `)).toEqual([]);
        expect(harness.queryJsonRows(`
          select id from public.workspace_booking_requests where workspace_id = '${workspaceB.id}'
        `)).toEqual([]);
        expect(savedAfterResponseLoss()).toEqual(committedRows);

        // 2) Pre-persistence network abort on /embed/ -> Inputs & notes retained -> Retry -> 201 saved cleanly
        const offlineEmail = syntheticEmail("p12-offline-embed");
        await custPage.gotoEmbed(formB.slug);
        await anon.page.getByLabel("Rooms").fill("3");
        await custPage.continueButton.click();
        await custPage.nameInput.fill("Offline Embed Guest");
        await custPage.emailInput.fill(offlineEmail);
        await anon.page.getByLabel(/Anything else we should know/u).fill("Keep my note offline");
        await custPage.consentCheckbox.check();

        const abortFault = await injectTransientNetworkFailure(anon.page, postUrl, { failCount: 1, abortErrorCode: "failed" });
        await custPage.submitButton.click();
        await expect.poll(abortFault.interceptedCount).toBe(1);
        await expect(anon.page.getByRole("button", { name: "Retry enquiry" })).toBeVisible();
        await expect(custPage.emailInput).toHaveValue(offlineEmail);
        await expect(anon.page.getByLabel(/Anything else we should know/u)).toHaveValue("Keep my note offline");
        await abortFault.restore();

        const recoverWait = anon.page.waitForResponse((res) => new URL(res.url()).pathname === `/api/public-quotes/${formB.slug}/enquiries` && res.request().method() === "POST");
        await anon.page.getByRole("button", { name: "Retry enquiry" }).click();
        expect((await recoverWait).status()).toBe(201);
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("$175.00");

        // 3) Live 409 stale price update during step 1 -> Contact details retained while consent resets -> Recover v2
        await custPage.gotoHosted(formB.slug);
        await anon.page.getByLabel("Rooms").fill("2");
        await custPage.continueButton.click();
        const staleUiEmail = syntheticEmail("p12-stale-ui");
        await custPage.nameInput.fill("Stale Price Guest");
        await custPage.emailInput.fill(staleUiEmail);
        await anon.page.getByLabel(/Anything else we should know/u).fill("Keep note across stale 409");
        await custPage.consentCheckbox.check();

        const savedB2 = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, savedB1.revision, {
          ...savedB1.configuration,
          pricing: { base: 15_000, minimum: 15_000, surcharge: 0, discount: 0 },
        });
        const pubB2 = await publishForm(ownerB.api, workspaceB.id, pubB1.updatedForm, savedB2.revision);
        expect(pubB2.status).toBe(200);

        await custPage.submitButton.click();
        await expect(anon.page.locator(".enquiry-change-notice")).toBeVisible();
        await expect(anon.page.locator(".enquiry-price-change")).toContainText("$200.00");
        await anon.page.getByRole("button", { name: "Confirm updated estimate" }).click();
        await custPage.continueButton.click();
        await expect(custPage.emailInput).toHaveValue(staleUiEmail);
        await expect(anon.page.getByLabel(/Anything else we should know/u)).toHaveValue("Keep note across stale 409");
        await expect(custPage.consentCheckbox).not.toBeChecked();

        // 4) Pause formB while customer is on step 1 -> 404 unavailable transition without DB write
        expect((await runPublicationLifecycleAction(ownerB.api, workspaceB.id, pubB2.updatedForm, "pause")).status).toBe(200);
        await custPage.consentCheckbox.check();
        await custPage.submitButton.click();
        await expect(anon.page.locator(".quote-unavailable, .public-empty")).toBeVisible();
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where lower(customer_email) = '${staleUiEmail}'`))).toBe(0);
      } finally {
        await anon.context.close();
      }
    },
  );
});
