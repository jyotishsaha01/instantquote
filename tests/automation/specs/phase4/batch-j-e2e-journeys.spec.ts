import { readFile } from "node:fs/promises";
import type { APIResponse, Page, Route } from "@playwright/test";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle, calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { decodeSvgQr } from "../../helpers/qr-decoder.ts";
import { assertNoHorizontalOverflow, injectTransientNetworkFailure } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

async function reviewAndIssueInBrowser(page: Page, workspaceId: string, expectedAmount: string) {
  const editor = page.getByRole("form", { name: "Prepare quotation" });
  await expect(editor.getByLabel("Live quotation total").locator("dd").last()).toHaveText(expectedAmount);
  await editor.getByRole("button", { name: "Review quotation", exact: true }).click();
  const review = page.getByRole("region", { name: "Review quotation" });
  const draftDocument = review.getByRole("article", { name: "Quotation document" });
  await expect(draftDocument).toContainText(expectedAmount);
  await expect(draftDocument.locator(".quotation-paper-heading").getByText("Draft", { exact: true })).toBeVisible();
  await expect(draftDocument.getByText(/^Issued /u)).toHaveCount(0);
  const issuance = page.waitForResponse((response) =>
    new URL(response.url()).pathname.startsWith(`/api/workspaces/${workspaceId}/quotations/`)
    && response.request().method() === "POST");
  await review.getByRole("button", { name: "Approve and issue", exact: true }).click();
  const issued = await issuance;
  expect(issued.status()).toBe(201);
  await expect(review).not.toBeVisible();
  return (await issued.json()) as { quotation: { id: string; revision: number; totalCents: number; currency: string } };
}

