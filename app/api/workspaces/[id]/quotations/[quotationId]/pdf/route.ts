import { managedQuotationPdf } from "../../../../../../../src/server/quotation-download";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; quotationId: string }> }) {
  const { id, quotationId } = await params;
  return managedQuotationPdf(id, quotationId, "quotation");
}
