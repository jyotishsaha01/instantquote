import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  buildManualQuotationPayload,
  buildQuotationDraftConfig,
  syntheticEmail,
  uniqueNonce,
} from "../../factories/test-data.ts";
import { DashboardPage } from "../../pages/dashboard.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { QuotationsPage } from "../../pages/quotations.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Quotation Data Persistence and Guest Flow @phase2 @smoke @regression", () => {
  test("TC-F29-01-01 TC-F29-03-01 TC-F29-02-01 manual quotation autosave persists independently of browser storage", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "quotations",
      requirementId: "F29-01, F29-02, F29-03",
      scenarioId: "TS-F29-01, TS-F29-02, TS-F29-03",
      testCaseId: "TC-F29-01-01, TC-F29-03-01, TC-F29-02-01",
      expectedResult: "Manual quotation autosaves to Supabase, survives clearing browser storage, and issues cleanly.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Quotes QA Studio" });
    const owner = await signInActor(ownerUser);
    const quotations = new QuotationsPage(owner.page);
    const payload = buildManualQuotationPayload(workspace.currency);

    await test.step("Create manual quotation draft and confirm debounced autosave", async () => {
      await quotations.goto();
      await expect(quotations.heading).toBeVisible();
      await quotations.newQuotationButton.click();
      await quotations.titleInput.fill(payload.title);
      await quotations.customerNameInput.fill(payload.customerName);
      await quotations.customerEmailInput.fill(payload.customerEmail);
      await quotations.itemDescriptionInput.fill(payload.items[0].label);
      await quotations.itemQuantityInput.fill(String(payload.items[0].quantity));
      await quotations.itemUnitPriceInput.fill("100.00");
      await quotations.validThroughInput.fill(payload.validUntil);
      await expect(quotations.autosaveStatus).toHaveText("Draft saved.");
    });

    await test.step("Clear browser storage, reload, and verify draft persists from Supabase", async () => {
      await owner.page.evaluate(() => {
        window.localStorage.clear();
        window.sessionStorage.clear();
      });
      await owner.page.reload();
      await expect(owner.page.getByText(payload.title)).toBeVisible();
      await owner.page.getByRole("button", { name: "Resume draft" }).click();
      await expect(quotations.titleInput).toHaveValue(payload.title);
      await expect(quotations.customerNameInput).toHaveValue(payload.customerName);
    });

    await test.step("Issue formal quotation and verify issued snapshot state", async () => {
      await quotations.reviewButton.click();
      await quotations.issueButton.click();
      await expect(owner.page.getByRole("button", { name: "All quotations" })).toBeVisible();
      await quotations.backToListButton.click();
      await expect(owner.page.getByText(payload.title)).toBeVisible();
      await expect(owner.page.getByText(/Issued ·/u)).toBeVisible();
    });
  });

  test("TC-F23-06-02 guest submits public quotation without account and updates workspace count", async ({
    browser,
    qaEnv,
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "quotations",
      requirementId: "F23-06",
      scenarioId: "TS-F23-06",
      testCaseId: "TC-F23-06-02",
      expectedResult: "Unauthenticated guest submits hosted quotation enquiry and workspace dashboard count increments.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Public Quote QA Studio" });
    const owner = await signInActor(ownerUser);

    const createRes = await owner.api.postFormAction(workspace.id, { action: "create", template: "cleaning" });
    expect(createRes.status()).toBe(201);
    const { id: formId } = (await createRes.json()) as { id: string };
    const draftRes = await owner.api.saveDraft(
      workspace.id,
      { revision: 1, configuration: buildQuotationDraftConfig(`Guest Form ${uniqueNonce("gf")}`) },
      formId,
    );
    expect(draftRes.status()).toBe(200);
    const forms = (await (await owner.api.listForms(workspace.id)).json()) as { id: string; slug: string }[];
    const slug = forms.find((item) => item.id === formId)!.slug;
    const publishRes = await owner.api.postFormAction(workspace.id, {
      action: "publish",
      form: formId,
      lastVersion: 0,
      publishedVersion: null,
      revision: 2,
      pricingChecked: true,
    });
    expect(publishRes.status()).toBe(200);

    await test.step("Anonymous visitor submits hosted quotation enquiry", async () => {
      const guestContext = await browser.newContext({ baseURL: qaEnv.baseURL });
      try {
        const guestPage = await guestContext.newPage();
        const publicQuote = new PublicQuotePage(guestPage);
        await publicQuote.gotoHosted(slug);
        const submitted = guestPage.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/public-quotes/${slug}/enquiries` && response.request().method() === "POST");
        await publicQuote.submitEnquiry("Taylor Guest", syntheticEmail("guest"));
        const response = await submitted;
        expect(response.status()).toBe(201);
        const { receipt: { reference } } = await response.json() as { receipt: { reference: string } };
        await expect(publicQuote.receiptHeading).toBeVisible();
        expect(reference).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu);
        await expect(publicQuote.referenceText).toHaveText(reference);
      } finally {
        await guestContext.close();
      }
    });

    await test.step("Owner dashboard reflects the new live enquiry", async () => {
      const dashboard = new DashboardPage(owner.page);
      await dashboard.goto();
      await expect(dashboard.metricValue("Customer enquiries")).toHaveText("1");
      await expect(owner.page.getByText("Taylor Guest")).toBeVisible();
    });
  });
});
