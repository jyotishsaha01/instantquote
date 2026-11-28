import { changeQuotationSharing, configureQuotationSharing, readQuotationSharing } from "../../../../../../../src/server/quotation-share-handlers";

type Context = { params: Promise<{ id: string; quotationId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id, quotationId } = await params;
  return readQuotationSharing(request, id, quotationId, "quotation");
}

export async function PATCH(request: Request, { params }: Context) {
  const { id, quotationId } = await params;
  return configureQuotationSharing(request, id, quotationId, "quotation");
}

export async function POST(request: Request, { params }: Context) {
  const { id, quotationId } = await params;
  return changeQuotationSharing(request, id, quotationId, "quotation");
}
