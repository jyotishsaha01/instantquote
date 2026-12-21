import type { Locator, Page } from "@playwright/test";

export class CustomerConversionPage {
  readonly titleHeading: Locator;
  readonly itemizedPricingRegion: Locator;
  readonly acceptButton: Locator;
  readonly downloadPdfButton: Locator;
  readonly contactHeading: Locator;
  readonly acceptedBadge: Locator;
  readonly bookingInviteCard: Locator;
  readonly requestBookingButton: Locator;
  readonly bookingDateField: Locator;
  readonly bookingTimeField: Locator;
  readonly bookingNotesField: Locator;
  readonly submitBookingButton: Locator;
  readonly bookingPendingStatus: Locator;
  readonly bookingConfirmedStatus: Locator;
  readonly availabilityDisclosure: Locator;
  readonly prohibitedActionButtons: Locator;

  constructor(private readonly page: Page) {
    this.titleHeading = page.locator("#customer-quotation-title");
    this.itemizedPricingRegion = page.getByLabel("Itemized pricing");
    this.acceptButton = page.getByRole("button", { name: /Accept quotation/iu });
    this.downloadPdfButton = page.getByRole("button", { name: /Download PDF/iu }).or(
      page.getByRole("link", { name: /Download PDF/iu }),
    );
    this.contactHeading = page.locator("#quote-contact-heading");
    this.acceptedBadge = page.locator(".quotation-accepted-badge, [data-accepted-badge], .accepted-badge");
    this.bookingInviteCard = page.locator(".booking-request-invite, [data-booking-invite]");
    this.requestBookingButton = page.getByRole("button", { name: /Request booking|Book a time/iu });
    this.bookingDateField = page.getByLabel(/Preferred date|Booking date/iu);
    this.bookingTimeField = page.getByLabel(/Preferred time|Booking time/iu);
    this.bookingNotesField = page.getByLabel(/Booking notes|Additional details/iu);
    this.submitBookingButton = page.getByRole("button", { name: /Submit booking request|Send booking request/iu });
    this.bookingPendingStatus = page.locator(".booking-status-pending, [data-booking-status='pending']");
    this.bookingConfirmedStatus = page.locator(".booking-status-confirmed, [data-booking-status='confirmed']");
    this.availabilityDisclosure = page.locator(".booking-disclaimer, .availability-disclaimer, p.estimate-note");
    this.prohibitedActionButtons = page.getByRole("button", {
      name: /Reject|Decline|Counteroffer|Request change|Pay now|Checkout/iu,
    });
  }

  async gotoQuotation(token: string): Promise<void> {
    await this.page.goto(`/quotation#${encodeURIComponent(token)}`);
  }
}
