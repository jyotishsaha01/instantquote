import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { APIResponse, Page, Route } from "@playwright/test";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle, calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { decodeSvgQr } from "../../helpers/qr-decoder.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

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
  await issued.locator("summary").filter({ hasText: "Sharing and business outcome" }).click();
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
    "IQ-P4-E2E-TC001 TC003 TC018 TC021: Free no-website share, QR decode, enquiry retry, leads, analytics & email denial @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E Regression — Free Publish & Analytics",
        requirementId: "RT02,RT05,HP01,HP07,ES14,ES18,EN18,EN20,BA01,BA02,BA03,BA05,BA06,BA09",
        scenarioId: "Free No-Website Publish -> Direct Share -> Enquiry Retry -> Leads & Analytics Reconciliation",
        testCaseId: "IQ-P4-E2E-TC001,IQ-P4-E2E-TC003,IQ-P4-E2E-TC018,IQ-P4-E2E-TC021",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "Free workspace publishes immediately without website, exposes exact share link and QR, preserves enquiry across lost-response retry, keeps Free transactional email blocked (403 / 0 outbox), and reconciles analytics views/enquiries/sources.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
      const privacyNotice = "We use your email only to reply to this cleaning enquiry.";
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form.id);
      const saved1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft1.revision, {
        ...draft1.configuration,
        title: "Free E2E Cleaning Service",
        conditions: undefined,
        pricingModel: undefined,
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

      await owner.page.getByRole("tab", { name: "QR code", exact: true }).click();
      const svg = owner.page.getByRole("link", { name: /^Download SVG/u });
      await expect(svg).toBeVisible();
      expect(decodeSvgQr((await svg.getAttribute("href"))!).text).toBe(new URL(`/quote/${form.slug}?via=qr`, qaEnv.baseURL).href);

      const oracleEnq = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }] });
      expect(oracleEnq.totalCents).toBe(10_000);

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
        await expect(publicQuote.stepIndicators).toHaveCount(0);
        await expect(publicQuote.nameInput).toBeVisible();
        await expect(anon.page.getByText(privacyNotice, { exact: true })).toBeVisible();
        await expect(anon.page.getByLabel("Phone number")).toHaveCount(0);
        await expect(anon.page.getByLabel("Anything else we should know?")).toHaveCount(0);
        await expect(anon.page.getByLabel("Send me occasional marketing updates")).toHaveCount(0);

        const rejectedExtraData = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: crypto.randomUUID(),
          name: "Excess contact fields",
          email: custEmail,
          phone: "+12025550119",
          notes: "Disabled optional field",
          consent: true,
          answers: { rooms: "2" },
        });
        expect(rejectedExtraData.status()).toBe(422);
        expect(await rejectedExtraData.json()).toMatchObject({ contactField: "phone" });
        expect(harness.queryScalar(`select count(*) from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}'`)).toBe("0");

        const enquiryEndpoint = `/api/public-quotes/${form.slug}/enquiries`;
        const lostEnquiry = await loseFirstPostResponse(anon.page, "**" + enquiryEndpoint);
        await publicQuote.submitEnquiry("Jordan Free Journey", custEmail);
        await expect(anon.page.getByRole("alert").filter({ hasText: "We couldn’t confirm this enquiry." })).toBeVisible();
        await expect(publicQuote.nameInput).toHaveValue("Jordan Free Journey");
        await expect(publicQuote.emailInput).toHaveValue(custEmail);
        await expect(publicQuote.receiptHeading).toHaveCount(0);
        expect(lostEnquiry.committed()?.status()).toBe(201);
        const committedReceipt = (await lostEnquiry.committed()!.json()) as {
          receipt: { reference: string; totalCents: number; currency: string };
        };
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

        const inbox = new LeadsAndQuotationsPage(owner.page);
        await inbox.gotoLeads();
        await inbox.leadSearchInput.fill("Jordan Free Journey");
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Free Journey" }).click();
        const detail = owner.page.getByRole("region", { name: "Enquiry detail" });
        await expect(detail.locator(".enquiry-reference")).toHaveText(receipt.reference);
        await expect(detail.locator(".enquiry-detail-amount strong")).toHaveText("$100.00");

        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}';`)),
        ).toBe(0);

        const recordedViews = Number(harness.queryScalar(`
          select count(*) from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'
        `));
        const analytics = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 30 })).json()) as {
          views: number;
          enquiries: number;
          accepted: number;
        };
        expect(analytics).toMatchObject({ views: recordedViews, enquiries: 1, accepted: 0 });
        const dashboard = new NotificationsAnalyticsPage(owner.page);
        await dashboard.gotoAnalytics();
        await expect(dashboard.analyticsHeading).toBeVisible();
        await expect(dashboard.performanceSummary.getByRole("article")).toHaveCount(4);
        await expect(dashboard.sourcesSection.getByRole("listitem")).toHaveCount(6);
        await expect(dashboard.sourcesSection.getByRole("listitem").filter({ hasText: "Shared links" })).toContainText("100%");

        await owner.page.getByRole("link", { name: "Website", exact: true }).click();
        await expect(owner.page.getByRole("button", { name: /Connect my website/iu })).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC012 TC013 TC014 TC022: Revision history ($2,349->$2,114.10->$2,199), PDF immutability, single accept & restore @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E — Revisions, PDF, Acceptance & Restoration",
        requirementId: "RT02,RT12,HP08,HP11,QM02,QM03,QM04,QM06,QM08,QM09,QM10,QM12,QM13,QM14,QM18,QM19,PDF01,PDF05,PDF07,PDF11,PDF13,PDF15,PDF17,QA06,QA08,QA12,QA13,QA18",
        scenarioId: "Formal Quotation $2,349->$2,114.10->$2,199 + Immutable PDFs + Single Accept + Generator Restore",
        testCaseId: "IQ-P4-E2E-TC012,IQ-P4-E2E-TC013,IQ-P4-E2E-TC014,IQ-P4-E2E-TC022",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "Enquiry converts to issued $2,349.00, revises to $2,114.10 and $2,199.00 while preserving v1/v2 PDF bytes and logos, accepts rev 2 once across simultaneous retries, and restores generator history without mutating issued snapshots.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
      const originalLogo = await syntheticPngBuffer("#927450", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "initial-brand.png", "image/png", originalLogo)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const s1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        title: "Free E2E Cleaning Service",
        conditions: undefined,
        pricingModel: undefined,
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, s1.revision);
      expect(pub1.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const custEmail = syntheticEmail("e2e-rev");
        const enqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: crypto.randomUUID(),
          name: "Jordan Revision Journey",
          email: custEmail,
          consent: true,
          answers: { rooms: "2" },
        });
        expect(enqRes.status()).toBe(201);
        const { receipt } = (await enqRes.json()) as { receipt: { reference: string; totalCents: number } };
        expect(receipt.totalCents).toBe(10_000);

        const getOriginalEnquiry = () => harness.queryJsonRows(`
          select id, quote_version, answers, line_items, total_cents, currency, estimate_details
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and id = '${receipt.reference}'
        `);
        const enquiryBeforeIssuance = getOriginalEnquiry();
        expect(enquiryBeforeIssuance).toMatchObject([{ quote_version: 1, total_cents: 10_000, currency: "USD" }]);
        const inbox = new LeadsAndQuotationsPage(owner.page);
        await inbox.gotoLeads();
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Revision Journey" }).click();
        await owner.page.getByRole("region", { name: "Enquiry detail" }).getByRole("link", { name: "Manage quotation" }).click();
        const editor = owner.page.getByRole("form", { name: "Prepare quotation" });
        await expect(owner.page.getByRole("region", { name: "Original enquiry" })).toContainText("$100.00");
        for (const width of [320, 1440]) {
          await owner.page.setViewportSize({ width, height: 850 });
          await expect(editor.getByRole("button", { name: "Review quotation" })).toBeVisible();
          await assertNoHorizontalOverflow(owner.page);
        }

        const oracleV1 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 2, unitCents: 117_450 }],
          discountCents: 0,
          taxCents: 0,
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

        const { quotation: firstIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,349.00");
        expect(firstIssued).toMatchObject({ revision: 1, totalCents: oracleV1.totalCents, currency: "USD" });
        const quotationId = firstIssued.id;

        const pdfV1 = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(pdfV1.status()).toBe(200);
        const pdf1 = inspectPdfBuffer(await pdfV1.body());
        expect(pdf1.fullText).toContain("$2,349.00");
        expect(pdf1.fullText).toContain("Standard E2E terms.");
        expect(pdf1.fullText).not.toContain("DRAFT");
        expect(pdf1.imageCount).toBeGreaterThan(0);

        const historicalLogoPath = `/api/workspaces/${workspace.id}/quotations/${quotationId}?asset=logo&revision=1`;
        const originalIssuedLogo = await owner.context.request.get(historicalLogoPath);
        expect(originalIssuedLogo.status()).toBe(200);
        const originalIssuedLogoBytes = await originalIssuedLogo.body();

        const oracleV2 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 2, unitCents: 117_450 }],
          discountCents: 23_490,
          taxCents: 0,
        });
        expect(oracleV2.totalCents).toBe(211_410);
        await owner.page.getByRole("button", { name: "Create revised quotation", exact: true }).click();
        await editor.getByLabel("Discount amount").fill("234.90");
        await editor.getByLabel("Terms (optional)").fill("Revised 10% courtesy discount.");
        const { quotation: secondIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,114.10");
        expect(secondIssued).toMatchObject({ id: quotationId, revision: 2, totalCents: oracleV2.totalCents });

        const revisitedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(inspectPdfBuffer(await revisitedPdf.body()).pagesText).toEqual(pdf1.pagesText);
        const revisedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 2);
        const originalV2Bytes = await revisedPdf.body();
        const pdf2 = inspectPdfBuffer(originalV2Bytes);
        expect(pdf2.fullText).toContain("$2,114.10");
        expect(pdf2.fullText).toContain("Revised 10% courtesy discount.");

        const customerToken = await createBookingLinkInBrowser(owner.page);
        const customerQuote = new CustomerConversionPage(anon.page);
        await customerQuote.gotoQuotation(customerToken);
        await expect(customerQuote.itemizedPricingRegion.getByText("Comprehensive Scope")).toBeVisible();
        const expectNoRejectionOrChange = async () => {
          const name = /(?:decline|reject|request (?:a )?(?:revision|change))/iu;
          await expect(anon.page.getByRole("button", { name })).toHaveCount(0);
          await expect(anon.page.getByRole("link", { name })).toHaveCount(0);
        };
        await expectNoRejectionOrChange();

        const viewPdf = anon.page.getByRole("button", { name: "View PDF", exact: true });
        await viewPdf.click();
        await expect(anon.page.getByRole("heading", { name: "Issued quotation PDF" })).toBeFocused();
        await anon.page.getByRole("button", { name: "Close PDF" }).click();
        await expect(viewPdf).toBeFocused();

        const downloading = anon.page.waitForEvent("download");
        await customerQuote.downloadPdfButton.click();
        const customerPdf = await downloading;
        expect(inspectPdfBuffer(await readFile(await customerPdf.path())).pagesText).toEqual(pdf2.pagesText);

        await customerQuote.acceptButton.click();
        const confirm = anon.page.getByRole("button", { name: "Confirm acceptance" });
        await expect(confirm).toBeDisabled();
        await expectNoRejectionOrChange();
        await anon.page.getByLabel("I have reviewed the quotation and its terms").check();

        const shareAccessPath = "/api/public-quotations/access";
        const lostAcceptance = await loseFirstPostResponse(anon.page, "**" + shareAccessPath, (body) => body.action === "accept");
        await confirm.click();
        await expect.poll(() => lostAcceptance.committed()?.status()).toBe(200);
        await expect(anon.page.getByRole("alert").filter({
          hasText: /Failed to fetch|The request could not be completed|NetworkError|Load failed/iu,
        })).toBeVisible();
        const acceptance = (await lostAcceptance.committed()!.json()) as { acceptedAt: string };
        await lostAcceptance.stop();

        const [, simultaneousRetry] = await Promise.all([
          confirm.click(),
          anon.api.postPublicQuotationAccess(lostAcceptance.submitted()),
        ]);
        expect(simultaneousRetry.status()).toBe(200);
        expect(await simultaneousRetry.json()).toEqual(acceptance);
        await expect(customerQuote.titleHeading).toHaveText("Thank you, Jordan!");
        await expectNoRejectionOrChange();
        await anon.page.reload();
        await expect(anon.page.getByText("Quotation already accepted", { exact: true })).toBeVisible();
        await expectNoRejectionOrChange();
        const archivedRevisions = () => harness.queryJsonRows(`
          select revision, currency, total_cents, snapshot from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${quotationId}' and revision in (1, 2) order by revision
        `);
        const olderVersions = archivedRevisions();
        expect(olderVersions).toMatchObject([
          { revision: 1, currency: "USD", total_cents: 234_900 },
          { revision: 2, currency: "USD", total_cents: 211_410 },
        ]);
        const acceptedRevision = () => harness.queryJsonRows<{ accepted_at: string }>(`
          select revision, currency, total_cents, terms_acknowledged, accepted_at
          from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${quotationId}'
        `);
        const acceptedBeforeRevision = acceptedRevision();
        expect(acceptedBeforeRevision).toMatchObject([{ revision: 2, currency: "USD", total_cents: 211_410, terms_acknowledged: true }]);
        expect(Date.parse(acceptedBeforeRevision[0].accepted_at)).toBe(Date.parse(acceptance.acceptedAt));

        // Update logo and restore generator version safely without altering historical PDF/logo snapshots
        const newLogo = await syntheticPngBuffer("#2563eb", 64, 64);
        expect((await owner.api.uploadLogo(workspace.id, "changed-brand.png", "image/png", newLogo)).status()).toBe(200);
        const draft2 = await readDraft(owner.api, workspace.id, form.id);
        const s2 = await saveDraftPatch(owner.api, workspace.id, form.id, draft2.revision, {
          ...draft2.configuration,
          title: "Temporary V2 Title",
        });
        const pub2 = await publishForm(owner.api, workspace.id, pub1.updatedForm, s2.revision);
        expect(pub2.status).toBe(200);
        const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
          restoreVersion: 1,
          revision: s2.revision,
          confirmed: true,
        });
        expect(restored.status).toBe(200);
        const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
        expect(restoredDraft.configuration.title).toBe("Free E2E Cleaning Service");
        const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
        expect(pub3.updatedForm.publishedVersion).toBe(3);

        // Historical issued rev=1 PDF and logo bytes remain strictly immutable
        const preservedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1);
        expect(inspectPdfBuffer(await preservedPdf.body()).pagesText).toEqual(pdf1.pagesText);
        const historicalLogo = await owner.context.request.get(historicalLogoPath);
        expect((await historicalLogo.body()).equals(originalIssuedLogoBytes)).toBe(true);

        // Issue rev 3 after acceptance -> rev 2 accepted snapshot and PDF remain unchanged
        await inbox.gotoLeads();
        await owner.page.getByRole("button", { name: "Open enquiry from Jordan Revision Journey" }).click();
        await owner.page.getByRole("region", { name: "Enquiry detail" }).getByRole("link", { name: "Manage quotation" }).click();
        await owner.page.getByRole("button", { name: "Create revised quotation", exact: true }).click();
        await editor.getByLabel("Discount amount").fill("150.00");
        await editor.getByLabel("Terms (optional)").fill("Updated scope terms for version three.");
        const { quotation: thirdIssued } = await reviewAndIssueInBrowser(owner.page, workspace.id, "$2,199.00");
        expect(thirdIssued).toMatchObject({ id: quotationId, revision: 3, totalCents: 219_900, currency: "USD" });
        expect(archivedRevisions()).toEqual(olderVersions);
        expect(acceptedRevision()).toEqual(acceptedBeforeRevision);
        expect(getOriginalEnquiry()).toEqual(enquiryBeforeIssuance);

        const acceptedPdf = await anon.api.postPublicQuotationAccess({ token: customerToken, action: "pdf" });
        expect(acceptedPdf.status()).toBe(200);
        expect((await acceptedPdf.body()).equals(originalV2Bytes)).toBe(true);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC016 TC011: Booking request lifecycle (responsive, lost-response retry, confirm -> cancel) & independent statuses @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E — Booking Lifecycle",
        requirementId: "RT02,QA19,BR01,BR05,BR10,BR11,BR12,BR13,BR14,BR15,BR16,BR17,BR20,SP11",
        scenarioId: "Responsive Booking Request, Idempotent Lost-Response Retry & Owner Confirm/Cancel State",
        testCaseId: "IQ-P4-E2E-TC016,IQ-P4-E2E-TC011",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "One anonymous customer recovers a lost enquiry response, the owner converts that persisted enquiry into a versioned private quotation, and the same customer recovers lost acceptance and booking responses. Booking status is responsive at 320/768/1440px and owner Confirm/Cancel transitions preserve the acceptance and quotation snapshots.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draftForm = await readDraft(owner.api, workspace.id, form.id);
      const configuredForm = await saveDraftPatch(owner.api, workspace.id, form.id, draftForm.revision, {
        ...draftForm.configuration,
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{
          id: "service-package",
          label: "Service package",
          kind: "select",
          required: true,
          rate: 0,
          options: [
            { id: "premium", label: "Premium", cents: 249_900 },
            { id: "standard", label: "Standard", cents: 211_410 },
          ],
        }],
      });
      const publication = await publishForm(owner.api, workspace.id, form, configuredForm.revision);
      expect(publication.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const publicQuote = new PublicQuotePage(anon.page);
        await publicQuote.gotoHosted(form.slug);
        await expect(anon.page.getByRole("radio", { name: /Premium/u })).toBeChecked();
        await anon.page.getByRole("radio", { name: /Standard/u }).check();
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("$2,114.10");

        const customerEmail = syntheticEmail("e2e-tc011");
        const enquiryEndpoint = `/api/public-quotes/${form.slug}/enquiries`;
        const lostEnquiry = await loseFirstPostResponse(anon.page, "**" + enquiryEndpoint);
        await publicQuote.submitEnquiry("Jordan E2E Customer", customerEmail);
        await expect(anon.page.getByRole("alert").filter({ hasText: "We couldn’t confirm this enquiry." })).toBeVisible();
        await expect(publicQuote.nameInput).toHaveValue("Jordan E2E Customer");
        await expect(publicQuote.emailInput).toHaveValue(customerEmail);
        expect(lostEnquiry.committed()?.status()).toBe(201);
        const committedReceipt = (await lostEnquiry.committed()!.json()) as {
          receipt: { reference: string; totalCents: number; currency: string };
        };
        await lostEnquiry.stop();

        const replayEnquiry = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === enquiryEndpoint && response.request().method() === "POST");
        await anon.page.getByRole("button", { name: "Retry enquiry" }).click();
        const enquiryResponse = await replayEnquiry;
        expect(enquiryResponse.status()).toBe(200);
        expect(enquiryResponse.request().postDataJSON()).toEqual(lostEnquiry.submitted());
        const { receipt } = (await enquiryResponse.json()) as typeof committedReceipt;
        expect(receipt).toEqual(committedReceipt.receipt);
        expect(receipt).toMatchObject({ totalCents: 211_410, currency: "USD" });
        await expect(publicQuote.receiptHeading).toHaveText("Thank you, Jordan!");
        await expect(publicQuote.referenceText).toHaveText(receipt.reference);
        expect(harness.queryJsonRows(`
          select id, total_cents, currency, customer_name, customer_email
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and id = '${receipt.reference}'
        `)).toEqual([{
          id: receipt.reference,
          total_cents: 211_410,
          currency: "USD",
          customer_name: "Jordan E2E Customer",
          customer_email: customerEmail,
        }]);

        const conversion = await owner.api.createQuotationFromSource(workspace.id, { enquiry: receipt.reference });
        expect(conversion.status()).toBe(200);
        const { id: quotationId } = (await conversion.json()) as { id: string };
        const quotationRecord = await owner.api.getQuotationRecord(workspace.id, quotationId);
        expect(quotationRecord.status()).toBe(200);
        const draftRecord = (await quotationRecord.json()) as {
          version: number;
          draft: Record<string, unknown>;
          enquiry?: { reference: string; totalCents: number };
        };
        expect(draftRecord.enquiry).toMatchObject({ reference: receipt.reference, totalCents: 211_410 });
        const savedDraft = await owner.api.saveManualQuotation(workspace.id, quotationId, {
          version: draftRecord.version,
          draft: { ...draftRecord.draft, validUntil: "2099-12-31", terms: "Please review and accept this quotation." },
        });
        expect(savedDraft.status()).toBe(200);
        const { version: savedVersion } = (await savedDraft.json()) as { version: number };
        const preview = await owner.api.getQuotationDraftPreview(workspace.id, quotationId);
        expect(preview.status()).toBe(200);
        const { review } = (await preview.json()) as { review: string };
        const issue = await owner.api.issueManualQuotation(workspace.id, quotationId, savedVersion, review);
        expect(issue.status()).toBe(201);
        const issued = (await issue.json()) as {
          quotation: { id: string; revision: number; totalCents: number; currency: string };
        };
        expect(issued.quotation).toMatchObject({
          id: quotationId, revision: 1, totalCents: 211_410, currency: "USD",
        });

        const shareResponse = await owner.api.postQuotationShare(workspace.id, quotationId, {
          action: "create", generation: null,
        });
        expect(shareResponse.status()).toBe(200);
        const share = (await shareResponse.json()) as { token: string; generation: string };
        const acceptanceOptions = await owner.api.patchQuotationShare(workspace.id, quotationId, {
          generation: share.generation, acceptanceEnabled: true, email: null, phone: null, whatsapp: null,
        });
        expect(acceptanceOptions.status()).toBe(200);
        const acceptedShare = (await acceptanceOptions.json()) as { generation: string };
        const bookingOptions = await owner.api.patchQuotationShare(workspace.id, quotationId, {
          generation: acceptedShare.generation,
          booking: { enabled: true, kind: "service", time: false, location: false, notes: false },
        });
        expect(bookingOptions.status()).toBe(200);

        const issuedVersions = () => harness.queryJsonRows(`
          select revision, currency, total_cents, snapshot from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${quotationId}' order by revision
        `);
        const originalVersion = issuedVersions();
        expect(originalVersion).toMatchObject([{ revision: 1, currency: "USD", total_cents: 211_410 }]);
        const acceptances = () => harness.queryJsonRows<{ accepted_at: string }>(`
          select revision, currency, total_cents, terms_acknowledged, accepted_at
          from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${quotationId}'
        `);
        const bookings = () => harness.queryJsonRows<{ id: string; revision: number; preferred_date: string; status: string; version: number }>(`
          select id, revision, preferred_date, status, version from public.workspace_booking_requests
          where workspace_id = '${workspace.id}' and quotation_id = '${quotationId}'
        `);
        expect(acceptances()).toEqual([]);
        expect(bookings()).toEqual([]);

        const customerQuote = new CustomerConversionPage(anon.page);
        await customerQuote.gotoQuotation(share.token);
        await expect(customerQuote.acceptButton).toBeVisible();
        await customerQuote.acceptButton.click();
        const confirmAcceptance = anon.page.getByRole("button", { name: "Confirm acceptance", exact: true });
        await anon.page.getByLabel("I have reviewed the quotation and its terms").check();
        const lostAcceptance = await loseFirstPostResponse(
          anon.page, "**/api/public-quotations/access", (body) => body.action === "accept",
        );
        await confirmAcceptance.click();
        await expect.poll(() => lostAcceptance.committed()?.status()).toBe(200);
        await expect(anon.page.getByRole("alert").filter({
          hasText: /Failed to fetch|The request could not be completed|NetworkError|Load failed/iu,
        })).toBeVisible();
        const acceptanceReceipt = await lostAcceptance.committed()!.json() as { acceptedAt: string };
        await lostAcceptance.stop();
        const retryAcceptance = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/access" && response.request().method() === "POST");
        await confirmAcceptance.click();
        const acceptanceResponse = await retryAcceptance;
        expect(acceptanceResponse.status()).toBe(200);
        expect(acceptanceResponse.request().postDataJSON()).toEqual(lostAcceptance.submitted());
        expect(await acceptanceResponse.json()).toEqual(acceptanceReceipt);
        await expect(customerQuote.titleHeading).toContainText("Thank you");

        const accepted = acceptances();
        expect(accepted).toMatchObject([{ revision: 1, currency: "USD", total_cents: 211_410, terms_acknowledged: true }]);
        expect(Number.isFinite(Date.parse(accepted[0].accepted_at))).toBe(true);
        expect(Date.parse(accepted[0].accepted_at)).toBe(Date.parse(acceptanceReceipt.acceptedAt));
        expect(bookings()).toEqual([]);

        await anon.page.setViewportSize({ width: 320, height: 850 });
        await anon.page.getByRole("button", { name: "Request a booking" }).click();
        await anon.page.getByLabel("Preferred service date").fill("2099-11-20");
        await assertNoHorizontalOverflow(anon.page);
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        await expect(anon.page.getByText(/Version 1.*2,114\.10/u)).toBeVisible();

        const submitBooking = anon.page.getByRole("button", { name: "Submit booking request" });
        const lostBooking = await loseFirstPostResponse(anon.page, "**/api/public-quotations/booking", (body) => Boolean(body.details));
        await submitBooking.click();
        await expect(
          anon.page.getByRole("alert").filter({ hasText: "The request couldn’t be saved. Try again." }),
        ).toHaveText("The request couldn’t be saved. Try again.");
        expect(lostBooking.committed()?.status()).toBe(201);
        await lostBooking.stop();

        const committedBooking = bookings();
        expect(committedBooking).toMatchObject([{ revision: 1, preferred_date: "2099-11-20", status: "pending", version: 1 }]);

        const replayBooking = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/booking" && response.request().method() === "POST");
        await submitBooking.click();
        const bookingResponse = await replayBooking;
        expect(bookingResponse.status()).toBe(200);
        expect(bookingResponse.request().postDataJSON()).toEqual(lostBooking.submitted());
        expect(bookings()).toEqual(committedBooking);

        for (const width of [320, 768, 1440]) {
          await anon.page.setViewportSize({ width, height: 850 });
          await expect(anon.page.getByRole("region", { name: "Booking status" })).toHaveAttribute("data-booking-status", "pending");
          await assertNoHorizontalOverflow(anon.page);
        }

        const ownerBooking = await openBookingInBrowser(owner.page, committedBooking[0].id);
        await expect(ownerBooking.bookingDetails).toContainText("$2,114.10 USD · Version 1");
        await ownerBooking.bookingDetails.getByRole("button", { name: "Confirm booking", exact: true }).click();
        await expect(ownerBooking.bookingDetails.getByRole("status")).toHaveText("Confirmed");
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Your booking is confirmed!" })).toBeVisible();

        await ownerBooking.bookingDetails.getByRole("button", { name: "Cancel booking" }).click();
        await ownerBooking.bookingDetails.getByRole("button", { name: "Confirm cancellation" }).click();
        await expect(ownerBooking.bookingDetails.getByRole("status")).toHaveText("Cancelled");
        await expect(ownerBooking.bookingHistory.getByRole("listitem").locator("strong"))
          .toHaveText(["Awaiting confirmation", "Confirmed", "Cancelled"]);
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
        expect(bookings()).toEqual([{ ...committedBooking[0], status: "cancelled", version: 3 }]);
        expect(harness.queryJsonRows(`
          select version, status from public.workspace_booking_events
          where workspace_id = '${workspace.id}' and booking_id = '${committedBooking[0].id}' order by version
        `)).toEqual([
          { version: 1, status: "pending" },
          { version: 2, status: "confirmed" },
          { version: 3, status: "cancelled" },
        ]);
        expect(acceptances()).toEqual(accepted);
        expect(issuedVersions()).toEqual(originalVersion);
        expect(harness.queryJsonRows(`
          select id from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'
        `)).toEqual([]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC010: Eleanor & Lucas requires reconfirmation after a published price change @phase4 @e2e @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E — Published Price Change",
        requirementId: "RT02,CE16,ES09,ES11,ES12,ES21",
        scenarioId: "Eleanor & Lucas Published Price Reconfirmation",
        testCaseId: "IQ-P4-E2E-TC010",
        tags: ["@phase4", "@e2e", "@pricing"],
        expectedResult: "The same URL rejects a stale request with 409 and no new enquiry. The customer sees both totals, retains valid answers and contact details, and reconfirms the v2 price. The v1 enquiry and issued quotation remain unchanged.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD", market: "US" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const guided = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { ...(draft.configuration.experience as object), layout: "steps", contactMethod: "email-only" },
      });
      const first = await publishForm(owner.api, workspace.id, form, guided.revision);
      expect(first.status).toBe(200);
      expect(first.updatedForm.publishedVersion).toBe(1);

      const originalLines = [
        { label: "Signature", cents: 149_900 },
        { label: "Cinematic film", cents: 65_000 },
        { label: "Wedding album", cents: 20_000 },
      ];
      const updatedLines = [{ label: "Signature", cents: 152_400 }, ...originalLines.slice(1)];
      const expectedV1 = calculateConfiguredQuoteOracle({ baseCents: 0, lineItems: originalLines }).totalCents;
      const expectedV2 = calculateConfiguredQuoteOracle({ baseCents: 0, lineItems: updatedLines }).totalCents;
      expect([expectedV1, expectedV2]).toEqual([234_900, 237_400]);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const selected = { package: "wedding", "wedding-film": true, "wedding-album": true, "wedding-hours": "0" };
        const existing = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1, submissionKey: randomUUID(), name: "Earlier Customer", email: syntheticEmail("tc010-earlier"),
          consent: true, answers: selected,
        });
        expect(existing.status()).toBe(201);
        const { receipt: v1Receipt } = (await existing.json()) as { receipt: { reference: string; totalCents: number; currency: string } };
        expect(v1Receipt).toMatchObject({ totalCents: expectedV1, currency: "USD" });
        const issued = await owner.api.createEnquiryQuotation(workspace.id, v1Receipt.reference, {
          validUntil: "2099-12-31", terms: "Original wedding coverage terms",
        });
        expect(issued.status()).toBe(201);
        const { quotation } = (await issued.json()) as { quotation: { id: string; totalCents: number; currency: string } };
        expect(quotation).toMatchObject({ totalCents: expectedV1, currency: "USD" });
        const issuedVersions = () => harness.queryJsonRows(`
          select revision, total_cents, currency, snapshot from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${quotation.id}'
        `);
        const enquiries = () => harness.queryJsonRows(`
          select id, quote_version, total_cents, currency, customer_name, customer_email, answers, line_items
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by quote_version
        `);
        const v1Issued = issuedVersions();
        const v1Enquiries = enquiries();
        expect(v1Issued).toMatchObject([{ revision: 1, total_cents: expectedV1, currency: "USD" }]);
        expect(v1Enquiries).toMatchObject([{ id: v1Receipt.reference, quote_version: 1, total_cents: expectedV1, currency: "USD" }]);

        const customer = new PublicQuotePage(anon.page);
        const hostedUrl = new URL(`/quote/${form.slug}`, qaEnv.baseURL).href;
        await customer.gotoHosted(form.slug);
        await expect(anon.page).toHaveURL(hostedUrl);
        const signature = anon.page.getByRole("radio", { name: /Signature/u });
        const film = anon.page.getByLabel("Cinematic film");
        const album = anon.page.getByLabel("Wedding album");
        const albumMessage = anon.page.getByRole("textbox", { name: /^Album cover or message/u });
        await signature.check();
        await film.check();
        await album.check();
        await albumMessage.fill("June wedding");
        const total = anon.page.locator(".estimate [role='status'] strong").first();
        await expect(total).toHaveText("$2,349.00");
        await assertNoHorizontalOverflow(anon.page);
        await customer.continueButton.click();
        const customerEmail = syntheticEmail("tc010-updated");
        await customer.nameInput.fill("Jordan Price");
        await customer.emailInput.fill(customerEmail);
        await customer.consentCheckbox.check();

        const latest = await readDraft(owner.api, workspace.id, form.id);
        const fields = latest.configuration.fields as Array<{
          id: string; options: Array<{ id: string; cents: number }>;
        }>;
        const v2Draft = await saveDraftPatch(owner.api, workspace.id, form.id, latest.revision, {
          ...latest.configuration,
          fields: fields.map((field) => field.id !== "package" ? field : {
            ...field, options: field.options.map((option) =>
              option.id === "wedding" ? { ...option, cents: 152_400 } : option),
          }),
        });
        const second = await publishForm(owner.api, workspace.id, first.updatedForm, v2Draft.revision);
        expect(second.status).toBe(200);
        expect(second.updatedForm).toMatchObject({ slug: form.slug, publishedVersion: 2 });

        const submissionResponse = () => anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`
          && response.request().method() === "POST");
        const pendingStale = submissionResponse();
        await customer.submitButton.click();
        const stale = await pendingStale;
        expect(stale.status()).toBe(409);
        expect(stale.request().postDataJSON()).toMatchObject({ version: 1, answers: selected });
        expect(await stale.json()).toMatchObject({ code: "stale", publication: { version: 2 } });
        expect(enquiries()).toEqual(v1Enquiries);
        await expect(anon.page).toHaveURL(hostedUrl);

        const review = anon.page.locator(".enquiry-change-notice");
        await expect(review).toBeFocused();
        await expect(review.locator("dd")).toHaveText(["$2,349.00", "$2,374.00"]);
        await anon.page.setViewportSize({ width: 390, height: 780 });
        await assertNoHorizontalOverflow(anon.page);
        await expect(customer.continueButton).toBeDisabled();
        await expect(customer.submitButton).toHaveCount(0);
        await expect(signature).toBeChecked();
        await expect(film).toBeChecked();
        await expect(album).toBeChecked();
        await expect(albumMessage).toHaveValue("June wedding");
        await review.getByRole("button", { name: "Confirm updated estimate" }).click();
        await expect(total).toHaveText("$2,374.00");
        await customer.continueButton.click();
        await expect(customer.nameInput).toHaveValue("Jordan Price");
        await expect(customer.emailInput).toHaveValue(customerEmail);
        await expect(customer.consentCheckbox).not.toBeChecked();
        await customer.consentCheckbox.check();
        const pendingAccepted = submissionResponse();
        await customer.submitButton.click();
        const accepted = await pendingAccepted;
        expect(accepted.status()).toBe(201);
        expect(accepted.request().postDataJSON()).toMatchObject({ version: 2, answers: selected });
        const { receipt } = (await accepted.json()) as { receipt: { reference: string; totalCents: number; currency: string } };
        expect(receipt).toMatchObject({ totalCents: expectedV2, currency: "USD" });
        await expect(customer.receiptHeading).toHaveText("Thank you, Jordan!");
        await expect(customer.referenceText).toContainText(receipt.reference);

        const persisted = enquiries();
        expect(persisted).toHaveLength(2);
        expect(persisted[0]).toEqual(v1Enquiries[0]);
        expect(persisted[1]).toMatchObject({
          id: receipt.reference, quote_version: 2, total_cents: expectedV2, currency: "USD",
          customer_name: "Jordan Price", customer_email: customerEmail,
          answers: expect.arrayContaining(Object.entries({ ...selected, "album-details": "June wedding" }).map(
            ([fieldId, value]) => expect.objectContaining({ fieldId, value }),
          )),
          line_items: expect.arrayContaining(updatedLines.map((line) => expect.objectContaining(line))),
        });
        expect(issuedVersions()).toEqual(v1Issued);
        const leads = await owner.api.getEnquiries(workspace.id);
        expect(leads.status()).toBe(200);
        expect((await leads.json()).enquiries).toEqual(expect.arrayContaining([
          expect.objectContaining({ reference: receipt.reference, quoteVersion: 2, totalCents: expectedV2, currency: "USD" }),
        ]));
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC002 TC010 TC011 TC017 P4-AUTO-RESIL-01: Paid GBP lifecycle, Mailpit receipts, worker lease recovery, stale price 409 & unavailable booking @phase4 @e2e @regression @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E — Paid Notifications, Stale Price & Resilience",
        requirementId: "RT02,RT05,CE16,ES09,ES10,ES11,ES14,ES15,ES22,EN01,EN04,EN05,EN06,EN07,EN08,EN13,EN14,EN15,EN19,BR13,SP11",
        scenarioId: "Paid GBP Stale Price Reconfirmation, Mailpit Worker Lease Recovery & Unavailable Booking Email",
        testCaseId: "IQ-P4-E2E-TC002,IQ-P4-E2E-TC010,IQ-P4-E2E-TC011,IQ-P4-E2E-TC017,P4-AUTO-RESIL-01",
        tags: ["@phase4", "@e2e", "@regression", "@exploratory"],
        expectedResult:
          "Growth GBP workspace detects stale form revision with £100->£250 focus review, recovers lost paid enquiry, acceptance, and booking responses without duplicate records or outbox jobs, delivers Mailpit receipts once across expired outbox lease recovery, issues formal £250 email, accepts, and delivers unavailable booking email.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "GBP" });
      harness.setWorkspacePlan(workspace.id, "growth");

      expect(
        (
          await owner.api.putTransactionalEmail(workspace.id, {
            email: owner.user.email,
            enquiries: true,
            acceptances: true,
            bookings: true,
            version: 0,
          })
        ).status(),
      ).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const s1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
        conditions: { version: 1, rules: [] },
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
        await customer.nameInput.fill("Taylor Paid GBP");
        await customer.emailInput.fill(custEmail);
        await customer.consentCheckbox.check();

        // Owner republishes at £250.00 while customer holds v1
        const current = await readDraft(owner.api, workspace.id, form.id);
        const updated = await saveDraftPatch(owner.api, workspace.id, form.id, current.revision, {
          ...current.configuration,
          pricing: { base: 25_000, minimum: 25_000, surcharge: 0, discount: 0 },
        });
        const p2 = await publishForm(owner.api, workspace.id, p1.updatedForm, updated.revision);
        expect(p2.updatedForm.publishedVersion).toBe(2);

        const awaitSubmission = () =>
          anon.page.waitForResponse((response) =>
            response.url().endsWith(`/api/public-quotes/${form.slug}/enquiries`) && response.request().method() === "POST");
        const staleResponse = awaitSubmission();
        await customer.submitButton.click();
        const stale = await staleResponse;
        expect(stale.status()).toBe(409);
        expect(await stale.json()).toMatchObject({ code: "stale", publication: { version: 2 } });
        const priceReview = anon.page.locator(".enquiry-change-notice");
        await expect(priceReview).toBeFocused();
        await expect(priceReview.locator("dd")).toHaveText(["£100.00", "£250.00"]);

        await priceReview.getByRole("button", { name: "Confirm updated estimate" }).click();
        await expect(customer.nameInput).toHaveValue("Taylor Paid GBP");
        await expect(customer.emailInput).toHaveValue(custEmail);
        await expect(customer.consentCheckbox).not.toBeChecked();
        await customer.consentCheckbox.check();
        const lostPaidEnquiry = await loseFirstPostResponse(anon.page, `**/api/public-quotes/${form.slug}/enquiries`);
        await customer.submitButton.click();
        await expect(anon.page.getByRole("alert").filter({
          hasText: "We couldn’t confirm this enquiry.",
        })).toBeVisible();
        expect(lostPaidEnquiry.committed()?.status()).toBe(201);
        const originalPaidReceipt = (await lostPaidEnquiry.committed()!.json()) as {
          receipt: { reference: string; totalCents: number; currency: string };
        };
        await lostPaidEnquiry.stop();
        const acceptedResponse = awaitSubmission();
        await anon.page.getByRole("button", { name: "Retry enquiry", exact: true }).click();
        const accepted = await acceptedResponse;
        expect(accepted.status()).toBe(200);
        expect(accepted.request().postDataJSON()).toEqual(lostPaidEnquiry.submitted());
        const { receipt } = (await accepted.json()) as { receipt: { reference: string; totalCents: number; currency: string } };
        expect(receipt).toEqual(originalPaidReceipt.receipt);
        expect(receipt).toMatchObject({ totalCents: 25_000, currency: "GBP" });
        const enqId = receipt.reference;

        const enquiryRows = () => harness.queryJsonRows(`
          select id, quote_version, answers, line_items, estimate_details, currency, total_cents
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by id
        `);
        const originalEnquiry = enquiryRows();
        expect(originalEnquiry).toMatchObject([{ id: enqId, quote_version: 2, currency: "GBP", total_cents: 25_000 }]);
        const emailJobs = (record: string, kind: string) => harness.queryJsonRows<{
          id: string; revision: number; provider: string; state: string;
        }>(`
          select id, revision, provider, state from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${record}' and kind = '${kind}' order by revision
        `);
        const checkCapturedEmail = async (record: string, kind: string, revision: number, subject: string) => {
          const message = await harness.mailpit.waitForTransactionalEmail(custEmail, subject);
          await expect.poll(() => emailJobs(record, kind)).toMatchObject([{ revision, provider: "mailpit", state: "captured" }]);
          const [job] = emailJobs(record, kind);
          expect(message.MessageID).toContain(`iq-${job.id}@notifications.instantquote.local`);
          expect(message.Text).toContain(`Reference: ${record}`);
          return message;
        };

        expect(emailJobs(enqId, "enquiry-customer")).toHaveLength(1);
        expect(emailJobs(enqId, "enquiry-business")).toHaveLength(1);

        // Idempotent replay returns the original receipt and preserves the stored enquiry.
        const duplicate = await anon.api.submitPublicEnquiry(form.slug, accepted.request().postDataJSON());
        expect(duplicate.status()).toBe(200);
        expect(await duplicate.json()).toMatchObject({ receipt });
        expect(enquiryRows()).toEqual(originalEnquiry);

        // Mailpit delivery + expired dispatching lease recovery without duplicate emails
        await harness.runWorkspaceNotificationBatch(workspace.id);
        await checkCapturedEmail(enqId, "enquiry-customer", 0, "Thank you for your enquiry");
        const job = emailJobs(enqId, "enquiry-customer");
        expect(job).toMatchObject([{ provider: "mailpit", state: "captured" }]);
        harness.queryScalar(`
          update public.workspace_transactional_email_outbox
          set state = 'dispatching', due_at = clock_timestamp() - interval '1 second',
            claim_token = gen_random_uuid(), provider_id = null
          where id = '${job[0].id}' and workspace_id = '${workspace.id}';
        `);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        expect(harness.queryScalar(`
          select state from public.workspace_transactional_email_outbox where id = '${job[0].id}';
        `)).toBe("captured");
        expect(await harness.mailpit.findMessagesFor(custEmail, "Thank you for your enquiry")).toHaveLength(1);

        // Issue formal £250 quotation -> queue formal email -> customer accepts -> booking unavailable -> email captured
        await owner.page.goto(`/app/quotations?enquiry=${enqId}`);
        const quotationEditor = owner.page.getByRole("form", { name: "Prepare quotation" });
        await quotationEditor.getByLabel("Valid through").fill("2099-12-31");
        await quotationEditor.getByRole("button", { name: "Save draft", exact: true }).click();
        await expect(quotationEditor.getByRole("status")).toHaveText("Draft saved.");
        const { quotation: paidQuote } = await reviewAndIssueInBrowser(owner.page, workspace.id, "£250.00");
        expect(paidQuote).toMatchObject({ revision: 1, totalCents: 25_000, currency: "GBP" });
        expect(emailJobs(paidQuote.id, "quotation-issued")).toEqual([]);
        const customerToken = await createBookingLinkInBrowser(owner.page);
        const delivery = new NotificationsAnalyticsPage(owner.page).emailDeliverySection;
        await delivery.getByRole("button", { name: "Email issued quotation" }).click();
        await expect(delivery.getByText(`Email version 1 to ${custEmail}?`, { exact: true })).toBeVisible();
        const queued = owner.page.waitForResponse((response) =>
          new URL(response.url()).pathname.endsWith("/transactional-email") && response.request().method() === "POST");
        await delivery.getByRole("button", { name: "Queue quotation email" }).click();
        expect((await queued).status()).toBe(202);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        const formalMail = await checkCapturedEmail(paidQuote.id, "quotation-issued", 1, "Your quotation is ready");
        expect(formalMail.Text).toContain("Quotation version: 1");
        expect(formalMail.Text).toMatch(/^Quotation amount: GBP\s+250\.00$/mu);
        const alias = formalMail.Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u)?.[1];
        if (!alias) throw new Error("The captured issued quotation email had no private access link.");
        expect(alias).not.toBe(customerToken);
        expect(formalMail.Text).not.toContain(customerToken);
        const linked = await anon.api.postPublicQuotationAccess({ token: alias, action: "view" });
        expect(linked.status()).toBe(200);
        expect(linked.headers()["cache-control"]).toContain("no-store");
        expect(await linked.json()).toMatchObject({ quotation: {
          id: paidQuote.id, revision: 1, totalCents: 25_000, currency: "GBP", customerName: "Taylor Paid GBP",
        } });
        const issuedPdf = await owner.api.getIssuedQuotationPdf(workspace.id, paidQuote.id, 1);
        const emailPdf = await anon.api.postPublicQuotationAccess({ token: alias, action: "pdf" });
        expect(issuedPdf.status()).toBe(200);
        expect(emailPdf.status()).toBe(200);
        expect(emailPdf.headers()["cache-control"]).toContain("no-store");
        expect((await emailPdf.body()).equals(await issuedPdf.body())).toBe(true);

        const privateQuote = new CustomerConversionPage(anon.page);
        await privateQuote.gotoQuotation(customerToken);
        await expect(privateQuote.itemizedPricingRegion.locator(".private-quote-total strong")).toHaveText("£250.00 GBP");
        await privateQuote.acceptButton.click();
        await anon.page.getByLabel("I have reviewed the quotation and its terms").check();
        const confirmAcceptance = anon.page.getByRole("button", { name: "Confirm acceptance", exact: true });
        const lostPaidAcceptance = await loseFirstPostResponse(
          anon.page,
          "**/api/public-quotations/access",
          (body) => body.action === "accept",
        );
        await confirmAcceptance.click();
        await expect.poll(() => lostPaidAcceptance.committed()?.status()).toBe(200);
        await expect(anon.page.getByRole("alert").filter({
          hasText: /Failed to fetch|The request could not be completed|NetworkError|Load failed/iu,
        })).toBeVisible();
        const originalAcceptanceReceipt = await lostPaidAcceptance.committed()!.json() as { acceptedAt: string };
        await lostPaidAcceptance.stop();
        const acceptanceRetry = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/access" && response.request().method() === "POST");
        await confirmAcceptance.click();
        const retriedAcceptance = await acceptanceRetry;
        expect(retriedAcceptance.status()).toBe(200);
        expect(retriedAcceptance.request().postDataJSON()).toEqual(lostPaidAcceptance.submitted());
        expect(await retriedAcceptance.json()).toEqual(originalAcceptanceReceipt);
        await expect(privateQuote.titleHeading).toHaveText("Thank you, Taylor!");
        const acceptedRows = harness.queryJsonRows<{ revision: number; total_cents: number; currency: string; terms_acknowledged: boolean; accepted_at: string }>(`
          select revision, total_cents, currency, terms_acknowledged, accepted_at
          from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${paidQuote.id}'
        `);
        expect(acceptedRows).toMatchObject([{
          revision: 1, total_cents: 25_000, currency: "GBP", terms_acknowledged: true,
        }]);
        expect(Date.parse(acceptedRows[0].accepted_at)).toBe(Date.parse(originalAcceptanceReceipt.acceptedAt));
        expect(emailJobs(paidQuote.id, "acceptance-customer")).toHaveLength(1);
        expect(emailJobs(paidQuote.id, "acceptance-business")).toHaveLength(1);
        const analytics = await owner.api.getConversionAnalytics(workspace.id, { days: 30 });
        expect(analytics.status()).toBe(200);
        expect(await analytics.json()).toMatchObject({ enquiries: 1, accepted: 1 });

        await anon.page.getByRole("button", { name: "Request a booking" }).click();
        await anon.page.getByLabel("Preferred service date").fill("2099-12-05");
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        const submitBooking = anon.page.getByRole("button", { name: "Submit booking request", exact: true });
        const lostPaidBooking = await loseFirstPostResponse(
          anon.page,
          "**/api/public-quotations/booking",
          (body) => Boolean(body.details),
        );
        await submitBooking.click();
        await expect(anon.page.getByRole("alert").filter({
          hasText: "The request couldn’t be saved. Try again.",
        })).toHaveText("The request couldn’t be saved. Try again.");
        expect(lostPaidBooking.committed()?.status()).toBe(201);
        const originalBookingReceipt = await lostPaidBooking.committed()!.json();
        await lostPaidBooking.stop();
        const requestCreated = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/booking"
          && response.request().method() === "POST");
        await submitBooking.click();
        const booked = await requestCreated;
        expect(booked.status()).toBe(200);
        expect(booked.request().postDataJSON()).toEqual(lostPaidBooking.submitted());
        expect(await booked.json()).toEqual(originalBookingReceipt);
        const bookingId = ((await booked.json()) as { request: { id: string } }).request.id;
        expect(emailJobs(bookingId, "booking-customer")).toHaveLength(1);
        expect(emailJobs(bookingId, "booking-business")).toHaveLength(1);
        expect(harness.queryJsonRows(`
          select id, status, version from public.workspace_booking_requests
          where workspace_id = '${workspace.id}' and quotation_id = '${paidQuote.id}'
        `)).toMatchObject([{ id: bookingId, status: "pending", version: 1 }]);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "Thank you for accepting your quotation");
        await harness.mailpit.waitForTransactionalEmail(owner.user.email, "Taylor Paid GBP accepted your quotation");
        expect(emailJobs(paidQuote.id, "acceptance-customer")).toMatchObject([
          { revision: 1, provider: "mailpit", state: "captured" },
        ]);
        expect(emailJobs(paidQuote.id, "acceptance-business")).toMatchObject([
          { revision: 1, provider: "mailpit", state: "captured" },
        ]);
        const bookingAcknowledgement = await checkCapturedEmail(bookingId, "booking-customer", 1, "We received your booking request");
        expect(bookingAcknowledgement.Text).toContain("Preferred date:");
        await harness.mailpit.waitForTransactionalEmail(owner.user.email, "New booking request from Taylor Paid GBP");
        expect(emailJobs(bookingId, "booking-customer")).toMatchObject([
          { revision: 1, provider: "mailpit", state: "captured" },
        ]);
        expect(emailJobs(bookingId, "booking-business")).toMatchObject([
          { revision: 1, provider: "mailpit", state: "captured" },
        ]);

        const businessBooking = await openBookingInBrowser(owner.page, bookingId);
        await businessBooking.bookingDetails.getByRole("button", { name: "Date unavailable", exact: true }).click();
        await expect(businessBooking.bookingDetails.getByRole("status")).toHaveText("Date unavailable");
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Let’s find another date" })).toBeVisible();
        await harness.runWorkspaceNotificationBatch(workspace.id);
        const unavailableMail = await checkCapturedEmail(bookingId, "booking-unavailable", 2, "Your preferred booking date is unavailable");
        expect(unavailableMail.Text).toContain("Preferred date:");
        expect(unavailableMail.Text).toContain("Let’s find another date");
        expect(enquiryRows()).toEqual(originalEnquiry);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC015 TC019 RT06: Cross-tenant 404/no-leak, Member 403 -> removal 404, revoked & expired private quotation links @phase4 @e2e @regression @security",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E — Tenant, Role & Token Boundaries",
        requirementId: "RT06,QA01,QA10,QA11,QA17,LM17,QM20,BR18,SP01,SP02",
        scenarioId: "Cross-Tenant 404, Member 403 Matrix, Member Removal Session Revocation, Private Link Revocation & Expiry",
        testCaseId: "IQ-P4-E2E-TC015,IQ-P4-E2E-TC019",
        tags: ["@phase4", "@e2e", "@regression", "@security"],
        expectedResult:
          "Foreign owner receives 404 with zero data leakage; Member receives 403 on restricted routes and 404 immediately after removal while Manager retains access; revoked and expired quotation tokens return 404/409.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "GBP" });
      harness.setWorkspacePlan(workspace.id, "growth");
      const { workspaceB, ownerB } = await provisionTenantPair({});
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        pricing: { base: 15_000, minimum: 15_000, surcharge: 0, discount: 0 },
        conditions: undefined, pricingModel: undefined,
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", rate: 0, required: true, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      const custEmail = syntheticEmail("sec-e2e");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const enqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: crypto.randomUUID(),
          name: "Private Scope Customer",
          email: custEmail,
          consent: true,
          answers: { rooms: "2" },
        });
        expect(enqRes.status()).toBe(201);
        const enquiryId = ((await enqRes.json()) as { receipt: { reference: string } }).receipt.reference;

        const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
          currency: "GBP",
          customerName: "Private Scope Customer",
          customerEmail: custEmail,
        });
        const protectedState = () => harness.queryJsonRows(`
          select
            (select jsonb_agg(to_jsonb(e) order by e.id) from public.workspace_quote_enquiries e where e.workspace_id = '${workspace.id}') as enquiries,
            (select jsonb_agg(to_jsonb(v) order by v.id, v.revision) from public.workspace_quotation_versions v where v.workspace_id = '${workspace.id}') as versions,
            (select jsonb_agg(to_jsonb(a) order by a.quotation_id, a.revision) from public.workspace_quotation_acceptances a where a.workspace_id = '${workspace.id}') as acceptances,
            (select jsonb_agg(to_jsonb(b) order by b.id) from public.workspace_booking_requests b where b.workspace_id = '${workspace.id}') as bookings,
            (select jsonb_agg(to_jsonb(o) order by o.id) from public.workspace_transactional_email_outbox o where o.workspace_id = '${workspace.id}') as outbox,
            (select published_version from public.workspace_quote_forms where workspace_id = '${workspace.id}' and id = '${form.id}') as live_version
        `);
        const protectedBefore = protectedState();
        expect(protectedBefore).toEqual([expect.objectContaining({
          enquiries: [expect.objectContaining({ id: enquiryId, total_cents: 15_000 })],
          versions: [expect.objectContaining({ id: issued.quotationId, revision: 1 })],
          live_version: 1,
        })]);
        expect((await owner.api.getQuotationRecord(workspace.id, issued.quotationId)).status()).toBe(200);
        expect((await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId, 1)).status()).toBe(200);

        // Foreign tenant 404 & no leak
        for (const req of [
          () => ownerB.api.getEnquiries(workspace.id),
          () => ownerB.api.getEnquiryFollowUp(workspace.id, enquiryId),
          () => ownerB.api.getQuotationRecord(workspace.id, issued.quotationId),
          () => ownerB.api.getIssuedQuotationPdf(workspace.id, issued.quotationId, 1),
          () => ownerB.api.getBookings(workspace.id),
          () => ownerB.api.exportData(workspace.id, "enquiries"),
        ]) {
          const res = await req();
          expect(res.status()).toBe(404);
          const body = await res.text();
          expect(body).not.toContain(custEmail);
          expect(body).not.toContain(enquiryId);
        }
        const workspaceLocalBookings = await ownerB.api.getBookings(workspaceB.id);
        expect(workspaceLocalBookings.status()).toBe(200);
        expect(await workspaceLocalBookings.json()).toMatchObject({ requests: [], total: 0 });

        // Member read allowed on enquiries, mutations denied 403
        expect((await member.api.getEnquiryFollowUp(workspace.id, enquiryId)).status()).toBe(200);
        const pausePayload = { action: "pause", form: form.id, lastVersion: 1, publishedVersion: 1 };
        for (const req of [
          () => member.api.getTeam(workspace.id),
          () => member.api.issueManualQuotation(workspace.id, issued.quotationId, 1),
          () => member.api.getIssuedQuotationPdf(workspace.id, issued.quotationId, 1),
          () => member.api.postFormAction(workspace.id, pausePayload),
          () => member.api.exportData(workspace.id, "enquiries"),
          () => member.api.postTransactionalEmail(workspace.id, { quote: issued.quotationId, revision: 1 }),
        ]) {
          const res = await req();
          expect(res.status()).toBe(403);
          expect(await res.text()).not.toContain(custEmail);
        }

        // UI removal immediately revokes member access while Manager retains authorized access
        await owner.page.goto("/app/team");
        const remove = owner.page.getByRole("button", { name: `Remove ${member.user.email}`, exact: true });
        await expect(remove).toBeVisible();
        owner.page.once("dialog", (dialog) => dialog.accept());
        await remove.click();
        await expect(owner.page.getByText("Member removed.", { exact: true })).toBeVisible();
        expect((await member.api.getEnquiryFollowUp(workspace.id, enquiryId)).status()).toBe(404);
        expect((await member.api.postFormAction(workspace.id, pausePayload)).status()).toBe(404);
        expect((await manager.api.getEnquiryFollowUp(workspace.id, enquiryId)).status()).toBe(200);
        expect((await manager.api.getIssuedQuotationPdf(workspace.id, issued.quotationId, 1)).status()).toBe(200);
        expect(protectedState()).toEqual(protectedBefore);

        // True private link expiration denies view (404) & accept (409 expired)
        const expQuote = await createIssuedPrivateQuotation(owner.api, workspace.id, { currency: "GBP" });
        harness.queryScalar(`
          update public.workspace_quotation_share_links
          set expires_at = clock_timestamp() - interval '1 hour',
              view_until = clock_timestamp() - interval '1 hour'
          where workspace_id = '${workspace.id}' and quotation_id = '${expQuote.quotationId}';
        `);
        expect((await anon.api.postPublicQuotationAccess({ token: expQuote.token, action: "view" })).status()).toBe(404);
        const expiredAccept = await anon.api.postPublicQuotationAccess({
          token: expQuote.token,
          action: "accept",
          revision: expQuote.revision,
          totalCents: expQuote.totalCents,
          currency: expQuote.currency,
          acknowledged: true,
        });
        expect([404, 409]).toContain(expiredAccept.status());
        if (expiredAccept.status() === 409) {
          expect(await expiredAccept.json()).toMatchObject({ code: "expired" });
        }

        const issuedBeforeRevocation = protectedState();

        // Revoke the active private link through the owner API; the customer UI must then deny it.
        expect((await owner.api.postQuotationShare(workspace.id, issued.quotationId, {
          action: "revoke",
          generation: issued.generation,
        })).status()).toBe(200);

        await anon.page.goto(`/quotation#${issued.token}`);
        await expect(anon.page.getByRole("status").filter({ hasText: "This quotation link is unavailable." })).toBeVisible();
        expect((await anon.api.postPublicQuotationAccess({ token: issued.token, action: "view" })).status()).toBe(404);

        expect(protectedState()).toEqual(issuedBeforeRevocation);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC004 TC005 TC006 TC007 TC008 TC009 TC020 TC024: Distribution wizard (WordPress/Elementor/Wix/Unknown/Popup/QR) & responsive bounds @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated Distribution & Compatibility E2E",
        requirementId: "RT03,RT08,RT10,IE03,IE11,IE25,IE26,IE30,IE44,IE48,PW01,PW13,SQ09,SQ12,HC06,CE09,ES30,QA16,BR17",
        scenarioId: "Platform Integration Matrix, Popup Switch, QR Persistence & Mobile Viewport Layout",
        testCaseId: "IQ-P4-E2E-TC004,IQ-P4-E2E-TC005,IQ-P4-E2E-TC006,IQ-P4-E2E-TC007,IQ-P4-E2E-TC008,IQ-P4-E2E-TC009,IQ-P4-E2E-TC020,IQ-P4-E2E-TC024",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "WordPress/Elementor/Wix/Unknown integration configurations save and resume cleanly; inline->popup widget switch updates cleanly; SVG QR decodes to hosted URL before/after republish; mobile 320px/390px viewports stay overflow-free.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      harness.setWorkspacePlan(workspace.id, "growth");

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const sharing = new WebsiteIntegrationPage(owner.page);
      const alternative = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const alternativeDraft = await readDraft(owner.api, workspace.id, alternative.id);
      const alternativeTitle = "Second distribution journey quotation";
      const named = await saveDraftPatch(owner.api, workspace.id, alternative.id, alternativeDraft.revision, {
        ...alternativeDraft.configuration,
        title: alternativeTitle,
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
        form: form.id,
        id: wordpressId,
        action: "widget",
        mode: "popup",
        settings: { label: "Get a quote", color: "#14532d", position: "right", style: "text", floating: false },
      });
      expect(widgetPopup.status()).toBe(200);
      expect(await widgetPopup.json()).toMatchObject({ id: wordpressId, widget_mode: "popup" });
      await sharing.goto({ form: form.id });
      await expect(sharing.installationsSection.getByRole("listitem").filter({ hasText: "wordpress.example.com" }))
        .toContainText("Popup quotation");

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
          ...current.configuration,
          title: "Distribution journey version 2",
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

      testInfo.annotations.push({
        type: "partial",
        description:
          "Physical Android/iOS camera QR scanning, live external WordPress.org/Wix hosting and VoiceOver/NVDA audio output remain manual/external (see Release Gate RT09/DEF-02..06).",
      });
    },
  );
});
