import { requestedQuotationRevision } from "../../../../../../../src/domain/quotation-revision";
import { failed } from "../../../../../../../src/server/workspaces";
import { managedQuotationPdf } from "../../../../../../../src/server/quotation-download";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; quotationId: string }> }) {
  const { id, quotationId } = await params;
  const revision = requestedQuotationRevision(new URL(request.url).searchParams.get("revision"));
  return revision === null ? failed(400) : managedQuotationPdf(id, quotationId, "quotation", revision);
}
