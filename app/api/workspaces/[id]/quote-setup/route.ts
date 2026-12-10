import { enquiryEstimate } from "../../../../../src/domain/quote-enquiry";
import { isQuoteSetupCheck } from "../../../../../src/domain/quote-setup";
import { readQuoteDraft } from "../../../../../src/server/quote-drafts";
import { enquirySubmission } from "../../../../../src/server/quote-enquiries";
import { readPublishedQuote } from "../../../../../src/server/quote-publications";
import { quoteFromSavedDraft, recordQuoteSetupCheck } from "../../../../../src/server/quote-setup";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { asProfile, failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 16 * 1024);
    if (!input || Object.keys(input).some((key) => !["action", "form", "version", "answers"].includes(key))) return failed(400);
    const { action, form, version, answers } = input;
    if (!isQuoteSetupCheck(action) || typeof form !== "string" || !workspaceIdFormat.test(form)
      || typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 2_147_483_647
      || (action === "share" && answers !== undefined)) return failed(400);

    const { data: record, error: lookupError } = await access.supabase.from("workspace_quote_forms")
      .select("slug,published_version").eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
    if (lookupError) throw lookupError;
    if (!record) return failed(404);
    const stale = () => json({ error: "This form changed. Reload this page to use the latest version." }, 409);
    let estimate;
    if (action !== "share") {
      // Use the public enquiry validator with fixed synthetic contact details. Only the version of the completed check is stored.
      const submission = enquirySubmission({ version, submissionKey: form, name: "Setup test",
        email: "setup-test@example.com", answers, consent: true });
      if (!submission) return failed(400);
      const draft = action === "pricing" ? await readQuoteDraft(access.supabase, access.row.id, form) : null;
      const publication = action === "enquiry" && record.published_version === version ? await readPublishedQuote(record.slug) : null;
      const quote = draft?.revision === version ? quoteFromSavedDraft(draft, asProfile(access.row))
        : publication?.version === version ? publication.quote : null;
      if (!quote) return stale();
      const estimateSnapshot = enquiryEstimate(quote, submission.answers);
      if (!estimateSnapshot) return json({ error: "Check your answers before running this test." }, 422);
      estimate = { totalCents: estimateSnapshot.totalCents, currency: quote.currency, estimate: estimateSnapshot.estimate };
    }

    const { data, error } = await recordQuoteSetupCheck(access.row.id, access.user.id, form, action, version);
    if (error) throw error;
    if (data === "forbidden") return failed(403);
    if (data === "stale") return stale();
    return data === "saved" ? json({ complete: true, estimate }) : failed(503);
  } catch {
    return failed(503);
  }
}
