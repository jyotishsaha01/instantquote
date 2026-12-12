import "server-only";

import { X509Certificate, verify, type KeyObject } from "node:crypto";
import { deliveryAddress } from "../domain/transactional-email.ts";

const notificationKeys = ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"];
const subscriptionKeys = ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];

export function snsCanonical(envelope: Record<string, unknown>) {
  const keys = envelope.Type === "Notification" ? notificationKeys
    : envelope.Type === "SubscriptionConfirmation" ? subscriptionKeys : undefined;
  if (!keys) return;
  const values: string[] = [];
  for (const key of keys) {
    if (key === "Subject" && !Object.hasOwn(envelope,key)) continue;
    const value = envelope[key];
    if (typeof value !== "string" || !value.length) return;
    values.push(key, value);
  }
  return values.join("\n") + "\n";
}

export function snsCertificateUrl(value: unknown, hostname: string) {
  if (typeof value !== "string") return;
  const url = URL.parse(value);
  if (url?.origin === `https://${hostname}` && !url.username && !url.password && !url.search && !url.hash
    && /^\/SimpleNotificationService-[A-Za-z0-9_-]+\.pem$/u.test(url.pathname)) return url;
}

let cached: { url: string; key: KeyObject; expires: number } | undefined;
async function loadCertificate(url: URL) {
  if (cached?.url === url.href && cached.expires > Date.now()) return cached.key;
  const response = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: "error", cache: "no-store" });
  if (!response.ok) throw new Error("SNS signing certificate unavailable.");
  const pem = await response.text();
  if (pem.length > 16_384 || !pem.startsWith("-----BEGIN CERTIFICATE-----")) throw new Error("SNS certificate invalid.");
  const certificate = new X509Certificate(pem);
  const now = Date.now();
  if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) <= now) throw new Error("SNS certificate expired.");
  cached = { url:url.href, key:certificate.publicKey, expires:Math.min(now + 3600_000,Date.parse(certificate.validTo)) };
  return cached.key;
}

export async function verifiedSnsEnvelope(
  envelope: Record<string, unknown>, topic: { arn: string; hostname: string }, getKey = loadCertificate,
) {
  const time = typeof envelope.Timestamp === "string" ? Date.parse(envelope.Timestamp) : NaN;
  if (envelope.TopicArn !== topic.arn || envelope.SignatureVersion !== "2" || !Number.isFinite(time)
    || time > Date.now()+300_000 || time < Date.now()-24*3600_000
    || typeof envelope.Signature !== "string" || !/^[A-Za-z0-9+/]{80,1024}={0,2}$/u.test(envelope.Signature)) return false;
  const signed = snsCanonical(envelope);
  const certificate = snsCertificateUrl(envelope.SigningCertURL,topic.hostname);
  return Boolean(signed && certificate &&
    verify("RSA-SHA256",Buffer.from(signed),await getKey(certificate),Buffer.from(envelope.Signature,"base64")));
}

export function sesDeliveryEvent(raw: string) {
  let event;
  try { event = JSON.parse(raw); } catch { return; }
  const mail = event?.mail;
  const id = mail?.tags?.instantquote_job?.[0];
  const address = Array.isArray(mail?.destination) && mail.destination.length === 1 && deliveryAddress(mail.destination[0]);
  const receipt = mail?.messageId;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !address
    || typeof receipt !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(receipt)) return;
  if (typeof event.eventType !== "string") return;
  const states = { Send:"sent", Delivery:"delivered", Bounce:"bounced", Complaint:"complained",
    Reject:"failed", "Rendering Failure":"failed" } as const;
  if (!Object.hasOwn(states,event.eventType)) return;
  const status = states[event.eventType as keyof typeof states];
  return { id, address, receipt, status, suppress: status === "complained" || (status === "bounced" && event.bounce?.bounceType === "Permanent") };
}
