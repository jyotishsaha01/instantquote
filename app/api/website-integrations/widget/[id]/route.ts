import { defaultQuotationPopup, quotationPopupSettings, resolveQuotationPopup } from "../../../../../src/domain/quotation-popup";
import { quoteIntegrationPath, websiteInstallationId } from "../../../../../src/domain/website-integration";
import { readPublishedQuote } from "../../../../../src/server/quote-publications";
import { readConnectedWidget } from "../../../../../src/server/website-integrations";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store", Vary: "Origin", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!websiteInstallationId.test(id)) return new Response(null, { status: 404, headers });
    const widget = await readConnectedWidget(id);
    if (!widget || request.headers.get("origin") !== widget.origin) return new Response(null, { status: 404, headers });
    const cors = { ...headers, "Access-Control-Allow-Origin": widget.origin };
    const publication = await readPublishedQuote(widget.slug);
    if (!publication) return new Response(null, { status: 404, headers: cors });
    const { quote } = publication;
    return Response.json({
      mode: widget.mode,
      title: quote.title,
      hosted: quoteIntegrationPath(widget.slug, "button"),
      embed: quoteIntegrationPath(widget.slug, "inline", id),
      popup: resolveQuotationPopup(quotationPopupSettings(widget.popup) ?? defaultQuotationPopup, quote.branding?.primary ?? quote.color),
    }, { headers: cors });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
