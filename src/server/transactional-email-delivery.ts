import "server-only";

import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import { deliveryAddress, emailHeader } from "../domain/transactional-email.ts";
import { mailpitEnquiryNotificationDelivery, type EnquiryNotificationEmail } from "./enquiry-notification-delivery.ts";
import { secureCookies } from "./supabase-config.ts";

export type TransportResult = { state: "captured" | "sent" | "retrying" | "failed" | "unconfirmed"; receipt?: string };
export type TransactionalTransport = {
  provider: "mailpit" | "ses";
  captured?(id: string): Promise<boolean>;
  send(email: EnquiryNotificationEmail): Promise<TransportResult>;
};

export function mailpitTransactionalTransport(inbox?: string): TransactionalTransport {
  if (secureCookies) throw new Error("Mailpit is only available in the isolated local environment.");
  const mailpit = mailpitEnquiryNotificationDelivery(inbox);
  return {
    provider: "mailpit", captured: mailpit.hasDelivered,
    async send(email) {
      try { await mailpit.send(email); return { state: "captured" }; }
      catch { return { state: "retrying" }; }
    },
  };
}

export function sesTopic(arn = process.env.INSTANTQUOTE_SES_TOPIC_ARN) {
  if (!arn) return;
  const region = /^arn:aws:sns:([a-z0-9-]+):\d{12}:[a-zA-Z0-9_-]{1,256}$/u.exec(arn)?.[1];
  return region ? { arn, region, hostname: `sns.${region}.amazonaws.com` } : undefined;
}

export function transactionalTransport(): TransactionalTransport {
  if (!secureCookies && !process.env.INSTANTQUOTE_EMAIL_PROVIDER) return mailpitTransactionalTransport();
  const topic = sesTopic();
  const from = deliveryAddress(process.env.INSTANTQUOTE_SES_FROM);
  const configuration = process.env.INSTANTQUOTE_SES_CONFIGURATION_SET;
  if (!secureCookies || process.env.INSTANTQUOTE_EMAIL_PROVIDER !== "ses" || process.env.INSTANTQUOTE_SES_SEND_ENABLED !== "1"
    || !from || !topic || !configuration || !/^[A-Za-z0-9_-]{1,64}$/u.test(configuration)) {
    throw new Error("Transactional delivery is disabled until an approved sender and configuration are ready.");
  }

  // SES SendEmail has no idempotency key. Disable SDK retries for ambiguous outcomes.
  const client = new SESv2Client({ region: topic.region, maxAttempts: 1 });
  return {
    provider: "ses",
    async send(email) {
      const display = (emailHeader(email.fromName ?? "InstantQuote").match(/.{1,11}/gu) ?? ["InstantQuote"])
        .map((part) => `=?UTF-8?B?${Buffer.from(part,"utf8").toString("base64")}?=`).join(" ");
      try {
        const result = await client.send(new SendEmailCommand({
          FromEmailAddress: `${display} <${from}>`,
          Destination: { ToAddresses: [email.to] }, ReplyToAddresses: email.replyTo ? [email.replyTo] : undefined,
          ConfigurationSetName: configuration,
          ConfigurationOverrides: { Tracking: { ClickTrackingEnabled: "DISABLED", OpenTrackingEnabled: "DISABLED" } },
          EmailTags: email.eventId ? [{ Name: "instantquote_job", Value: email.eventId }] : undefined,
          Content: { Simple: {
            Subject: { Data: email.subject, Charset: "UTF-8" },
            Body: { Text: { Data: email.text, Charset: "UTF-8" }, Html: email.html ? { Data: email.html, Charset: "UTF-8" } : undefined },
          } },
        }), { abortSignal: AbortSignal.timeout(10000) });
        return result.MessageId ? { state: "sent", receipt: result.MessageId } : { state: "unconfirmed" };
      } catch (problem) {
        const status = (problem as { $metadata?: { httpStatusCode?: number } } | undefined)?.$metadata?.httpStatusCode;
        if (status === 429) return { state: "retrying" };
        if (status && status >= 400 && status < 500 && status !== 408) return { state: "failed" };
        return { state: "unconfirmed" };
      }
    },
  };
}
