import { managedQuotationPdf } from "../../../../../../../../src/server/quotation-download";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; enquiryId: string }> }) {
  const { id, enquiryId } = await params;
  return managedQuotationPdf(id, enquiryId, "enquiry");
}
