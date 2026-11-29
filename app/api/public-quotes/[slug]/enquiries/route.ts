import { enquiryEstimate } from "../../../../../src/domain/quote-enquiry";
import { publishedSlug } from "../../../../../src/domain/quote-publication";
import { enquirySubmission, submitQuoteEnquiry } from "../../../../../src/server/quote-enquiries";
import { readPublishedQuote } from "../../../../../src/server/quote-publications";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, json } from "../../../../../src/server/workspaces";

const unavailable = () => json({ error: "This quotation is no longer available. Ask the business for its current link." }, 404);

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { slug } = await params;
    if (!publishedSlug.test(slug)) return unavailable();
    const submission = enquirySubmission(await readJsonObject(request, 16 * 1024));
    if (!submission) return json({ error: "Check your contact details and confirm you want to share them." }, 400);
    const publication = await readPublishedQuote(slug);
    let snapshot = null;
    if (publication?.version === submission.version) {
      if (submission.marketingConsent && !publication.quote.experience?.marketingOptIn) return json({ error: "Marketing consent is unavailable on this form." }, 422);
      let issue: { fieldId: string; error: string } | undefined;
      snapshot = enquiryEstimate(publication.quote, submission.answers, (fieldId, message) => {
        const label = publication.quote.fields.find((field) => field.id === fieldId)?.label;
        issue = { fieldId, error: label ? label + ". " + message : message };
      });
      if (!snapshot) return json(issue ?? { error: "Check your answers before sending this enquiry." }, 422);
      if (submission.marketingConsent) snapshot.answers.push({ fieldId: "__marketing", label: "Optional marketing consent", value: true, displayValue: "Yes" });
    }
    const { data, error, formalQuotationUrl } = await submitQuoteEnquiry(slug, submission, snapshot);
    if (error || !data) return failed(503);
    switch (data.status) {
      case "saved":
      case "duplicate":
        return json({ receipt: { reference: data.reference, totalCents: data.totalCents, currency: data.currency,
          ...(data.estimate && { estimate: data.estimate }),
          ...(formalQuotationUrl && { formalQuotationUrl }) } },
          data.status === "saved" ? 201 : 200);
      case "unavailable":
        return unavailable();
      case "stale": {
        const active = await readPublishedQuote(slug);
        return active ? json({ code: "stale", publication: { quote: active.quote, version: active.version },
          error: "The business updated this quote. Review the new estimate before sending your enquiry." }, 409) : unavailable();
      }
      case "submission-conflict":
        return json({ code: "submission-conflict", error: "This submission reference was already used for different details." }, 409);
      case "rate-limited":
        return json({ error: "Too many enquiries from this email. Wait a minute and try again." }, 429);
      default:
        return failed(503);
    }
  } catch {
    return failed(503);
  }
}
