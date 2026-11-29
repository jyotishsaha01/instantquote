import { changeQuotationSharing, configureQuotationSharing, readQuotationSharing } from "../../../../../../../../src/server/quotation-share-handlers";

type Context = { params: Promise<{ id: string; enquiryId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id, enquiryId } = await params;
  return readQuotationSharing(request, id, enquiryId, "enquiry");
}

export async function PATCH(request: Request, { params }: Context) {
  const { id, enquiryId } = await params;
  return configureQuotationSharing(request, id, enquiryId, "enquiry");
}

export async function POST(request: Request, { params }: Context) {
  const { id, enquiryId } = await params;
  return changeQuotationSharing(request, id, enquiryId, "enquiry");
}
