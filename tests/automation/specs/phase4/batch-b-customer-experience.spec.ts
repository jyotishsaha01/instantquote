import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  calculateConfiguredQuoteOracle,
  createSeededPrng,
  DEFAULT_PHASE4_SEED,
  pickSeeded,
} from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  assertAccessibilityBaseline,
  assertInteractiveGeometryAndNoOverlap,
  assertNoHorizontalOverflow,
  executeSeededActions,
  injectTransientNetworkFailure,
} from "../../helpers/resilience.ts";
import { buildBusinessProfile, buildWebsiteIntegrationPayload, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
import { openConnectedWidgetHost } from "../../helpers/phase4-widget-host.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch B — Phase 4.2 Public Customer Quotation Experience (CE01–CE18)", () => {
  test(
    "IQ-P4-02-TC001: Layouts & step progression, terms/disclaimers, minimal-data contact placement & no-ads/optional marketing @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE01,CE02,CE06,CE13,CE14,CE15,CE17",
        scenarioId: "Layouts, Disclaimers, Least-Data Contact & Ad-Free Marketing",
        testCaseId: "IQ-P4-02-TC001",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Multi-step advances 0->1->2 keeping persistent summary visible; owner formalTerms stay hidden while disclaimer/estimate-note render; email-only hides phone/notes and blocks injected phone (422); optional marketing defaults unchecked without blocking; zero external ads exist.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Wedding photography",
      });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const ownerOnlyFormalTerm = "OWNER-ONLY-FORMAL-CONTRACT-CLAUSE-77";

      // Publish v1 in multi-step mode with minimal email-only contact, custom disclaimer & optional marketing
      const savedStep = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: {
          layout: "steps",
          summary: "breakdown",
          contactMethod: "email-only",
          askNotes: false,
          marketingOptIn: true,
          disclaimer: "Final travel logistics confirmed upon written quotation.",
          formalTerms: ownerOnlyFormalTerm,
        },
      });
      const pubStep = await publishForm(owner.api, workspace.id, form, savedStep.revision);
      expect(pubStep.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-layout", "steps");
        await expect(anon.page.getByRole("navigation").filter({ hasText: /Login|Sign in/iu })).toHaveCount(0);

        // CE14: Progress indicator at step 0 + persistent estimate visible on step 0
        const progressItems = new PublicQuotePage(anon.page).stepIndicators;
        await expect(progressItems).toHaveCount(3);
        await expect(progressItems.nth(0)).toHaveAttribute("aria-current", "step");
        await expect(anon.page.locator(".estimate").first()).toBeVisible();
        await expect(anon.page.locator('.estimate [role="status"]')).toContainText(/Estimated/iu);

        // CE13: Visible disclaimer + estimate-note, owner-only formalTerms excluded, zero fake payment/card/booking confirmation copy
        await expect(anon.page.locator("p.customer-disclaimer")).toContainText("Final travel logistics confirmed upon written quotation.");
        await expect(anon.page.locator("p.estimate-note")).toContainText("This is an estimate. The business confirms the final price and any booking.");
        const step0Html = await anon.page.content();
        expect(step0Html).not.toContain(ownerOnlyFormalTerm);
        expect(step0Html).not.toMatch(/Pay now|Card charged|Booking confirmed/iu);

        // CE17: Zero third-party advertisement scripts, zero advertisement iframes, zero ad containers
        const externalAssets = await anon.page.evaluate(() => {
          const adPattern = /(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google|adnxs\.com|adsafeprotected\.com|amazon-adsystem\.com|taboola\.com|outbrain\.com|criteo\.|pubmatic\.com|rubiconproject\.com|openx\.net|\/ads\/|\/adserver)/iu;
          const isThirdPartyAdUrl = (raw: string | null) => {
            if (!raw) return false;
            try {
              const resolved = new URL(raw, window.location.href);
              return resolved.origin !== window.location.origin && adPattern.test(resolved.href);
            } catch {
              return true;
            }
          };
          return {
            adScripts: Array.from(document.querySelectorAll("script[src]"))
              .map((s) => s.getAttribute("src"))
              .filter(isThirdPartyAdUrl),
            adFrames: Array.from(document.querySelectorAll("iframe[src]"))
              .map((f) => f.getAttribute("src"))
              .filter(isThirdPartyAdUrl),
            adContainers: document.querySelectorAll('[data-ad], [data-ad-slot], ins.adsbygoogle, [id*="google_ads"], [class*="ad-banner"]').length,
          };
        });
        expect(externalAssets.adScripts).toEqual([]);
        expect(externalAssets.adFrames).toEqual([]);
        expect(externalAssets.adContainers).toBe(0);

        // Advance Step 0 -> Step 1: step 0 marked complete, step 1 current, summary still persistent, contact at end, least-data enforced
        await anon.page.getByRole("button", { name: /Continue|Next/iu }).first().click();
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-enquiry-step", "1");
        await expect(progressItems.nth(0)).toHaveAttribute("data-complete", "true");
        await expect(progressItems.nth(1)).toHaveAttribute("aria-current", "step");
        await expect(anon.page.getByRole("heading", { name: "Your quotation summary" })).toBeVisible();

        // CE14: Step 1 Back/Edit button returns cleanly to Step 0 and re-establishes step 0 active state
        await anon.page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-enquiry-step", "0");
        await expect(progressItems.nth(0)).toHaveAttribute("aria-current", "step");
        await anon.page.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-enquiry-step", "1");

        // CE15: phone & notes hidden under email-only + askNotes=false; contact section placed after quote inputs in DOM
        await expect(anon.page.getByLabel(/Phone/iu)).toHaveCount(0);
        await expect(anon.page.getByLabel(/Notes|Anything else/iu)).toHaveCount(0);
        const orderOk = await anon.page.evaluate(() => {
          const inputs = document.querySelector(".quote-input-step");
          const contact = document.querySelector(".enquiry-contact");
          return Boolean(inputs && contact && (inputs.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING));
        });
        expect(orderOk).toBe(true);

        // CE17: Optional marketing checkbox defaults UNCHECKED and has no `required` attribute
        const marketingBox = anon.page.getByLabel(/marketing updates \(optional\)/iu);
        await expect(marketingBox).toBeVisible();
        await expect(marketingBox).not.toBeChecked();
        expect(await marketingBox.getAttribute("required")).toBeNull();

        // CE07/CE15: Attempt empty submit on Step 1 to verify required field validation blocks progression
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.submitButton.click();
        await expect(publicPage.nameInput).toHaveAttribute("aria-invalid", "true");
        await expect(anon.page.locator(".enquiry-contact .enquiry-field-error")).toBeVisible();
        await expect(publicPage.receiptHeading).toHaveCount(0);

        // CE15 negative API guard: direct submission trying to inject disallowed `phone` fails 422
        const injectedPhoneEmail = syntheticEmail("ce15-phone");
        const phoneInjectRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: pubStep.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Least Data Probe",
          email: injectedPhoneEmail,
          phone: "+15550109999",
          consent: true,
          answers: {},
        });
        expect(phoneInjectRes.status()).toBe(422);
        await expect(phoneInjectRes.json()).resolves.toMatchObject({
          contactField: "phone",
          error: "This form accepts email as the contact method.",
        });
        expect(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and customer_email = '${injectedPhoneEmail}'`)).toBe("0");

        // Real submit WITHOUT checking optional marketing succeeds and advances to step 2 receipt
        const minCustEmail = syntheticEmail("ce15-min");
        const [validSubmission] = await Promise.all([
          anon.page.waitForRequest((request) =>
            request.method() === "POST" && new URL(request.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`),
          publicPage.submitEnquiry("Minimal Contact Visitor", minCustEmail),
        ]);
        const validAnswers = (validSubmission.postDataJSON() as { answers: Record<string, string | boolean> }).answers;
        await expect(publicPage.receiptHeading).toBeVisible();
        await expect(anon.page.locator("dl.enquiry-confirmation")).toContainText("Awaiting business response");
        const receiptHtml = await anon.page.content();
        expect(receiptHtml).not.toContain(ownerOnlyFormalTerm);
        expect(receiptHtml).not.toMatch(/Pay now|Card charged|Booking confirmed/iu);
        const dbRow = harness.queryJsonRows<{ customer_email: string; customer_phone: string | null; customer_notes: string | null; answers_json: string }>(
          `select customer_email, customer_phone, customer_notes, answers::text as answers_json from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${minCustEmail}'`,
        )[0];
        expect(dbRow.customer_phone).toBeNull();
        expect(dbRow.customer_notes).toBeNull();
        expect(dbRow.answers_json).not.toContain("__marketing");

        // Republish v2 in single-page layout (marketingOptIn disabled): verify zero steps, summary+contact rendered, optional marketing hidden
        const savedSingle = await saveDraftPatch(owner.api, workspace.id, form.id, savedStep.revision, {
          ...savedStep.configuration,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: false, marketingOptIn: false },
        });
        const pubSingle = await publishForm(owner.api, workspace.id, pubStep.updatedForm, savedSingle.revision);
        expect(pubSingle.status).toBe(200);

        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-layout", "single");
        await expect(anon.page.locator("ol.enquiry-steps")).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
        await expect(anon.page.locator(".enquiry-contact").getByRole("textbox", { name: /email/iu })).toBeVisible();
        await expect(anon.page.locator("form.customer-form")).toBeVisible();
        await expect(anon.page.locator(".estimate").first()).toBeVisible();
        await expect(anon.page.getByLabel(/marketing updates/iu)).toHaveCount(0);

        // CE15 remaining contact policies: "phone" accepts phone without email (rejects blank phone) & "either" rejects empty contact
        const savedPhone = await saveDraftPatch(owner.api, workspace.id, form.id, savedSingle.revision, {
          ...savedSingle.configuration,
          experience: { layout: "steps", summary: "breakdown", contactMethod: "phone", askNotes: false },
        });
        const pubPhone = await publishForm(owner.api, workspace.id, pubSingle.updatedForm, savedPhone.revision);
        expect(pubPhone.status).toBe(200);

        expect(
          (
            await anon.api.submitPublicEnquiry(form.slug, {
              version: pubPhone.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: "Phone Missing Probe",
              email: syntheticEmail("phone-req-fail"),
              consent: true,
              answers: validAnswers,
            })
          ).status(),
        ).toBe(422);

        const phoneOnlyRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: pubPhone.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Phone Only Visitor",
          phone: "+15550108877",
          consent: true,
          answers: validAnswers,
        });
        expect([200, 201]).toContain(phoneOnlyRes.status());
        const phoneDb = harness.queryJsonRows<{ customer_email: string | null; customer_phone: string | null; customer_notes: string | null }>(
          `select customer_email, customer_phone, customer_notes from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and customer_phone = '+15550108877'`,
        )[0];
        expect(phoneDb.customer_email).toBeNull();
        expect(phoneDb.customer_phone).toBe("+15550108877");
        expect(phoneDb.customer_notes).toBeNull();

        const savedEither = await saveDraftPatch(owner.api, workspace.id, form.id, savedPhone.revision, {
          ...savedPhone.configuration,
          experience: { layout: "steps", summary: "breakdown", contactMethod: "either", askNotes: false },
        });
        const pubEither = await publishForm(owner.api, workspace.id, pubPhone.updatedForm, savedEither.revision);
        expect(pubEither.status).toBe(200);
        const blankContact = await anon.api.submitPublicEnquiry(form.slug, {
          version: pubEither.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Blank Contact Probe",
          consent: true,
          answers: validAnswers,
        });
        expect(blankContact.status()).toBe(400);
        await expect(blankContact.json()).resolves.toMatchObject({
          contactField: "email",
          error: "Enter an email address or phone number so the business can reply.",
        });
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC002 P4-B-EXP-05: Golden no-network local repricing, hosted vs embed parity & multi-industry template sweep @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "HP04,HP05,CE02,CE03,CE05,CE06,CE10,CE17,CE18",
        scenarioId: "Local Pricing Engine & Hosted/Embed Parity",
        testCaseId: "IQ-P4-02-TC002,P4-B-EXP-05",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Selecting options updates price locally with zero API calculation round-trips; hosted/embed renderers and released industry templates match oracle calculations.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "agency",
        currency: "USD",
        industry: "Wedding photography",
      });

      // Configure canonical Eleanor & Lucas pricing fixture: Signature $1,499 + Film $650 + Album $200 = $2,349
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const d = await readDraft(owner.api, workspace.id, form.id);
      const goldenConfig = {
        ...d.configuration,
        title: "Eleanor & Lucas Studio Golden",
        currencyOverride: "USD",
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        pricingModel: {
          version: 2,
          outcome: "exact",
          rangeAllowance: 0,
          rules: [],
          taxes: [],
          deposit: 0,
          tip: null,
        },
      };
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, d.revision, goldenConfig);
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status, `publish failed: ${String(pub.body.error ?? pub.body.message ?? "unknown")}`).toBe(200);

      const oracleGolden = calculateConfiguredQuoteOracle({
        baseCents: 0,
        lineItems: [{ cents: 149_900 }, { cents: 65_000 }, { cents: 20_000 }],
      });
      expect(oracleGolden.totalCents).toBe(234_900);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const navigationPrefetches: string[] = [];
      anon.page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.origin === qaEnv.baseURL && ["/", "/app", "/templates"].includes(url.pathname) && url.searchParams.has("_rsc")) {
          navigationPrefetches.push(url.pathname);
        }
      });
      try {
        await anon.page.goto(`/quote/${form.slug}`);

        // Monitor network traffic while toggling options: CE03 requires zero per-click pricing API calls
        const calculationRequests: string[] = [];
        const listener = (req: { url: () => string; method: () => string }) => {
          if (req.url().includes("/api/") && !req.url().includes("/traffic") && !req.url().includes("/logo")) {
            calculationRequests.push(`${req.method()} ${req.url()}`);
          }
        };
        anon.page.on("request", listener);

        await anon.page.getByRole("radio", { name: /Signature/u }).check();
        await anon.page.getByLabel("Cinematic film").check();
        await anon.page.getByLabel("Wedding album").check();
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$2,349.00");
        await anon.page.getByText(/View breakdown/iu).click();
        await expect(anon.page.locator("body")).toContainText("Signature");
        await expect(anon.page.locator("body")).toContainText("Cinematic film");
        await expect(anon.page.locator("body")).toContainText("Wedding album");

        expect(calculationRequests, "Interactive local pricing must not fire per-toggle backend calls").toEqual([]);
        anon.page.off("request", listener);

        // Hosted vs Embedded parity (CE18): identical selection produces identical $2,349 total
        await anon.page.goto(`/embed/${form.slug}`);
        await anon.page.getByRole("radio", { name: /Signature/u }).check();
        await anon.page.getByLabel("Cinematic film").check();
        await anon.page.getByLabel("Wedding album").check();
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$2,349.00");

        // Risk-based representative released templates sweep (desktop + no broken artwork)
        await anon.page.goto("/templates");
        const templateHrefs = await anon.page.evaluate(() =>
          Array.from(document.querySelectorAll('a[href^="/templates/"]'))
            .map((a) => a.getAttribute("href") ?? "")
            .filter(Boolean),
        );
        expect(templateHrefs.length).toBeGreaterThanOrEqual(6);
        const consoleErrors: string[] = [];
        anon.page.on("pageerror", (e) => consoleErrors.push(e.message));
        for (const href of templateHrefs.slice(0, 6)) {
          await anon.page.goto(href);
          await expect(anon.page.locator("form.customer-form")).toBeVisible();
          await assertNoHorizontalOverflow(anon.page);
        }
        expect(consoleErrors).toEqual([]);
        expect(navigationPrefetches, "Public quotation navigation does not prefetch unrelated pages").toEqual([]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC003: Conditional visibility, hidden charge exclusion & server tamper rejection @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE04,CE07,CE10,CE11",
        scenarioId: "Conditional Charge Exclusion & Boundary Validation",
        testCaseId: "IQ-P4-02-TC003",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Hidden conditional fields contribute $0 to local and server totals; submitting inapplicable hidden fields directly returns HTTP 422.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const conditionalConfig = {
        ...draft.configuration,
        title: "Conditional Access Test",
        currencyOverride: "USD",
        conditions: { version: 1, rules: [] },
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "service_scope",
            label: "Service scope",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "standard", label: "Standard", cents: 0 },
              { id: "deep", label: "Deep", cents: 4000 },
            ],
          },
          {
            id: "biohazard_fee",
            label: "Deep sanitization surcharge",
            kind: "checkbox",
            required: false,
            rate: 7500,
            options: [],
            when: { field: "service_scope", equals: "deep" },
          },
          {
            id: "rooms",
            label: "Rooms",
            kind: "quantity",
            required: true,
            rate: 2500,
            options: [],
          },
        ],
      };
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, conditionalConfig);
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        // Initially standard -> biohazard_fee hidden
        await anon.page.getByLabel("Service scope").selectOption("standard");
        await anon.page.getByLabel("Rooms").fill("2");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toHaveCount(0);
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$100.00");

        // Switch to deep -> check hidden surcharge -> switch back to standard -> charge must drop cleanly
        await anon.page.getByLabel("Service scope").selectOption("deep");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toBeVisible();
        await anon.page.getByLabel("Deep sanitization surcharge").check();
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$215.00");

        await anon.page.getByLabel("Service scope").selectOption("standard");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toHaveCount(0);
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$100.00");

        // Negative & boundary invalid numeric quantities rejected without NaN
        await anon.page.getByLabel("Rooms").fill("-5");
        await expect(anon.page.locator("body")).not.toContainText("NaN");

        // API security check: forcing inapplicable conditional answer on public submit fails with 422
        const tamperRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Tamper Tester",
          email: syntheticEmail("tamper"),
          consent: true,
          answers: { service_scope: "standard", biohazard_fee: true, rooms: "2" },
        });
        expect([400, 422]).toContain(tamperRes.status());
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC004 IQ-P4-E2E-TC023: Published pricing decision table reconciles browser, receipt and database @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4", batch: "B", module: "4.2 Customer Quotation Experience",
        requirementId: "CE05,CE10,CE11,SP03,RT04",
        scenarioId: "Currency precision, half-up rounding, taxes and pricing outcomes",
        testCaseId: "IQ-P4-02-TC004,IQ-P4-E2E-TC023",
        tags: ["@phase4", "@pricing"],
        expectedResult: "Independently calculated exact, range and manual prices survive public rendering, real submission and persisted state across six currencies.",
      });
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const scenarios = [
        {
          name: "USD percentage discount and added tax", currency: "USD", base: 234_900, minimum: 6000, outcome: "exact",
          rules: [{ id: "discount", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 }],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 800 }],
          expected: 228_323, upper: null, range: 0, publicLabel: "$2,283.23",
        },
        {
          name: "GBP half-penny discount", currency: "GBP", base: 105, minimum: 0, outcome: "exact",
          rules: [{ id: "discount", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 }],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 5000 }],
          expected: 143, upper: null, range: 0, publicLabel: "£1.43",
          // 10% of 1.05 rounds half-up to 0.10; 50% tax on the retained 0.95 rounds half-up to 0.48.
          expectedBreakdown: { lines: [
            { label: "Bundle discount", amount: "£0.10", cents: -10 },
            { label: "Sales Tax", amount: "£0.48", cents: 48 },
          ] },
        },
        {
          name: "EUR range with included VAT", currency: "EUR", base: 100_000, minimum: 0, outcome: "range", rules: [],
          taxes: [{ id: "vat", name: "VAT", mode: "inclusive", value: 1000 }],
          expected: 100_000, upper: 115_000, range: 15000, publicLabel: "€1,000.00 – €1,150.00",
        },
        {
          name: "JPY half-yen tax", currency: "JPY", base: 101, minimum: 0, outcome: "exact", rules: [],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 5000 }],
          expected: 152, upper: null, range: 0, publicLabel: "¥152",
          expectedBreakdown: { lines: [{ label: "Sales Tax", amount: "¥51", cents: 51 }] },
        },
        {
          name: "AUD minimum floor and fixed tax", currency: "AUD", base: 1000, minimum: 1200, outcome: "exact",
          rules: [{ id: "discount", name: "Fixed discount", direction: "discount", mode: "fixed", value: 200 }],
          taxes: [{ id: "delivery", name: "Fixed tax", mode: "fixed", value: 125 }],
          expected: 1325, upper: null, range: 0, publicLabel: "A$13.25",
          expectedBreakdown: { lines: [
            { label: "Fixed discount", amount: "A$2.00", cents: -200 },
            { label: "Fixed tax", amount: "A$1.25", cents: 125 },
          ] },
        },
        {
          name: "USD published range uses configured minor units", currency: "USD", base: 340_000, minimum: 0,
          outcome: "range", rules: [], taxes: [],
          expected: 340_000, upper: 400_000, range: 60_000, publicLabel: "$3,400.00 – $4,000.00",
        },
        {
          name: "USD added ten-dollar tax", currency: "USD", base: 10_000, minimum: 0, outcome: "exact", rules: [],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 1000 }],
          expected: 11_000, upper: null, range: 0, publicLabel: "$110.00",
        },
        {
          name: "USD ten-dollar tax already included", currency: "USD", base: 11_000, minimum: 0, outcome: "exact", rules: [],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "inclusive", value: 1000 }],
          expected: 11_000, upper: null, range: 0, publicLabel: "$110.00",
        },
        ...(["USD", "EUR"] as const).map((currency) => ({
          name: `Currency display preserves the authored amount in ${currency}`,
          currency, base: 10_000, minimum: 0, outcome: "exact" as const,
          rules: [{ id: "discount", name: "Bundle discount", direction: "discount" as const, mode: "percent" as const, value: 1000 }],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive" as const, value: 1000 }],
          // Ten percent of 100.00 is 10.00. Tax is 9.00 on the discounted 90.00, in either currency.
          expected: 9_900, upper: null, range: 0, publicLabel: currency === "USD" ? "$99.00" : "€99.00",
          expectedBreakdown: { lines: [
            { label: "Bundle discount", amount: currency === "USD" ? "$10.00" : "€10.00", cents: -1_000 },
            { label: "Sales Tax", amount: currency === "USD" ? "$9.00" : "€9.00", cents: 900 },
          ] },
        })),
        {
          name: "USD two decimal places", currency: "USD", base: 234, minimum: 0, outcome: "exact", rules: [],
          taxes: [], expected: 234, upper: null, range: 0, publicLabel: "$2.34",
        },
        {
          name: "JPY zero decimal places", currency: "JPY", base: 235, minimum: 0, outcome: "exact", rules: [],
          taxes: [], expected: 235, upper: null, range: 0, publicLabel: "¥235",
        },
        {
          name: "KWD three decimal places", currency: "KWD", base: 2345, minimum: 0, outcome: "exact", rules: [],
          taxes: [], expected: 2345, upper: null, range: 0, publicLabel: "KWD 2.345",
        },
        {
          name: "Manual review without fabricated total", currency: "USD", base: 5000, minimum: 0, outcome: "manual",
          rules: [], taxes: [], expected: null, upper: null, range: 0, publicLabel: "Manual review",
        },
      ] as const;
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const customer = new PublicQuotePage(anon.page);
      let versionedForm = form;
      try {
        for (const scenario of scenarios) {
          await test.step(scenario.name, async () => {
            const oracle = calculateConfiguredQuoteOracle({
              baseCents: scenario.base, minimumCents: scenario.minimum, outcome: scenario.outcome,
              rules: scenario.rules, taxes: scenario.taxes, rangeAllowanceCents: scenario.range,
            });
            expect({ total: oracle.totalCents, upper: oracle.upperCents }).toEqual({ total: scenario.expected, upper: scenario.upper });
            const draft = await readDraft(owner.api, workspace.id, form.id);
            const configured = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
              ...draft.configuration, title: scenario.name, currencyOverride: scenario.currency, fields: [],
              conditions: undefined,
              experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: false },
              pricing: { base: scenario.base, minimum: scenario.minimum, surcharge: 0, discount: 0 },
              pricingModel: {
                version: 2, outcome: scenario.outcome, rangeAllowance: scenario.range,
                rules: scenario.rules, taxes: scenario.taxes, deposit: 0, tip: null,
              },
            });
            const published = await publishForm(owner.api, workspace.id, versionedForm, configured.revision);
            expect(published.status).toBe(200);
            versionedForm = published.updatedForm;

            await customer.gotoHosted(form.slug);
            await expect(anon.page.getByRole("heading", { name: scenario.name, exact: true })).toBeVisible();
            const estimate = anon.page.locator(".estimate").first();
            await expect(estimate.getByRole("status").locator("strong")).toHaveText(scenario.publicLabel);
            if (scenario.outcome === "range") {
              await estimate.getByText("View range breakdown", { exact: true }).click();
              await expect(estimate.locator(".estimate-line").filter({ hasText: "Upper estimate" }).locator("dd")).toHaveText(scenario.publicLabel.split(" – ")[1]);
            }
            if (scenario.outcome === "manual") {
              await expect(estimate.getByText("View breakdown", { exact: true })).toHaveCount(0);
            }
            if (scenario.publicLabel === "$110.00") {
              await estimate.getByText("View breakdown", { exact: true }).click();
              const tax = estimate.locator(".estimate-line").filter({ has: anon.page.getByText(/^Sales Tax(?: \(included\))?$/u) });
              await expect(tax.locator("dd")).toHaveText("$10.00");
            }

            if ("expectedBreakdown" in scenario) {
              await estimate.getByText("View breakdown", { exact: true }).click();
              for (const line of scenario.expectedBreakdown.lines) {
                const amount = estimate.locator(".estimate-line")
                  .filter({ has: anon.page.getByText(line.label, { exact: true }) }).locator("dd");
                // Discounts render with an ASCII hyphen or a Unicode minus; charges render unsigned.
                await expect(amount).toHaveText(line.cents < 0
                  ? new RegExp(`^[-−]${line.amount.replace(/[$.*+?^{}()|[\]\\]/gu, "\\$&")}$`, "u")
                  : line.amount);
              }
            }
            const responseReady = anon.page.waitForResponse((response) =>
              new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`
              && response.request().method() === "POST");
            await customer.submitEnquiry("Matrix Customer", syntheticEmail("price-matrix"));
            const response = await responseReady;
            expect(response.status()).toBe(201);
            const { receipt } = await response.json() as {
              receipt: { reference: string; totalCents: number | null; currency: string; estimate: { outcome: string; upperCents?: number } };
            };
            expect(receipt).toMatchObject({ totalCents: scenario.expected, currency: scenario.currency, estimate: { outcome: scenario.outcome } });
            expect(receipt.estimate.upperCents ?? null).toBe(scenario.upper);
            await expect(customer.referenceText).toHaveText(receipt.reference);
            await expect(anon.page.locator(".enquiry-success")).toContainText(scenario.publicLabel);
            expect(harness.queryJsonRows(`
              select total_cents, currency, quote_version, estimate_details->>'outcome' as outcome,
                (estimate_details->>'upperCents')::bigint as upper_cents
              from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'
                and form_id = '${form.id}' and id = '${receipt.reference}'
            `)).toEqual([{
              total_cents: scenario.expected, currency: scenario.currency,
              quote_version: versionedForm.publishedVersion, outcome: scenario.outcome, upper_cents: scenario.upper,
            }]);
            if ("expectedBreakdown" in scenario) {
              const labels = scenario.expectedBreakdown.lines.map((line) => `'${line.label}'`).join(", ");
              const amountsByLabel = harness.queryJsonRows(`
                select item->>'label' as label, (item->>'cents')::bigint as cents
                from public.workspace_quote_enquiries e cross join lateral jsonb_array_elements(e.line_items) as item
                where e.workspace_id = '${workspace.id}' and e.form_id = '${form.id}' and e.id = '${receipt.reference}'
                  and item->>'label' in (${labels})
                order by label
              `);
              expect(amountsByLabel).toEqual(
                scenario.expectedBreakdown.lines.map(({ label, cents }) => ({ label, cents }))
                  .sort((a, b) => (a.label < b.label ? -1 : 1)),
              );
              // The persisted charge and discount must equal the independent oracle for the same configuration.
              expect(scenario.expectedBreakdown.lines.reduce((sum, line) => sum + line.cents, 0))
                .toBe(oracle.taxAddedCents - oracle.discountCents);
            }
          });
        }

        const hvac = await createFormFromTemplate(owner.api, workspace.id, "TPL-HVAC-002");
        const hvacDraft = await readDraft(owner.api, workspace.id, hvac.id);
        const hvacPublished = await publishForm(owner.api, workspace.id, hvac, hvacDraft.revision);
        expect(hvacPublished.status).toBe(200);
        const hvacReceipt = async (name: string, outcome: "range" | "manual", total: number | null, upper: number | null) => {
          const ready = anon.page.waitForResponse((response) =>
            new URL(response.url()).pathname === `/api/public-quotes/${hvac.slug}/enquiries` && response.request().method() === "POST");
          await customer.submitEnquiry(name, syntheticEmail(`hvac-${outcome}`));
          const response = await ready;
          expect(response.status()).toBe(201);
          const { receipt } = await response.json() as {
            receipt: { reference: string; totalCents: number | null; estimate: { outcome: string; upperCents?: number } };
          };
          expect(receipt).toMatchObject({ totalCents: total, currency: "USD", estimate: { outcome } });
          expect(receipt.estimate.upperCents ?? null).toBe(upper);
          await expect(customer.referenceText).toHaveText(receipt.reference);
          expect(harness.queryJsonRows(`
            select total_cents, currency, quote_version, estimate_details->>'outcome' as outcome,
              (estimate_details->>'upperCents')::bigint as upper_cents
            from public.workspace_quote_enquiries
            where workspace_id = '${workspace.id}' and form_id = '${hvac.id}' and id = '${receipt.reference}'
          `)).toEqual([{
            total_cents: total, currency: "USD", quote_version: hvacPublished.updatedForm.publishedVersion,
            outcome, upper_cents: upper,
          }]);
          return response.request().postDataJSON() as { answers: Record<string, unknown> };
        };
        const range = calculateConfiguredQuoteOracle({
          baseCents: 0, lineItems: [{ cents: 3 * 90_000 }, { cents: 3 * 20_000 }, { cents: 10_000 }],
          outcome: "range", rangeAllowanceCents: 60_000,
        });
        expect({ total: range.totalCents, upper: range.upperCents }).toEqual({ total: 340_000, upper: 400_000 });
        await anon.page.setViewportSize({ width: 1440, height: 900 });
        await customer.gotoHosted(hvac.slug);
        const estimate = anon.page.locator(".estimate").first();
        await anon.page.getByRole("radio", { name: "Scope known for a budget range", exact: true }).check();
        await anon.page.getByRole("spinbutton", { name: /Equipment and installation units/u }).fill("3");
        await anon.page.getByRole("radio", { name: "Replace existing equipment", exact: true }).check();
        await anon.page.getByRole("checkbox", { name: /Remove existing equipment once/u }).check();
        await expect(estimate.getByRole("status").locator("strong")).toHaveText("$3,400.00 – $4,000.00");
        await estimate.getByText("View range breakdown", { exact: true }).click();
        await expect(estimate.locator(".estimate-line-total dd")).toHaveText(["$3,400.00", "$4,000.00"]);
        await assertNoHorizontalOverflow(anon.page);
        const known = await hvacReceipt("HVAC Budget Customer", "range", range.totalCents, range.upperCents);
        expect(known.answers).toMatchObject({ scope: "estimate", units: "3", installation: "replacement", removal: true });
        await expect(anon.page.locator(".enquiry-success")).toContainText("$3,400.00 – $4,000.00");

        await anon.page.setViewportSize({ width: 320, height: 850 });
        await customer.gotoHosted(hvac.slug);
        await anon.page.getByRole("radio", { name: "Site or equipment unknown", exact: true }).check();
        await expect(anon.page.getByRole("spinbutton", { name: /Equipment and installation units/u })).toHaveCount(0);
        await expect(estimate.getByRole("status").locator("strong")).toHaveText("Manual review");
        await expect(estimate.getByText("View range breakdown", { exact: true })).toHaveCount(0);
        await assertNoHorizontalOverflow(anon.page);
        const unknown = await hvacReceipt("HVAC Review Customer", "manual", null, null);
        expect(unknown.answers).toMatchObject({ scope: "unknown" });
        for (const hidden of ["units", "system", "installation", "removal"]) {
          expect(unknown.answers).not.toHaveProperty(hidden);
        }
        await expect(anon.page.locator(".enquiry-success")).toContainText("Manual review");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC005 IQ-P4-E2E-TC010 P4-B-EXP-04: Navigation Back/Edit, validation boundaries, offline retry & stale version reconfirmation @phase4 @pricing @exploratory",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE07,CE08,CE09,CE12,CE14,CE16,CE18,RT02",
        scenarioId: "Step Navigation, Fault Recovery & Version Drift",
        testCaseId: "IQ-P4-02-TC005,IQ-P4-E2E-TC010,P4-B-EXP-04",
        tags: ["@phase4", "@pricing", "@exploratory"],
        expectedResult:
          "Errors move focus cleanly, Back/Edit preserves selections, transient 503 failure keeps form state intact for retry, and republish drift prompts explicit customer reconfirmation.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        currencyOverride: "USD",
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "pkg",
            label: "Package",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "basic", label: "Basic", cents: 0 },
              { id: "pro", label: "Pro", cents: 5000 },
            ],
          },
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] },
          { id: "extra", label: "Sanitize", kind: "checkbox", required: false, rate: 1500, options: [] },
          { id: "notes_fld", label: "Access note", kind: "text", required: false, rate: 0, options: [], settings: { preset: "shortText" } },
          { id: "removed_fld", label: "Legacy add-on", kind: "text", required: false, rate: 0, options: [], settings: { preset: "shortText" } },
        ],
      });
      const pubV1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pubV1.status, `publish failed: ${String(pubV1.body.error ?? pubV1.body.message ?? "unknown")}`).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const publicQuote = new PublicQuotePage(anon.page);
      try {
        await publicQuote.gotoHosted(form.slug);
        for (const width of [1440, 768, 390, 320]) {
          await anon.page.setViewportSize({ width, height: 760 });
          await assertNoHorizontalOverflow(anon.page);
          await assertInteractiveGeometryAndNoOverlap(anon.page.locator("form.customer-form"), width);
        }
        await assertAccessibilityBaseline(anon.page, anon.page.locator("form.customer-form"));

        // Step 1: Populate all field kinds -> forward -> Edit back -> verify full restoration & editability
        await anon.page.getByLabel("Package").selectOption("pro");
        await anon.page.getByLabel("Rooms").fill("2");
        await anon.page.getByLabel("Sanitize").check();
        await anon.page.getByLabel("Access note").fill("Gate 12B");
        await anon.page.getByLabel("Legacy add-on").fill("Will be removed in v2");
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$165.00");

        const continueBtn = anon.page.getByRole("button", { name: /Continue|Next/iu }).first();
        await continueBtn.click();
        await expect(anon.page.getByRole("button", { name: "Edit my selections" })).toBeVisible();
        await anon.page.getByRole("button", { name: "Edit my selections" }).click();
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-enquiry-step", "0");

        // All Step 1 inputs must be restored identically across forward/back navigation
        await expect(anon.page.getByLabel("Package")).toHaveValue("pro");
        await expect(anon.page.getByLabel("Rooms")).toHaveValue("2");
        await expect(anon.page.getByLabel("Sanitize")).toBeChecked();
        await expect(anon.page.getByLabel("Access note")).toHaveValue("Gate 12B");
        await anon.page.getByLabel("Rooms").fill("3"); // Edit value on restored step -> $190.00
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$190.00");

        await continueBtn.click();
        await assertInteractiveGeometryAndNoOverlap(anon.page.locator("form.customer-form"), 320, publicQuote.submitButton);
        await assertAccessibilityBaseline(anon.page, anon.page.locator("form.customer-form"));

        // Negative validation: malformed email + phone/notes + Unicode/emoji name preserved cleanly with aria-invalid/role=alert
        const unicodeName = "O’Connor 日本語 ✨";
        await publicQuote.nameInput.fill(unicodeName);
        await publicQuote.emailInput.fill("invalid-email@");
        const phoneInput = anon.page.getByLabel(/Phone/iu);
        if (await phoneInput.isVisible()) await phoneInput.fill("+447700900123");
        const notesInput = anon.page.getByLabel(/Notes|Anything else/iu);
        if (await notesInput.isVisible()) await notesInput.fill("Keep key under mat");
        await publicQuote.consentCheckbox.check();
        await publicQuote.submitButton.click();
        await expect(anon.page.locator("[role='alert']").first()).toBeVisible();
        await expect(publicQuote.emailInput).toHaveAttribute("aria-invalid", "true");
        const emailDescribedBy = await publicQuote.emailInput.getAttribute("aria-describedby");
        const describedIds = (emailDescribedBy ?? "").trim().split(/\s+/u).filter(Boolean);
        expect(describedIds.length, "Invalid email input must reference an error element via aria-describedby").toBeGreaterThan(0);
        const visibleEmailErrorTexts: string[] = [];
        for (const errId of describedIds) {
          const el = anon.page.locator(`[id="${errId}"]`);
          if ((await el.count()) > 0 && (await el.first().isVisible())) {
            visibleEmailErrorTexts.push((await el.first().innerText()).trim());
          }
        }
        expect(visibleEmailErrorTexts.join(" ")).toContain("Enter a valid email address, such as name@example.com.");
        await expect(publicQuote.nameInput).toHaveValue(unicodeName);

        // Fix email, inject offline abort fault + transient 503 fault -> verify retry button retains state and uses idempotent key
        await publicQuote.emailInput.fill(syntheticEmail("retry"));
        const abortFault = await injectTransientNetworkFailure(anon.page, `**/api/public-quotes/${form.slug}/enquiries`, {
          failCount: 1,
          abortErrorCode: "failed",
        });
        await publicQuote.submitButton.click();
        expect(abortFault.interceptedCount()).toBe(1);
        await expect(anon.page.getByRole("alert").filter({ hasText: "We couldn’t confirm this enquiry." })).toBeVisible();
        await expect(anon.page.getByRole("button", { name: "Retry enquiry" })).toBeVisible();
        await expect(publicQuote.nameInput).toHaveValue(unicodeName);
        await abortFault.restore();

        const fault503 = await injectTransientNetworkFailure(anon.page, `**/api/public-quotes/${form.slug}/enquiries`, {
          failCount: 1,
          status: 503,
        });
        await anon.page.getByRole("button", { name: "Retry enquiry" }).click();
        expect(fault503.interceptedCount()).toBe(1);
        await expect(anon.page.getByRole("alert").filter({ hasText: "We couldn’t confirm this enquiry." })).toBeVisible();
        await expect(anon.page.getByRole("button", { name: "Retry enquiry" })).toBeVisible();
        await fault503.restore();

        // Owner increases base price and removes `removed_fld` while retaining compatible fields
        const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          pricing: { base: 18_000, minimum: 18_000, surcharge: 0, discount: 0 },
          fields: (savedV1.configuration.fields as Array<{ id: string }>).filter((f) => f.id !== "removed_fld"),
        });
        const pubV2 = await publishForm(owner.api, workspace.id, pubV1.updatedForm, savedV2.revision);
        expect(pubV2.status).toBe(200);

        // Retry submit on stale v1: verify deterministic loading state ("Sending…"/disabled) before 409 stale notice, clear consent, preserve inputs, and succeed cleanly
        let releaseStaleGate!: () => void;
        const staleGate = new Promise<void>((resolve) => {
          releaseStaleGate = resolve;
        });
        let gatedOnce = false;
        const loadingRoutePattern = `**/api/public-quotes/${form.slug}/enquiries`;
        await anon.page.route(loadingRoutePattern, async (route) => {
          if (!gatedOnce) {
            gatedOnce = true;
            await staleGate;
          }
          await route.continue();
        });
        const retryBtn = anon.page.getByRole("button", { name: /Retry enquiry|Retrying/iu });
        await retryBtn.click();
        await expect(publicQuote.submitButton).toBeDisabled();
        await expect(publicQuote.submitButton).toContainText("Sending");
        releaseStaleGate();
        await expect(anon.page.locator(".enquiry-change-notice")).toBeVisible();
        await anon.page.unroute(loadingRoutePattern);
        await expect(anon.page.locator(".enquiry-price-change")).toContainText("$190.00");
        await expect(anon.page.locator(".enquiry-price-change")).toContainText("$320.00");
        await expect(continueBtn).toBeDisabled();
        await anon.page.getByRole("button", { name: "Confirm updated estimate" }).click();
        await expect(continueBtn).toBeEnabled();
        await continueBtn.click();
        await expect(publicQuote.nameInput).toHaveValue(unicodeName);
        await expect(publicQuote.consentCheckbox).not.toBeChecked();
        await publicQuote.consentCheckbox.check();
        await publicQuote.submitButton.click();
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();
        await expect(anon.page.locator(".enquiry-success")).toContainText("$320.00");
        await anon.page.setViewportSize({ width: 320, height: 760 });
        await assertNoHorizontalOverflow(anon.page);
        await anon.page.setViewportSize({ width: 1280, height: 760 });

        // Graceful unavailable recovery (CE16): opening a form that gets paused mid-session transitions to QuoteUnavailableMessage cleanly
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("section.customer-card")).toBeVisible();
        const pauseRes = await owner.api.postFormAction(workspace.id, {
          action: "pause",
          form: form.id,
          lastVersion: pubV2.updatedForm.lastVersion,
          publishedVersion: pubV2.updatedForm.publishedVersion,
          pausedVersion: pubV2.updatedForm.pausedVersion,
        });
        expect(pauseRes.status()).toBe(200);
        await continueBtn.click();
        await publicQuote.submitEnquiry("Mid Session Pause", syntheticEmail("ce16-mid-pause"));
        await expect(anon.page.getByRole("heading", { level: 1, name: /Quote unavailable/iu })).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC006 P4-B-EXP-03: Seed-412 deterministic exploratory pricing & condition sequence with DB reconciliation @phase4 @pricing @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE03,CE04,CE05,CE10,CE11",
        scenarioId: "Seeded Exploratory Pricing Chaos",
        testCaseId: "IQ-P4-02-TC006,P4-B-EXP-03",
        tags: ["@phase4", "@pricing", "@exploratory"],
        expectedResult:
          "Seed-412 randomized selection transitions, zero/boundary quantities, and final submission reconcile 100% with independent oracle and PostgreSQL enquiry total.",
      });

      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        pricing: { base: 5000, minimum: 8000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "tier",
            label: "Package tier",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "basic", label: "Basic", cents: 0 },
              { id: "plus", label: "Plus", cents: 4500 },
              { id: "pro", label: "Pro", cents: 11_000 },
            ],
          },
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] },
          { id: "windows", label: "Window addon", kind: "checkbox", required: false, rate: 3500, options: [] },
        ],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const tiers = [
        { id: "basic", cents: 0 },
        { id: "plus", cents: 4500 },
        { id: "pro", cents: 11_000 },
      ];
      let chosenTier = tiers[0];
      let chosenRooms = 1;
      let chosenWindows = false;

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        const steps = await executeSeededActions(
          DEFAULT_PHASE4_SEED,
          Array.from({ length: 8 }, (_, idx) => ({
            name: `seeded-mutation-${idx + 1}`,
            run: async () => {
              chosenTier = pickSeeded(rng, tiers);
              chosenRooms = pickSeeded(rng, [0, 1, 2, 5, 12]);
              chosenWindows = pickSeeded(rng, [true, false]);
              await anon.page.getByLabel("Package tier").selectOption(chosenTier.id);
              await anon.page.getByLabel("Rooms").fill(String(chosenRooms));
              const box = anon.page.getByLabel("Window addon");
              if (chosenWindows) await box.check();
              else await box.uncheck();
              return `tier=${chosenTier.id},rooms=${chosenRooms},win=${chosenWindows}`;
            },
          })),
        );
        expect(steps).toHaveLength(8);

        const expectedOracle = calculateConfiguredQuoteOracle({
          baseCents: 5000,
          minimumCents: 8000,
          lineItems: [
            { cents: chosenTier.cents },
            { cents: chosenRooms * 2500 },
            ...(chosenWindows ? [{ cents: 3500 }] : []),
          ],
        });

        const customerEmail = syntheticEmail("seed412");
        const publicQuote = new PublicQuotePage(anon.page);
        await publicQuote.submitEnquiry("Seed 412 Customer", customerEmail);
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();

        const dbRow = harness.queryJsonRows<{ total_cents: number; customer_email: string }>(
          `select total_cents, customer_email from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${customerEmail}'`,
        )[0];
        expect(dbRow).toBeDefined();
        expect(Number(dbRow.total_cents)).toBe(expectedOracle.totalCents);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "P4-B-EXP-04-MULTITAB: Multi-tab isolation, Back/Forward navigation, JPY 0-decimal rounding & released gallery sweep @phase4 @pricing @exploratory",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE02,CE08,CE10,HP04,HP05,HP08",
        scenarioId: "Zero-Decimal Rounding, Multi-Tab & Released Catalogue Sweep",
        testCaseId: "P4-B-EXP-04-MULTITAB,IQ-P4-REG-TC007",
        tags: ["@phase4", "@pricing", "@exploratory"],
        expectedResult:
          "JPY zero-decimal currency formats without fractional cents, multi-tab sessions remain isolated across refresh/Back/Forward, and released catalogue count and sample routes reconcile.",
      });

      // Zero-decimal currency check (JPY: ¥15,000 minor units without .00)
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedJpy = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        currencyOverride: "JPY",
        pricing: { base: 15_000, minimum: 15_000, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Notes", kind: "text", required: false, rate: 0, options: [] }],
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
      });
      const pubJpy = await publishForm(owner.api, workspace.id, form, savedJpy.revision);
      expect(pubJpy.status, `publish failed: ${String(pubJpy.body.error ?? pubJpy.body.message ?? "unknown")}`).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const tab1 = anon.page;
        const tab2 = await anon.context.newPage();

        await tab1.goto("/templates");
        await tab1.goto(`/quote/${form.slug}`);
        await expect(tab1.locator('.estimate [role="status"] strong').first()).toContainText(/¥15,000|JPY\s*15,000/u);
        await expect(tab1.locator('.estimate [role="status"] strong').first()).not.toContainText("15,000.00");

        // Browser Back then Forward returns cleanly to live quote without error overlay
        await tab1.goBack();
        await expect(tab1).toHaveURL(/\/templates/u);
        await tab1.goForward();
        await expect(tab1.locator('.estimate [role="status"] strong').first()).toContainText(/15,000/u);

        // Concurrent tab 2 sees the same published version independently
        await tab2.goto(`/quote/${form.slug}`);
        await expect(tab2.locator("main.public-page")).toHaveAttribute("data-published-version", "1");

        // The public catalogue contains all 70 template cards across all 35 industries.
        await tab1.goto("/templates");
        await tab1.getByLabel("Search templates").fill("");
        await tab1.getByLabel("Industry").selectOption({ label: "All industries" });
        await tab1.getByLabel("Minimum publishing tier").selectOption({ label: "All tiers" });
        for (let pageClicks = 0; pageClicks < 12 && await tab1.locator('article[data-template-id]').count() < 70; pageClicks += 1) {
          const showMore = tab1.getByRole("button", { name: /Show more|Load more/iu });
          if ((await showMore.count()) === 0 || !(await showMore.isVisible())) break;
          await showMore.click();
        }
        const gallery = await tab1.locator('article[data-template-id]').evaluateAll((cards) => cards.map((card) => ({
          id: card.getAttribute("data-template-id"),
          sample: card.querySelector('a[href^="/templates/"]')?.getAttribute("href") ?? "",
        })));
        const templateIds = [...new Set(gallery.map((card) => card.id).filter((id): id is string => Boolean(id)))];
        const industryOptions = await tab1.getByLabel("Industry").locator("option").evaluateAll((options) => options
          .map((option) => (option as HTMLOptionElement).value).filter(Boolean));
        expect(new Set(industryOptions).size, "official industry filters").toBe(35);
        expect(templateIds, "official template IDs").toHaveLength(70);
        const samplePaths = [...new Set(gallery.map((card) => card.sample).filter(Boolean))];
        expect(samplePaths, "each official card links to a sample").toHaveLength(70);
        for (const samplePath of samplePaths) {
          const res = await tab1.request.get(samplePath);
          expect(res.status(), `public sample ${samplePath}`).toBe(200);
          expect(await res.text(), `sample renderer ${samplePath}`).toContain("sample-shell");
        }
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-CE02-INDUSTRY: Parameterized Free vs Paid industry templates, CTA wording, theme tokens, optional logo & republish isolation @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE02,CE10",
        scenarioId: "Industry Matrix, CTA Wording, Branding Tokens & Absence of Cross-Industry Leakage",
        testCaseId: "IQ-P4-02-TC001",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Free and paid industry templates render domain-authentic fields, CTA text, font/button tokens, missing/present logos, Unicode content, and post-republish updates with zero unrelated industry copy.",
      });

      const industries = [
        {
          plan: "free" as const,
          template: "cleaning",
          industry: "Home cleaning",
          title: "Evergreen Home Care — Clean Estimate ✨",
          cta: "Request cleaning quote",
          font: "sans" as const,
          fontCss: "Geist",
          button: "rounded" as const,
          color: "#15803d",
          uploadLogo: false,
          expectedFieldText: /Bedroom|Room|Service/iu,
          forbiddenCrossIndustry: /Wedding ceremony|Cubic feet|Excavation/iu,
        },
        {
          plan: "starter" as const,
          template: "detailing",
          industry: "Car detailing",
          title: "Juniper Detailing — Ceramic & Gloss",
          cta: "Book detailing estimate",
          font: "mono" as const,
          fontCss: "Courier",
          button: "square" as const,
          color: "#0f766e",
          uploadLogo: true,
          expectedFieldText: /Vehicle/iu,
          forbiddenCrossIndustry: /Wedding ceremony|Oven cleaning/iu,
        },
        {
          plan: "growth" as const,
          template: "washing",
          industry: "Pressure washing",
          title: "Clearstone Exterior — Façade & Patio",
          cta: "Get exterior estimate",
          font: "serif" as const,
          fontCss: "Georgia",
          button: "pill" as const,
          color: "#1d4ed8",
          uploadLogo: false,
          expectedFieldText: /Surface/iu,
          forbiddenCrossIndustry: /Bridal|Wedding photography/iu,
        },
      ];

      for (const spec of industries) {
        await test.step(`${spec.plan} / ${spec.template}`, async () => {
          const { workspace, owner } = await provisionWorkspaceWithPlan({
            plan: spec.plan,
            currency: "USD",
            industry: spec.industry,
          });
          if (spec.uploadLogo) {
            const logo = await syntheticPngBuffer(spec.color, 64, 64);
            expect((await owner.api.uploadLogo(workspace.id, "brand.png", "image/png", logo)).status()).toBe(200);
          }

          const form = await createFormFromTemplate(owner.api, workspace.id, spec.template);
          const draft = await readDraft(owner.api, workspace.id, form.id);
          const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
            ...draft.configuration,
            title: spec.title,
            appearance: { primary: spec.color, font: spec.font, button: spec.button, cta: spec.cta },
          });
          const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
          expect(pub.status, `publish failed: ${String(pub.body.error ?? pub.body.message ?? "unknown")}`).toBe(200);

          const anon = await openAnonymousSession(browser, qaEnv.baseURL);
          try {
            await anon.page.goto(`/quote/${form.slug}`);
            const customer = new PublicQuotePage(anon.page);
            if (await customer.continueButton.isVisible()) await customer.continueButton.click();
            await expect(anon.page.getByRole("heading", { level: 1 })).toContainText(spec.title);
            const bodyText = await anon.page.locator("section.customer-card").innerText();
            expect(bodyText).toMatch(spec.expectedFieldText);
            expect(bodyText).not.toMatch(spec.forbiddenCrossIndustry);
            await expect(customer.submitButton).toContainText(spec.cta);

            const tokens = await anon.page.locator("section.customer-card").evaluate((el) => {
              const s = getComputedStyle(el);
              return {
                color: s.getPropertyValue("--brand-color").trim().toLowerCase(),
                font: s.getPropertyValue("--brand-font").trim(),
              };
            });
            expect(tokens.color).toBe(spec.color);
            expect(tokens.font).toContain(spec.fontCss);

            if (spec.uploadLogo) {
              expect(
                await anon.page.locator(".brand-icon img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
              ).toBe(true);
            } else {
              await expect(anon.page.locator(".brand-icon img")).toHaveCount(0);
            }

            // Republish updated CTA & verify live reflection
            const nextCta = `${spec.cta} v2`;
            const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, saved.revision, {
              ...saved.configuration,
              appearance: { primary: spec.color, font: spec.font, button: spec.button, cta: nextCta },
            });
            expect((await publishForm(owner.api, workspace.id, pub.updatedForm, savedV2.revision)).status).toBe(200);
            await anon.page.reload();
            if (await customer.continueButton.isVisible()) await customer.continueButton.click();
            await expect(customer.submitButton).toContainText(nextCta);
          } finally {
            await anon.context.close();
          }
        });
      }
    },
  );

  test(
    "IQ-P4-02-CE06-DEFAULTS: Eligible defaults, conditional defaults, removed/invalid default rejection & alternate locale parity @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE06,CE10",
        scenarioId: "Default Selection Resolution, Stale Default Safety & Alternate Locales",
        testCaseId: "IQ-P4-02-TC002",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Configured defaults apply, an invalid mandatory default blocks the estimate and cannot bypass backend validation, a valid choice produces the independent oracle total, and de-DE/EUR formatting remains correct.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "EUR" });
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          contactEmail: owner.user.email,
          currency: "EUR",
          locale: "de-DE",
          countryCode: "DE",
        }),
      );

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      // Base 10000 + pro(6000) + 3 * 2000(6000) + checkbox default(2500) = 24500 (€245,00) + conditional rush default(0)
      const oracleInitial = calculateConfiguredQuoteOracle({
        baseCents: 10_000,
        lineItems: [{ cents: 6000 }, { cents: 6000 }, { cents: 2500 }],
      });
      expect(oracleInitial.totalCents).toBe(24_500);

      const invalidDefaultDraft = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        currencyOverride: "EUR",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "tier",
            label: "Package tier",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "std", label: "Standard", cents: 0 },
              { id: "pro", label: "Pro", cents: 6000 },
              { id: "retired", label: "Retired", cents: 9900, disabled: true },
            ],
            settings: { preset: "dropdown", defaultValue: "pro" },
          },
          {
            id: "rooms",
            label: "Rooms",
            kind: "quantity",
            required: true,
            rate: 2000,
            options: [],
            settings: { preset: "quantity", defaultValue: "3" },
          },
          {
            id: "eco",
            label: "Eco products",
            kind: "checkbox",
            required: false,
            rate: 2500,
            options: [],
            settings: { preset: "checkbox", defaultValue: true },
          },
          {
            id: "broken_default",
            label: "Mandatory choice",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "valid-a", label: "Valid A", cents: 0 },
              { id: "valid-b", label: "Valid B", cents: 1500 },
            ],
            // A removed option ID may exist in a draft but must block publication.
            settings: { preset: "dropdown", defaultValue: "deleted-option-id" },
          },
          {
            id: "opt_note",
            label: "Optional note",
            kind: "text",
            required: false,
            rate: 0,
            options: [],
            settings: { preset: "shortText" },
          },
        ],
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 2500, depositEnabled: true, tip: null },
      });
      const rejected = await publishForm(owner.api, workspace.id, form, invalidDefaultDraft.revision);
      expect(rejected.status).toBe(422);
      expect(rejected.body.error).toBe("Mandatory choice has an invalid default.");

      const correctedFields = (invalidDefaultDraft.configuration.fields as Array<Record<string, unknown>>).map((field) =>
        field.id === "broken_default" ? { ...field, settings: { preset: "dropdown" } } : field,
      );
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, invalidDefaultDraft.revision, {
        ...invalidDefaultDraft.configuration,
        fields: correctedFields,
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status, `publish failed: ${String(pub.body.error ?? pub.body.message ?? "unknown")}`).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        // Enabled defaults apply. The repaired required choice starts unset.
        await expect(anon.page.getByLabel("Package tier")).toHaveValue("pro");
        await expect(anon.page.getByLabel("Package tier").locator("option[value='retired']")).toHaveCount(0);
        await expect(anon.page.getByLabel("Rooms")).toHaveValue("3");
        await expect(anon.page.getByLabel("Eco products")).toBeChecked();
        await expect(anon.page.getByLabel("Mandatory choice")).toHaveValue("");
        await expect(anon.page.getByLabel("Optional note")).toHaveValue("");

        // The required choice is intentionally unset, so the estimate stays blocked until a valid option is selected.
        const statusText = await anon.page.locator('.estimate [role="status"]').innerText();
        expect(statusText).not.toContain("NaN");
        expect(statusText).toContain("Complete the required details");

        // Stale/invalid default cannot bypass server validation via direct API submit
        const bypassAttempt = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Default Bypass Probe",
          email: syntheticEmail("ce06-bypass"),
          consent: true,
          answers: { tier: "pro", rooms: "3", eco: true, broken_default: "deleted-option-id" },
        });
        expect([400, 422]).toContain(bypassAttempt.status());

        // Select valid option, change qty -> reload resets back to configured defaults -> submit valid enquiry
        await anon.page.getByLabel("Rooms").fill("4");
        await anon.page.reload();
        await expect(anon.page.getByLabel("Rooms")).toHaveValue("3");

        await anon.page.getByLabel("Mandatory choice").selectOption("valid-b");
        const finalOracle = calculateConfiguredQuoteOracle({
          baseCents: 10_000,
          lineItems: [{ cents: 6000 }, { cents: 6000 }, { cents: 2500 }, { cents: 1500 }],
        });
        expect(finalOracle.totalCents).toBe(26_000);
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText(/260[,.]00/u);

        const custEmail = syntheticEmail("ce06-ok");
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.submitEnquiry("Defaults Validated", custEmail);
        await expect(publicPage.receiptHeading).toBeVisible();
        await expect(anon.page.locator(".enquiry-success")).toContainText(/260[,.]00/);

        const dbRow = harness.queryJsonRows<{ total_cents: number; currency: string }>(
          `select total_cents, currency from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${custEmail}'`,
        )[0];
        expect(Number(dbRow.total_cents)).toBe(26_000);
        expect(dbRow.currency).toBe("EUR");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-CE07-VALIDATION: All approved field kinds boundary matrix, malformed API payload rejection & zero orphan DB rows @phase4 @pricing @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE07,CE10",
        scenarioId: "Complete Field-Kind Validation Boundaries & Zero Unauthorized DB Persistence",
        testCaseId: "IQ-P4-02-TC003",
        tags: ["@phase4", "@pricing", "@security"],
        expectedResult:
          "All field kinds enforce min/max/textLimit/choiceCount/calendar date/contact rules at UI and direct API layers; invalid submissions create 0 DB rows, while valid boundary inputs persist cleanly.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        currencyOverride: "USD",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "qty_b",
            label: "Units",
            kind: "quantity",
            required: true,
            rate: 1000,
            options: [],
            settings: { preset: "quantity", minimum: 2000, maximum: 5000, defaultValue: "2" },
          },
          {
            id: "pkg_b",
            label: "Package",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "a", label: "Alpha", cents: 0 },
              { id: "b", label: "Beta", cents: 2000 },
            ],
            settings: { preset: "dropdown" },
          },
          {
            id: "addons",
            label: "Add-ons",
            kind: "multi",
            required: true,
            rate: 0,
            options: [
              { id: "m1", label: "M1", cents: 500 },
              { id: "m2", label: "M2", cents: 500 },
              { id: "m3", label: "M3", cents: 500 },
            ],
            settings: { preset: "multiple", minimumChoices: 1, maximumChoices: 2 },
          },
          {
            id: "short_txt",
            label: "Project code",
            kind: "text",
            required: true,
            rate: 0,
            options: [],
            settings: { preset: "shortText", textLimit: 12 },
          },
          {
            id: "visit_date",
            label: "Preferred date",
            kind: "date",
            required: true,
            rate: 0,
            options: [],
            settings: { preset: "date", minimumDate: "2099-01-01", maximumDate: "2099-12-31" },
          },
          {
            id: "confirm_req",
            label: "Confirm access",
            kind: "checkbox",
            required: true,
            rate: 0,
            options: [],
            settings: { preset: "checkbox" },
          },
          {
            id: "opt_note",
            label: "Optional note",
            kind: "text",
            required: false,
            rate: 0,
            options: [],
            settings: { preset: "shortText" },
          },
        ],
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status, `publish failed: ${String(pub.body.error ?? pub.body.message ?? "unknown")}`).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const baseAnswers = {
          qty_b: "2",
          pkg_b: "a",
          addons: JSON.stringify(["m1"]),
          short_txt: "PRJ-101",
          visit_date: "2099-06-15",
          confirm_req: true,
        };

        // Parameterized invalid API boundary cases — every single one must fail 400/422 with 0 DB rows persisted
        const invalidPayloads = [
          { name: "below qty min", answers: { ...baseAnswers, qty_b: "1" } },
          { name: "above qty max", answers: { ...baseAnswers, qty_b: "6" } },
          { name: "negative qty", answers: { ...baseAnswers, qty_b: "-1" } },
          { name: "decimal integer-step qty", answers: { ...baseAnswers, qty_b: "2.5" } },
          { name: "stale select option", answers: { ...baseAnswers, pkg_b: "unknown-option" } },
          { name: "multi exceeding maxChoices 2", answers: { ...baseAnswers, addons: JSON.stringify(["m1", "m2", "m3"]) } },
          { name: "multi below minChoices 1", answers: { ...baseAnswers, addons: JSON.stringify([]) } },
          { name: "whitespace-only required text", answers: { ...baseAnswers, short_txt: "   " } },
          { name: "text exceeding textLimit 12", answers: { ...baseAnswers, short_txt: "1234567890123" } },
          { name: "invalid calendar date Feb 31", answers: { ...baseAnswers, visit_date: "2099-02-31" } },
          { name: "date below minimumDate", answers: { ...baseAnswers, visit_date: "2098-12-31" } },
          { name: "unchecked required checkbox", answers: { ...baseAnswers, confirm_req: false } },
        ];

        for (const bad of invalidPayloads) {
          const res = await anon.api.submitPublicEnquiry(form.slug, {
            version: pub.updatedForm.publishedVersion,
            submissionKey: randomUUID(),
            name: "Boundary Checker",
            email: syntheticEmail("ce07-bad"),
            consent: true,
            answers: bad.answers,
          });
          expect([400, 422], `Expected rejection for ${bad.name}`).toContain(res.status());
        }

        // Contact boundary rejections (invalid phone / >500 notes / missing consent)
        for (const badContact of [
          { email: "valid@example.test", phone: "not-a-phone", notes: "ok", consent: true },
          { email: "valid@example.test", phone: "+15550101234", notes: "N".repeat(501), consent: true },
          { email: "valid@example.test", phone: "+15550101234", notes: "ok", consent: false },
        ]) {
          const res = await anon.api.submitPublicEnquiry(form.slug, {
            version: pub.updatedForm.publishedVersion,
            submissionKey: randomUUID(),
            name: "Contact Bounds",
            ...badContact,
            answers: baseAnswers,
          });
          expect([400, 422]).toContain(res.status());
        }

        // Zero DB rows persisted after 15 invalid submissions
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)),
        ).toBe(0);

        // Browser flow: verify Required & Optional field indicators, Package-scoped required error, and isolated below-min quantity error
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator('[data-estimate-field="qty_b"] .quote-field-requirement')).toHaveText("Required");
        await expect(anon.page.locator('[data-estimate-field="pkg_b"] .quote-field-requirement')).toHaveText("Required");
        await expect(anon.page.locator('[data-estimate-field="opt_note"] .quote-field-requirement')).toHaveText("Optional");

        await new PublicQuotePage(anon.page).submitButton.click();
        const pkgSelect = anon.page.getByLabel("Package");
        await expect(pkgSelect).toHaveAttribute("aria-invalid", "true");
        const pkgErrorId = ((await pkgSelect.getAttribute("aria-describedby")) ?? "").trim().split(/\s+/u).find((id) => id.endsWith("-error"));
        expect(pkgErrorId, "Package select must reference its field error via aria-describedby").toBeTruthy();
        await expect(anon.page.locator(`[id="${pkgErrorId}"]`)).toBeVisible();
        await expect(anon.page.locator(`[id="${pkgErrorId}"]`)).toHaveText("Enter a value for this field.");

        // Populate all other required fields validly so only Units ("1" < min 2) is invalid
        const unitsInput = anon.page.getByLabel(/Units/iu);
        await unitsInput.fill("1");
        await pkgSelect.selectOption("b"); // +2000
        await anon.page.getByRole("checkbox", { name: /M1/u }).check(); // +500
        await anon.page.getByRole("checkbox", { name: /M2/u }).check(); // +500
        await anon.page.getByLabel(/Project code/iu).fill("BOUNDARY-123"); // exactly 12 chars
        await anon.page.getByLabel(/Preferred date/iu).fill("2099-06-15");
        await anon.page.getByLabel(/Confirm access/iu).check();
        await new PublicQuotePage(anon.page).submitButton.click();
        await expect(unitsInput).toHaveAttribute("aria-invalid", "true");
        const unitsErrorId = ((await unitsInput.getAttribute("aria-describedby")) ?? "").trim().split(/\s+/u).find((id) => id.endsWith("-error"));
        expect(unitsErrorId, "Units input must reference its field error via aria-describedby").toBeTruthy();
        await expect(anon.page.locator(`[id="${unitsErrorId}"]`)).toBeVisible();
        await expect(anon.page.locator(`[id="${unitsErrorId}"]`)).toHaveText("Use the supported range and increments.");
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)),
        ).toBe(0);

        // Correct Units to upper valid boundary (qty=5 -> 5*1000 = 5000) -> persists 1 row
        await unitsInput.fill("5");

        // Expected total: base 5000 + qty 5000 + beta 2000 + m1 500 + m2 500 = 13000 ($130.00)
        const expected = calculateConfiguredQuoteOracle({
          baseCents: 5000,
          lineItems: [{ cents: 5000 }, { cents: 2000 }, { cents: 500 }, { cents: 500 }],
        });
        expect(expected.totalCents).toBe(13_000);
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText("$130.00");

        const okEmail = syntheticEmail("ce07-ok");
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.submitEnquiry("Boundary Passed", okEmail);
        await expect(publicPage.receiptHeading).toBeVisible();

        expect(
          Number(harness.queryScalar(`select total_cents from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${okEmail}'`)),
        ).toBe(13_000);
      } finally {
        await anon.context.close();
      }
    },
  );

  for (const channel of ["hosted", "inline", "popup"] as const) {
    test(
      `IQ-P4-02-CE18-PARITY: ${channel} renderer, conditional pricing and durable receipt @phase4 @pricing`,
      async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
        attachTraceability(testInfo, {
          phase: "4",
          batch: "B",
          module: "4.2 Customer Quotation Experience",
          requirementId: "CE13,CE17,CE18,IE08,IE55,PW11",
          scenarioId: "Hosted vs Inline vs Popup Complete Renderer Parity",
          testCaseId: "IQ-P4-02-TC002",
          tags: ["@phase4", "@pricing"],
          expectedResult:
            "Hosted, inline embed, and popup renderers apply identical --brand-color/--brand-font tokens, CTA text, disclaimers, zero ads, and identical interactive conditional arithmetic ($100 -> $215 -> $100) with real DB persistence.",
        });

        const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD", market: "US" });
        const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
        const draft = await readDraft(owner.api, workspace.id, form.id);

        const brandColor = "#0f766e";
        const customCta = "Confirm parity estimate";
        const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
          ...draft.configuration,
          conditions: undefined,
          title: "Cross-Context Parity Clean",
          currencyOverride: "USD",
          appearance: { primary: brandColor, font: "serif", button: "pill", cta: customCta },
          experience: {
            layout: "single",
            summary: "breakdown",
            contactMethod: "email-only",
            disclaimer: "Consistent across hosted, inline, and popup contexts.",
          },
          pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
          fields: [
            {
              id: "scope",
              label: "Cleaning level",
              kind: "select",
              required: true,
              rate: 0,
              options: [
                { id: "standard", label: "Standard", cents: 0 },
                { id: "deep", label: "Deep", cents: 4000 },
              ],
              settings: { preset: "dropdown", defaultValue: "standard" },
            },
            {
              id: "rush_clean",
              label: "Intensive treatment",
              kind: "checkbox",
              required: false,
              rate: 7500,
              options: [],
              when: { field: "scope", equals: "deep" },
            },
            {
              id: "rooms",
              label: "Rooms",
              kind: "quantity",
              required: true,
              rate: 2500,
              options: [],
              settings: { preset: "quantity", defaultValue: "2" },
            },
          ],
          pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
        });
        const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
        expect(pub.status).toBe(200);

        const anon = await openAnonymousSession(browser, qaEnv.baseURL);
        try {
          let customerSurface: import("@playwright/test").Page | import("@playwright/test").Frame = anon.page;
          if (channel === "hosted") {
            await anon.page.goto(`/quote/${form.slug}`);
          } else {
            const host = "https://ce18-parity.example.com";
            const save = await owner.api.postWebsiteIntegration(workspace.id, buildWebsiteIntegrationPayload(form.id, {
              action: "save", method: "inline",
              platform: "wordpress", step: "install", website: host,
            }));
            expect(save.status()).toBe(201);
            const { id } = await save.json() as { id: string };
            if (channel === "popup") {
              const display = await owner.api.postWebsiteIntegration(workspace.id, {
                form: form.id, id, action: "widget", mode: "popup",
                settings: { label: "Open parity quotation", color: null, position: "right", style: "both", floating: false },
              });
              expect(display.status()).toBe(200);
            }
            const verifier = randomBytes(32).toString("hex");
            const challenge = createHash("sha256").update(verifier).digest("hex");
            const authorize = await owner.api.postWebsiteIntegration(workspace.id, {
              form: form.id, id, action: "authorize", website: host + "/", challenge,
            });
            expect(authorize.status()).toBe(200);
            const connected = await anon.api.verifyWordPressConnection({ website: host, verifier });
            expect(connected.status()).toBe(200);
            await openConnectedWidgetHost(anon.page, qaEnv.baseURL, host, { installationId: id, slug: form.slug });
            if (channel === "popup") {
              await anon.page.getByRole("link", { name: "Open parity quotation", exact: true }).click();
            }
            const iframe = anon.page.locator(channel === "popup" ? "dialog.iq-quotation-dialog iframe" : "iframe.iq-inline-quotation");
            await expect(iframe).toBeVisible();
            const frame = await (await iframe.elementHandle())?.contentFrame();
            if (!frame) throw new Error(`The ${channel} quotation did not mount its iframe.`);
            customerSurface = frame;
          }

          const card = customerSurface.locator("section.customer-card");
          await expect(card).toBeVisible();
          await expect(customerSurface.locator("main[data-published-version]")).toHaveAttribute("data-published-version", "1");
          const style = await card.evaluate((element) => {
            const styles = getComputedStyle(element);
            return {
              color: styles.getPropertyValue("--brand-color").trim().toLowerCase(),
              font: styles.getPropertyValue("--brand-font").trim(),
              radius: styles.getPropertyValue("--brand-radius").trim(),
            };
          });
          expect(style).toEqual({ color: brandColor, font: expect.stringContaining("Georgia"), radius: "999px" });
          await expect(customerSurface.locator("p.customer-disclaimer")).toContainText("Consistent across hosted, inline, and popup contexts.");
          expect(await customerSurface.evaluate(() => {
            return Array.from(document.querySelectorAll("script[src],iframe[src]"), (el) => el.getAttribute("src") ?? "")
              .filter((url) => url && new URL(url, location.href).origin !== location.origin);
          })).toEqual([]);

          const standard = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }] });
          const deep = calculateConfiguredQuoteOracle({
            baseCents: 5000, lineItems: [{ cents: 4000 }, { cents: 7500 }, { cents: 5000 }],
          });
          expect(standard.totalCents).toBe(10_000);
          expect(deep.totalCents).toBe(21_500);
          const amount = customerSurface.locator(".estimate [role='status'] strong").first();
          const level = customerSurface.getByLabel("Cleaning level");
          const addOn = customerSurface.getByLabel("Intensive treatment");
          await expect(amount).toHaveText("$100.00");
          await level.selectOption("deep");
          await addOn.check();
          await expect(amount).toHaveText("$215.00");
          await level.selectOption("standard");
          await expect(addOn).toBeHidden();
          await expect(amount).toHaveText("$100.00");
          await level.selectOption("deep");
          await addOn.check();
          await expect(amount).toHaveText("$215.00");

          const responseReady = anon.page.waitForResponse((res) =>
            new URL(res.url()).pathname === `/api/public-quotes/${form.slug}/enquiries` && res.request().method() === "POST");
          const customer = new PublicQuotePage(customerSurface);
          if (await customer.continueButton.isVisible()) await customer.continueButton.click();
          await expect(customer.submitButton).toContainText(customCta);
          await customer.submitEnquiry("Parity Customer", syntheticEmail(`ce18-${channel}`));
          const response = await responseReady;
          expect(response.status()).toBe(201);
          const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number; currency: string } };
          expect(receipt).toMatchObject({ totalCents: 21_500, currency: "USD" });
          expect(receipt.reference).toMatch(/^[a-f0-9-]{36}$/u);
          await expect(customer.referenceText).toHaveText(receipt.reference);
          const storedExact = () => harness.queryJsonRows(`
            select total_cents, currency, quote_version, source, answers
            from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'
              and form_id = '${form.id}' and id = '${receipt.reference}'
          `);
          const originalExact = storedExact();
          expect(originalExact).toEqual([{
            total_cents: 21_500, currency: "USD", quote_version: 1, source: channel,
            answers: expect.arrayContaining([
              expect.objectContaining({ fieldId: "scope", value: "deep" }),
              expect.objectContaining({ fieldId: "rush_clean", value: true }),
              expect.objectContaining({ fieldId: "rooms", value: "2" }),
            ]),
          }]);

          let activeForm = pub.updatedForm;
          for (const item of [
            { outcome: "range", allowance: 3000, version: 2, amount: "$100.00 – $130.00", total: 10_000, upper: 13_000 },
            { outcome: "manual", allowance: 0, version: 3, amount: "Manual review", total: null, upper: null },
          ] as const) {
            const prior = await readDraft(owner.api, workspace.id, form.id);
            const outcomeDraft = await saveDraftPatch(owner.api, workspace.id, form.id, prior.revision, {
              ...prior.configuration,
              pricingModel: { version: 2, outcome: item.outcome, rangeAllowance: item.allowance, rules: [], taxes: [], deposit: 0, tip: null },
            });
            const republished = await publishForm(owner.api, workspace.id, activeForm, outcomeDraft.revision);
            expect(republished.status).toBe(200);
            activeForm = republished.updatedForm;
            expect(activeForm.publishedVersion).toBe(item.version);
            expect(activeForm.slug).toBe(form.slug);

            await anon.page.reload();
            if (channel === "popup") await anon.page.getByRole("link", { name: "Open parity quotation", exact: true }).click();
            if (channel !== "hosted") {
              const iframe = anon.page.locator(channel === "popup" ? "dialog.iq-quotation-dialog iframe" : "iframe.iq-inline-quotation");
              await expect(iframe).toBeVisible();
              const frame = await (await iframe.elementHandle())?.contentFrame();
              if (!frame) throw new Error(`The ${channel} quotation did not remount after publication.`);
              customerSurface = frame;
            }
            await expect(customerSurface.locator("main[data-published-version]")).toHaveAttribute("data-published-version", String(item.version));
            await expect(customerSurface.locator(".estimate [role='status'] strong").first()).toHaveText(item.amount);

            const nextCustomer = new PublicQuotePage(customerSurface);
            if (channel === "inline" && item.outcome === "manual") {
              await expect(nextCustomer.continueButton).toHaveCount(0);
              await expect(nextCustomer.stepIndicators).toHaveCount(0);
              await expect(nextCustomer.nameInput).toBeVisible();
              await expect(nextCustomer.submitButton).toHaveText(customCta);
            }
            const nextResponse = anon.page.waitForResponse((res) =>
              new URL(res.url()).pathname === `/api/public-quotes/${form.slug}/enquiries` && res.request().method() === "POST");
            await nextCustomer.submitEnquiry("Outcome Customer", syntheticEmail(`parity-${channel}-${item.outcome}`));
            const outcomeResponse = await nextResponse;
            expect(outcomeResponse.status()).toBe(201);
            const outcome = await outcomeResponse.json() as {
              receipt: { reference: string; estimate: { outcome: string; upperCents?: number } };
            };
            expect(outcome.receipt).toMatchObject({ totalCents: item.total, currency: "USD", estimate: { outcome: item.outcome } });
            expect(outcome.receipt.estimate.upperCents ?? null).toBe(item.upper);
            await expect(nextCustomer.referenceText).toHaveText(outcome.receipt.reference);
            expect(harness.queryJsonRows(`
              select quote_version, source, currency, total_cents, estimate_details->>'outcome' as outcome
              from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'
                and form_id = '${form.id}' and id = '${outcome.receipt.reference}'
            `)).toEqual([{ quote_version: item.version, source: channel, currency: "USD", total_cents: item.total, outcome: item.outcome }]);
            expect(storedExact()).toEqual(originalExact);
          }
        } finally {
          await anon.context.close();
        }
      });
  }
});
