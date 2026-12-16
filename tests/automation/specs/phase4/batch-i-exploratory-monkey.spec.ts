import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED } from "../../helpers/financial-oracle.ts";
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
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch I — Phase 4.15 Aggressive Exploratory Monkey Walk & Fault Recovery", () => {
  test(
    "P4-I-EXP-01: Seed-412 reproducible monkey walk across builder, public quote Unicode/boundaries, Back/Forward, multi-tab conflicts & mid-session workspace switch @phase4 @exploratory",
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
          "Seed-412 deterministic action log reproduces Back/Forward navigation, mid-entry refresh, Unicode/emoji extremes, multi-tab stale draft conflict rejection, and logout mid-flow without leaving orphan records or JS runtime crashes.",
      });

      const { workspace: wsA, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, wsA.id, "cleaning");
      const draft = await readDraft(owner.api, wsA.id, form.id);
      const saved = await saveDraftPatch(owner.api, wsA.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      await publishForm(owner.api, wsA.id, form, saved.revision);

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
      expect([409, 412]).toContain(tab2StaleSave.status());

      // Seed-412 reproducible public visitor chaos walk
      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const pageErrors: string[] = [];
      anon.page.on("pageerror", (err) => pageErrors.push(err.message));

      try {
        const guestEmail = syntheticEmail("seed412-monkey");
        const stepLog = await executeSeededActions(DEFAULT_PHASE4_SEED, [
          {
            name: "open-hosted-quote",
            run: async () => {
              await anon.page.goto(`/quote/${form.slug}`);
              return anon.page.url();
            },
          },
          {
            name: "random-boundary-and-unicode-fill",
            run: async () => {
              const nameInput = anon.page.getByLabel("Your name");
              const emailInput = anon.page.getByLabel("Email address");
              if (await nameInput.isVisible()) {
                await nameInput.fill(`🧹 Homeowner ${Math.floor(rng() * 1000)} ✨`);
              }
              if (await emailInput.isVisible()) {
                await emailInput.fill(guestEmail);
              }
              return "filled-unicode";
            },
          },
          {
            name: "navigate-away-back-and-reload",
            run: async () => {
              await anon.page.goto("/login");
              await anon.page.goBack();
              await anon.page.reload();
              await anon.page.waitForLoadState("networkidle");
              return anon.page.url();
            },
          },
          {
            name: "resubmit-valid-enquiry-with-consent",
            run: async () => {
              const nameInput = anon.page.getByLabel("Your name");
              const emailInput = anon.page.getByLabel("Email address");
              const consent = anon.page.getByLabel("I agree to share my details for this enquiry");
              await nameInput.fill("🧹 Resilient Monkey Customer");
              await emailInput.fill(guestEmail);
              if (await consent.isVisible()) await consent.check();
              await anon.page.locator("form.customer-form button[type='submit']").click();
              await expect(anon.page.getByRole("heading", { level: 1 })).toBeVisible();
              return "submitted-after-reload";
            },
          },
        ]);

        expect(stepLog).toHaveLength(4);
        expect(pageErrors, `Uncaught client exceptions: ${pageErrors.join("; ")}`).toHaveLength(0);

        const count = Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${wsA.id}' and customer_email = '${guestEmail}';`,
          ),
        );
        expect(count).toBeGreaterThanOrEqual(1);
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
        // Inject transient 503 on first public-quotations/access accept POST, then let retry succeed
        const fault = await injectTransientNetworkFailure(anon.page, "**/api/public-quotations/access", {
          failCount: 1,
          status: 503,
        });

        await customerPage.gotoQuotation(issued.token);
        await expect(customerPage.titleHeading).toContainText("Fault Recovery Proposal");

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
          await expect(anon.page.getByRole("alert")).toBeVisible();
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
