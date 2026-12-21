import type { Locator, Page } from "@playwright/test";

export class WebsiteIntegrationPage {
  readonly heading: Locator;
  readonly installationsSection: Locator;
  readonly shareSection: Locator;
  readonly checkHealthButton: Locator;
  readonly popupPreviewRegion: Locator;
  readonly hostedLinkHeading: Locator;
  readonly qrHeading: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator("#integration-heading");
    this.installationsSection = page.getByLabel("Website installations");
    this.shareSection = page.getByLabel("Quotation sharing");
    this.checkHealthButton = page.getByRole("button", { name: /^(?:Check my integration|Check again)$/iu });
    this.popupPreviewRegion = page.getByLabel("Preview size");
    this.hostedLinkHeading = page.getByRole("heading", { name: "Your quotation link" }).first();
    this.qrHeading = page.getByRole("heading", { name: "Scan to get a quote" });
  }

  async goto(query?: { form?: string; share?: boolean; health?: boolean }): Promise<void> {
    const params = new URLSearchParams();
    if (query?.form) params.set("form", query.form);
    if (query?.share) params.set("share", "1");
    if (query?.health) params.set("health", "1");
    const suffix = params.toString() ? `?${params.toString()}` : "";
    await this.page.goto(`/app/integration${suffix}`);
  }
}
