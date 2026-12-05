import { productEmailDefault } from "../../../../../src/server/product-catalogue";
import { defaultQuotationValidity } from "../../../../../src/domain/business-profile";
import { customerQuote } from "../../../../../src/domain/customer-quote";
import type { FormalQuotation } from "../../../../../src/domain/formal-quotation";
import { draftConfiguration, type DraftConfiguration } from "../../../../../src/domain/quote-draft";
import { enquiryEstimate, enquiryText } from "../../../../../src/domain/quote-enquiry";
import { previewContact } from "../../../../../src/domain/quote-preview";
import { publicationError } from "../../../../../src/domain/quote-publication";
import { issuedQuotationEmailValues, renderQuotationEmail } from "../../../../../src/domain/quotation-email-template";
import type { Answers, Quote } from "../../../../../src/domain/quote";
import { downloadQuotationImage } from "../../../../../src/server/formal-quotations";
import { readHistoricalQuote, readPublishedQuote } from "../../../../../src/server/quote-publications";
import { quoteFromSavedDraft } from "../../../../../src/server/quote-setup";
import { reserveQuotationPreview } from "../../../../../src/server/quotation-pdf-limit";
import { renderQuotationPdf, UnsupportedQuotationGlyphs } from "../../../../../src/server/quotation-pdf";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { asProfile, failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
type Access = Extract<Awaited<ReturnType<typeof workspaceAccess>>, { status: 200 }>;

async function publishedPreview(access: Access, form: string) {
  const { data, error } = await access.supabase.from("workspace_quote_forms").select("slug,published_version")
    .eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
  if (error) throw error;
  if (!data?.published_version) return null;
  const published = await readPublishedQuote(data.slug);
  return published?.version === data.published_version ? published : null;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const form = query.get("form");
    const version = query.get("version");
    const image = query.get("image");
    if (!form || !workspaceIdFormat.test(form) || image !== null && image !== "logo" && image !== "cover") return failed(400);
    if (version !== null) {
      if (!/^[1-9][0-9]{0,9}$/.test(version) || Number(version) >= 2_147_483_647) return failed(400);
      const historical = await readHistoricalQuote(access.supabase, access.row.id, form, Number(version));
      if (!historical) return failed(404);
      if (image) {
        const path = image === "logo" ? historical.logoPath : historical.coverPath;
        const asset = path ? await downloadQuotationImage(access.row.id, path, image) : null;
        return asset ? new Response(asset, { headers: {
          "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        } }) : failed(404);
      }
      return json({ quote: historical.quote, version: historical.version });
    }
    if (image) return failed(400);
    const published = await publishedPreview(access, form);
    return published ? json({ quote: published.quote, version: published.version }) : failed(404);
  } catch {
    return failed(503);
  }
}

function previewAnswers(value: unknown): Answers | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > 20 || entries.some(([id, answer]) => !/^[A-Za-z0-9_-]{1,100}$/.test(id)
    || !(typeof answer === "boolean" || enquiryText(answer, 1600)))) return null;
  return Object.fromEntries(entries);
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 80 * 1024);
    if (!input || Object.keys(input).some((key) => !["kind", "answers", "configuration", "form", "version"].includes(key))) return failed(400);
    const answers = previewAnswers(input.answers);
    if (!answers || (input.kind !== "pdf" && input.kind !== "email")) return failed(400);
    const profile = asProfile(access.row);
    let quote: Quote;
    let sourceVersion: number | null = null;
    let configuration: DraftConfiguration;
    let logoPath: string | null;
    let coverPath: string | null;
    if (input.configuration !== undefined) {
      if (input.form !== undefined || input.version !== undefined || !draftConfiguration(input.configuration)) return failed(400);
      configuration = input.configuration;
      const problem = publicationError(configuration, profile.currency, profile.timeZone);
      if (problem) return json({ error: problem }, 422);
      quote = customerQuote(quoteFromSavedDraft({ configuration, revision: 0 }, profile));
      logoPath = access.row.logo_path;
      coverPath = access.row.cover_path;
    } else {
      const { form, version } = input;
      if (typeof form !== "string" || !workspaceIdFormat.test(form) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)
        return failed(400);
      const published = await publishedPreview(access, form);
      if (!published) return failed(404);
      if (published.version !== version) return json({ error: "The published version changed. Reload the published preview." }, 409);
      const { data, error } = await access.supabase.from("workspace_quote_versions").select("configuration")
        .eq("workspace_id", access.row.id).eq("form_id", form).eq("version", version).maybeSingle();
      if (error) throw error;
      if (!data || !draftConfiguration(data.configuration)) return failed(404);
      ({ quote, logoPath, coverPath } = published);
      configuration = data.configuration;
      sourceVersion = version;
    }
    const verified = enquiryEstimate(quote, answers);
    if (!verified) return json({ error: "Complete the required pricing inputs before generating a sample." }, 422);
    const outcome = verified.estimate?.outcome ?? "exact";
    if (input.kind === "email" && outcome !== "exact")
      return json({ error: "The formal quotation email can be previewed with an exact result." }, 422);

    const capacity = reserveQuotationPreview(access.user.id);
    if (!capacity.release) return Response.json({ error: "Too many preview requests. Try again shortly." }, {
      status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
    });

    try {
      const now = new Date();
      const timeZone = quote.timeZone ?? profile.timeZone;
      const automatic = outcome === "exact" ? configuration.automaticIssuance : undefined;
      const sample: FormalQuotation = {
        id: "SAMPLE", revision: 1, sourceVersion, title: quote.title,
        customerName: previewContact.name, customerEmail: previewContact.email, businessName: quote.business, businessEmail: profile.contactEmail,
        brandColor: quote.color, branding: quote.branding, locale: quote.locale ?? profile.locale, timeZone, currency: quote.currency,
        issuedAt: now.toISOString(), validUntil: defaultQuotationValidity(
          automatic?.validityDays || configuration.experience?.validityDays || profile.info.validityDays || 14, timeZone, now),
        terms: automatic?.terms || configuration.experience?.formalTerms || profile.info.terms,
        totalCents: verified.totalCents ?? 0, lines: verified.lineItems, estimateDetails: verified.estimate,
        pricingEngineVersion: verified.pricingEngineVersion, hasLogo: Boolean(logoPath), hasCover: Boolean(coverPath),
      };
      if (input.kind === "email") {
        const { data, error } = await access.supabase.from("workspace_quotation_email_templates")
          .select("subject,body").eq("workspace_id", access.row.id).maybeSingle();
        if (error) throw error;
        const message = renderQuotationEmail(data ?? await productEmailDefault(),
          issuedQuotationEmailValues(sample, "https://example.test/quotation#" + "A".repeat(43)));
        return message ? json({ subject: "[Sample] " + message.subject, body: message.body })
          : json({ error: "Check the configured email subject and message length." }, 422);
      }
      const [logo, cover] = await Promise.all([
        logoPath && configuration.experience?.showLogo !== false ? downloadQuotationImage(access.row.id, logoPath, "logo") : null,
        coverPath && configuration.experience?.showCover !== false ? downloadQuotationImage(access.row.id, coverPath, "cover") : null,
      ]);
      const pdf = await renderQuotationPdf(sample, logo ? Buffer.from(await logo.arrayBuffer()) : undefined,
        cover ? Buffer.from(await cover.arrayBuffer()) : undefined, true);
      return new Response(new Uint8Array(pdf), { headers: {
        "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="sample-quotation.pdf"',
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      } });
    } finally {
      capacity.release();
    }
  } catch (error) {
    return error instanceof UnsupportedQuotationGlyphs
      ? json({ error: "The sample PDF font cannot display some characters. You can still review the estimate in the preview." }, 422)
      : json({ error: "This sample could not be prepared. Try again." }, 503);
  }
}
