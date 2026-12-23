import { enquiryContactIssue, enquiryContactSettings, enquiryEstimate } from "../../../../../src/domain/quote-enquiry";
import { groupPrefix } from "../../../../../src/domain/pricing-library";
import { activeTip, tipAnswer } from "../../../../../src/domain/pricing-model";
import { resolveQuoteConditions } from "../../../../../src/domain/quote-conditions";
import { publishedSlug } from "../../../../../src/domain/quote-publication";
import { attributedSource, excludedAnalyticsRequest } from "../../../../../src/server/quote-attribution";
import { enquirySubmission, submitQuoteEnquiry } from "../../../../../src/server/quote-enquiries";
import { readPublishedQuote, readUnavailableQuote } from "../../../../../src/server/quote-publications";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { currentAccount, failed, json } from "../../../../../src/server/workspaces";

async function unavailable(slug: string) {
  const settings = await readUnavailableQuote(slug).catch(() => undefined);
  return json({ code: "unavailable", unavailable: settings, error: "This quotation is currently unavailable." }, 404);
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { slug } = await params;
    if (!publishedSlug.test(slug)) return unavailable(slug);
    let contactIssue: ReturnType<typeof enquiryContactIssue>;
    const input = await readJsonObject(request, 16 * 1024);
    const submission = enquirySubmission(input, (issue) => { contactIssue = issue; });
    if (!submission) return json(contactIssue ? { contactField: contactIssue.fieldId, error: contactIssue.error } : { error: "Check your contact details and confirm you want to share them." }, 400);
    const publication = await readPublishedQuote(slug);
    let snapshot = null;
    if (publication?.version === submission.version) {
      if (submission.marketingConsent && !publication.quote.experience?.marketingOptIn) return json({ error: "Marketing consent is unavailable on this form." }, 422);
      const quote = publication.quote;
      const invalidContact = enquiryContactIssue(submission, enquiryContactSettings(quote.experience, quote.fields));
      if (invalidContact) return json({ contactField: invalidContact.fieldId, error: invalidContact.error }, 422);
      const resolved = resolveQuoteConditions(quote, submission.answers);
      if (quote.conditions || quote.fields.some(({ when, settings }) =>
        when || settings?.serviceAddressFor || settings?.pricingInputFor)) {
        const available = new Set(resolved.fields.filter(({ kind }) => kind !== "content").map(({ id }) => id));
        for (const rule of quote.pricingModel?.library?.rules ?? []) {
          if (rule.enabled && rule.capability === "PC28" && resolved.allowsRule(rule.id)) available.add(groupPrefix + rule.id);
        }
        if (activeTip(quote.pricingModel) && (!resolved.outcomes || resolved.outcomes.outcome === "exact")) available.add(tipAnswer);
        if (Object.keys(submission.answers).some((id) => !available.has(id))) {
          return json({ error: "Some answers are no longer applicable. Check the current form and try again." }, 422);
        }
      }
      let issue: { fieldId: string; error: string } | undefined;
      snapshot = enquiryEstimate(quote, submission.answers, (fieldId, message) => {
        const label = quote.fields.find((field) => field.id === fieldId)?.label;
        issue = { fieldId, error: label ? label + ". " + message : message };
      }, resolved);
      if (!snapshot) return json(issue ?? { error: "Check your answers before sending this enquiry." }, 422);
      if (submission.marketingConsent) snapshot.answers.push({ fieldId: "__marketing", label: "Optional marketing consent", value: true, displayValue: "Yes" });
    }
    const account = snapshot && request.headers.has("cookie") ? await currentAccount().catch(() => null) : null;
    const { data, error, formalQuotationUrl } = await submitQuoteEnquiry(slug, submission, snapshot, {
      source: attributedSource(slug, input?.attribution),
      excluded: excludedAnalyticsRequest(request),
      actorId: account?.user.id,
    });
    if (error || !data) return failed(503);
    switch (data.status) {
      case "saved":
      case "duplicate":
        return json({ receipt: { reference: data.reference, totalCents: data.totalCents, currency: data.currency,
          ...(data.estimate && { estimate: data.estimate }),
          ...(formalQuotationUrl && { formalQuotationUrl }) } },
          data.status === "saved" ? 201 : 200);
      case "unavailable":
        return unavailable(slug);
      case "stale": {
        const active = await readPublishedQuote(slug);
        return active ? json({ code: "stale", publication: { quote: active.quote, version: active.version },
          error: "The business updated this quote. Review the new estimate before sending your enquiry." }, 409) : unavailable(slug);
      }
      case "submission-conflict":
        return json({ code: "submission-conflict", error: "This submission reference was already used for different details." }, 409);
      case "rate-limited":
        return json({ error: "Too many enquiries with these contact details. Wait a minute and try again." }, 429);
      default:
        return failed(503);
    }
  } catch {
    return failed(503);
  }
}
