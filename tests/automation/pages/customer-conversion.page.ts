import type { Locator, Page } from "@playwright/test";

export class CustomerConversionPage {
  readonly titleHeading: Locator;
  readonly itemizedPricingRegion: Locator;
  readonly acceptButton: Locator;
  readonly downloadPdfButton: Locator;
  readonly contactHeading: Locator;

  constructor(private readonly page: Page) {
    this.titleHeading = page.locator("#customer-quotation-title");
    this.itemizedPricingRegion = page.getByLabel("Itemized pricing");
    this.acceptButton = page.getByRole("button", { name: /Accept quotation/iu });
    this.downloadPdfButton = page.getByRole("button", { name: /Download PDF/iu }).or(
      page.getByRole("link", { name: /Download PDF/iu }),
    );
    this.contactHeading = page.locator("#quote-contact-heading");
  }

  async gotoQuotation(token: string): Promise<void> {
    await this.page.goto(`/quotation?token=${encodeURIComponent(token)}`);
  }
}
