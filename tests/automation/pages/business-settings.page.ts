import type { Locator, Page } from "@playwright/test";

export class BusinessSettingsPage {
  readonly heading: Locator;
  readonly businessNameInput: Locator;
  readonly logoUploadInput: Locator;
  readonly customColorInput: Locator;
  readonly secondaryColorInput: Locator;
  readonly backgroundColorInput: Locator;
  readonly textColorInput: Locator;
  readonly fontSelect: Locator;
  readonly buttonStyleSelect: Locator;
  readonly ctaInput: Locator;
  readonly saveButton: Locator;
  readonly savedNotice: Locator;
  readonly previewSection: Locator;
  readonly desktopPreviewButton: Locator;
  readonly mobilePreviewButton: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole("heading", { level: 1, name: "Business settings" });
    this.businessNameInput = page.getByLabel("Business name");
    this.logoUploadInput = page.getByLabel("Upload logo");
    this.customColorInput = page.getByLabel("Custom brand colour");
    this.secondaryColorInput = page.getByLabel("Secondary colour");
    this.backgroundColorInput = page.getByLabel("Background colour");
    this.textColorInput = page.getByLabel("Text colour");
    this.fontSelect = page.getByLabel("Font");
    this.buttonStyleSelect = page.getByLabel("Button style");
    this.ctaInput = page.getByLabel("Enquiry button text");
    this.saveButton = page.getByRole("button", { name: "Save business profile" });
    this.savedNotice = page.getByRole("status").filter({ hasText: "Business profile saved." });
    this.previewSection = page.getByRole("region", { name: "Customer preview" });
    this.desktopPreviewButton = this.previewSection.getByRole("button", { name: "Desktop" });
    this.mobilePreviewButton = this.previewSection.getByRole("button", { name: "Mobile" });
  }

  async goto(): Promise<void> {
    await this.page.goto("/app/settings");
  }
}
