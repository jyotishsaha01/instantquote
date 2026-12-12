import { readJsonObject } from "../../../../src/server/request-json";
import { sesDeliveryEvent, verifiedSnsEnvelope } from "../../../../src/server/ses-feedback";
import { privilegedSupabase, secureCookies } from "../../../../src/server/supabase-config";
import { sesTopic } from "../../../../src/server/transactional-email-delivery";
import { emailDigest } from "../../../../src/server/transactional-email-jobs";
import { json } from "../../../../src/server/workspaces";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const topic = sesTopic();
  if (!secureCookies || process.env.INSTANTQUOTE_EMAIL_PROVIDER !== "ses" || !topic) return json({ error:"Unavailable." },404);
  const message = await readJsonObject(request, 98_304, ["application/json", "text/plain"]);
  try {
    if (!message || !await verifiedSnsEnvelope(message,topic)) return json({ error:"Invalid notification." },403);
    if (message.Type === "SubscriptionConfirmation") {
      if (typeof message.Token !== "string" || !/^[a-zA-Z0-9_-]{40,4096}$/u.test(message.Token)) return json({ error:"Invalid notification." },400);
      const endpoint = new URL(`https://${topic.hostname}/`);
      endpoint.search = new URLSearchParams({ Action:"ConfirmSubscription", TopicArn:topic.arn, Token:message.Token }).toString();
      const response = await fetch(endpoint,{ redirect:"error", signal:AbortSignal.timeout(4000), cache:"no-store" });
      return json({ accepted:response.ok },response.ok ? 200 : 503);
    }

    const event = typeof message.Message === "string" && sesDeliveryEvent(message.Message);
    if (event) {
      const { error } = await privilegedSupabase().rpc("record_transactional_email_event", {
        p_id:event.id,p_receipt:event.receipt,p_recipient:emailDigest(event.address),p_status:event.status,p_suppress:event.suppress,
      });
      if (error) throw error;
    }
    return json({ accepted:true });
  } catch {
    return json({ error:"Notification temporarily unavailable." },503);
  }
}
