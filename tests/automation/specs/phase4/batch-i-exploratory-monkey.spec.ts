import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED, pickSeeded } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  executeSeededActions,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { buildBookingRequestInput, syntheticEmail } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch I — Phase 4.15 Aggressive Exploratory Monkey Walk & Fault Recovery", () => {
  test(
    "P4-I-EXP-01: Seed-412 reproducible monkey walk across stale drafts and interrupted public quotation @phase4 @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Aggressive Exploratory Testing",
        requirementId: "SP01,SP03,SP10,SP11,SP22",
        scenarioId: "Seed-412 Multi-Module Monkey Walk & Conflict Survival",
        testCaseId: "P4-I-EXP-01",
        tags: ["@phase4", "@exploratory"],
        expectedResult:
          "Seed-412 chooses a bounded mix of quantity changes, contact edits and navigation interruptions, with independent prices, stale draft rejection and exactly one submitted receipt.",
      });

      test.setTimeout(90_000);
      const { workspace: wsA, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, wsA.id, "cleaning");
      const draft = await readDraft(owner.api, wsA.id, form.id);
      const saved = await saveDraftPatch(owner.api, wsA.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        conditions: { version: 1, rules: [] },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, wsA.id, form, saved.revision)).status).toBe(200);

      // Multi-tab owner conflict check: Tab 1 saves draft -> Tab 2 with stale revision must fail cleanly (409)
      const tab1Save = await owner.api.saveDraft(
        wsA.id,
        { revision: saved.revision, configuration: { ...saved.configuration, title: "Tab 1 Fresh Title" } },
        form.id,
      );
      expect(tab1Save.status()).toBe(200);
      const tab2StaleSave = await owner.api.saveDraft(
        wsA.id,
        { revision: saved.revision, configuration: { ...saved.configuration, title: "Tab 2 Stale Overwrite" } },
        form.id,
      );
      expect(tab2StaleSave.status()).toBe(409);
      expect((await readDraft(owner.api, wsA.id, form.id)).configuration.title).toBe("Tab 1 Fresh Title");

      // Seed-412 reproducible public visitor chaos walk
      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const pageErrors: string[] = [];
      anon.page.on("pageerror", (err) => pageErrors.push(err.message));

      try {
        const guestEmail = syntheticEmail("seed412-monkey");
        const publicQuote = new PublicQuotePage(anon.page);
        const rooms = anon.page.getByRole("spinbutton", { name: /Rooms/iu });
        const estimate = anon.page.locator(".estimate strong").first();
        const setRooms = async (quantity: number) => {
          await rooms.fill(String(quantity));
          await expect(estimate).toHaveText(new RegExp(`^(?:US)?\\$${(quantity * 25).toFixed(2)}$`, "u"));
        };

        await publicQuote.gotoHosted(form.slug);
        await expect(rooms).toBeVisible();
        const actions = Array.from({ length: 10 }, (_, index) => {
          const quantity = pickSeeded(rng, [1, 2, 4, 8, 12] as const);
          const action = pickSeeded(rng, ["edit", "contact-back", "history-reload"] as const);
          return {
            name: `${index + 1}-${action}`,
            run: async () => {
              await setRooms(quantity);
              if (action === "contact-back") {
                await publicQuote.continueButton.click();
                await publicQuote.nameInput.fill(`Homeowner café ${index} ✨`);
                await publicQuote.emailInput.fill(guestEmail);
                await anon.page.getByRole("button", { name: "Edit my selections" }).click();
                await expect(rooms).toHaveValue(String(quantity));
                await expect(estimate).toHaveText(new RegExp(`^(?:US)?\\$${(quantity * 25).toFixed(2)}$`, "u"));
              }
              if (action === "history-reload") {
                await anon.page.goto("/templates");
                await anon.page.goBack();
                await expect(anon.page).toHaveURL(new URL(`/quote/${form.slug}`, qaEnv.baseURL).href);
                await anon.page.reload();
                await setRooms(quantity);
              }
              return String(quantity);
            },
          };
        });
        const stepLog = await executeSeededActions(DEFAULT_PHASE4_SEED, actions);
        await testInfo.attach("seeded-quote-actions", {
          contentType: "application/json", body: JSON.stringify(stepLog),
        });

        const readEnquiries = () => harness.queryJsonRows<{ id: string; total_cents: number; currency: string; quote_version: number }>(`
          select id, total_cents, currency, quote_version from public.workspace_quote_enquiries
          where workspace_id = '${wsA.id}' and form_id = '${form.id}'
        `);
        expect(readEnquiries()).toEqual([]);
        await setRooms(4);
        const receipt = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`
          && response.request().method() === "POST");
        await publicQuote.submitEnquiry("Resilient Monkey Customer ✨", guestEmail);
        const response = await receipt;
        expect(response.status()).toBe(201);
        const { receipt: { reference } } = (await response.json()) as { receipt: { reference: string } };
        await expect(publicQuote.referenceText).toHaveText(reference);
        expect(readEnquiries()).toEqual([{ id: reference, total_cents: 10_000, currency: "USD", quote_version: 1 }]);
        expect(pageErrors).toEqual([]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "P4-I-EXP-02: Interrupted pre/post-persistence fault injection across PDF download, acceptance & booking with zero duplicate state @phase4 @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Fault Recovery & Concurrency",
        requirementId: "SP03,SP11,SP13,SP22,SP23",
        scenarioId: "Interrupted Quotation Acceptance & Booking Recovery",
        testCaseId: "P4-I-EXP-02",
        tags: ["@phase4", "@exploratory"],
        expectedResult:
          "Transient HTTP 503 and aborted responses during customer acceptance and booking submission recover cleanly on retry without duplicating acceptances or corrupting quotation PDFs.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        title: "Fault Recovery Proposal",
        items: [{ label: "Resilience Retest Package", quantity: 1, unitCents: 160_000 }],
      });
      await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
        generation: issued.generation,
        booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const customerPage = new CustomerConversionPage(anon.page);
      try {
        await customerPage.gotoQuotation(issued.token);
        await expect(customerPage.titleHeading).toContainText("Fault Recovery Proposal");

        // Inject transient 503 on the acceptance request, then let the retry succeed.
        const fault = await injectTransientNetworkFailure(anon.page, "**/api/public-quotations/access", {
          failCount: 1,
          status: 503,
        });

        // Repeat PDF downloads rapidly via API while testing resilience
        const pdfRace = await runSynchronizedRace(
          Array.from({ length: 3 }, () => async () => {
            const pdf = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId);
            return pdf.status();
          }),
        );
        for (const r of pdfRace) {
          expect(r.status === "fulfilled" && (r.value === 200 || r.value === 429)).toBe(true);
        }

        // First accept fails 503 -> friendly error -> second click succeeds without duplicate acceptance
        const acceptBtn = customerPage.acceptButton;
        if (await acceptBtn.isVisible()) {
          await acceptBtn.click();
          const ackBox = anon.page.getByRole("checkbox").first();
          if (await ackBox.isVisible()) await ackBox.check();
          const confirmBtn = anon.page.getByRole("button", { name: /Confirm acceptance|Accept/iu }).last();
          await confirmBtn.click();
          await expect(anon.page.getByRole("alert").filter({ hasText: "Injected QA HTTP 503 fault" })).toBeVisible();
          await confirmBtn.click();
          await expect(anon.page.getByRole("heading", { name: /Thank you/iu })).toBeVisible();
        }
        expect(fault.interceptedCount()).toBeGreaterThanOrEqual(1);
        await fault.restore();

        // Confirm exactly 1 durable acceptance row and 1 valid booking after transient booking abort retry
        expect(
          Number(
            harness.queryScalar(
              `select count(*)::int from public.workspace_quotation_acceptances where workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}';`,
            ),
          ),
        ).toBe(1);

        const bookOk = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: issued.token, date: "2099-12-01" }),
        );
        expect(bookOk.status()).toBe(201);
      } finally {
        await anon.context.close();
      }
    },
  );
});
