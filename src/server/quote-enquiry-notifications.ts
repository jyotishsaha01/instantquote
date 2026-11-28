import "server-only";

import { createHash } from "node:crypto";
import { enquiryText } from "../domain/quote-enquiry.ts";
import type { EnquiryNotificationDelivery } from "./enquiry-notification-delivery.ts";
import { appOrigin, type privilegedSupabase } from "./supabase-config.ts";

type ClaimedNotification = {
  workspace_id: string; enquiry_id: string; claim_token: string; may_send: boolean; recipient: string; business_name: string;
};
type Outcome = "sent" | "retry" | "missing-recipient";
const databaseTimeout = 5000;

export function enquiryNotificationMessageId(workspaceId: string, enquiryId: string) {
  return `${createHash("sha256").update(`${workspaceId}:${enquiryId}`).digest("hex")}@notifications.instantquote.local`;
}

async function sendNotification(job: ClaimedNotification, delivery: EnquiryNotificationDelivery): Promise<Outcome> {
  const id = enquiryNotificationMessageId(job.workspace_id, job.enquiry_id);
  try {
    // A previous worker may have sent the message before losing its response or database connection.
    if (await delivery.hasDelivered(id)) return "sent";
    if (!job.may_send) return "retry";
    if (!enquiryText(job.recipient, 160) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(job.recipient)
      || /[<>,;:()"\\]/u.test(job.recipient)) {
      return "missing-recipient";
    }
    const business = job.business_name.replace(/[\u0000-\u001f\u007f]/gu, " ");
    await delivery.send({
      id, to: job.recipient, subject: "New quotation enquiry",
      text: `${business} has a new quotation enquiry. Sign in and open Enquiries in that workspace to view the request.\n\n${appOrigin}/app/leads`,
    });
    return "sent";
  } catch {
    return "retry";
  }
}

export async function processEnquiryNotificationBatch(
  client: ReturnType<typeof privilegedSupabase>, delivery: EnquiryNotificationDelivery, workspaceId?: string,
) {
  const { data, error } = await client.rpc("claim_quote_enquiry_notifications", { p_workspace_id: workspaceId ?? null })
    .abortSignal(AbortSignal.timeout(databaseTimeout));
  if (error) throw new Error("Enquiry notifications could not be claimed.");

  const outcomes = await Promise.allSettled((data as ClaimedNotification[]).map(async (job) => {
    const outcome = await sendNotification(job, delivery);
    const { error } = await client.rpc("complete_quote_enquiry_notification", {
      p_workspace_id: job.workspace_id, p_enquiry_id: job.enquiry_id, p_claim_token: job.claim_token, p_outcome: outcome,
    }).abortSignal(AbortSignal.timeout(databaseTimeout));
    if (error) throw new Error("Enquiry notification outcome could not be saved.");
  }));
  if (outcomes.some(({ status }) => status === "rejected")) throw new Error("Some enquiry notification claims will expire and retry.");
  return outcomes.length;
}
