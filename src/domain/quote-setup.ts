export const quoteSetupChecks = ["pricing", "share", "enquiry"] as const;
export type QuoteSetupCheck = typeof quoteSetupChecks[number];
export type QuoteSetupChecks = Partial<Record<QuoteSetupCheck, number>>;

export function isQuoteSetupCheck(value: unknown): value is QuoteSetupCheck {
  return quoteSetupChecks.some((check) => check === value);
}

export function quoteSetupProgress(draftRevision: number, publishedVersion: number | null, checks: QuoteSetupChecks) {
  return {
    workspace: true,
    template: draftRevision > 0,
    // Publishing already requires pricing review and independent server validation.
    pricing: publishedVersion !== null || (draftRevision > 0 && checks.pricing === draftRevision),
    publish: publishedVersion !== null,
    share: publishedVersion !== null && checks.share === publishedVersion,
    enquiry: publishedVersion !== null && checks.enquiry === publishedVersion,
  };
}
