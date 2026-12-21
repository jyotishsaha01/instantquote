import type { Frame, Locator, Page } from "@playwright/test";

export class PublicQuotePage {
  readonly continueButton: Locator;
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly phoneInput: Locator;
  readonly notesInput: Locator;
  readonly consentCheckbox: Locator;
  readonly marketingOptInCheckbox: Locator;
  readonly submitButton: Locator;
  readonly receiptHeading: Locator;
  readonly referenceText: Locator;
  readonly stepIndicators: Locator;
  readonly validationErrors: Locator;

  constructor(private readonly page: Page | Frame) {
    this.continueButton = page.getByRole("button", { name: "Continue", exact: true });
    this.nameInput = page.getByLabel("Your name");
    this.emailInput = page.getByLabel("Email address");
    this.phoneInput = page.getByLabel("Phone number");
    this.notesInput = page.getByLabel("Project notes or questions").or(page.getByLabel("Notes"));
    this.consentCheckbox = page.getByLabel("I agree to share my details for this enquiry");
    this.marketingOptInCheckbox = page.getByLabel(/I'd like to receive relevant updates/iu).or(
      page.getByLabel(/marketing/iu),
    );
    this.submitButton = page.locator("form.customer-form button[type='submit']");
    this.receiptHeading = page.getByRole("heading", { level: 2, name: /^Thank you,/u });
    this.referenceText = page.locator(".enquiry-reference");
    this.stepIndicators = page.locator('ol.enquiry-steps[aria-label="Enquiry progress"] li');
    this.validationErrors = page.locator("[role='alert'], .field-error, :invalid");
  }

  async gotoHosted(slug: string): Promise<void> {
    await this.page.goto(`/quote/${slug}`);
  }

  async gotoEmbed(slug: string): Promise<void> {
    await this.page.goto(`/embed/${slug}`);
  }

  async submitEnquiry(
    name: string,
    email: string,
    options?: {
      phone?: string;
      notes?: string;
      marketingOptIn?: boolean;
    },
  ): Promise<void> {
    if (await this.continueButton.isVisible()) await this.continueButton.click();
    await this.nameInput.fill(name);
    await this.emailInput.fill(email);
    if (options?.phone && (await this.phoneInput.isVisible())) {
      await this.phoneInput.fill(options.phone);
    }
    if (options?.notes && (await this.notesInput.isVisible())) {
      await this.notesInput.fill(options.notes);
    }
    if (options?.marketingOptIn && (await this.marketingOptInCheckbox.isVisible())) {
      await this.marketingOptInCheckbox.check();
    }
    await this.consentCheckbox.check();
    await this.submitButton.click();
  }
}
