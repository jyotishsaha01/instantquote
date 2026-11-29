import "server-only";

import { downloadQuotationImage, managedIssuedQuotation, type quotationDocument } from "./formal-quotations";
import { reserveQuotationPdf } from "./quotation-pdf-limit";
import { renderQuotationPdf, UnsupportedQuotationGlyphs } from "./quotation-pdf";
import { failed, json } from "./workspaces";

export async function quotationPdfResponse(workspaceId: string, issued: ReturnType<typeof quotationDocument>, requester: string) {
  const capacity = reserveQuotationPdf(requester);
  if (!capacity.release) return Response.json({ error: "Too many PDF requests. Try again shortly." }, {
    status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
  });

  try {
    const [logo, cover] = await Promise.all([
      issued.logoPath ? downloadQuotationImage(workspaceId, issued.logoPath, "logo") : null,
      issued.coverPath ? downloadQuotationImage(workspaceId, issued.coverPath, "cover") : null,
    ]);
    if (issued.logoPath && !logo) return json({ error: "The saved logo is temporarily unavailable. Try again shortly." }, 503);
    if (issued.coverPath && !cover) return json({ error: "The saved cover is temporarily unavailable. Try again shortly." }, 503);
    const pdf = await renderQuotationPdf(issued.quotation,
      logo ? Buffer.from(await logo.arrayBuffer()) : undefined, cover ? Buffer.from(await cover.arrayBuffer()) : undefined);
    const { id, revision } = issued.quotation;
    return new Response(new Uint8Array(pdf), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="quotation-${id}-r${revision}.pdf"`,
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

export async function managedQuotationPdf(id: string, reference: string, source: "quotation" | "enquiry", revision?: number) {
  try {
    const result = await managedIssuedQuotation(id, reference, source, revision);
    if (result.status === 404) return json({ error: "Issue a formal quotation before downloading it." }, 404);
    if (result.status !== 200) return failed(result.status);
    return await quotationPdfResponse(id, result.issued, result.access.user.id);
  } catch {
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  }
}
