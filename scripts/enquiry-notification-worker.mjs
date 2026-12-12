import { setTimeout } from "node:timers/promises";
import { transactionalTransport } from "../src/server/transactional-email-delivery.ts";
import { processTransactionalEmailBatch } from "../src/server/transactional-email-jobs.ts";
import { privilegedSupabase } from "../src/server/supabase-config.ts";

const once = process.argv.includes("--once");
const client = privilegedSupabase();
const delivery = transactionalTransport();
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop.abort());

if (!once) console.log("Watching the transactional email queue.");
let lastBatchFailed = false;
while (!stop.signal.aborted) {
  try {
    await processTransactionalEmailBatch(client, delivery);
    lastBatchFailed = false;
  } catch {
    if (!lastBatchFailed) console.error("The transactional email worker could not process a batch.");
    lastBatchFailed = true;
  }
  if (once) {
    if (lastBatchFailed) process.exitCode = 1;
    break;
  }
  await setTimeout(3000, undefined, { signal: stop.signal }).catch(() => {});
}
