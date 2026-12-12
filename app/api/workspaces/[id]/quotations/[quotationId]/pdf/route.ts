import { quotationPdfSettings } from "../../../../../../../src/domain/quotation-pdf-settings";
import { requestedQuotationRevision } from "../../../../../../../src/domain/quotation-revision";
import { managedIssuedQuotation } from "../../../../../../../src/server/formal-quotations";
import { readQuotationReview, reviewedQuotation } from "../../../../../../../src/server/manual-quotations";
import { managedQuotationPdf, quotationDocumentResponse } from "../../../../../../../src/server/quotation-download";
import { readJsonObject } from "../../../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../src/server/workspaces";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string; quotationId: string }> };

function pageNumber(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99 ? value : null;
}

export async function GET(request: Request, { params }: Context) {
  const { id, quotationId } = await params;
  const query = new URL(request.url).searchParams;
  const revision = requestedQuotationRevision(query.get("revision"));
  const rawPage = query.get("page");
  if (revision === null) return failed(400);
  if (rawPage === null) return managedQuotationPdf(id, quotationId, "quotation", revision, query.get("inline") === "1");
  const page = /^[1-9][0-9]?$/.test(rawPage) ? pageNumber(Number(rawPage)) : null;
  if (!page) return failed(400);
  try {
    const result = await managedIssuedQuotation(id, quotationId, "quotation", revision);
    if (result.status !== 200) return failed(result.status);
    return await quotationDocumentResponse(id, result.issued, result.access.user.id, { page });
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "prepareQuotations");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const input = await readJsonObject(request, 4096);
    const settings = quotationPdfSettings(input?.settings);
    const page = input?.page === undefined ? undefined : pageNumber(input.page);
    if (!input || typeof input.review !== "string" || !/^[a-f0-9]{64}$/.test(input.review)
      || !settings || page === null || Object.keys(input).some((key) => !["review", "settings", "page"].includes(key))) return failed(400);
    const result = await readQuotationReview(id, access.user.id, quotationId);
    if (result.status === "issued" || result.status === "conflict") return json({ error: "The draft changed. Open the current version." }, 409);
    if (!result.document) return failed(result.status === "invalid" ? 422 : 404);
    if (input.review !== result.review) return json({ error: "The draft changed. Review the latest copy." }, 409);
    return await quotationDocumentResponse(id, reviewedQuotation(result.document), access.user.id, { draft: true, settings, page });
  } catch {
    return failed(503);
  }
}
