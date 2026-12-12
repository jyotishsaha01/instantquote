import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { analyticsSources, type AnalyticsSource } from "../domain/conversion-report";
import { appOrigin, privilegedKey } from "./supabase";

function mac(slug: string, source: AnalyticsSource) {
  return createHmac("sha256", privilegedKey()).update(`instantquote-analytics-v1:${slug}:${source}`).digest("base64url");
}

export function quoteAttribution(slug: string, source: AnalyticsSource) {
  return source === "unknown" ? undefined : source + "." + mac(slug, source);
}

export function attributedSource(slug: string, evidence: unknown): AnalyticsSource {
  if (typeof evidence !== "string" || !/^[a-z]{2,7}\.[A-Za-z0-9_-]{43}$/.test(evidence)) return "unknown";
  const [source, signature] = evidence.split(".");
  const channel = analyticsSources.find((candidate) => candidate === source);
  return channel && timingSafeEqual(Buffer.from(signature), Buffer.from(mac(slug, channel))) ? channel : "unknown";
}

export function excludedAnalyticsRequest(request: Request) {
  if (/bot\b|crawler|spider|headlesschrome|pagespeed|lighthouse|instantquote-diagnostic/i.test(request.headers.get("user-agent") ?? "")) {
    return true;
  }
  const referrer = request.headers.get("referer");
  if (!referrer) return false;
  const url = URL.parse(referrer);
  return url?.origin === appOrigin && url.pathname.startsWith("/embed/")
    && ["preview", "popup-preview"].includes(url.searchParams.get("placement") ?? "");
}
