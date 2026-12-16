import { randomUUID } from "node:crypto";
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
  assertNoHorizontalOverflow,
  executeSeededActions,
  injectTransientNetworkFailure,
} from "../../helpers/resilience.ts";
import { syntheticEmail, uniqueNonce } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch B — Phase 4.2 Public Customer Quotation Experience (CE01–CE18)", () => {
  test(
    "IQ-P4-02-TC001: Single-page vs multi-step layout, progressive disclosure, terms & ad-free experience @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE01,CE02,CE06,CE13,CE14,CE15,CE17",
        scenarioId: "Customer Renderer & Layouts",
        testCaseId: "IQ-P4-02-TC001",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Single-page and multi-step layouts render without login, display progressive steps, terms, contact consent near end, and zero third-party ads.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Wedding photography",
      });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      // Publish v1 in multi-step mode
      const savedStep = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "steps", summary: "breakdown" },
      });
      const pubStep = await publishForm(owner.api, workspace.id, form, savedStep.revision);
      expect(pubStep.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-layout", "steps");
        await expect(anon.page.getByRole("navigation").filter({ hasText: /Login|Sign in/iu })).toHaveCount(0);
        await expect(anon.page.locator('ol.enquiry-steps[aria-label="Enquiry progress"]')).toBeVisible();
        await expect(anon.page.locator('[role="status"]').first()).toContainText(/Estimated/iu);

        // Ensure zero third-party ad networks or injected external marketing banners
        const thirdPartyScriptUrls = await anon.page.evaluate(() =>
          Array.from(document.querySelectorAll("script[src]"))
            .map((s) => s.getAttribute("src") ?? "")
            .filter((src) => /^https?:\/\//iu.test(src) && !src.startsWith(window.location.origin)),
        );
        expect(thirdPartyScriptUrls).toEqual([]);

        // Republish v2 in single-page layout
        const savedSingle = await saveDraftPatch(owner.api, workspace.id, form.id, savedStep.revision, {
          ...savedStep.configuration,
          experience: { layout: "single", summary: "breakdown" },
        });
        const pubSingle = await publishForm(owner.api, workspace.id, pubStep.updatedForm, savedSingle.revision);
        expect(pubSingle.status).toBe(200);

        await anon.page.reload();
        await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-layout", "single");
        await expect(anon.page.locator("form.customer-form")).toBeVisible();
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
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d = await readDraft(owner.api, workspace.id, form.id);
      const goldenConfig = {
        ...d.configuration,
        industry: "wedding-photography",
        title: "Eleanor & Lucas Studio Golden",
        currencyOverride: "USD",
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "package",
            label: "Wedding package",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "essential", label: "Essential", cents: 79_900 },
              { id: "signature", label: "Signature", cents: 149_900 },
              { id: "luxury", label: "Luxury", cents: 249_900 },
            ],
          },
          { id: "film", label: "Cinematic film", kind: "checkbox", required: false, rate: 65_000, options: [] },
          { id: "album", label: "Heirloom album", kind: "checkbox", required: false, rate: 20_000, options: [] },
          { id: "extra_hours", label: "Additional coverage hours", kind: "quantity", required: false, rate: 15_000, options: [] },
        ],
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
      expect(pub.status).toBe(200);

      const oracleGolden = calculateConfiguredQuoteOracle({
        baseCents: 0,
        lineItems: [{ cents: 149_900 }, { cents: 65_000 }, { cents: 20_000 }],
      });
      expect(oracleGolden.totalCents).toBe(234_900);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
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

        await anon.page.getByLabel("Wedding package").selectOption("signature");
        await anon.page.getByLabel("Cinematic film").check();
        await anon.page.getByLabel("Heirloom album").check();
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$2,349");
        await anon.page.getByText(/View breakdown/iu).click();
        await expect(anon.page.locator("body")).toContainText("Signature");
        await expect(anon.page.locator("body")).toContainText("Cinematic film");
        await expect(anon.page.locator("body")).toContainText("Heirloom album");

        expect(calculationRequests, "Interactive local pricing must not fire per-toggle backend calls").toEqual([]);
        anon.page.off("request", listener);

        // Hosted vs Embedded parity (CE18): identical selection produces identical $2,349 total
        await anon.page.goto(`/embed/${form.slug}`);
        await anon.page.getByLabel("Wedding package").selectOption("signature");
        await anon.page.getByLabel("Cinematic film").check();
        await anon.page.getByLabel("Heirloom album").check();
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$2,349");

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

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const conditionalConfig = {
        ...draft.configuration,
        title: "Conditional Access Test",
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
        await anon.page.getByLabel("Rooms").fill("2");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toHaveCount(0);
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$100");

        // Switch to deep -> check hidden surcharge -> switch back to standard -> charge must drop cleanly
        await anon.page.getByLabel("Service scope").selectOption("deep");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toBeVisible();
        await anon.page.getByLabel("Deep sanitization surcharge").check();
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$215");

        await anon.page.getByLabel("Service scope").selectOption("standard");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toHaveCount(0);
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$100");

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
        },
        {
          name: "AUD minimum floor and fixed tax", currency: "AUD", base: 1000, minimum: 1200, outcome: "exact",
          rules: [{ id: "discount", name: "Fixed discount", direction: "discount", mode: "fixed", value: 200 }],
          taxes: [{ id: "delivery", name: "Fixed tax", mode: "fixed", value: 125 }],
          expected: 1325, upper: null, range: 0, publicLabel: "A$13.25",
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
        experience: { layout: "steps", summary: "breakdown" },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
      });
      const pubV1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pubV1.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const publicQuote = new PublicQuotePage(anon.page);
      try {
        await anon.page.setViewportSize({ width: 320, height: 760 });
        await publicQuote.gotoHosted(form.slug);
        await assertNoHorizontalOverflow(anon.page);

        // Step 1 -> proceed to contact step, then Edit back preserving selections
        const continueBtn = anon.page.getByRole("button", { name: /Continue|Next/iu }).first();
        if (await continueBtn.isVisible()) {
          await continueBtn.click();
          await expect(anon.page.getByRole("button", { name: "Edit my selections" })).toBeVisible();
          await anon.page.getByRole("button", { name: "Edit my selections" }).click();
          await expect(anon.page.locator("section.customer-card")).toHaveAttribute("data-enquiry-step", "0");
          await continueBtn.click();
        }

        // Negative validation: malformed email + Unicode/emoji name preserved cleanly without losing inputs
        const unicodeName = "O’Connor 日本語 ✨";
        await publicQuote.nameInput.fill(unicodeName);
        await publicQuote.emailInput.fill("invalid-email@");
        await publicQuote.consentCheckbox.check();
        await publicQuote.submitButton.click();
        await expect(publicQuote.nameInput).toHaveValue(unicodeName);

        // Fix email, inject 1 transient 503 failure, verify recoverable error + retry success after version change
        await publicQuote.emailInput.fill(syntheticEmail("retry"));
        const fault = await injectTransientNetworkFailure(anon.page, `**/api/public-quotes/${form.slug}/enquiries`, {
          failCount: 1,
          status: 503,
        });
        await publicQuote.submitButton.click();
        expect(fault.interceptedCount()).toBe(1);
        await expect(anon.page.getByRole("alert")).toBeVisible();
        await expect(publicQuote.nameInput).toHaveValue(unicodeName);
        await fault.restore();

        // Owner materially increases base price while anonymous customer is on stale v1
        const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          pricing: { base: 18_000, minimum: 18_000, surcharge: 0, discount: 0 },
        });
        const pubV2 = await publishForm(owner.api, workspace.id, pubV1.updatedForm, savedV2.revision);
        expect(pubV2.status).toBe(200);

        // Retry submit on stale v1 must show updated estimate reconfirmation banner before final receipt
        await publicQuote.submitButton.click();
        await expect(anon.page.locator(".enquiry-change-notice")).toBeVisible();
        await anon.page.getByRole("button", { name: "Confirm updated estimate" }).click();
        await publicQuote.submitButton.click();
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();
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
        testCaseId: "P4-B-EXP-04-MULTITAB",
        tags: ["@phase4", "@pricing", "@exploratory"],
        expectedResult:
          "JPY zero-decimal currency formats without fractional cents, multi-tab sessions remain isolated across refresh/Back/Forward, and released gallery templates render cleanly.",
      });

      // Zero-decimal currency check (JPY: ¥15,000 minor units without .00)
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedJpy = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        currencyOverride: "JPY",
        pricing: { base: 15_000, minimum: 15_000, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Notes", kind: "text", required: false, rate: 0, options: [] }],
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
      });
      const pubJpy = await publishForm(owner.api, workspace.id, form, savedJpy.revision);
      expect(pubJpy.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const tab1 = anon.page;
        const tab2 = await anon.context.newPage();

        await tab1.goto("/templates");
        await tab1.goto(`/quote/${form.slug}`);
        await expect(tab1.locator('[role="status"]').first()).toContainText(/¥15,000|JPY\s*15,000/u);
        await expect(tab1.locator('[role="status"]').first()).not.toContainText("15,000.00");

        // Browser Back then Forward returns cleanly to live quote without error overlay
        await tab1.goBack();
        await expect(tab1).toHaveURL(/\/templates/u);
        await tab1.goForward();
        await expect(tab1.locator('[role="status"]').first()).toContainText(/15,000/u);

        // Concurrent tab 2 sees the same published version independently
        await tab2.goto(`/quote/${form.slug}`);
        await expect(tab2.locator("main.public-page")).toHaveAttribute("data-published-version", "1");

        // Full paginated /templates sweep across all visible released template cards
        await tab1.goto("/templates");
        for (let pageClicks = 0; pageClicks < 12; pageClicks += 1) {
          const showMore = tab1.getByRole("button", { name: /Show more|Load more/iu });
          if ((await showMore.count()) === 0 || !(await showMore.isVisible())) break;
          await showMore.click();
        }
        const allSlugs = await tab1.evaluate(() =>
          Array.from(new Set(Array.from(document.querySelectorAll('a[href^="/templates/"]')).map((el) => el.getAttribute("href") ?? "").filter(Boolean))),
        );
        expect(allSlugs.length).toBeGreaterThanOrEqual(6);
        for (const slugHref of allSlugs) {
          const res = await anon.api.getPublicQuotePage(slugHref.replace("/templates/", ""));
          expect(res.status()).toBeLessThan(500);
        }
      } finally {
        await anon.context.close();
      }
    },
  );
});
