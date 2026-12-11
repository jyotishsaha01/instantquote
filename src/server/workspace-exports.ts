import "server-only";

import { csvRow } from "../domain/csv";
import type { serverSupabase } from "./supabase";

type Client = Awaited<ReturnType<typeof serverSupabase>>;
export type WorkspaceExport = "enquiries" | "quotations";

export function privateDownload(body: BodyInit, filename: string, contentType: string) {
  return new Response(body, { headers: {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}

const batchSize = 200;

async function* enquiryRows(client: Client, workspaceId: string) {
  let after: string | undefined;
  while (true) {
    const query = client.from("workspace_quote_enquiries")
      .select("id,created_at,customer_name,customer_email,quote_title,quote_version,follow_up_status,total_cents,currency,estimate_details,customer_phone,source")
      .eq("workspace_id", workspaceId).order("id").limit(batchSize);
    if (after) query.gt("id", after);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data) yield csvRow([row.id, row.created_at, row.customer_name, row.customer_email,
      row.quote_title, row.quote_version, row.follow_up_status, row.total_cents, row.currency,
      row.estimate_details?.outcome ?? "exact", row.estimate_details?.upperCents ?? null, row.customer_phone, row.source]);
    const last = data.at(-1);
    if (!last || data.length < batchSize) return;
    after = last.id;
  }
}

async function* quotationRows(client: Client, workspaceId: string) {
  let after: { id: string; revision: number } | undefined;
  while (true) {
    const query = client.from("workspace_quotation_versions")
      .select("id,revision,enquiry_id,issued_at,valid_until,total_cents,currency,title:snapshot->>title,customer:snapshot->>customerName,email:snapshot->>customerEmail")
      .eq("workspace_id", workspaceId).order("id").order("revision").limit(batchSize);
    if (after) query.or(`id.gt.${after.id},and(id.eq.${after.id},revision.gt.${after.revision})`);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data) yield csvRow([row.id, row.revision, row.enquiry_id ?? null, row.issued_at, row.valid_until,
      row.title, row.customer, row.email ?? null, row.total_cents, row.currency]);
    const last = data.at(-1);
    if (!last || data.length < batchSize) return;
    after = last;
  }
}

export async function exportWorkspaceCsv(client: Client, workspaceId: string, kind: WorkspaceExport) {
  const rows = kind === "enquiries" ? enquiryRows(client, workspaceId) : quotationRows(client, workspaceId);
  const header = kind === "enquiries"
    ? ["Enquiry ID", "Received at", "Customer name", "Customer email", "Form title", "Published version", "Status", "Estimate (minor units)", "Currency", "Pricing outcome", "Upper estimate (minor units)", "Customer phone", "Source"]
    : ["Quotation ID", "Revision", "Enquiry ID", "Issued at", "Valid through", "Quotation title", "Customer name", "Customer email", "Total (minor units)", "Currency"];
  // The first database read must succeed before sending the download headers.
  const first = await rows.next();
  const encoder = new TextEncoder();
  return privateDownload(new ReadableStream({
    start(controller) { controller.enqueue(encoder.encode("\uFEFF" + csvRow(header) + (first.done ? "" : first.value))); },
    async pull(controller) {
      const next = await rows.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
    async cancel() { await rows.return(undefined); },
  }), `instantquote-${kind}.csv`, "text/csv; charset=utf-8");
}
