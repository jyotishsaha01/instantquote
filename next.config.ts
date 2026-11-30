import type { NextConfig } from "next";
import { readAppEnvironment } from "./src/config/environment.ts";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  // Private enquiry searches can contain customer names or email addresses.
  logging: { incomingRequests: { ignore: [/^\/auth\/confirm(?:\?|$)/, /^\/api\/workspaces(?:\/|\?|$)/] } },
  serverExternalPackages: ["pdfkit", "fontkit"],
  outputFileTracingIncludes: {
    "/api/workspaces/*/enquiries/*/quotation/pdf": ["./src/server/assets/geist-regular.ttf"],
    "/api/workspaces/*/quote-preview": ["./src/server/assets/geist-regular.ttf"],
    "/api/workspaces/*/quotations/*/pdf": ["./src/server/assets/geist-regular.ttf"],
    "/api/public-quotations/access": ["./src/server/assets/geist-regular.ttf"],
  },
  async headers() {
    const privateQuotationHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self'; img-src 'self' blob: data:" },
    ];
    return ["/quotation", "/api/public-quotations/access"].map((source) => ({ source, headers: privateQuotationHeaders }));
  },
};

export default function nextConfig() {
  readAppEnvironment(process.env);
  return config;
}
