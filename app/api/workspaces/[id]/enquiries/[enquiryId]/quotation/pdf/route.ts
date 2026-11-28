import { issuedEnquiryQuotation } from "../../../../../../../../src/server/formal-quotations";
import { quotationPdfResponse } from "../../../../../../../../src/server/quotation-download";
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
    return await quotationPdfResponse(access.row.id, issued, access.user.id);
  } catch {
    return json({ error: "The quotation PDF could not be prepared. Try again." }, 503);
  }
}
