import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  serverExternalPackages: ["pdfkit", "fontkit"],
  outputFileTracingIncludes: {
    "/api/workspaces/*/enquiries/*/quotation/pdf": ["./src/server/assets/geist-regular.ttf"],
  },
};

export default config;
