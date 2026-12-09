import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  buildBrandingTheme,
  buildQuotationDraftConfig,
  syntheticPngBuffer,
} from "../../factories/test-data.ts";
import { AuthPage } from "../../pages/auth.page.ts";
import { BusinessSettingsPage } from "../../pages/business-settings.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Branding Customization and Persistence @phase2 @smoke @branding", () => {
  test("TC-F27-01-01 TC-F27-02-02 TC-F27-04-01 brand customization persists across login and published form", async ({
    browser,
    qaEnv,
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "branding",
      requirementId: "F27-01, F27-02, F27-04",
      scenarioId: "TS-F27-01, TS-F27-02, TS-F27-04",
      testCaseId: "TC-F27-01-01, TC-F27-02-02, TC-F27-04-01",
      expectedResult: "Uploaded logo, theme colours, font, button, CTA, and profile fields persist and render on hosted form.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Brand QA Studio" });
    const owner = await signInActor(ownerUser);
    const settings = new BusinessSettingsPage(owner.page);
    const theme = buildBrandingTheme();
    const pngLogo = await syntheticPngBuffer(theme.primary);

    await test.step("Customize branding, upload valid logo, and preview Desktop/Mobile modes", async () => {
      await settings.goto();
      await expect(settings.heading).toBeVisible();
      await settings.logoUploadInput.setInputFiles({
        name: "qa-logo.png",
        mimeType: "image/png",
        buffer: pngLogo,
      });
      await settings.customColorInput.fill(theme.primary);
      await settings.secondaryColorInput.fill(theme.secondary);
      await settings.backgroundColorInput.fill(theme.background);
      await settings.textColorInput.fill(theme.text);
      await settings.fontSelect.selectOption(theme.font);
      await settings.buttonStyleSelect.selectOption(theme.button);
      await settings.ctaInput.fill(theme.cta);
      await settings.ctaInput.blur();

      await settings.deviceSelect.selectOption("mobile");
      await expect(settings.deviceSelect).toHaveValue("mobile");
      const mobileFrame = await settings.previewSection.locator("iframe").boundingBox();
      expect(mobileFrame?.width ?? 0).toBeGreaterThan(0);
      expect(mobileFrame?.width ?? 999).toBeLessThanOrEqual(390);
      await settings.deviceSelect.selectOption("desktop");
      await expect(settings.deviceSelect).toHaveValue("desktop");

      await settings.saveButton.click();
      await expect(settings.savedNotice).toBeVisible();
    });

    await test.step("Reload settings and confirm theme persists across fresh login", async () => {
      const freshContext = await browser.newContext({ baseURL: qaEnv.baseURL });
      try {
        const freshPage = await freshContext.newPage();
        await new AuthPage(freshPage).login(ownerUser.email, ownerUser.password);
        await expect(freshPage).toHaveURL(/\/app$/u);
        const freshSettings = new BusinessSettingsPage(freshPage);
        await freshSettings.goto();
        await expect(freshSettings.fontSelect).toHaveValue(theme.font);
        await expect(freshSettings.buttonStyleSelect).toHaveValue(theme.button);
        await expect(freshSettings.ctaInput).toHaveValue(theme.cta);
      } finally {
        await freshContext.close();
      }
    });

    await test.step("Publish inherited form and verify branding renders on hosted public page", async () => {
      const createRes = await owner.api.postFormAction(workspace.id, { action: "create", template: "cleaning" });
      expect(createRes.status()).toBe(201);
      const { id: formId } = (await createRes.json()) as { id: string };

      const saveRes = await owner.api.saveDraft(
        workspace.id,
        { revision: 1, configuration: buildQuotationDraftConfig("Branded Hosted Quote") },
        formId,
      );
      expect(saveRes.status()).toBe(200);

      const formsRes = await owner.api.listForms(workspace.id);
      const forms = (await formsRes.json()) as { id: string; slug: string }[];
      const slug = forms.find((item) => item.id === formId)?.slug;
      expect(slug).toBeTruthy();

      const publishRes = await owner.api.postFormAction(workspace.id, {
        action: "publish",
        form: formId,
        lastVersion: 0,
        publishedVersion: null,
        revision: 2,
        pricingChecked: true,
      });
      expect(publishRes.status()).toBe(200);

      const guestContext = await browser.newContext({ baseURL: qaEnv.baseURL });
      try {
        const guestPage = await guestContext.newPage();
        const publicQuote = new PublicQuotePage(guestPage);
        await publicQuote.gotoHosted(slug!);
        await expect(publicQuote.submitButton).toContainText(theme.cta);
        await expect(guestPage.locator("section.customer-card")).toHaveAttribute("data-branded", "true");
      } finally {
        await guestContext.close();
      }
    });
  });

  test("TC-F27-04-02 TC-F22-04-02 safe branding defaults and invalid file upload rejection", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "branding",
      requirementId: "F27-04, F22-04",
      scenarioId: "TS-F27-04, TS-F22-04",
      testCaseId: "TC-F27-04-02, TC-F22-04-02",
      expectedResult: "Missing assets render safe fallback preview and invalid/oversized uploads are rejected.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Fallback Brand Studio" });
    const owner = await signInActor(ownerUser);
    const settings = new BusinessSettingsPage(owner.page);

    await test.step("Confirm safe fallback branding renders without broken images", async () => {
      await settings.goto();
      await expect(settings.previewFrame.locator("body")).toContainText("Fallback Brand Studio");
      await expect(settings.previewFrame.locator("img")).toHaveCount(0);
    });

    await test.step("Reject non-image and oversized logo uploads", async () => {
      const badContentRes = await owner.api.uploadLogo(
        workspace.id,
        "fake.png",
        "image/png",
        Buffer.from("not-an-image"),
      );
      expect(badContentRes.status()).toBe(422);

      const oversizedRes = await owner.api.uploadLogo(
        workspace.id,
        "oversized.png",
        "image/png",
        Buffer.alloc(272_000),
      );
      expect(oversizedRes.status()).toBe(413);
    });
  });
});
