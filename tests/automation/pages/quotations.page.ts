import type { Locator, Page } from "@playwright/test";

export class QuotationsPage {
  readonly heading: Locator;
  readonly newQuotationButton: Locator;
  readonly titleInput: Locator;
  readonly customerNameInput: Locator;
  readonly customerEmailInput: Locator;
  readonly itemDescriptionInput: Locator;
  readonly itemQuantityInput: Locator;
  readonly itemUnitPriceInput: Locator;
  readonly validThroughInput: Locator;
  readonly termsInput: Locator;
  readonly saveDraftButton: Locator;
  readonly reviewButton: Locator;
  readonly issueButton: Locator;
  readonly autosaveStatus: Locator;
  readonly backToListButton: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole("heading", { level: 1, name: "Quotation management" });
    this.newQuotationButton = page.getByRole("button", { name: "New quotation" });
    this.titleInput = page.getByLabel("Quotation title");
    this.customerNameInput = page.getByLabel("Customer name");
    this.customerEmailInput = page.getByLabel("Customer email (optional)");
    this.itemDescriptionInput = page.getByLabel("Item 1 description");
    this.itemQuantityInput = page.getByLabel("Item 1 quantity");
    this.itemUnitPriceInput = page.getByLabel("Item 1 unit price");
    this.validThroughInput = page.getByLabel("Valid through");
    this.termsInput = page.getByLabel("Terms (optional)");
    this.saveDraftButton = page.getByRole("button", { name: /Save draft|Retry save/u });
    this.reviewButton = page.getByRole("button", { name: "Review quotation" });
    this.issueButton = page.getByRole("button", { name: "Approve and issue" });
    this.autosaveStatus = page.locator("form[aria-label='Prepare quotation'] p[role='status']");
    this.backToListButton = page.getByRole("button", { name: "All quotations" });
  }

  async goto(): Promise<void> {
    await this.page.goto("/app/quotations");
  }
}
