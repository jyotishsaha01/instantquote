import type { Locator, Page } from "@playwright/test";

export class NotificationsAnalyticsPage {
  readonly bookingsHeading: Locator;
  readonly bookingsList: Locator;
  readonly bookingDetails: Locator;
  readonly bookingHistory: Locator;
  readonly emailsHeading: Locator;
  readonly emailDeliverySection: Locator;
  readonly analyticsHeading: Locator;
  readonly performanceSummary: Locator;
  readonly sourcesSection: Locator;

  constructor(private readonly page: Page) {
    this.bookingsHeading = page.getByRole("heading", { level: 1, name: "Booking requests" });
    this.bookingsList = page.getByLabel("Booking list");
    this.bookingDetails = page.getByLabel("Booking details");
    this.bookingHistory = page.getByLabel("Booking history");
    this.emailsHeading = page.getByRole("heading", { level: 1, name: "Email notifications" });
    this.emailDeliverySection = page.getByLabel("Quotation email delivery");
    this.analyticsHeading = page.getByRole("heading", { level: 1, name: "Business performance" });
    this.performanceSummary = page.getByLabel("Performance summary");
    this.sourcesSection = page.getByLabel("Enquiries by source");
  }

  async gotoBookings(): Promise<void> {
    await this.page.goto("/app/bookings");
  }

  async gotoQuotationEmails(): Promise<void> {
    await this.page.goto("/app/quotation-emails");
  }

  async gotoAnalytics(): Promise<void> {
    await this.page.goto("/app/conversion");
  }
}
