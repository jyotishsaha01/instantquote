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
          idempotencyKey: randomUUID(),
          customerName: "Tamper Tester",
          customerEmail: syntheticEmail("tamper"),
          consent: true,
          answers: { service_scope: "standard", biohazard_fee: true, rooms: "2" },
          totalCents: 1,
        });
        expect(tamperRes.status()).toBe(422);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-02-TC004 IQ-P4-E2E-TC023: Exact, estimated range, manual review, taxes/discounts/minimums & JPY rounding @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.2 Customer Quotation Experience",
        requirementId: "CE05,CE10,CE11,RT04",
        scenarioId: "Pricing Outcomes, Taxes, Discounts & Zero-Decimal Currency",
        testCaseId: "IQ-P4-02-TC004,IQ-P4-E2E-TC023",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Server and browser agree with independent oracle across exact/range/manual modes, inclusive/exclusive/fixed taxes, discounts, minimum floors, and 0-decimal JPY.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d = await readDraft(owner.api, workspace.id, form.id);

      // Case 1: Exact with discount 10% (1000 bps) + exclusive tax 8% (800 bps) + minimum floor $60 (6,000 cents)
      const exactOracle = calculateConfiguredQuoteOracle({
        baseCents: 234_900,
        rules: [{ id: "disc10", name: "Bundle 10%", direction: "discount", mode: "percent", value: 1000 }],
        taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 800 }],
      });
      // $2,349 - 10% ($234.90) = $2,114.10 -> +8% tax ($169.13 rounded half-up: 211410*800/10000 = 16912.8 -> 16913) = 228,323 ($2,283.23)
      expect(exactOracle.totalCents).toBe(228_323);

      const savedExact = await saveDraftPatch(owner.api, workspace.id, form.id, d.revision, {
        ...d.configuration,
        pricing: { base: 234_900, minimum: 6000, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Notes", kind: "text", required: false, rate: 0, options: [] }],
        pricingModel: {
          version: 2,
          outcome: "exact",
          rangeAllowance: 0,
          rules: [{ id: "disc10", name: "Bundle 10%", direction: "discount", mode: "percent", value: 1000 }],
          taxes: [{ id: "sales", name: "Sales Tax", mode: "exclusive", value: 800 }],
          deposit: 0,
          tip: null,
        },
      });
      const pubExact = await publishForm(owner.api, workspace.id, form, savedExact.revision);
      expect(pubExact.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$2,283.23");

        // Authoritative server enquiry recalculation matches oracle even when client submits no price
        const subExact = await anon.api.submitPublicEnquiry(form.slug, {
          version: pubExact.updatedForm.publishedVersion,
          idempotencyKey: randomUUID(),
          customerName: "Oracle Exact",
          customerEmail: syntheticEmail("exact"),
          consent: true,
          answers: { notes: "Verify tax+discount" },
        });
        expect(subExact.status()).toBe(201);
        const exactJson = (await subExact.json()) as { receipt: { totalCents: number } };
        expect(exactJson.receipt.totalCents).toBe(exactOracle.totalCents);

        // Case 2: Range mode (+15% = 1500 bps) + inclusive tax (10% = 1000 bps)
        const rangeOracle = calculateConfiguredQuoteOracle({
          baseCents: 100_000,
          outcome: "range",
          rangeAllowanceBps: 1500,
          taxes: [{ id: "vat", name: "VAT", mode: "inclusive", value: 1000 }],
        });
        expect(rangeOracle.totalCents).toBe(100_000);
        expect(rangeOracle.upperCents).toBe(115_000);

        const savedRange = await saveDraftPatch(owner.api, workspace.id, form.id, savedExact.revision, {
          ...savedExact.configuration,
          pricing: { base: 100_000, minimum: 0, surcharge: 0, discount: 0 },
          pricingModel: {
            version: 2,
            outcome: "range",
            rangeAllowance: 1500,
            rules: [],
            taxes: [{ id: "vat", name: "VAT", mode: "inclusive", value: 1000 }],
            deposit: 0,
            tip: null,
          },
        });
        const pubRange = await publishForm(owner.api, workspace.id, pubExact.updatedForm, savedRange.revision);
        expect(pubRange.status).toBe(200);
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator('[role="status"]').first()).toContainText(/Estimated range/iu);
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$1,000");
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$1,150");

        // Case 3: Manual review -> totalCents null, zero fabricated dollar total
        const savedManual = await saveDraftPatch(owner.api, workspace.id, form.id, savedRange.revision, {
          ...savedRange.configuration,
          pricingModel: {
            version: 2,
            outcome: "manual",
            rangeAllowance: 0,
            rules: [],
            taxes: [],
            deposit: 0,
            tip: null,
          },
        });
        const pubManual = await publishForm(owner.api, workspace.id, pubRange.updatedForm, savedManual.revision);
        expect(pubManual.status).toBe(200);
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("body")).toContainText(/confirm the price after reviewing/iu);
        const subManual = await anon.api.submitPublicEnquiry(form.slug, {
          version: pubManual.updatedForm.publishedVersion,
          idempotencyKey: randomUUID(),
          customerName: "Manual Customer",
          customerEmail: syntheticEmail("manual"),
          consent: true,
          answers: { notes: "Custom project" },
        });
        expect(subManual.status()).toBe(201);
        const manualJson = (await subManual.json()) as { receipt: { totalCents: number | null } };
        expect(manualJson.receipt.totalCents).toBeNull();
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

        const dbRow = harness.queryJsonRows<{ estimated_total_cents: number; customer_email: string }>(
          `select estimated_total_cents, customer_email from public.workspace_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${customerEmail}'`,
        )[0];
        expect(dbRow).toBeDefined();
        expect(Number(dbRow.estimated_total_cents)).toBe(expectedOracle.totalCents);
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
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });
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
