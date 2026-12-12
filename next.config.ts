import type { NextConfig } from "next";
import { readAppEnvironment } from "./src/config/environment.ts";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  // Private enquiry searches can contain customer names or email addresses.
  logging: { incomingRequests: { ignore: [/^\/auth\/confirm(?:\?|$)/, /^\/api\/workspaces(?:\/|\?|$)/] } },
  serverExternalPackages: ["pdfkit", "fontkit"],
  outputFileTracingIncludes: {
    "/api/workspaces/*/enquiries/*/quotation/pdf": ["./src/server/assets/geist-regular.ttf", "./src/server/assets/source-serif-4-regular.ttf", "./src/server/assets/source-serif-4-italic.ttf", "./src/server/assets/quotation-japanese.ttf"],
    "/api/workspaces/*/quote-preview": ["./src/server/assets/geist-regular.ttf"],
    "/api/workspaces/*/quotations/*/pdf": ["./src/server/assets/geist-regular.ttf", "./src/server/assets/source-serif-4-regular.ttf", "./src/server/assets/source-serif-4-italic.ttf", "./src/server/assets/quotation-japanese.ttf"],
    "/api/public-quotations/access": ["./src/server/assets/geist-regular.ttf", "./src/server/assets/source-serif-4-regular.ttf", "./src/server/assets/source-serif-4-italic.ttf", "./src/server/assets/quotation-japanese.ttf"],
  },
  async headers() {
    const embedAncestors = readAppEnvironment(process.env).mode === "local"
      ? "frame-ancestors 'self' https: http://localhost:* http://127.0.0.1:*"
      : "frame-ancestors 'self' https:";
    const privateQuotationHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self'; img-src 'self' blob: data:" },
    ];
    const denyFrame = privateQuotationHeaders.filter(({ key }) => key === "X-Frame-Options" || key === "Content-Security-Policy")
      .map(({ key, value }) => ({ key, value: key === "Content-Security-Policy" ? "frame-ancestors 'none'" : value }));
    return [
      ...["/quotation", "/api/public-quotations/access"].map((source) => ({ source, headers: privateQuotationHeaders })),
      ...["/app/:path*", "/api/workspaces/:path*", "/auth/:path*", "/login", "/signup", "/reset-password", "/forgot-password", "/invite"]
        .map((source) => ({ source, headers: denyFrame })),
      { source: "/embed/:slug", headers: [{ key: "Content-Security-Policy", value: embedAncestors },
        { key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default function nextConfig() {
  readAppEnvironment(process.env);
  return config;
}
