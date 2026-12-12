import "server-only";

import { downloadQuotationImage, managedIssuedQuotation, type quotationDocument } from "./formal-quotations";
import { renderProfessionalQuotationPdf, renderQuotationPdfPage } from "./professional-quotation-pdf";
import { quotationPdfSettings, type QuotationPdfSettings } from "../domain/quotation-pdf-settings";
import { reserveQuotationDocumentPreview, reserveQuotationPdf } from "./quotation-pdf-limit";
import { renderQuotationPdf, UnsupportedQuotationGlyphs } from "./quotation-pdf";
import { failed, json } from "./workspaces";

export async function quotationPdfResponse(workspaceId: string, issued: ReturnType<typeof quotationDocument>, requester: string, inline = false) {
  const capacity = reserveQuotationPdf(requester);
  if (!capacity.release) return Response.json({ error: "Too many PDF requests. Try again shortly." }, {
    status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
  });

  try {
    const [logo, cover] = await Promise.all([
      issued.logoPath && issued.quotation.pdf?.showLogo !== false ? downloadQuotationImage(workspaceId, issued.logoPath, "logo") : null,
      issued.coverPath && !issued.quotation.pdf ? downloadQuotationImage(workspaceId, issued.coverPath, "cover") : null,
    ]);
    if (issued.logoPath && issued.quotation.pdf?.showLogo !== false && !logo) return json({ error: "The saved logo is temporarily unavailable. Try again shortly." }, 503);
    if (issued.coverPath && !issued.quotation.pdf && !cover) return json({ error: "The saved cover is temporarily unavailable. Try again shortly." }, 503);
    const pdf = await renderQuotationPdf(issued.quotation,
      logo ? Buffer.from(await logo.arrayBuffer()) : undefined, cover ? Buffer.from(await cover.arrayBuffer()) : undefined);
    const { id, revision } = issued.quotation;
    return new Response(new Uint8Array(pdf), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="quotation-${id}-r${revision}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    if (error instanceof UnsupportedQuotationGlyphs) {
      return json({ error: "The PDF font cannot display some characters in this quotation. The issued record is still available." }, 422);
    }
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  } finally {
    capacity.release();
  }
}

export async function managedQuotationPdf(id: string, reference: string, source: "quotation" | "enquiry", revision?: number, inline = false) {
  try {
    const result = await managedIssuedQuotation(id, reference, source, revision);
    if (result.status === 404) return json({ error: "Issue a formal quotation before downloading it." }, 404);
    if (result.status !== 200) return failed(result.status);
    return await quotationPdfResponse(id, result.issued, result.access.user.id, inline);
  } catch {
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  }
}

export async function quotationDocumentResponse(workspaceId: string, document: ReturnType<typeof quotationDocument>, requester: string,
  options: { page?: number; draft?: boolean; settings?: QuotationPdfSettings }) {
  const settings = options.settings ?? quotationPdfSettings(document.quotation.pdf);
  if (!settings) return failed(404);
  const reserve = options.page ? reserveQuotationDocumentPreview : reserveQuotationPdf;
  const capacity = reserve(requester);
  if (!capacity.release) return Response.json({ error: "Too many PDF requests. Try again shortly." }, {
    status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
  });
  try {
    const logo = document.logoPath && settings.showLogo !== false ? await downloadQuotationImage(workspaceId, document.logoPath, "logo") : null;
    if (document.logoPath && settings.showLogo !== false && !logo) return json({ error: "The saved logo is temporarily unavailable. Try again shortly." }, 503);
    const image = logo ? Buffer.from(await logo.arrayBuffer()) : undefined;
    const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
    if (options.page) {
      const preview = await renderQuotationPdfPage(document.quotation, settings, options.page, image, options.draft);
      return new Response(new Uint8Array(preview.image), { headers: { ...headers, "Content-Type": "image/png",
        "X-Quotation-Page": String(preview.page), "X-Quotation-Pages": String(preview.count) } });
    }
    const pdf = await renderProfessionalQuotationPdf(document.quotation, settings, image, options.draft);
    const { id, revision } = document.quotation;
    return new Response(new Uint8Array(pdf), { headers: { ...headers, "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="draft-quotation-${id}-r${revision}.pdf"` } });
  } catch (error) {
    if (error instanceof UnsupportedQuotationGlyphs) return json({ error: "Some characters cannot be displayed in the PDF. The saved quotation is still available." }, 422);
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  } finally {
    capacity.release();
  }
}
