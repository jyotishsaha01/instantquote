import type { Frame, Locator, Page } from "@playwright/test";

export class PublicQuotePage {
  readonly continueButton: Locator;
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly consentCheckbox: Locator;
  readonly submitButton: Locator;
  readonly receiptHeading: Locator;
  readonly referenceText: Locator;

  constructor(private readonly page: Page | Frame) {
    this.continueButton = page.getByRole("button", { name: "Continue", exact: true });
    this.nameInput = page.getByLabel("Your name");
    this.emailInput = page.getByLabel("Email address");
    this.consentCheckbox = page.getByLabel("I agree to share my details for this enquiry");
    this.submitButton = page.locator("form.customer-form button[type='submit']");
    this.receiptHeading = page.getByRole("heading", { level: 2, name: /^Thank you,/u });
    this.referenceText = page.locator(".enquiry-reference");
  }

  async gotoHosted(slug: string): Promise<void> {
    await this.page.goto(`/quote/${slug}`);
  }

  async gotoEmbed(slug: string): Promise<void> {
    await this.page.goto(`/embed/${slug}`);
  }

  async submitEnquiry(name: string, email: string): Promise<void> {
    if (await this.continueButton.isVisible()) await this.continueButton.click();
    await this.nameInput.fill(name);
    await this.emailInput.fill(email);
    await this.consentCheckbox.check();
    await this.submitButton.click();
  }
}