async function loseFirstPostResponse(page: Page, endpoint: string, matches = (_body: Record<string, unknown>) => true) {
  let committed: APIResponse | undefined;
  let submitted: Record<string, unknown> | undefined;
  const handler = async (route: Route) => {
    if (committed || route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (!matches(body)) {
      await route.continue();
      return;
    }
    submitted = body;
    committed = await route.fetch({ timeout: 8_000 });
    await route.abort();
  };
  await page.route(endpoint, handler);
  return {
    committed: () => committed,
    submitted: () => submitted,
    stop: () => page.unroute(endpoint, handler),
  };
}

async function createBookingLinkInBrowser(page: Page) {
  const issued = page.getByRole("region", { name: "Issued quotation" });
  await issued.getByText("Sharing and business outcome", { exact: true }).click();
  await issued.getByRole("button", { name: "Customer link", exact: true }).click();
  await issued.getByRole("button", { name: "Create link", exact: true }).click();
  const link = issued.getByLabel("Shareable quotation link");
  await expect(link).toBeVisible();
  expect(await link.evaluate((field: HTMLInputElement) => /\/quotation#[a-zA-Z0-9_-]{43}$/u.test(field.value))).toBe(true);
  await issued.getByLabel("Allow online acceptance").check();
  await issued.getByRole("button", { name: "Save customer options" }).click();
  await expect(issued.getByText("Customer options saved.", { exact: true })).toBeVisible();
  await issued.getByText(/^Booking requests/u).click();
  await issued.getByLabel("Offer booking requests after acceptance").check();
  await issued.getByLabel("Booking type").selectOption("service");
  await issued.getByRole("button", { name: "Save booking options" }).click();
  await expect(issued.getByText("Booking options saved.", { exact: true })).toBeVisible();
  return new URL(await link.inputValue()).hash.slice(1);
}

async function openBookingInBrowser(page: Page, reference: string) {
  const bookings = new NotificationsAnalyticsPage(page);
  await bookings.gotoBookings();
  await expect(bookings.bookingsHeading).toBeVisible();
  const request = bookings.bookingsList.getByRole("listitem").filter({ hasText: reference });
  await request.getByRole("button", { name: "View request", exact: true }).click();
  await expect(bookings.bookingDetails).toContainText(reference);
  return bookings;
}

test.describe("Batch J — Phase 4.16 Complete End-to-End Business & Customer Journeys (E2E-01..E2E-25)", () => {
  test(
    "IQ-P4-E2E-TC001 TC003 TC012 TC013 TC014 TC018 TC022: Free lifecycle (no-website publish -> enquiry -> revise $2,349->$2,114.10 -> PDF -> accept -> booking -> restore & Free email denial) @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(180_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E Regression",
        requirementId: "RT02,RT05,RT12,HP01,HP07,HP08,HP11,ES14,ES18,ES25,LM01,LM13,QM02,QM03,QM04,QM06,QM08,QM09,QM10,QM12,QM13,QM14,QM18,QM19,PDF01,PDF05,PDF07,PDF11,PDF13,PDF15,PDF17,QA06,QA08,QA12,QA13,QA18,BR10,BR12,BR13,BR15,BR16,BR17,EN18,EN20,BA01,BA02,BA03,BA05,BA06,BA09",
        scenarioId: "Complete Free-Plan E2E Journey + Historical Restoration",
        testCaseId: "IQ-P4-E2E-TC001,IQ-P4-E2E-TC003,IQ-P4-E2E-TC012,IQ-P4-E2E-TC013,IQ-P4-E2E-TC014,IQ-P4-E2E-TC018,IQ-P4-E2E-TC022",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "Free workspace publishes immediately without website, captures anonymous enquiry with exact oracle price, converts to $2,349 -> $2,114.10 revision history preserving v1 PDF/snapshot, accepts once, saves booking, restores v1 form safely, and keeps Free transactional email blocked (403).",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD", market: "US" });
      const privacyNotice = "We use your email only to reply to this cleaning enquiry.";
      const originalLogo = await syntheticPngBuffer("#927450", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "initial-brand.png", "image/png", originalLogo)).status()).toBe(200);

      // Free plan bypass check (EN18, EN20, SP12)
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);

      // Publish v1 hosted form (No website immediate share journey)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form.id);
      const saved1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft1.revision, {
        ...draft1.configuration,
        title: "Free E2E Cleaning Service",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: false, privacyNotice },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, saved1.revision);
      expect(pub1.status).toBe(200);
      await owner.page.goto(`/app/integration?form=${form.id}&published=1`);
      await expect(owner.page.getByRole("heading", { name: "Your quotation is live!" })).toBeVisible();
      const choices = owner.page.locator(".integration-choices");
      await expect(choices.getByRole("button")).toHaveCount(2);
      await expect(choices.getByRole("button", { name: /Connect my website/iu })).toBeVisible();
      await choices.getByRole("button", { name: /Share my quotation directly/iu }).click();
      await expect(owner.page.getByRole("heading", { name: "Your quotation link" })).toBeVisible();
      const sharingCard = owner.page.getByRole("tabpanel", { name: "Share link" });
      const actualShareLink = sharingCard.getByRole("link", { name: "Open quotation", exact: true });
      await expect(actualShareLink).toHaveAttribute("href", new URL(`/quote/${form.slug}?via=shared`, qaEnv.baseURL).href);
      const sharedUrl = (await actualShareLink.getAttribute("href"))!;
      const readQr = async () => {
        await owner.page.getByRole("tab", { name: "QR code", exact: true }).click();
        const svg = owner.page.getByRole("link", { name: /^Download SVG/u });
        await expect(svg).toBeVisible();
        return decodeSvgQr((await svg.getAttribute("href"))!).text;
      };
      const originalQr = await readQr();
      expect(originalQr).toBe(new URL(`/quote/${form.slug}?via=qr`, qaEnv.baseURL).href);

      // Publish v2 then restore v1 (IQ-P4-E2E-TC022)
      const draft2 = await readDraft(owner.api, workspace.id, form.id);
      const saved2 = await saveDraftPatch(owner.api, workspace.id, form.id, draft2.revision, {
        ...draft2.configuration,
        title: "Temporary V2 Title",
        pricing: { base: 8000, minimum: 8000, surcharge: 0, discount: 0 },
      });
      const pub2 = await publishForm(owner.api, workspace.id, pub1.updatedForm, saved2.revision);
      expect(pub2.status).toBe(200);
      const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
        restoreVersion: 1,
        revision: saved2.revision,
        confirmed: true,
      });
      expect(restored.status).toBe(200);
      expect(restored.updatedForm.publishedVersion).toBe(2);
      const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
      expect(restoredDraft.configuration.title).toBe("Free E2E Cleaning Service");
      const publishedRestore = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
      expect(publishedRestore.status).toBe(200);
      expect(publishedRestore.updatedForm.publishedVersion).toBe(3);

      const oracleEnq = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }] });
      expect(oracleEnq.totalCents).toBe(10_000);

      // Anonymous customer submits enquiry
      const anon = await openAnonymousSession(browser, qaEnv.baseURL, {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) SyntheticInstantQuoteVisitor/1.0",
      });
      try {
        const custEmail = syntheticEmail("e2e-free");
        const publicQuote = new PublicQuotePage(anon.page);
        await anon.page.goto(sharedUrl);
        await expect(anon.page.getByRole("heading", { name: "Free E2E Cleaning Service" })).toBeVisible();
        await anon.page.getByRole("spinbutton", { name: /Rooms/iu }).fill("2");
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("$100.00");
        await publicQuote.continueButton.click();
        await expect(anon.page.getByText(privacyNotice, { exact: true })).toBeVisible();
        await expect(anon.page.getByLabel("Phone number")).toHaveCount(0);
        await expect(anon.page.getByLabel("Anything else we should know?")).toHaveCount(0);
        await expect(anon.page.getByLabel("Send me occasional marketing updates")).toHaveCount(0);
        const rejectedExtraData = await anon.api.submitPublicEnquiry(form.slug, {
          version: 3, submissionKey: crypto.randomUUID(), name: "Excess contact fields",
          email: custEmail, phone: "+12025550119", notes: "Disabled optional field", consent: true, answers: { rooms: "2" },
        });
        expect(rejectedExtraData.status()).toBe(422);
        expect(await rejectedExtraData.json()).toMatchObject({ contactField: "phone" });
        expect(harness.queryScalar(`select count(*) from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}'`)).toBe("0");
        const enquiryEndpoint = `/api/public-quotes/${form.slug}/enquiries`;
        const lostEnquiry = await loseFirstPostResponse(anon.page, "**" + enquiryEndpoint);
        await publicQuote.submitEnquiry("Jordan Free Journey", custEmail);
        await expect(anon.page.getByRole("alert")).toContainText("We couldn’t confirm this enquiry.");
        await expect(publicQuote.nameInput).toHaveValue("Jordan Free Journey");
        await expect(publicQuote.emailInput).toHaveValue(custEmail);
        await expect(publicQuote.receiptHeading).toHaveCount(0);
        expect(lostEnquiry.committed()?.status()).toBe(201);
        const committedReceipt = (await lostEnquiry.committed()!.json()) as {
          receipt: { reference: string; totalCents: number; currency: string };
        };
        const enquiries = () => harness.queryJsonRows(`
          select id, total_cents, currency, quote_version, customer_phone, customer_notes
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}'
        `);
        expect(enquiries()).toEqual([{
          id: committedReceipt.receipt.reference, total_cents: 10_000, currency: "USD", quote_version: 3,
          customer_phone: null, customer_notes: null,
        }]);
        await lostEnquiry.stop();
        const replayEnquiry = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === enquiryEndpoint && response.request().method() === "POST");
        await anon.page.getByRole("button", { name: "Retry enquiry" }).click();
        const enqRes = await replayEnquiry;
        expect(enqRes.status()).toBe(200);
        expect(enqRes.request().postDataJSON()).toEqual(lostEnquiry.submitted());
        const { receipt } = (await enqRes.json()) as typeof committedReceipt;
        expect(receipt).toEqual(committedReceipt.receipt);
        expect(receipt).toMatchObject({ totalCents: oracleEnq.totalCents, currency: "USD" });
        await expect(publicQuote.receiptHeading).toHaveText("Thank you, Jordan!");
        await expect(publicQuote.referenceText).toHaveText(receipt.reference);
        const originalEnquiryRows = enquiries();
        expect(originalEnquiryRows).toHaveLength(1);

        // Open the persisted enquiry on the business side before editing the formal quotation.
        const inbox = new LeadsAndQuotationsPage(owner.page);
        await inbox.gotoLeads();
        await inbox.leadSearchInput.fill("Jordan Free Journey");
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Free Journey" }).click();
        const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
        await expect(detail.locator(".enquiry-reference")).toHaveText(receipt.reference);
        await expect(detail.locator(".enquiry-detail-amount strong")).toHaveText("$100.00");
        await detail.getByRole("link", { name: "Manage quotation" }).click();
        const editor = owner.page.getByRole("form", { name: "Prepare quotation" });
        const originalEnquiry = owner.page.getByRole("region", { name: "Original enquiry" });
        await expect(originalEnquiry).toContainText(receipt.reference);
        await expect(originalEnquiry).toContainText("$100.00");
        for (const width of [320, 1440]) {
          await owner.page.setViewportSize({ width, height: 850 });
          await expect(editor.getByRole("button", { name: "Review quotation" })).toBeVisible();
          await assertNoHorizontalOverflow(owner.page);
        }
        await expect(editor.getByLabel("Customer name")).toHaveValue("Jordan Free Journey");
        await expect(editor.getByLabel("Customer email (optional)")).toHaveValue(custEmail);

        const oracleV1 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 2, unitCents: 117_450 }],
          discountCents: 0, taxCents: 0,
        });
        expect(oracleV1.totalCents).toBe(234_900);
        await editor.getByLabel("Quotation title").fill("E2E Formal V1");
        const lines = editor.getByRole("button", { name: /Remove item/iu });
        for (let count = await lines.count(); count > 1; count -= 1) await lines.last().click();
        await editor.getByLabel("Item 1 description").fill("Comprehensive Scope");
        await editor.getByLabel("Item 1 quantity").fill("2");
        await editor.getByLabel("Item 1 unit price").fill("1174.50");
        await editor.getByLabel("Valid through").fill("2099-12-31");
        await editor.getByLabel("Terms (optional)").fill("Standard E2E terms.");
        await editor.getByRole("button", { name: "Save draft", exact: true }).click();
        await expect(editor.getByRole("status")).toHaveText("Draft saved.");
        await editor.getByRole("button", { name: "All quotations", exact: true }).click();
        const row = owner.page.getByRole("region", { name: "Quotations", exact: true })
          .getByRole("listitem").filter({ hasText: "E2E Formal V1" });
        await expect(row).toContainText("Draft · Version 1");
        await row.getByRole("button", { name: "Resume draft" }).click();
        await expect(editor.getByLabel("Quotation title")).toHaveValue("E2E Formal V1");
        await expect(editor.getByLabel("Item 1 quantity")).toHaveValue("2");
        await expect(editor.getByLabel("Valid through")).toHaveValue("2099-12-31");
        await expect(editor.getByLabel("Terms (optional)")).toHaveValue("Standard E2E terms.");
        const { quotation: firstIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,349.00");
        expect(firstIssued).toMatchObject({ revision: 1, totalCents: oracleV1.totalCents, currency: "USD" });
        const quotationId = firstIssued.id;

        // Export rev1 PDF & verify $2,349.00
        const pdfV1 = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(pdfV1.status()).toBe(200);
        const originalPdf = await pdfV1.body();
        const pdf1 = inspectPdfBuffer(originalPdf);
        expect(pdf1.fullText).toContain("$2,349.00");
        expect(pdf1.fullText).toContain("Standard E2E terms.");
        expect(pdf1.fullText).not.toContain("DRAFT");
        expect(pdf1.imageCount).toBeGreaterThan(0);
        const historicalLogoPath = `/api/workspaces/${workspace.id}/quotations/${quotationId}?asset=logo&revision=1`;
        const originalIssuedLogo = await owner.context.request.get(historicalLogoPath);
        expect(originalIssuedLogo.status()).toBe(200);
        const originalIssuedLogoBytes = await originalIssuedLogo.body();

        // Create revision 2 with $234.90 discount -> $2,114.10 while rev 1 remains immutably $2,349.00
        const oracleV2 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 2, unitCents: 117_450 }],
          discountCents: 23_490,
          taxCents: 0,
        });
        expect(oracleV2.totalCents).toBe(211_410);
        await owner.page.getByRole("button", { name: "Create revised quotation", exact: true }).click();
        await expect(editor.getByRole("heading", { name: "Prepare revised quotation" })).toBeVisible();
        await expect(editor.getByLabel("Item 1 unit price")).toHaveValue("1174.50");
        await editor.getByLabel("Discount amount").fill("234.90");
        await editor.getByLabel("Terms (optional)").fill("Revised 10% courtesy discount.");
        const { quotation: secondIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,114.10");
        expect(secondIssued).toMatchObject({ id: quotationId, revision: 2, totalCents: oracleV2.totalCents });
        const history = owner.page.getByRole("region", { name: "Version history" });
        const originalVersion = history.getByRole("listitem").filter({ hasText: "Version 1" });
        const currentVersion = history.getByRole("listitem").filter({ hasText: "Version 2" });
        await expect(originalVersion).toContainText("$2,349.00");
        await expect(currentVersion).toContainText("$2,114.10");
        await originalVersion.getByRole("button", { name: "View version 1" }).click();
        await expect(history.getByRole("article", { name: "Quotation document" })).toContainText("Standard E2E terms.");

        expect(harness.queryJsonRows(`
          select revision, total_cents, currency, terms, enquiry_id
          from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${quotationId}' order by revision
        `)).toEqual([
          { revision: 1, total_cents: 234_900, currency: "USD", terms: "Standard E2E terms.", enquiry_id: receipt.reference },
          { revision: 2, total_cents: 211_410, currency: "USD", terms: "Revised 10% courtesy discount.", enquiry_id: receipt.reference },
        ]);

        // Both historical v1 ($2,349.00) and v2 ($2,114.10) PDFs remain independently intact
        const revisitedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(revisitedPdf.status()).toBe(200);
        const revisitedBytes = await revisitedPdf.body();
        const pdf1After = inspectPdfBuffer(revisitedBytes);
        const revisedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 2);
        expect(revisedPdf.status()).toBe(200);
        const originalV2Bytes = await revisedPdf.body();
        const pdf2 = inspectPdfBuffer(originalV2Bytes);
        expect(pdf1After.pagesText).toEqual(pdf1.pagesText);
        expect(pdf1After.imageCount).toBe(pdf1.imageCount);
        expect(pdf2.fullText).toContain("$2,114.10");
        expect(pdf2.fullText).toContain("Revised 10% courtesy discount.");
        expect(pdf2.fullText).not.toContain("Standard E2E terms.");

        await inbox.gotoLeads();
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Free Journey" }).click();
        await owner.page.getByRole("region", { name: "Enquiry detail" }).getByRole("link", { name: "Manage quotation" }).click();
        await expect(owner.page.getByRole("region", { name: "Original enquiry" })).toContainText(receipt.reference);
        for (const width of [320, 1440]) {
          await owner.page.setViewportSize({ width, height: 850 });
          await expect(history.getByRole("button", { name: "View version 1" })).toBeVisible();
          await expect(history.getByRole("button", { name: "View version 2" })).toBeVisible();
          await assertNoHorizontalOverflow(owner.page);
        }

        const customerToken = await createBookingLinkInBrowser(owner.page);
        const issuedActions = owner.page.getByRole("region", { name: "Issued quotation" });
        await expect(issuedActions.getByRole("heading", { name: "Quotation email delivery" })).toHaveCount(0);
        await expect(issuedActions.getByRole("button", { name: "Email issued quotation" })).toHaveCount(0);
        expect((await owner.api.postTransactionalEmail(workspace.id, { quote: quotationId, revision: 2 })).status()).toBe(403);
        const customerQuote = new CustomerConversionPage(anon.page);
        await customerQuote.gotoQuotation(customerToken);
        await expect(customerQuote.itemizedPricingRegion.getByText("Comprehensive Scope")).toBeVisible();
        const unsupportedActions = /(?:decline|reject|request (?:a )?(?:revision|change))/iu;
        await expect(anon.page.getByRole("button", { name: unsupportedActions })).toHaveCount(0);
        await expect(anon.page.getByRole("link", { name: unsupportedActions })).toHaveCount(0);
        const viewPdf = anon.page.getByRole("button", { name: "View PDF", exact: true });
        const pdfFrame = anon.page.locator('iframe[title="Issued quotation PDF"]');
        for (const width of [320, 1440]) {
          await anon.page.setViewportSize({ width, height: 850 });
          const pdfResponse = anon.page.waitForResponse((response) =>
            response.headers()["content-type"] === "application/pdf" && response.request().method() === "POST");
          await viewPdf.click();
          const viewed = await pdfResponse;
          expect(viewed.status()).toBe(200);
          expect(inspectPdfBuffer(await viewed.body()).pagesText).toEqual(pdf2.pagesText);
          await expect(anon.page.getByRole("heading", { name: "Issued quotation PDF" })).toBeFocused();
          await expect(pdfFrame).toBeVisible();
          await expect(pdfFrame).toHaveAttribute("src", /^blob:/u);
          await assertNoHorizontalOverflow(anon.page);
          await anon.page.getByRole("button", { name: "Close PDF" }).click();
          await expect(pdfFrame).toHaveCount(0);
          await expect(viewPdf).toBeFocused();
        }
        const downloading = anon.page.waitForEvent("download");
        await customerQuote.downloadPdfButton.click();
        const customerPdf = await downloading;
        expect(customerPdf.suggestedFilename()).toMatch(/-r2\.pdf$/u);
        expect(inspectPdfBuffer(await readFile(await customerPdf.path())).pagesText).toEqual(pdf2.pagesText);
        await customerQuote.acceptButton.click();
        const confirm = anon.page.getByRole("button", { name: "Confirm acceptance" });
        await expect(confirm).toBeDisabled();
        await anon.page.getByLabel("I have reviewed the quotation and its terms").check();
        const shareAccessPath = "/api/public-quotations/access";
        const lostAcceptance = await loseFirstPostResponse(anon.page, "**" + shareAccessPath, (body) => body.action === "accept");
        await confirm.click();
        await expect(anon.page.getByRole("alert")).toBeVisible();
        await expect(customerQuote.titleHeading).toHaveText("Confirm your acceptance");
        await expect(anon.page.getByLabel("I have reviewed the quotation and its terms")).toBeChecked();
        expect(lostAcceptance.committed()?.status()).toBe(200);
        const acceptance = (await lostAcceptance.committed()!.json()) as { acceptedAt: string };
        const acceptances = () => harness.queryJsonRows<{
          revision: number; total_cents: number; currency: string; accepted_at: string; terms_acknowledged: boolean;
        }>(`
          select revision, total_cents, currency, accepted_at, terms_acknowledged from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${quotationId}'
        `);
        const acceptedRows = acceptances();
        expect(acceptedRows).toMatchObject([{ revision: 2, total_cents: 211_410, currency: "USD", terms_acknowledged: true }]);
        expect(Date.parse(acceptance.acceptedAt)).toBe(Date.parse(acceptedRows[0].accepted_at));

        await lostAcceptance.stop();
        const replayAcceptance = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === shareAccessPath && response.request().method() === "POST"
          && response.request().postDataJSON()?.action === "accept");
        const [, simultaneousRetry] = await Promise.all([
          confirm.click(),
          anon.api.postPublicQuotationAccess(lostAcceptance.submitted()),
        ]);
        const browserAcceptance = await replayAcceptance;
        expect(browserAcceptance.status()).toBe(200);
        expect(browserAcceptance.request().postDataJSON()).toEqual(lostAcceptance.submitted());
        expect(await browserAcceptance.json()).toEqual(acceptance);
        expect(simultaneousRetry.status()).toBe(200);
        expect(await simultaneousRetry.json()).toEqual(acceptance);
        expect(acceptances()).toEqual(acceptedRows);
        await expect(customerQuote.titleHeading).toHaveText("Thank you, Jordan!");
        await anon.page.reload();
        await expect(anon.page.getByText("Quotation already accepted", { exact: true })).toBeVisible();
        await expect(customerQuote.acceptButton).toHaveCount(0);
        expect(harness.queryScalar(`
          select follow_up_status from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and id = '${receipt.reference}'
        `)).toBe("new");
        expect(await (await owner.api.getQuotationOutcome(workspace.id, quotationId)).json())
          .toMatchObject({ status: "open" });
        await owner.page.bringToFront();
        const acceptedSummary = owner.page.getByRole("region", { name: "Customer acceptance" });
        await expect(acceptedSummary.getByRole("heading", { name: "Quotation accepted" })).toBeVisible({ timeout: 18_000 });
        await expect(acceptedSummary).toContainText("Version 2 · $2,114.10 USD");
        await expect(owner.page.getByRole("region", { name: "Original enquiry" })).toContainText("Lead status · New");

        await anon.page.setViewportSize({ width: 320, height: 850 });
        await anon.page.getByRole("button", { name: "Request a booking" }).click();
        await anon.page.getByLabel("Preferred service date").fill("2099-11-20");
        await assertNoHorizontalOverflow(anon.page);
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        await expect(anon.page.getByText(/Version 2.*2,114.10/u)).toBeVisible();
        await assertNoHorizontalOverflow(anon.page);
        const submitBooking = anon.page.getByRole("button", { name: "Submit booking request" });
        const endpoint = "**/api/public-quotations/booking";
        const lostBooking = await loseFirstPostResponse(anon.page, endpoint, (body) => Boolean(body.details));
        await submitBooking.click();
        await expect(anon.page.getByRole("alert")).toHaveText("The request couldn’t be saved. Try again.");
        expect(lostBooking.committed()?.status()).toBe(201);
        await lostBooking.stop();
        const bookings = () => harness.queryJsonRows<{ id: string }>(`
          select id, revision, preferred_date, status from public.workspace_booking_requests
          where workspace_id = '${workspace.id}' and quotation_id = '${quotationId}'
        `);
        const committedBooking = bookings();
        expect(committedBooking).toMatchObject([{ revision: 2, preferred_date: "2099-11-20", status: "pending" }]);
        const replayBooking = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/booking" && response.request().method() === "POST");
        await submitBooking.click();
        const bookingResponse = await replayBooking;
        expect(bookingResponse.status()).toBe(200);
        expect(bookingResponse.request().postDataJSON()).toEqual(lostBooking.submitted());
        expect(await bookingResponse.json()).toMatchObject({ request: { id: committedBooking[0].id } });
        await expect(anon.page.getByRole("heading", { name: "Request received!" })).toBeVisible();
        for (const width of [320, 768, 1440]) {
          await anon.page.setViewportSize({ width, height: 850 });
          await expect(anon.page.getByRole("region", { name: "Booking status" })).toHaveAttribute("data-booking-status", "pending");
          await assertNoHorizontalOverflow(anon.page);
        }
        expect(bookings()).toEqual(committedBooking);
        const ownerBooking = await openBookingInBrowser(owner.page, committedBooking[0].id);
        await expect(ownerBooking.bookingDetails).toContainText("$2,114.10 USD · Version 2");
        await expect(ownerBooking.bookingDetails.getByRole("link", { name: receipt.reference }))
          .toHaveAttribute("href", `/app/leads?reference=${receipt.reference}`);
        await ownerBooking.bookingDetails.getByRole("button", { name: "Confirm booking", exact: true }).click();
        await expect(ownerBooking.bookingDetails.getByRole("status")).toHaveText("Confirmed");
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Your booking is confirmed!" })).toBeVisible();
        await ownerBooking.bookingDetails.getByRole("button", { name: "Cancel booking" }).click();
        await expect(ownerBooking.bookingDetails.getByRole("status")).toHaveText("Confirmed");
        await ownerBooking.bookingDetails.getByRole("button", { name: "Confirm cancellation" }).click();
        await expect(ownerBooking.bookingDetails.getByRole("status")).toHaveText("Cancelled");
        await expect(ownerBooking.bookingHistory.getByRole("listitem").locator("strong"))
          .toHaveText(["Awaiting confirmation", "Confirmed", "Cancelled"]);
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
        expect(bookings()).toMatchObject([{ ...committedBooking[0], status: "cancelled" }]);
        expect(acceptances()).toEqual(acceptedRows);
        expect(harness.queryScalar(`select follow_up_status from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and id = '${receipt.reference}'`)).toBe("new");

        // Zero automated emails on Free + Analytics reconciles enquiry & acceptance
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}';`)),
        ).toBe(0);
        const analytics = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 30 })).json()) as {
          enquiries: number;
          accepted: number;
        };
        const recordedViews = Number(harness.queryScalar(`
          select count(*) from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'
        `));
        expect(analytics).toMatchObject({ views: recordedViews, enquiries: 1, accepted: 1 });
        const dashboard = new NotificationsAnalyticsPage(owner.page);
        await owner.page.getByRole("link", { name: "Business performance", exact: true }).click();
        await expect(dashboard.analyticsHeading).toBeVisible();
        const metrics = dashboard.performanceSummary;
        await expect(metrics.getByRole("article")).toHaveCount(4);
        const metric = (label: string) => metrics.getByRole("article").filter({ hasText: label }).locator("strong");
        await expect(metric("Quotation views")).toHaveText(String(recordedViews));
        await expect(metric("Customer enquiries")).toHaveText("1");
        await expect(metric("Quotations accepted")).toHaveText("1");
        await owner.page.getByLabel("Quotation generator").selectOption(form.id);
        await expect(metric("Customer enquiries")).toHaveText("1");
        const afterFilter = owner.page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname.endsWith("/conversion") && url.searchParams.get("days") === "7"
            && url.searchParams.get("form") === form.id;
        });
        await owner.page.getByLabel("Date range").selectOption("7");
        expect((await afterFilter).status()).toBe(200);
        const sourceTable = owner.page.getByRole("table", { name: "Source performance" });
        await expect(dashboard.sourcesSection.getByRole("listitem")).toHaveCount(6);
        await expect(dashboard.sourcesSection.getByRole("listitem").filter({ hasText: "Shared links" })).toContainText("100%");
        await expect(sourceTable.getByRole("row").filter({ hasText: "Shared links" }).getByRole("cell").nth(1)).toHaveText("1");
        await expect(sourceTable.getByRole("row").filter({ hasText: "Total" }).getByRole("cell").nth(1)).toHaveText("1");

        // Restore an earlier generator through the owner UI after a formal quotation was issued and accepted.
        const newLogo = await syntheticPngBuffer("#2563eb", 64, 64);
        expect((await owner.api.uploadLogo(workspace.id, "changed-brand.png", "image/png", newLogo)).status()).toBe(200);
        const currentLogo = await owner.context.request.get(`/api/workspaces/${workspace.id}/logo`);
        expect(currentLogo.status()).toBe(200);
        expect((await currentLogo.body()).equals(originalIssuedLogoBytes)).toBe(false);
        const issuedRecord = await owner.api.getQuotationRecord(workspace.id, quotationId, 1);
        expect(issuedRecord.status()).toBe(200);
        expect((await issuedRecord.json()).quotation).toMatchObject({ id: quotationId, revision: 1, totalCents: 234_900, hasLogo: true });
        await owner.page.goto(`/app/builder?form=${form.id}`);
        const publication = owner.page.getByRole("region", { name: "Quotation forms" });
        await expect(publication).toContainText("Live · Version 3");
        await publication.getByRole("button", { name: "Version history", exact: true }).click();
        const versionTwo = publication.getByRole("listitem").filter({ hasText: "Version 2 · Temporary V2 Title" });
        owner.page.once("dialog", (dialog) => dialog.accept());
        await versionTwo.getByRole("button", { name: "Restore to draft", exact: true }).click();
        await expect(publication.getByRole("status")).toContainText("The selected version is in your draft.");
        expect((await readDraft(owner.api, workspace.id, form.id)).configuration.title).toBe("Temporary V2 Title");

        const liveWhileDraft = await anon.context.request.get(sharedUrl);
        expect(liveWhileDraft.status()).toBe(200);
        expect(await liveWhileDraft.text()).toContain('data-published-version="3"');
        await publication.getByRole("button", { name: "Publish new version", exact: true }).click();
        await expect(owner.page.getByRole("heading", { name: "Your quotation is live!" })).toBeVisible();
        await owner.page.getByRole("button", { name: /Share my quotation directly/u }).click();
        expect(await readQr()).toBe(originalQr);
        await anon.page.goto(originalQr);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "4");
        await expect(anon.page.getByRole("heading", { name: "Temporary V2 Title", exact: true })).toBeVisible();
        await anon.page.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("$130.00");
        const restoredShared = await anon.context.request.get(sharedUrl);
        expect(restoredShared.status()).toBe(200);
        expect(await restoredShared.text()).toContain('data-published-version="4"');

        await owner.page.goto(`/app/builder?form=${form.id}`);
        await publication.getByRole("button", { name: "Pause form", exact: true }).click();
        await expect(publication).toContainText("Paused · Version 4");
        await anon.page.reload();
        await expect(anon.page.locator("[data-published-version]")).toHaveCount(0);
        await expect(anon.page.getByText(/isn’t accepting quote requests|unavailable/iu).first()).toBeVisible();
        await publication.getByRole("button", { name: "Resume form", exact: true }).click();
        await expect(publication).toContainText("Live · Version 4");
        await anon.page.reload();
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "4");

        const preservedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(preservedPdf.status()).toBe(200);
        expect(inspectPdfBuffer(await preservedPdf.body())).toEqual(pdf1);
        const historicalLogo = await owner.context.request.get(historicalLogoPath);
        expect(historicalLogo.status()).toBe(200);
        expect((await historicalLogo.body()).equals(originalIssuedLogoBytes)).toBe(true);
        expect(enquiries()).toEqual(originalEnquiryRows);
        expect(acceptances()).toEqual(acceptedRows);

        // Issue another revision after acceptance and booking. Historical status follows each issued version.
        const issuedVersions = () => harness.queryJsonRows(`
          select revision, enquiry_id, total_cents, currency, valid_until, terms, snapshot
          from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${quotationId}' order by revision
        `);
        const frozenVersions = issuedVersions();
        const cancelledBooking = bookings();
        await inbox.gotoLeads();
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Free Journey" }).click();
        await owner.page.getByRole("region", { name: "Enquiry detail" }).getByRole("link", { name: "Manage quotation" }).click();
        await expect(originalEnquiry).toContainText("$100.00");
        const acceptedVersion = history.getByRole("listitem").filter({ has: owner.page.getByText("Version 2", { exact: true }) });
        await expect(acceptedVersion.getByText(/^Accepted · /u)).toBeVisible();
        await owner.page.getByRole("button", { name: "Create revised quotation", exact: true }).click();
        await expect(editor.getByLabel("Discount amount")).toHaveValue("234.90");
        const oracleV3 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 2, unitCents: 117_450 }], discountCents: 15_000,
        });
        expect(oracleV3.totalCents).toBe(219_900);
        const termsV3 = "Updated scope terms for version three.";
        await editor.getByLabel("Discount amount").fill("150.00");
        await editor.getByLabel("Terms (optional)").fill(termsV3);
        const { quotation: thirdIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,199.00");
        expect(thirdIssued).toMatchObject({ id: quotationId, revision: 3, totalCents: 219_900, currency: "USD" });
        await expect(history.getByRole("listitem")).toHaveCount(3);
        for (const { version, label, amount } of [
          { version: 3, label: "Issued", amount: "$2,199.00" },
          { version: 2, label: "Accepted", amount: "$2,114.10" },
          { version: 1, label: "Superseded", amount: "$2,349.00" },
        ]) {
          const versionRow = history.getByRole("listitem").filter({ has: owner.page.getByText(`Version ${version}`, { exact: true }) });
          await expect(versionRow.getByText(new RegExp(`^${label} · `, "u"))).toBeVisible();
          await expect(versionRow.getByText(amount, { exact: true })).toBeVisible();
          await expect(versionRow.getByText(/^Sent · /u)).toHaveCount(0);
        }
        await history.getByRole("button", { name: "View version 2" }).click();
        const historicalVersion = history.getByRole("article", { name: "Quotation document" });
        await expect(historicalVersion).toContainText("Revised 10% courtesy discount.");
        await expect(historicalVersion).toContainText("$2,114.10");
        await expect(historicalVersion.getByRole("textbox")).toHaveCount(0);
        await expect(history.getByRole("link", { name: "Download version PDF" })).toHaveAttribute("href",
          `/api/workspaces/${workspace.id}/quotations/${quotationId}/pdf?revision=2`);
        const storedVersions = issuedVersions();
        expect(storedVersions).toHaveLength(3);
        expect(storedVersions.slice(0, 2)).toEqual(frozenVersions);
        expect(storedVersions[2]).toMatchObject({ revision: 3, enquiry_id: receipt.reference, total_cents: 219_900, terms: termsV3 });

        await customerQuote.gotoQuotation(customerToken);
        await expect(anon.page.getByText("Quotation already accepted", { exact: true })).toBeVisible();
        await expect(anon.page.locator(".private-quote-facts dd").nth(1)).toHaveText("2");
        await expect(anon.page.getByText("Revised 10% courtesy discount.", { exact: true })).toBeVisible();
        await expect(customerQuote.itemizedPricingRegion.locator(".private-quote-total strong")).toHaveText("$2,114.10 USD");
        await expect(customerQuote.acceptButton).toHaveCount(0);
        const acceptedPdf = await anon.api.postPublicQuotationAccess({ token: customerToken, action: "pdf" });
        expect(acceptedPdf.status()).toBe(200);
        expect((await acceptedPdf.body()).equals(originalV2Bytes)).toBe(true);
        expect(acceptances()).toEqual(acceptedRows);
        expect(bookings()).toEqual(cancelledBooking);
        expect(enquiries()).toEqual(originalEnquiryRows);

        await owner.page.getByRole("link", { name: "Website", exact: true }).click();
        await expect(owner.page.getByRole("button", { name: /Connect my website/iu })).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC002 TC010 TC011 TC015 TC016 TC017 TC019 TC021 TC023 P4-AUTO-RESIL-01: Paid full lifecycle (GBP currency/Mailpit/retries/stale price reconfirm/booking states/RBAC) @phase4 @e2e @regression @exploratory",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(180_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E Regression",
        requirementId: "RT02,RT04,RT05,RT06,CE16,ES09,ES10,ES11,ES14,ES22,QA01,QA09,QA10,QA11,QM19,BR01,BR05,BR10,BR11,BR13,BR14,BR20,EN01,EN04,EN05,EN06,EN07,EN08,EN13,EN14,EN19,BA05,SP01,SP02,SP11",
        scenarioId: "Paid Full Journey, Stale Price Reconfirmation, Booking States & Worker Restart Recovery",
        testCaseId: "IQ-P4-E2E-TC002,IQ-P4-E2E-TC010,IQ-P4-E2E-TC011,IQ-P4-E2E-TC015,IQ-P4-E2E-TC016,IQ-P4-E2E-TC017,IQ-P4-E2E-TC019,IQ-P4-E2E-TC021,IQ-P4-E2E-TC023,P4-AUTO-RESIL-01",
        tags: ["@phase4", "@e2e", "@regression", "@exploratory"],
        expectedResult:
          "Growth GBP workspace queues & delivers Mailpit emails without duplicates across worker restart; stale form version triggers price reconfirmation; booking unavailable/confirm paths work; expired/revoked links deny access; cross-tenant/member requests fail 403/404.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "GBP" });
      harness.setWorkspacePlan(workspace.id, "growth");
      const { workspaceB, ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      const preferences = await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });
      expect(preferences.status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const s1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
        fields: [],
      });
      const p1 = await publishForm(owner.api, workspace.id, form, s1.revision);
      expect(p1.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const custEmail = syntheticEmail("e2e-paid-gbp");
        const customer = new PublicQuotePage(anon.page);
        await customer.gotoHosted(form.slug);
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("£100.00");
        await customer.continueButton.click();
        await customer.nameInput.fill("Taylor Paid GBP");
        await customer.emailInput.fill(custEmail);
        await customer.consentCheckbox.check();

        const current = await readDraft(owner.api, workspace.id, form.id);
        const updated = await saveDraftPatch(owner.api, workspace.id, form.id, current.revision, {
          ...current.configuration,
          pricing: { base: 25_000, minimum: 25_000, surcharge: 0, discount: 0 },
        });
        const p2 = await publishForm(owner.api, workspace.id, p1.updatedForm, updated.revision);
        expect(p2.status).toBe(200);
        expect(p2.updatedForm.publishedVersion).toBe(2);

        const awaitSubmission = () => anon.page.waitForResponse((response) =>
          response.url().endsWith(`/api/public-quotes/${form.slug}/enquiries`) && response.request().method() === "POST");
        const staleResponse = awaitSubmission();
        await customer.submitButton.click();
        const stale = await staleResponse;
        expect(stale.status()).toBe(409);
        expect(await stale.json()).toMatchObject({ code: "stale", publication: { version: 2 } });
        const priceReview = anon.page.locator(".enquiry-change-notice");
        await expect(priceReview).toBeFocused();
        await expect(priceReview.locator("dd")).toHaveText(["£100.00", "£250.00"]);
        await expect(customer.continueButton).toBeDisabled();
        expect(harness.queryJsonRows(`
          select id from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and form_id = '${form.id}'
        `)).toEqual([]);

        await priceReview.getByRole("button", { name: "Confirm updated estimate" }).click();
        await customer.continueButton.click();
        await expect(customer.nameInput).toHaveValue("Taylor Paid GBP");
        await expect(customer.emailInput).toHaveValue(custEmail);
        await expect(customer.consentCheckbox).not.toBeChecked();
        await customer.consentCheckbox.check();
        const acceptedResponse = awaitSubmission();
        await customer.submitButton.click();
        const accepted = await acceptedResponse;
        expect(accepted.status()).toBe(201);
        const { receipt } = (await accepted.json()) as { receipt: { reference: string; totalCents: number; currency: string } };
        expect(receipt).toMatchObject({ totalCents: 25_000, currency: "GBP" });
        const enqId = receipt.reference;
        await expect(customer.referenceText).toHaveText(enqId);

        // Replay the browser's exact accepted submission, including the original submission key.
        const submission = accepted.request().postDataJSON() as { submissionKey: string };
        const duplicate = await anon.api.submitPublicEnquiry(form.slug, submission);
        expect(duplicate.status()).toBe(200);
        expect(await duplicate.json()).toMatchObject({ receipt });
        expect(harness.queryJsonRows(`
          select id, quote_version, total_cents, currency from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}'
        `)).toEqual([{ id: enqId, quote_version: 2, total_cents: 25_000, currency: "GBP" }]);

        // Preserve the local delivery, then model a process exit before the outbox receipt committed.
        const worker = harness.startNotificationWorker();
        try {
          await harness.mailpit.waitForTransactionalEmail(custEmail, "Thank you for your enquiry", 15_000);
        } finally {
          await harness.stopNotificationWorker(worker);
        }
        const job = harness.queryJsonRows<{ id: string; provider: string; state: string }>(`
          select id, provider, state from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${enqId}' and kind = 'enquiry-customer'
        `);
        expect(job).toMatchObject([{ provider: "mailpit", state: "captured" }]);
        harness.queryScalar(`
          update public.workspace_transactional_email_outbox
          set state = 'dispatching', due_at = clock_timestamp() - interval '1 second',
            claim_token = gen_random_uuid(), provider_id = null
          where id = '${job[0].id}' and workspace_id = '${workspace.id}';
        `);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        expect(harness.queryScalar(`
          select state from public.workspace_transactional_email_outbox where id = '${job[0].id}';
        `)).toBe("captured");
        expect(await harness.mailpit.findMessagesFor(custEmail, "Thank you for your enquiry")).toHaveLength(1);

        // Convert -> Issue -> Share -> Queue formal email -> Accept -> Book -> Revoke link check (IQ-P4-E2E-TC015..019)
        await owner.page.goto(`/app/quotations?enquiry=${enqId}`);
        await expect(owner.page.getByRole("region", { name: "Original enquiry" })).toContainText("£250.00");
        const { quotation: paidQuote } = await reviewAndIssueInBrowser(owner.page, workspace.id, "£250.00");
        expect(paidQuote).toMatchObject({ revision: 1, totalCents: 25_000, currency: "GBP" });
        const quotationId = paidQuote.id;

        const customerToken = await createBookingLinkInBrowser(owner.page);
        const delivery = new NotificationsAnalyticsPage(owner.page).emailDeliverySection;
        await delivery.getByRole("button", { name: "Email issued quotation" }).click();
        await expect(delivery.getByText(`Email version 1 to ${custEmail}?`, { exact: true })).toBeVisible();
        const queued = owner.page.waitForResponse((response) =>
          new URL(response.url()).pathname.endsWith("/transactional-email") && response.request().method() === "POST");
        await delivery.getByRole("button", { name: "Queue quotation email" }).click();
        expect((await queued).status()).toBe(202);
        await expect(delivery.getByRole("status")).toContainText("Queued");
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "quotation");

        const privateQuote = new CustomerConversionPage(anon.page);
        await privateQuote.gotoQuotation(customerToken);
        await expect(privateQuote.itemizedPricingRegion.locator(".private-quote-total strong")).toHaveText("£250.00 GBP");
        await privateQuote.acceptButton.click();
        await anon.page.getByLabel("I have reviewed the quotation and its terms").check();
        await anon.page.getByRole("button", { name: "Confirm acceptance" }).click();
        await expect(privateQuote.titleHeading).toHaveText("Thank you, Taylor!");

        // The role denials are independent of the customer's accepted quotation and booking.
        expect((await member.api.postTransactionalEmail(workspace.id, { quote: quotationId, revision: 1 })).status()).toBe(403);
        expect((await ownerB.api.getBookings(workspace.id)).status()).toBe(404);

        await anon.page.getByRole("button", { name: "Request a booking" }).click();
        await anon.page.getByLabel("Preferred service date").fill("2099-12-05");
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        await expect(anon.page.getByText(/Version 1.*£250\.00 GBP/u)).toBeVisible();
        const requestCreated = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/booking"
          && response.request().method() === "POST" && !!response.request().postDataJSON()?.details);
        await anon.page.getByRole("button", { name: "Submit booking request" }).click();
        const booked = await requestCreated;
        expect(booked.status()).toBe(201);
        const bookingId = (await booked.json()).request.id;
        const businessBooking = await openBookingInBrowser(owner.page, bookingId);
        await businessBooking.bookingDetails.getByRole("button", { name: "Date unavailable", exact: true }).click();
        await expect(businessBooking.bookingDetails.getByRole("status")).toHaveText("Date unavailable");
        await expect(businessBooking.bookingHistory.getByRole("listitem").locator("strong"))
          .toHaveText(["Awaiting confirmation", "Date unavailable"]);
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Let’s find another date" })).toBeVisible();
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "unavailable");

        const captureBusinessHistory = () => harness.queryJsonRows(`
          select
            (select to_jsonb(e) from public.workspace_quote_enquiries e
              where workspace_id = '${workspace.id}' and id = '${receipt.reference}') as enquiry,
            (select jsonb_agg(to_jsonb(q) order by revision) from public.workspace_quotation_versions q
              where workspace_id = '${workspace.id}' and id = '${quotationId}') as quotations,
            (select to_jsonb(b) from public.workspace_booking_requests b
              where workspace_id = '${workspace.id}' and id = '${bookingId}') as booking,
            (select to_jsonb(v) from public.workspace_quote_forms v
              where workspace_id = '${workspace.id}' and id = '${form.id}') as generator
        `);
        const baseline = captureBusinessHistory();
        expect(baseline).toMatchObject([{
          enquiry: { id: receipt.reference, total_cents: 25_000, currency: "GBP" },
          quotations: [{ id: quotationId, enquiry_id: receipt.reference, total_cents: 25_000 }],
          booking: { id: bookingId, quotation_id: quotationId, status: "unavailable" },
          generator: { id: form.id, published_version: 2 },
        }]);
        const deniedBooking = { booking: bookingId, version: 2, status: "cancelled" };
        const pause = { action: "pause", form: form.id, lastVersion: 2, publishedVersion: 2 };

        const foreignRequests = [
          () => ownerB.api.getEnquiries(workspace.id),
          () => ownerB.api.getEnquiryFollowUp(workspace.id, receipt.reference),
          () => ownerB.api.getQuotationRecord(workspace.id, quotationId),
          () => ownerB.api.getIssuedQuotationPdf(workspace.id, quotationId, 1),
          () => ownerB.api.getBookings(workspace.id, { booking: bookingId }),
          () => ownerB.api.patchBooking(workspace.id, deniedBooking),
          () => ownerB.api.exportData(workspace.id, "enquiries"),
          () => ownerB.api.getBookings(workspaceB.id, { booking: bookingId }),
        ];
        for (const request of foreignRequests) {
          const denial = await request();
          expect(denial.status()).toBe(404);
          const body = await denial.text();
          expect(body).not.toContain(custEmail);
          expect(body).not.toContain(receipt.reference);
        }
        expect((await ownerB.api.getBookings(workspaceB.id)).status()).toBe(200);

        const memberInbox = new LeadsAndQuotationsPage(member.page);
        await memberInbox.gotoLeads();
        await expect(memberInbox.leadsHeading).toBeVisible();
        await expect(memberInbox.leadList.getByRole("button", { name: "Open enquiry from Taylor Paid GBP" })).toBeVisible();
        const activeFollowUp = await member.api.getEnquiryFollowUp(workspace.id, receipt.reference);
        expect(activeFollowUp.status()).toBe(200);
        const restrictedRequests = [
          () => member.api.getTeam(workspace.id),
          () => member.api.issueManualQuotation(workspace.id, quotationId, 1),
          () => member.api.getIssuedQuotationPdf(workspace.id, quotationId, 1),
          () => member.api.postFormAction(workspace.id, pause),
          () => member.api.patchBooking(workspace.id, deniedBooking),
          () => member.api.exportData(workspace.id, "enquiries"),
        ];
        for (const request of restrictedRequests) {
          const denial = await request();
          expect(denial.status()).toBe(403);
          expect(await denial.text()).not.toContain(custEmail);
        }
        expect(captureBusinessHistory()).toEqual(baseline);

        const authorizedTeam = await owner.page.context().newPage();
        try {
          await authorizedTeam.goto("/app/team");
          const remove = authorizedTeam.getByRole("button", { name: `Remove ${member.user.email}`, exact: true });
          await expect(remove).toBeVisible();
          authorizedTeam.once("dialog", (dialog) => dialog.accept());
          await remove.click();
          await expect(authorizedTeam.getByText("Member removed.", { exact: true })).toBeVisible();
          await expect(remove).toHaveCount(0);
        } finally {
          await authorizedTeam.close();
        }
        // The session still exists. Its current workspace membership no longer grants access.
        expect((await member.api.getEnquiryFollowUp(workspace.id, receipt.reference)).status()).toBe(404);
        expect((await member.api.postFormAction(workspace.id, pause)).status()).toBe(404);
        await member.page.reload();
        await expect(member.page.getByRole("button", { name: "Open enquiry from Taylor Paid GBP" })).toHaveCount(0);
        expect((await manager.api.getEnquiryFollowUp(workspace.id, receipt.reference)).status()).toBe(200);
        expect((await manager.api.getIssuedQuotationPdf(workspace.id, quotationId, 1)).status()).toBe(200);
        expect(captureBusinessHistory()).toEqual(baseline);

        await businessBooking.bookingDetails.getByRole("link", { name: quotationId, exact: true }).click();
        const issued = owner.page.getByRole("region", { name: "Issued quotation" });
        await issued.getByText("Sharing and business outcome", { exact: true }).click();
        await issued.getByRole("button", { name: "Customer link", exact: true }).click();
        owner.page.once("dialog", (dialog) => dialog.accept());
        await issued.getByRole("button", { name: "Revoke link", exact: true }).click();
        await expect(issued.getByText("Customer link revoked.", { exact: true })).toBeVisible();
        await anon.page.reload();
        await expect(anon.page.getByRole("status").filter({ hasText: "This quotation link is unavailable." })).toBeVisible();
        expect((await anon.api.postPublicQuotationAccess({ token: customerToken, action: "view" })).status()).toBe(404);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC004 TC005 TC006 TC007 TC008 TC009 TC020 TC024: Distribution wizard (WordPress/Elementor/Wix/Unknown/Popup/QR), responsive matrix & physical-device block @phase4 @e2e @regression",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated Distribution & Compatibility E2E",
        requirementId: "RT03,RT08,RT09,RT10,IE03,IE11,IE25,IE26,IE30,IE44,IE48,PW01,PW13,SQ09,SQ12,HC06,CE09,ES30,QA16,BR17",
        scenarioId: "Platform Integration Matrix, Popup Switch, QR Persistence & Mobile Gate",
        testCaseId: "IQ-P4-E2E-TC004,IQ-P4-E2E-TC005,IQ-P4-E2E-TC006,IQ-P4-E2E-TC007,IQ-P4-E2E-TC008,IQ-P4-E2E-TC009,IQ-P4-E2E-TC020,IQ-P4-E2E-TC024",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "WordPress/Elementor/Wix/Unknown integration configurations save cleanly; inline->popup widget switch works; SVG QR decodes to hosted URL before/after republish; physical iOS/Android & native screen readers stay explicitly Blocked (DEF-02/DEF-06).",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const sharing = new WebsiteIntegrationPage(owner.page);
      const alternative = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const alternativeDraft = await readDraft(owner.api, workspace.id, alternative.id);
      const alternativeTitle = "Second distribution journey quotation";
      const named = await saveDraftPatch(owner.api, workspace.id, alternative.id, alternativeDraft.revision, {
        ...alternativeDraft.configuration, title: alternativeTitle,
      });
      const publishedAlternative = await publishForm(owner.api, workspace.id, alternative, named.revision);
      expect(publishedAlternative.status).toBe(200);
      const neverPublished = await createFormFromTemplate(owner.api, workspace.id, "cleaning");

      await owner.page.setViewportSize({ width: 320, height: 840 });
      await sharing.goto({ form: form.id, share: true });
      const selector = owner.page.getByLabel("Published quotation");
      await expect(selector).toHaveValue(form.id);
      await expect(selector.getByRole("option")).toHaveCount(2);
      await expect(selector.locator(`option[value="${neverPublished.id}"]`)).toHaveCount(0);
      await selector.selectOption(alternative.id);
      await expect(owner.page).toHaveURL(new RegExp(`form=${alternative.id}(?:&|$)`, "u"));
      await expect(selector).toHaveValue(alternative.id);
      await expect(owner.page.getByText(alternativeTitle + " · Published form", { exact: true })).toBeVisible();
      const sharedQuotation = owner.page.getByRole("tabpanel", { name: "Share link" });
      await expect(sharedQuotation.getByRole("link", { name: "Open quotation", exact: true }))
        .toHaveAttribute("href", new URL(`/quote/${alternative.slug}?via=shared`, qaEnv.baseURL).href);
      await assertNoHorizontalOverflow(owner.page);

      expect((await runPublicationLifecycleAction(owner.api, workspace.id, publishedAlternative.updatedForm, "pause")).status).toBe(200);
      await sharing.goto({ form: form.id });
      await expect(selector.locator(`option[value="${alternative.id}"]`)).toContainText("Unavailable");
      await selector.selectOption(alternative.id);
      await expect(sharing.heading).toHaveText("Quotation unavailable");
      await expect(owner.page.getByRole("button", { name: "Connect my website" })).toHaveCount(0);
      await owner.page.setViewportSize({ width: 1440, height: 900 });

      // Seed installation records, then exercise the actual platform-specific resume screens.
      const platforms = [
        { platform: "wordpress", heading: "Install InstantQuote", instruction: "Open WordPress admin" },
        { platform: "elementor", heading: "Install InstantQuote", instruction: "Open WordPress admin" },
        { platform: "wix", heading: "Display your quotation on Wix", instruction: "Quotation address for Wix" },
        { platform: "unknown", heading: "Let's get you started", instruction: "Share my quotation directly" },
      ] as const;
      let wordpressId = "";
      for (const { platform, heading, instruction } of platforms) {
        const website = `https://${platform}.example.com`;
        const response = await owner.api.postWebsiteIntegration(workspace.id,
          buildWebsiteIntegrationPayload(form.id, { action: "save", platform, method: "inline", step: "install", website }));
        expect(response.status()).toBe(201);
        const saved = (await response.json()) as { id: string };
        if (platform === "wordpress") wordpressId = saved.id;

        await sharing.goto({ form: form.id });
        const installation = sharing.installationsSection.getByRole("listitem").filter({ hasText: new URL(website).hostname });
        await installation.getByRole("button", { name: "Resume", exact: true }).click();
        await expect(sharing.heading).toHaveText(heading);
        if (platform === "wordpress" || platform === "elementor") {
          await expect(owner.page.getByRole("link", { name: instruction })).toHaveAttribute("href", `${website}/wp-admin/`);
          await expect(owner.page.getByText("One plugin for the WordPress block editor and Elementor.")).toBeVisible();
          await expect(owner.page.getByText(/Open WordPress with an administrator account\. Directory availability is unverified\./u)).toBeVisible();
          await expect(owner.page.getByText("Use a desktop editor if your mobile editor can’t place or publish the widget.")).toBeVisible();
        } else if (platform === "wix") {
          await expect(owner.page.getByRole("heading", { name: instruction })).toBeVisible();
          await expect(owner.page.getByText("Open the Wix editor.", { exact: true })).toBeVisible();
          await expect(owner.page.getByText("Paste the quotation address. Adjust the element height in your desktop and mobile layouts.")).toBeVisible();
          if (new URL(qaEnv.baseURL).protocol === "http:") {
            await expect(owner.page.getByText("Wix requires a publicly reachable HTTPS address. This local address is for preview.")).toBeVisible();
          }
        } else {
          await expect(owner.page.getByLabel("Iframe example")).not.toBeVisible();
          await owner.page.getByRole("button", { name: instruction }).click();
          await expect(owner.page.getByRole("heading", { name: "Your quotation link" })).toBeVisible();
        }
      }

      const widgetPopup = await owner.api.postWebsiteIntegration(workspace.id, {
        form: form.id, id: wordpressId, action: "widget", mode: "popup",
        settings: { label: "Get a quote", color: "#14532d", position: "right", style: "text", floating: false },
      });
      expect(widgetPopup.status()).toBe(200);
      expect(await widgetPopup.json()).toMatchObject({ id: wordpressId, widget_mode: "popup" });
      await sharing.goto({ form: form.id });
      await expect(sharing.installationsSection.getByRole("listitem").filter({ hasText: "wordpress.example.com" }))
        .toContainText("Popup quotation");

      // QR SVG decoding preserves stable hosted destination across republish (IQ-P4-E2E-TC009)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.setViewportSize({ width: 390, height: 844 });
        await anon.page.goto(`/quote/${form.slug}`);
        await assertNoHorizontalOverflow(anon.page);

        await sharing.goto({ form: form.id, share: true });
        await owner.page.getByRole("tab", { name: "QR code" }).click();
        const svgDownload = owner.page.locator('a[href^="data:image/svg+xml,"]');
        await expect(svgDownload).toBeVisible();
        const destination = decodeSvgQr((await svgDownload.getAttribute("href"))!).text;
        expect(destination).toBe(new URL(`/quote/${form.slug}?via=qr`, qaEnv.baseURL).href);
        const current = await readDraft(owner.api, workspace.id, form.id);
        const changed = await saveDraftPatch(owner.api, workspace.id, form.id, current.revision, {
          ...current.configuration, title: "Distribution journey version 2",
        });
        const updated = await publishForm(owner.api, workspace.id, pub.updatedForm, changed.revision);
        expect(updated.status).toBe(200);
        await sharing.goto({ form: form.id, share: true });
        await owner.page.getByRole("tab", { name: "QR code" }).click();
        await expect(svgDownload).toBeVisible();
        expect(decodeSvgQr((await svgDownload.getAttribute("href"))!).text).toBe(destination);
        await anon.page.goto(destination);
        await expect(anon.page.getByRole("heading", { name: "Distribution journey version 2" })).toBeVisible();
      } finally {
        await anon.context.close();
      }

      // Preserve DEF-02 / DEF-06 / DEF-04 / DEF-05 manual/physical boundaries honestly (RT09)
      markBlocked(
        testInfo,
        "RT09 (DEF-02/DEF-04/DEF-05/DEF-06): Physical Android/iOS camera QR scanning, live external WordPress.org/Wix hosting, and VoiceOver/NVDA audio output require manual execution.",
      );
    },
  );
});
