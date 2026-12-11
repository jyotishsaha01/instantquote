import type { CheckState, WebsiteCheckKey, WebsiteChecks, WebsiteInstallation } from "./website-integration.ts";

const labels: Record<WebsiteCheckKey, string> = {
  hosted: "Hosted quotation page", website: "Business website", placement: "Quotation installation",
  publication: "Published version", rendering: "Quotation functionality", plugin: "Plugin connection",
  mobile: "Mobile layout", security: "Connection security", qr: "QR code destination",
};

const primaryRows: WebsiteCheckKey[] = ["hosted", "website", "placement", "publication", "rendering"];

export function websiteMethodLabel(installation: WebsiteInstallation) {
  if (installation.method === "button") return "Website button";
  return installation.widget_mode === "popup" ? "Popup quotation" : "Inline quotation";
}

export function websiteHealthRows(checks: WebsiteChecks, hostedOnly: boolean, currentVersion: number | null) {
  const primary = hostedOnly ? primaryRows.filter((key) => key !== "website" && key !== "placement") : primaryRows;
  const keys = [...primary, ...(["plugin", "mobile", "security", "qr"] as const).filter((key) => checks[key] !== undefined)];
  const outdated = checks.verifiedVersion !== undefined && checks.verifiedVersion !== currentVersion;
  return keys.map((key) => {
    let state: CheckState = checks[key] ?? "unverified";
    let note = checks.notes?.[key];
    if (outdated && key !== "website" && key !== "placement" && key !== "security") {
      state = currentVersion === null && (key === "hosted" || key === "publication") ? "failed" : "unverified";
      note = currentVersion === null ? "This quotation is not currently published." : "The published version changed. Check this integration again.";
    }
    return { key, label: labels[key], state, note };
  });
}

export function websiteHealthStatus(checks: WebsiteChecks, hostedOnly: boolean, currentVersion: number | null) {
  const states = websiteHealthRows(checks, hostedOnly, currentVersion).map(({ state }) => state);
  if (states.includes("failed")) return "failed" as const;
  if (states.every((state) => state === "pass")) return "healthy" as const;
  return "unverified" as const;
}
