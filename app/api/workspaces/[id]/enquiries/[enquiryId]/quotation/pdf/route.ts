import { issuedEnquiryQuotation, downloadQuotationLogo } from "../../../../../../../../src/server/formal-quotations";
import { renderQuotationPdf, UnsupportedQuotationGlyphs } from "../../../../../../../../src/server/quotation-pdf";
import { reserveQuotationPdf } from "../../../../../../../../src/server/quotation-pdf-limit";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../../src/server/workspaces";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; enquiryId: string }> }) {
  try {
    const { id, enquiryId } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(enquiryId)) return failed(404);
    const issued = await issuedEnquiryQuotation(access.supabase, access.row.id, enquiryId);
    if (!issued) return json({ error: "Issue a formal quotation before downloading it." }, 404);

    const capacity = reserveQuotationPdf(access.user.id);
    if (!capacity.release) {
      return Response.json({ error: "Too many PDF requests. Try again shortly." }, {
        status: 429,
        headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
      });
    }
    try {
      const logo = issued.logoPath ? await downloadQuotationLogo(access.row.id, issued.logoPath) : null;
      if (issued.logoPath && !logo) return json({ error: "The saved logo is temporarily unavailable. Try again shortly." }, 503);
      const pdf = await renderQuotationPdf(issued.quotation, logo ? Buffer.from(await logo.arrayBuffer()) : undefined);
      return new Response(new Uint8Array(pdf), { headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="quotation-${issued.quotation.id}-r${issued.quotation.revision}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      } });
    } finally {
      capacity.release();
    }
  } catch (error) {
    if (error instanceof UnsupportedQuotationGlyphs) {
      return json({ error: "The PDF font cannot display some characters in this quotation. The issued record is still available." }, 422);
    }
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  }
}
