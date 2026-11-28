import "server-only";

import { downloadQuotationLogo, type quotationDocument } from "./formal-quotations";
import { reserveQuotationPdf } from "./quotation-pdf-limit";
import { renderQuotationPdf, UnsupportedQuotationGlyphs } from "./quotation-pdf";
import { json } from "./workspaces";

export async function quotationPdfResponse(workspaceId: string, issued: ReturnType<typeof quotationDocument>, requester: string) {
  const capacity = reserveQuotationPdf(requester);
  if (!capacity.release) return Response.json({ error: "Too many PDF requests. Try again shortly." }, {
    status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
  });

  try {
    const logo = issued.logoPath ? await downloadQuotationLogo(workspaceId, issued.logoPath) : null;
    if (issued.logoPath && !logo) return json({ error: "The saved logo is temporarily unavailable. Try again shortly." }, 503);
    const pdf = await renderQuotationPdf(issued.quotation, logo ? Buffer.from(await logo.arrayBuffer()) : undefined);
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
