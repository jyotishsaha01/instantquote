import type { QuotationPopupSettings, WidgetMode } from "./quotation-popup.ts";

export const websitePlatforms = {
  wordpress: "WordPress", elementor: "Elementor", wix: "Wix", shopify: "Shopify",
  squarespace: "Squarespace", webflow: "Webflow", unknown: "I'm not sure",
} as const;

export type WebsitePlatform = keyof typeof websitePlatforms;
export type WebsiteMethod = "button" | "inline";
export type WebsiteStep = "platform" | "install" | "verify";
export type CheckState = "pass" | "failed" | "unverified";
export type WebsiteCheckKey = "hosted" | "website" | "placement" | "publication" | "rendering" | "plugin" | "mobile" | "security" | "qr";
export type WebsiteChecks = { website: CheckState; placement: CheckState; publication: CheckState; rendering: CheckState;
  hosted?: CheckState; plugin?: CheckState; mobile?: CheckState; security?: CheckState; qr?: CheckState;
  version?: number; verifiedVersion?: number | null; lastSuccessful?: string; notes?: Partial<Record<WebsiteCheckKey, string>>;
};
export type WebsiteHealthResult = { checks: WebsiteChecks; checked_at: string };
export type WebsiteInstallation = {
  id: string; website: string; method: WebsiteMethod; platform: WebsitePlatform; step: WebsiteStep;
  page_url: string | null; checks: WebsiteChecks | null; checked_at: string | null; connected_at: string | null; updated_at: string;
  widget_mode: WidgetMode; popup_settings: QuotationPopupSettings;
};

export function websitePlatform(value: unknown): value is WebsitePlatform {
  return typeof value === "string" && Object.hasOwn(websitePlatforms, value);
}

export const wordpressPlatform = (platform: WebsitePlatform) => platform === "wordpress" || platform === "elementor";

export function websiteAddress(value: unknown) {
  if (typeof value !== "string" || value.length > 500 || /[\s\\]/u.test(value.trim())) return null;
  const input = value.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(input) ? input : "https://" + input);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port
      || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(url.hostname)
      || /\.(?:local|localhost|internal|test|invalid|example|onion|home|lan)$/i.test(url.hostname)) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

export function quoteIntegrationPath(slug: string, method: WebsiteMethod, installation?: string) {
  return method === "button" ? `/quote/${slug}` : `/embed/${slug}${installation ? "?installation=" + installation : ""}`;
}

export function sameWebsite(left: URL, right: URL) {
  return left.hostname.replace(/^www\./, "") === right.hostname.replace(/^www\./, "");
}

export const websiteInstallationId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const connectionProof = /^[a-f0-9]{64}$/;
export const embedChannel = "instantquote:resize:v1";
export const fallbackEmbedHeight = 760;
export const maxEmbedHeight = 2400;

export function embedParent(value: string | undefined) {
  if (!value || value.length > 255) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return value === url.origin && (url.protocol === "https:" || (local && url.protocol === "http:")) ? url.origin : null;
  } catch {
    return null;
  }
}
