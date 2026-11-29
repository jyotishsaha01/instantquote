import { setTimeout } from "node:timers/promises";
import { mailpitEnquiryNotificationDelivery } from "../src/server/enquiry-notification-delivery.ts";
import { processEnquiryNotificationBatch } from "../src/server/quote-enquiry-notifications.ts";
import { privilegedSupabase } from "../src/server/supabase-config.ts";

const once = process.argv.includes("--once");
const client = privilegedSupabase();
const delivery = mailpitEnquiryNotificationDelivery();
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop.abort());

if (!once) console.log("Watching the local enquiry notification queue.");
let lastBatchFailed = false;
while (!stop.signal.aborted) {
  try {
    await processEnquiryNotificationBatch(client, delivery);
    lastBatchFailed = false;
  } catch {
    if (!lastBatchFailed) console.error("The enquiry notification worker could not process a batch.");
    lastBatchFailed = true;
  }
  if (once) {
    if (lastBatchFailed) process.exitCode = 1;
    break;
  }
  await setTimeout(3000, undefined, { signal: stop.signal }).catch(() => {});
}
