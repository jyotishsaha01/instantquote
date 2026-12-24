import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { parseCsvDocument } from "../../helpers/csv.ts";
import { assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow, injectTransientNetworkFailure } from "../../helpers/resilience.ts";
import { buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch D — Phase 4.8 Lead Management Dashboard & CSV Export (LM01–LM18)", () => {
  test("LM14 LM18: Independent plan-tier lead access, follow-up and parsed export @phase4 @enquiry", async ({
    browser, harness, provisionWorkspaceWithPlan, qaEnv,
  }, testInfo) => {
    test.setTimeout(90_000);
    attachTraceability(testInfo, {
      phase: "4", batch: "D", module: "4.8 Lead Management Dashboard",
      requirementId: "LM14,LM18", scenarioId: "Independent released plans retain lead access and export",
      testCaseId: "IQ-P4-08-P14-SOURCES-ENTITLEMENTS-MOBILE-RECOVERY",
    });
    const anon = await openAnonymousSession(browser, qaEnv.baseURL);
    const csvColumns = [
      "Enquiry ID", "Received at", "Customer name", "Customer email", "Form title",
      "Published version", "Status", "Estimate (minor units)", "Currency", "Pricing outcome",
      "Upper estimate (minor units)", "Customer phone", "Source",
    ];
    try {
      for (const plan of ["free", "starter", "growth", "agency"] as const) {
        await test.step(plan, async () => {
          const { workspace, owner } = await provisionWorkspaceWithPlan({ plan, market: "US" });
          expect(harness.queryScalar(`
            select plan_key from public.workspace_pricing_assignments
            where workspace_id = '${workspace.id}' order by id desc limit 1
          `)).toBe(plan);
          const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
          const draft = await readDraft(owner.api, workspace.id, form.id);
          const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
            ...draft.configuration, pricing: { base: 12_500, minimum: 0, surcharge: 0, discount: 0 },
          });
          const published = await publishForm(owner.api, workspace.id, form, saved.revision);
          expect(published.status, JSON.stringify(published.body)).toBe(200);
          const email = syntheticEmail(`lm18-${plan}`);
          const submitted = await anon.api.submitPublicEnquiry(form.slug, {
            version: 1, submissionKey: randomUUID(), name: "Lead Access Customer", email, consent: true, answers: {},
          });
          expect(submitted.status()).toBe(201);
          const { receipt } = await submitted.json() as { receipt: { reference: string; totalCents: number } };
          expect(receipt.totalCents).toBe(12_500);
          const enquiryList = await owner.api.getEnquiries(workspace.id);
          expect(enquiryList.status()).toBe(200);
          const { enquiries } = await enquiryList.json() as {
            enquiries: Array<{ reference: string; quoteVersion: number; totalCents: number; currency: string }>;
          };
          expect(enquiries).toHaveLength(1);
          expect(enquiries[0]).toMatchObject({
            reference: receipt.reference, quoteVersion: 1, totalCents: 12_500, currency: "USD",
          });
          const rows = () => harness.queryJsonRows(`
            select id, total_cents, currency, follow_up_status, follow_up_notes, follow_up_version
            from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and form_id = '${form.id}'
          `);
          const original = {
            id: receipt.reference, total_cents: 12_500, currency: "USD",
            follow_up_status: "new", follow_up_notes: "", follow_up_version: 1,
          };
          expect(rows()).toEqual([original]);
          const leads = new LeadsAndQuotationsPage(owner.page);
          await leads.gotoLeads();
          await leads.leadList.getByRole("button", { name: "Open enquiry from Lead Access Customer" }).click();
          const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
          await expect(detail).toContainText(receipt.reference);
          await expect(detail).toContainText("$125.00");
          const savedFollowUp = await owner.api.patchEnquiryFollowUp(workspace.id, receipt.reference, {
            version: 1, status: "contacted", notes: "Customer contacted about scope",
          });
          expect(savedFollowUp.status()).toBe(200);
          expect(rows()).toEqual([{
            ...original, follow_up_status: "contacted", follow_up_notes: "Customer contacted about scope", follow_up_version: 2,
          }]);
          const savedFollowUpRes = await owner.api.getEnquiryFollowUp(workspace.id, receipt.reference);
          expect(savedFollowUpRes.status()).toBe(200);
          const persistedFollowUp = await savedFollowUpRes.json() as {
            followUp: { status: string; notes: string; version: number };
            history: Array<{ previousStatus: string; status: string; version: number; changedByYou: boolean }>;
          };
          expect(persistedFollowUp.followUp).toEqual({
            status: "contacted", notes: "Customer contacted about scope", version: 2,
          });
          expect(persistedFollowUp.history).toHaveLength(1);
          expect(persistedFollowUp.history[0]).toMatchObject({
            previousStatus: "new", status: "contacted", version: 2, changedByYou: true,
          });
          await owner.page.reload();
          await expect(leads.leadList.getByRole("button", { name: "Open enquiry from Lead Access Customer" })).toContainText("Contacted");

          const csvRes = await owner.api.exportData(workspace.id, "enquiries");
          expect(csvRes.status()).toBe(200);
          expect(csvRes.headers()["cache-control"]).toBe("private, no-store");
          expect(csvRes.headers()["x-content-type-options"]).toBe("nosniff");
          const csvText = await csvRes.text();
          expect(csvText.startsWith("\uFEFF")).toBe(true);
          const csvRows = parseCsvDocument(csvText);
          expect(csvRows[0]).toEqual(csvColumns);
          expect(csvRows).toHaveLength(2);
          expect(csvRows[1]).toHaveLength(csvColumns.length);
          expect(csvRows[1][0]).toBe(receipt.reference);
          expect(csvRows[1][2]).toBe("Lead Access Customer");
          expect(csvRows[1][3]).toBe(email);
          expect(csvRows[1][5]).toBe("1");
          expect(csvRows[1][7]).toBe("12500");
          expect(csvRows[1][8]).toBe("USD");
        });
      }
    } finally {
      await anon.context.close();
    }
  });

  test(
    "IQ-P4-08-TC001: Lead metrics, currency-separated open value, search/status/source/date filters & return preservation @phase4 @enquiry",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Management Dashboard",
        requirementId: "LM01,LM02,LM03,LM04,LM05,LM06,LM08,LM09,LM10,LM15,LM16",
        scenarioId: "Summary Metrics, Filters & Currency Separation",
        testCaseId: "IQ-P4-08-TC001",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Summary cards separate currencies (USD and GBP never summed together), search/status/source/date/order filters work, bad queries return 400, and detail-to-list preserves filters.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD", market: "US" });

      // Publish two forms in separate currencies (USD $120 and GBP £95) to test multi-currency separation
      const usdForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const dUsd = await readDraft(owner.api, workspace.id, usdForm.id);
      const sUsd = await saveDraftPatch(owner.api, workspace.id, usdForm.id, dUsd.revision, {
        ...dUsd.configuration,
        conditions: undefined,
        currencyOverride: "USD",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 12_000, minimum: 12_000, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Details", kind: "text", required: false, rate: 0, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, usdForm, sUsd.revision)).status).toBe(200);

      const gbpForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const dGbp = await readDraft(owner.api, workspace.id, gbpForm.id);
      const sGbp = await saveDraftPatch(owner.api, workspace.id, gbpForm.id, dGbp.revision, {
        ...dGbp.configuration,
        conditions: undefined,
        currencyOverride: "GBP",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 9500, minimum: 9500, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Details", kind: "text", required: false, rate: 0, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, gbpForm, sGbp.revision)).status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const hosted = new PublicQuotePage(anon.page);
        await anon.page.goto(`/quote/${usdForm.slug}?via=shared`);
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("$120.00");
        await hosted.submitEnquiry("Dollar Lead Alpha", syntheticEmail("usd"));
        await expect(hosted.receiptHeading).toHaveText("Thank you, Dollar!");

        await anon.page.route("**/qa-enquiry-parent", (route) => route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><title>Local test website</title><iframe title="Embedded quote" src="/embed/${gbpForm.slug}"></iframe>`,
        }));
        await anon.page.goto("/qa-enquiry-parent");
        const inline = anon.page.frameLocator('iframe[title="Embedded quote"]');
        await expect(inline.locator(".estimate strong").first()).toHaveText("£95.00");
        await expect(inline.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
        await inline.getByLabel("Your name").fill("Sterling Lead Beta");
        await inline.getByLabel("Email address").fill(syntheticEmail("gbp"));
        await inline.getByLabel("I agree to share my details for this enquiry").check();
        await inline.locator("form.customer-form button[type='submit']").click();
        await expect(inline.getByRole("heading", { name: "Thank you, Sterling!" })).toBeVisible();
      } finally {
        await anon.context.close();
      }

      // API summary separates openValue by currency + validates invalid filter parameters
      const listRes = await owner.api.getEnquiriesWithQuery(workspace.id, { order: "newest" });
      expect(listRes.status()).toBe(200);
      const pageJson = (await listRes.json()) as {
        enquiries: Array<{ name: string; currency: string; source: string }>;
        summary: { total: number; newCount: number; wonCount: number; openValue: Array<{ currency: string; minorUnits: string }> };
      };
      expect(pageJson.enquiries.map(({ name, currency, source }) => ({ name, currency, source }))).toEqual([
        { name: "Sterling Lead Beta", currency: "GBP", source: "inline" },
        { name: "Dollar Lead Alpha", currency: "USD", source: "hosted" },
      ]);
      expect(pageJson.summary.total).toBe(2);
      expect(pageJson.summary.newCount).toBe(2);
      expect(pageJson.summary.openValue).toEqual(
        expect.arrayContaining([
          { currency: "USD", minorUnits: "12000" },
          { currency: "GBP", minorUnits: "9500" },
        ]),
      );

      // Source filter narrows to inline only
      const inlineOnly = await owner.api.getEnquiriesWithQuery(workspace.id, { source: "inline" });
      expect(inlineOnly.status()).toBe(200);
      expect(((await inlineOnly.json()) as typeof pageJson).enquiries.map((e) => e.name)).toEqual(["Sterling Lead Beta"]);

      // Invalid filter inputs return 400 cleanly
      const badQueries: Array<Record<string, string>> = [
        { q: "x".repeat(161) },
        { status: "archived" },
        { source: "whatsapp" },
        { from: "2026-13-45" },
        { from: "2026-12-15", until: "2026-12-01" },
        { order: "random" },
      ];
      for (const badQuery of badQueries) {
        const res = await owner.api.getEnquiriesWithQuery(workspace.id, badQuery);
        expect(res.status()).toBe(400);
      }

      // UI summary, filter persistence when opening detail & returning on 390px viewport
      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      await owner.page.setViewportSize({ width: 390, height: 844 });
      await leadsPage.gotoLeads();
      await expect(leadsPage.leadsHeading).toBeVisible();
      await expect(leadsPage.leadSummary).toContainText("USD");
      await expect(leadsPage.leadSummary).toContainText("GBP");
      await assertNoHorizontalOverflow(owner.page);

      const rows = leadsPage.leadList.getByRole("button", { name: /^Open enquiry from/u });
      await expect(leadsPage.leadSortSelect).toHaveValue("newest");
      await expect(rows).toHaveText([/Sterling Lead Beta/u, /Dollar Lead Alpha/u]);
      await leadsPage.leadSortSelect.selectOption("oldest");
      await expect(rows).toHaveText([/Dollar Lead Alpha/u, /Sterling Lead Beta/u]);

      await leadsPage.leadSearchInput.fill("Sterling");
      await leadsPage.leadSourceFilter.selectOption("inline");
      await leadsPage.leadStatusFilter.selectOption("new");
      await expect(rows).toHaveText([/Sterling Lead Beta/u]);
      await rows.first().click();
      const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
      await expect(detail.getByRole("heading", { name: "Sterling Lead Beta", exact: true })).toBeFocused();
      await detail.getByRole("button", { name: "All enquiries" }).click();
      await expect(leadsPage.leadSearchInput).toHaveValue("Sterling");
      await expect(leadsPage.leadSourceFilter).toHaveValue("inline");
      await expect(leadsPage.leadStatusFilter).toHaveValue("new");
      await expect(leadsPage.leadSortSelect).toHaveValue("oldest");
      await expect(rows).toHaveText([/Sterling Lead Beta/u]);
      await expect(rows.first()).toBeFocused();

      await owner.page.keyboard.press("Enter");
      await expect(detail.getByRole("heading", { name: "Sterling Lead Beta", exact: true })).toBeFocused();
      await detail.getByRole("button", { name: "All enquiries" }).press("Enter");
      await expect(rows.first()).toBeFocused();

      await owner.page.getByRole("button", { name: "Date range", exact: true }).click();
      await owner.page.getByLabel("From date").fill("2099-01-01");
      await owner.page.getByLabel("Through date").fill("2099-12-31");
      await expect(leadsPage.leadList.getByRole("heading", { name: "No matching enquiries" })).toBeVisible();
    },
  );

  test(
    "IQ-P4-08-TC002: Lead detail snapshot, status lifecycle audit events, notes limit & contact links @phase4 @enquiry",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Management Dashboard",
        requirementId: "LM03,LM04,LM05,LM06,LM07,LM11,LM12,LM13",
        scenarioId: "Lead Detail, Status Lifecycle & Private Notes",
        testCaseId: "IQ-P4-08-TC002",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Lead detail shows original answers, mailto/tel links, transitions through all five statuses recording immutable audit events, and enforces <=2000 note bounds.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 6000, minimum: 6000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      const leadEmail = syntheticEmail("lead-detail");
      const phone = "+15550192834";
      const customerMessage = "Please use the north entrance.";
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const customer = new PublicQuotePage(anon.page);
        await anon.page.goto(`/quote/${form.slug}?via=shared`);
        await anon.page.getByLabel("Rooms").fill("3");
        await expect(customer.nameInput).toBeVisible();
        await anon.page.getByLabel("Phone number").fill(phone);
        await anon.page.getByLabel(/Anything else we should know/u).fill(customerMessage);
        const requestReady = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries` && response.request().method() === "POST");
        await customer.submitEnquiry("Taylor Brooks", leadEmail);
        const sub = await requestReady;
        const submitted = sub.request().postDataJSON() as Record<string, unknown>;
        expect(sub.status()).toBe(201);
        const initialReceipt = await sub.json() as { receipt: { reference: string; totalCents: number; currency: string } };
        const enquiryId = initialReceipt.receipt.reference;
        expect(enquiryId).toMatch(/^[0-9a-f-]{36}$/u);
        expect(initialReceipt.receipt).toMatchObject({ totalCents: 13_500, currency: "USD" });
        await expect(customer.referenceText).toHaveText(enquiryId);

        const snapshots = () => harness.queryJsonRows<{
          total_cents: number; currency: string; source: string; quote_version: number; created_at: string;
          answers: unknown[]; line_items: Array<{ label: string; cents: number }>;
        }>(`
          select total_cents, currency, source, quote_version, created_at, answers, line_items
          from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and id = '${enquiryId}'
        `);
        const original = snapshots();
        expect(original).toHaveLength(1);
        expect(original[0]).toMatchObject({
          total_cents: 13_500, currency: "USD", source: "hosted", quote_version: 1,
          answers: [{ fieldId: "rooms", label: "Rooms", value: "3", displayValue: "3" }],
          line_items: [{ label: "Base price", cents: 6000 }, { label: "Rooms × 3", cents: 7500 }],
        });

        await owner.page.goto(`/app/leads?reference=${enquiryId}`);
        const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
        await expect(detail.getByRole("heading", { name: "Taylor Brooks", exact: true })).toBeVisible();
        await expect(detail.getByRole("link", { name: "Email", exact: true })).toHaveAttribute("href", `mailto:${leadEmail}`);
        await expect(detail.getByRole("link", { name: "Call", exact: true })).toHaveAttribute("href", `tel:${phone}`);
        await expect(detail.getByText("Hosted link", { exact: true })).toBeVisible();
        await expect(detail.locator(".enquiry-detail-header .enquiry-reference")).toHaveText(enquiryId);
        const timestamp = detail.locator(".enquiry-detail-header time");
        await expect(timestamp).toBeVisible();
        expect(new Date((await timestamp.getAttribute("datetime"))!).getTime()).toBe(new Date(original[0].created_at).getTime());
        const money = detail.locator(".enquiry-estimate-panel");
        await expect(money.locator(".enquiry-price-lines dt")).toHaveText(["Base price", "Rooms × 3"]);
        await expect(money.locator(".enquiry-price-lines dd")).toHaveText(["$60.00", "$75.00"]);
        await expect(money.locator(".enquiry-detail-total strong")).toHaveText("$135.00");
        await expect(money.locator(".enquiry-requirements").getByText("3", { exact: true })).toBeVisible();
        await expect(money.getByText(customerMessage, { exact: true })).toBeVisible();
        await expect(detail.getByRole("link", { name: "Manage quotation" })).toHaveAttribute("href", `/app/quotations?enquiry=${enquiryId}`);

        const status = detail.getByLabel("Enquiry status");
        await expect(status.getByRole("option")).toHaveText(["New", "Contacted", "Quotation sent", "Won", "Lost"]);
        await expect(status).toHaveValue("new");
        const transitions = [
          { version: 2, previousStatus: "new", status: "contacted", label: "New → Contacted" },
          { version: 3, previousStatus: "contacted", status: "quotation-sent", label: "Contacted → Quotation sent" },
          { version: 4, previousStatus: "quotation-sent", status: "won", label: "Quotation sent → Won" },
          { version: 5, previousStatus: "won", status: "lost", label: "Won → Lost" },
        ] as const;
        for (const transition of transitions) {
          const requestReady = owner.page.waitForResponse((response) =>
            new URL(response.url()).pathname.endsWith(`/enquiries/${enquiryId}/follow-up`) && response.request().method() === "PATCH");
          await status.selectOption(transition.status);
          const result = await requestReady;
          expect(result.status()).toBe(200);
          expect(await result.json()).toEqual({ followUp: { status: transition.status, notes: "", version: transition.version } });
          await expect(detail.getByText("Status saved.", { exact: true })).toBeVisible();
          if (transition.status === "won") {
            const won = await owner.api.getEnquiriesWithQuery(workspace.id, { status: "won" });
            expect(won.status()).toBe(200);
            expect(await won.json()).toMatchObject({
              enquiries: [{ reference: enquiryId }], summary: { wonCount: 1, newCount: 0, openValue: [] },
            });
          }
        }

        const privateNote = `QA internal follow-up ${randomUUID()}`.padEnd(2000, ".");
        const notes = detail.getByRole("region", { name: "Enquiry follow-up" });
        const editor = notes.getByRole("textbox", { name: "Private business notes" });
        await editor.fill(privateNote);
        await notes.getByRole("button", { name: "Save note" }).click();
        await expect(notes.getByText("Note saved.", { exact: true })).toBeVisible();
        const overflow = await owner.api.patchEnquiryFollowUp(workspace.id, enquiryId, { version: 6, status: "lost", notes: privateNote + "." });
        expect(overflow.status()).toBe(400);
        expect(await overflow.json()).toEqual({ error: "Choose a valid enquiry status and enter up to 2,000 characters of notes." });

        await owner.page.reload();
        await expect(editor).toHaveValue(privateNote);
        await expect(status).toHaveValue("lost");
        await notes.getByRole("button", { name: "Status history", exact: true }).click();
        const history = notes.getByLabel("Recent status changes").getByRole("listitem");
        await expect(history.locator("strong")).toHaveText(transitions.map(({ label }) => label).reverse());
        const historyResponse = await owner.api.getEnquiryFollowUp(workspace.id, enquiryId);
        expect(historyResponse.status()).toBe(200);
        expect(await historyResponse.json()).toMatchObject({
          followUp: { status: "lost", notes: privateNote, version: 6 },
          history: transitions.map(({ version, previousStatus, status }) => ({ version, previousStatus, status, changedByYou: true })).reverse(),
        });
        expect(harness.queryJsonRows(`
          select version, previous_status, status from public.workspace_enquiry_status_events
          where workspace_id = '${workspace.id}' and enquiry_id = '${enquiryId}' order by version
        `)).toEqual(transitions.map(({ version, previousStatus, status }) => ({ version, previous_status: previousStatus, status })));
        expect(harness.queryJsonRows(`
          select follow_up_status, follow_up_notes, follow_up_version from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and id = '${enquiryId}'
        `)).toEqual([{ follow_up_status: "lost", follow_up_notes: privateNote, follow_up_version: 6 }]);
        expect(snapshots()).toEqual(original);
        await detail.getByRole("button", { name: "All enquiries" }).click();
        const summary = owner.page.getByRole("region", { name: "Workspace enquiry summary" });
        for (const [label, value] of [
          ["Total enquiries", "1"], ["New enquiries", "0"], ["Open estimated value", "—"], ["Won enquiries", "0"],
        ]) {
          await expect(summary.locator("article").filter({ has: owner.page.getByRole("heading", { name: label, exact: true }) })
            .locator(".enquiry-metric-value")).toHaveText(value);
        }

        const anonymousFollowUp = await anon.api.getEnquiryFollowUp(workspace.id, enquiryId);
        expect(anonymousFollowUp.status()).toBe(401);
        expect(await anonymousFollowUp.text()).not.toContain(privateNote);
        const retry = await anon.api.submitPublicEnquiry(form.slug, submitted);
        expect(retry.status()).toBe(200);
        expect(await retry.json()).toEqual(initialReceipt);
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.getByRole("heading", { name: "Private business notes" })).toHaveCount(0);
        expect(await anon.page.content()).not.toContain(privateNote);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-08-TC003: Role permissions (Owner/Manager vs Member vs Cross-Tenant) & CSV formula injection protection @phase4 @enquiry @security",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Permissions & CSV Safety",
        requirementId: "LM14,LM17,LM18",
        scenarioId: "RBAC Lead Permissions & CSV Formula Sanitization",
        testCaseId: "IQ-P4-08-TC003",
        tags: ["@phase4", "@enquiry", "@security"],
        expectedResult:
          "Member can view/update enquiries but is denied CSV export (403); Owner B is denied cross-tenant access (404); formula prefixes (=,+,-,@,BOM,fullwidth) are escaped with a leading single quote, and control-character names are rejected.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB, workspaceB } = await provisionTenantPair({ planA: "free", planB: "free" });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const published = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(published.status, JSON.stringify(published.body)).toBe(200);

      // Submit leads containing spreadsheet formula injection vectors across names & prefixes
      const payloads = [
        "=CMD|'/C calc'!A0",
        "+1+1",
        "-2*3",
        "@SUM(1,2)",
        "\uFEFF=1+1",
        "＝SUM(A1:A2)",
      ];
      const rejectedName = "\t=HYPERLINK(\"http://evil.example.com\")";
      const rejectedEmail = syntheticEmail("csv-control-rejected");

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let firstEnquiryId = "";
      const expectedCsvRows: Array<{ id: string; name: string; email: string }> = [];
      let foreignCsvSentinel = "";
      try {
        const rejectedControlName = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1, submissionKey: randomUUID(), name: rejectedName, email: rejectedEmail, consent: true, answers: { rooms: "1" },
        });
        expect(rejectedControlName.status()).toBe(400);
        expect(await rejectedControlName.json()).toEqual({ contactField: "name", error: "Enter your name." });
        expect(Number(harness.queryScalar(`
          select count(*)::int from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and customer_email = '${rejectedEmail}'
        `))).toBe(0);

        for (let i = 0; i < payloads.length; i += 1) {
          const email = syntheticEmail(`csv-${i}`);
          const res = await anon.api.submitPublicEnquiry(form.slug, {
            version: 1,
            submissionKey: randomUUID(),
            name: payloads[i],
            email,
            consent: true,
            answers: { rooms: "1" },
          });
          const responseText = await res.text();
          expect(res.status(), `CSV vector ${i}: ${responseText}`).toBe(201);
          const { receipt } = JSON.parse(responseText) as { receipt: { reference: string } };
          if (i === 0) firstEnquiryId = receipt.reference;
          const storedName = String(harness.queryScalar(`
            select customer_name from public.workspace_quote_enquiries
            where workspace_id = '${workspace.id}' and id = '${receipt.reference}'
          `));
          expect(storedName).toBe(payloads[i].trim());
          expectedCsvRows.push({ id: receipt.reference, name: `'${storedName}`, email });
        }

        const foreignForm = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
        const foreignDraft = await readDraft(ownerB.api, workspaceB.id, foreignForm.id);
        const foreignSaved = await saveDraftPatch(ownerB.api, workspaceB.id, foreignForm.id, foreignDraft.revision, {
          ...foreignDraft.configuration,
          conditions: undefined,
          pricingModel: undefined,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
          pricing: { base: 5_000, minimum: 5_000, surcharge: 0, discount: 0 },
          fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2_500, options: [] }],
        });
        const foreignPublished = await publishForm(ownerB.api, workspaceB.id, foreignForm, foreignSaved.revision);
        expect(foreignPublished.status, JSON.stringify(foreignPublished.body)).toBe(200);
        const foreignName = "Foreign Tenant CSV Sentinel";
        const foreignEmail = syntheticEmail("csv-foreign");
        const foreignEnquiry = await anon.api.submitPublicEnquiry(foreignForm.slug, {
          version: 1, submissionKey: randomUUID(), name: foreignName, email: foreignEmail, consent: true, answers: { rooms: "1" },
        });
        expect(foreignEnquiry.status()).toBe(201);
        foreignCsvSentinel = `${foreignName}|${foreignEmail}`;
      } finally {
        await anon.context.close();
      }

      // Member can list & patch follow-up, but CANNOT export CSV (403)
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(200);
      expect(
        (
          await member.api.patchEnquiryFollowUp(workspace.id, firstEnquiryId, {
            version: 1,
            status: "contacted",
            notes: "Member follow-up permitted",
          })
        ).status(),
      ).toBe(200);
      expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(403);

      // Cross-tenant Owner B cannot list, patch, or export Workspace A enquiries (404)
      expect((await ownerB.api.getEnquiries(workspace.id)).status()).toBe(404);
      const foreignFollowUp = await ownerB.api.getEnquiryFollowUp(workspace.id, firstEnquiryId);
      expect(foreignFollowUp.status()).toBe(404);
      expect(await foreignFollowUp.text()).not.toContain("Member follow-up permitted");
      expect(
        (
          await ownerB.api.patchEnquiryFollowUp(workspace.id, firstEnquiryId, {
            version: 2,
            status: "lost",
            notes: "IDOR attempt",
          })
        ).status(),
      ).toBe(404);
      expect((await ownerB.api.exportData(workspace.id, "enquiries")).status()).toBe(404);
      const preserved = await owner.api.getEnquiryFollowUp(workspace.id, firstEnquiryId);
      expect(preserved.status()).toBe(200);
      expect(await preserved.json()).toMatchObject({
        followUp: { version: 2, status: "contacted", notes: "Member follow-up permitted" },
      });

      // Owner & Manager CSV export succeeds with private no-store headers and formula-prefixed quoting
      for (const actor of [owner, manager]) {
        const csvRes = await actor.api.exportData(workspace.id, "enquiries");
        expect(csvRes.status()).toBe(200);
        expect(csvRes.headers()["cache-control"]).toContain("no-store");
        expect(csvRes.headers()["x-content-type-options"]).toBe("nosniff");
        const csvRows = parseCsvDocument(await csvRes.text());
        expect(csvRows[0]).toEqual([
          "Enquiry ID", "Received at", "Customer name", "Customer email", "Form title",
          "Published version", "Status", "Estimate (minor units)", "Currency", "Pricing outcome",
          "Upper estimate (minor units)", "Customer phone", "Source",
        ]);
        const dataRows = csvRows.slice(1);
        expect(dataRows).toHaveLength(expectedCsvRows.length);
        expect(dataRows.every((row) => row.length === csvRows[0].length)).toBe(true);
        expect(dataRows.map((row) => row[0]).sort()).toEqual(expectedCsvRows.map(({ id }) => id).sort());
        for (const expected of expectedCsvRows) {
          const row = dataRows.find((candidate) => candidate[0] === expected.id);
          expect(row?.[2]).toBe(expected.name);
          expect(row?.[3]).toBe(expected.email);
        }
        expect(dataRows.some((row) => `${row[2]}|${row[3]}` === foreignCsvSentinel)).toBe(false);
      }
    },
  );

  test(
    "IQ-P4-08-P14-SOURCES-ENTITLEMENTS-MOBILE-RECOVERY: All sources & workspace timezone formatting, role-scoped export, removed member 404, responsive states & 409 browser reload recovery @phase4 @enquiry @security",
    async ({ browser, harness, provisionRoleMatrix, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Management Dashboard (P14 Sources, Plan Entitlements, Responsive & Recovery)",
        requirementId: "LM06,LM14,LM16,LM18",
        scenarioId: "All Sources & Timezone Dates, Role-Scoped Export, Removed Member Isolation, Responsive States & 409 UI Recovery",
        testCaseId: "IQ-P4-08-TC001,IQ-P4-08-TC002,IQ-P4-08-TC003,IQ-P4-08-TC004",
        tags: ["@phase4", "@enquiry", "@security"],
        expectedResult:
          "Hosted/inline/popup/unknown source labels and approved workspace timezone timestamps match DB across updates; invalid date ranges alert cleanly; Member hides export and removed member returns 404; 320/390/768/1440px pass zero overflow across empty, filtered, error-retry & detail states; losing UI tab recovers from 409 follow-up conflict preserving typed note.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({
        currency: "USD",
        market: "US",
        workspaceAllowance: 2,
      });
      harness.queryScalar(`update public.workspaces set time_zone = 'America/New_York' where id = '${workspace.id}'`);

      // Separate clean empty workspace owned by the same owner for empty-state & workspace-switch isolation
      const createEmptyWsRes = await owner.page.request.post("/api/workspaces", {
        headers: { Origin: qaEnv.baseURL, "Content-Type": "application/json" },
        data: {
          ...buildBusinessProfile({
            contactEmail: owner.user.email,
            currency: "USD",
            countryCode: "US",
            locale: "en-US",
            timeZone: "America/New_York",
          }),
          requestId: randomUUID(),
        },
      });
      expect(createEmptyWsRes.status()).toBe(201);
      const emptyWs = (await createEmptyWsRes.json()) as { id: string };

      // Publish Wedding range generator ($2,349.00 – $2,549.00)
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        pricingModel: { version: 2, outcome: "range", rangeAllowance: 20_000, rules: [], taxes: [], deposit: 0, tip: null },
        fields: [
          {
            id: "pkg",
            label: "Package",
            kind: "select",
            required: true,
            rate: 0,
            options: [{ id: "signature", label: "Signature", cents: 149_900 }],
          },
          { id: "film", label: "Cinematic film", kind: "checkbox", required: false, rate: 65_000, options: [] },
          { id: "album", label: "Album", kind: "checkbox", required: false, rate: 20_000, options: [] },
        ],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      // Submit all 4 approved source categories: hosted, inline, popup, unknown (omitted)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const sourceSubs: Array<{ sourceKey: "hosted" | "inline" | "popup" | "unknown"; expectedLabel: string; name: string; ref: string }> = [];
      try {
        for (const [sourceKey, expectedLabel, name] of [
          ["hosted", "Hosted link", "Lead Hosted Src"],
          ["inline", "Website inline", "Lead Inline Src"],
          ["popup", "Website popup", "Lead Popup Src"],
          ["unknown", "Unknown source", "Lead Unknown Src"],
        ] as const) {
          const res = await anon.api.submitPublicEnquiry(form.slug, {
            version: 1,
            submissionKey: randomUUID(),
            name,
            email: syntheticEmail(`p14-${sourceKey}`),
            phone: "+15553334444",
            consent: true,
            ...(sourceKey === "unknown" ? {} : { source: sourceKey }),
            answers: { pkg: "signature", film: true, album: true },
          });
          expect(res.status(), `source ${sourceKey}`).toBe(201);
          const { receipt } = (await res.json()) as { receipt: { reference: string; totalCents: number } };
          expect(receipt.totalCents).toBe(234_900);
          sourceSubs.push({ sourceKey, expectedLabel, name, ref: receipt.reference });
        }
      } finally {
        await anon.context.close();
      }

      // LM06: Verify all 4 source labels, source filter dropdown, approved US timezone formatting & invalid date error
      const formatWorkspaceTimestamp = (
        timestamp: string,
        settings: { locale: string; timeZone: string },
      ) => owner.page.evaluate(({ timestamp, locale, timeZone }) => new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
        timeZone,
      }).format(new Date(timestamp)), { timestamp, ...settings });

      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      expect((await owner.api.activateWorkspace(workspace.id)).status()).toBe(200);
      await leadsPage.gotoLeads();
      for (const entry of sourceSubs) {
        await leadsPage.leadSourceFilter.selectOption(entry.sourceKey);
        const rowBtn = leadsPage.leadList.getByRole("button", { name: new RegExp(`^Open enquiry from ${entry.name}$`) });
        await expect(rowBtn).toBeVisible();
        await expect(rowBtn).toContainText(entry.expectedLabel);
        const createdAt = harness.queryScalar(`select created_at from public.workspace_quote_enquiries where id = '${entry.ref}'`).trim();
        const expectedNy = await formatWorkspaceTimestamp(createdAt, { locale: "en-US", timeZone: "America/New_York" });
        await expect(rowBtn.locator("time")).toHaveText(expectedNy);
      }
      await leadsPage.leadSourceFilter.selectOption("");

      // Switch to another approved US time zone and verify that displayed timestamps update.
      harness.queryScalar(`update public.workspaces set time_zone = 'America/Los_Angeles' where id = '${workspace.id}'`);
      await owner.page.reload();
      const firstRowCreated = harness.queryScalar(`select created_at from public.workspace_quote_enquiries where id = '${sourceSubs[0].ref}'`).trim();
      const expectedLosAngeles = await formatWorkspaceTimestamp(firstRowCreated, { locale: "en-US", timeZone: "America/Los_Angeles" });
      await expect(
        leadsPage.leadList.getByRole("button", { name: new RegExp(`^Open enquiry from ${sourceSubs[0].name}$`) }).locator("time"),
      ).toHaveText(expectedLosAngeles);

      // Invalid UI date range shows alert & clears cleanly
      await owner.page.getByRole("button", { name: "Date range", exact: true }).click();
      await owner.page.getByLabel("From date").fill("2026-12-20");
      await owner.page.getByLabel("Through date").fill("2026-12-10");
      await expect(owner.page.locator(".enquiry-search [role='alert']")).toContainText(
        "The start date must be on or before the end date.",
      );
      await owner.page.getByRole("button", { name: "Clear dates" }).click();

      // LM14: Member UI hides export; independent plan-tier export is covered by the LM18 matrix.
      await member.page.goto("/app/leads");
      await expect(member.page.getByRole("heading", { name: "Customer enquiries" })).toBeVisible();
      await expect(member.page.getByRole("link", { name: /Export enquiries/iu })).toHaveCount(0);

      expect((await owner.api.exportData(workspace.id, "invalid" as "enquiries")).status()).toBe(400);

      // Workspace switch isolation + LM16 Empty-state & 320px/390px/768px/1440px mobile responsiveness across list, filtered empty, error-retry & detail
      await owner.api.activateWorkspace(emptyWs.id);
      await owner.page.setViewportSize({ width: 320, height: 720 });
      await owner.page.goto("/app/leads");
      await expect(owner.page.getByRole("heading", { name: "No customer enquiries yet" })).toBeVisible();
      await assertNoHorizontalOverflow(owner.page);
      await expect(owner.page.locator(".enquiry-row")).toHaveCount(0);

      // Switch back to populated workspace & test 320px/390px/768px/1440px list, overlap, filtered empty, error retry & detail
      await owner.api.activateWorkspace(workspace.id);
      for (const [width, height] of [[1440, 900], [768, 900], [390, 844], [320, 720]] as const) {
        await owner.page.setViewportSize({ width, height });
        await owner.page.goto("/app/leads");
        await assertNoHorizontalOverflow(owner.page);
      }
      await owner.page.setViewportSize({ width: 320, height: 720 });
      await expect(owner.page.getByRole("link", { name: /Export enquiries/iu })).toBeVisible();
      await assertInteractiveGeometryAndNoOverlap(owner.page.locator(".enquiry-dashboard"), 320);

      // Fault an explicit sort request after mount. Initial effects may be replayed by React in development.
      await expect(leadsPage.leadList.locator("li")).toHaveCount(4);
      const sort = owner.page.getByRole("combobox", { name: "Sort enquiries" });
      await expect(sort).toHaveValue("newest");
      const sortedRequest = new RegExp(`/api/workspaces/${workspace.id}/enquiries\\?order=oldest$`, "u");
      const sortedResponse = () => owner.page.waitForResponse((response) =>
        sortedRequest.test(response.url()) && response.request().method() === "GET");
      const errFault = await injectTransientNetworkFailure(owner.page, sortedRequest, { failCount: 1, status: 503 });
      try {
        const failedSort = sortedResponse();
        await sort.selectOption("oldest");
        expect((await failedSort).status()).toBe(503);
        expect(errFault.interceptedCount()).toBe(1);
        await expect(owner.page.locator(".enquiry-dashboard .notice.error-notice[role='alert']"))
          .toContainText("Enquiries couldn’t be loaded.");
        await assertNoHorizontalOverflow(owner.page);
      } finally {
        await errFault.restore();
      }
      const retriedSort = sortedResponse();
      await owner.page.getByRole("button", { name: "Try again" }).click();
      expect((await retriedSort).status()).toBe(200);
      await expect(leadsPage.leadList.locator("li")).toHaveCount(4);
      await expect(sort).toHaveValue("oldest");
      await expect(owner.page.getByRole("button", { name: "Try again" })).toHaveCount(0);
      await assertNoHorizontalOverflow(owner.page);

      // Filtered empty state at 320px -> Clear filters restores
      await leadsPage.leadSearchInput.fill("NoSuchCustomerMatchXYZ");
      await expect(leadsPage.leadList.getByRole("heading", { name: "No matching enquiries" })).toBeVisible();
      await assertNoHorizontalOverflow(owner.page);
      await owner.page.locator(".enquiry-result-tools").getByRole("button", { name: "Clear filters" }).click();
      await expect(leadsPage.leadList.locator("li")).toHaveCount(4);

      // Detail at 320px + IQ-P4-08-TC004 Browser 409 conflict reload preserving unsaved owner note
      const targetBtn = leadsPage.leadList.getByRole("button", { name: new RegExp(`^Open enquiry from ${sourceSubs[1].name}$`) });
      await targetBtn.click();
      const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
      await expect(detail.getByText("Website inline", { exact: true })).toBeVisible();
      await expect(detail.locator(".enquiry-detail-total strong")).toContainText("$2,349.00");
      await assertNoHorizontalOverflow(owner.page);
      await assertInteractiveGeometryAndNoOverlap(detail, 320);
      for (const btnLabel of ["All enquiries", "Save note"]) {
        const btn = owner.page.getByRole("button", { name: btnLabel, exact: true });
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box, `${btnLabel} must have a bounding box at 320px`).toBeTruthy();
        expect(box!.x).toBeGreaterThanOrEqual(-1);
        expect(box!.x + box!.width).toBeLessThanOrEqual(322);
      }

      // Concurrent Manager follow-up bumps version 1 -> 2 behind Owner's open tab
      const mgrSave = await manager.api.patchEnquiryFollowUp(workspace.id, sourceSubs[1].ref, {
        version: 1, status: "contacted", notes: "Manager won save",
      });
      expect(mgrSave.status()).toBe(200);

      const followUpPanel = detail.getByRole("region", { name: "Enquiry follow-up" });
      const noteInput = followUpPanel.getByRole("textbox", { name: "Private business notes" });
      await noteInput.fill("Owner losing note preserved across reload");
      await followUpPanel.getByRole("button", { name: "Save note" }).click();
      await expect(followUpPanel.getByRole("alert")).toContainText("This enquiry changed. Reload the saved follow-up before trying again.");
      const reloadBtn = followUpPanel.getByRole("button", { name: "Reload saved follow-up" });
      await expect(reloadBtn).toBeVisible();
      await reloadBtn.click();
      await expect(followUpPanel.getByRole("status")).toContainText("Latest follow-up loaded.");
      await expect(noteInput).toHaveValue("Owner losing note preserved across reload");
      await followUpPanel.getByRole("button", { name: "Save note" }).click();
      await expect(followUpPanel.getByRole("status")).toContainText("Note saved.");

      await detail.getByRole("button", { name: "All enquiries" }).click();
      await expect(targetBtn).toBeFocused();

      // LM14 / LM18: Removed workspace member immediately receives 404 on /enquiries, follow-up & export
      const removedRes = await owner.api.postTeamAction(workspace.id, { action: "remove", id: member.user.id });
      expect(removedRes.status()).toBe(200);
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(404);
      expect((await member.api.getEnquiryFollowUp(workspace.id, sourceSubs[1].ref)).status()).toBe(404);
      expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(404);
    },
  );
});
