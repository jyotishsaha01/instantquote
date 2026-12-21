import type { Locator, Page } from "@playwright/test";

export class LeadsAndQuotationsPage {
  readonly leadsHeading: Locator;
  readonly leadSummary: Locator;
  readonly leadList: Locator;
  readonly leadSearchInput: Locator;
  readonly leadStatusFilter: Locator;
  readonly leadSourceFilter: Locator;
  readonly leadSortSelect: Locator;
  readonly exportCsvLink: Locator;

  constructor(private readonly page: Page) {
    this.leadsHeading = page.getByRole("heading", { level: 1, name: "Customer enquiries" });
    this.leadSummary = page.getByLabel("Workspace enquiry summary");
    this.leadList = page.getByLabel("Customer enquiry list");
    this.leadSearchInput = page.getByLabel("Search customer enquiries");
    this.leadStatusFilter = page.getByLabel("Filter by status");
    this.leadSourceFilter = page.getByLabel("Filter by source");
    this.leadSortSelect = page.getByLabel("Sort enquiries");
    this.exportCsvLink = page.getByRole("link", { name: /Export CSV/iu });
  }

  async gotoLeads(): Promise<void> {
    await this.page.goto("/app/leads");
  }

  async gotoQuotations(): Promise<void> {
    await this.page.goto("/app/quotations");
  }
}
