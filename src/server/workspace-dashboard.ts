import "server-only";

import type { EstimateDetails } from "../domain/pricing-model";
import type { Currency } from "../domain/quote";
import type { EnquiryStatus } from "../domain/quote-enquiry";
import type { serverSupabase } from "./supabase";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

type DashboardEnquiry = {
  id: string; name: string; title: string; status: EnquiryStatus; total: number | null; estimate: EstimateDetails | null; currency: Currency; occurredAt: string;
};
type DashboardPublication = { formId: string; version: number; title: string; occurredAt: string };
export type WorkspaceDashboardData = {
  publishedCount: number | null;
  draftCount: number | null;
  enquiryCount: number | null;
  enquiries: DashboardEnquiry[] | null;
  publications: DashboardPublication[] | null;
};

export async function readWorkspaceDashboard(client: Client, workspaceId: string): Promise<WorkspaceDashboardData> {
  const [published, drafts, enquiries, publications] = await Promise.all([
    client.from("workspace_quote_forms").select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId).not("published_version", "is", null),
    client.from("workspace_quote_forms").select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId).is("published_version", null),
    client.from("workspace_quote_enquiries").select(
      "id,customer_name,quote_title,follow_up_status,total_cents,estimate_details,currency,created_at", { count: "exact" },
    ).eq("workspace_id", workspaceId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(4),
    client.from("workspace_quote_versions").select("form_id,version,title:configuration->>title,created_at")
      .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).order("form_id").order("version", { ascending: false }).limit(4),
  ]);
  return {
    publishedCount: published.error ? null : published.count,
    draftCount: drafts.error ? null : drafts.count,
    enquiryCount: enquiries.error ? null : enquiries.count,
    enquiries: enquiries.data?.map(({ id, customer_name, quote_title, follow_up_status, total_cents, estimate_details, currency, created_at }) => ({
      id, name: customer_name, title: quote_title, status: follow_up_status, total: total_cents, estimate: estimate_details, currency, occurredAt: created_at,
    })) ?? null,
    publications: publications.data?.map(({ form_id, version, title, created_at }) => ({
      formId: form_id, version, title, occurredAt: created_at,
    })) ?? null,
  };
}
