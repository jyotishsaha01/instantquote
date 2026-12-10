import "server-only";

import { createHash } from "node:crypto";
import { appOrigin, privilegedSupabase } from "./supabase";
import { linksToQuotation, scanWebsite } from "./website-scan";
import { quoteIntegrationPath, sameWebsite, websiteAddress, type WebsiteChecks, type WebsiteInstallation } from "../domain/website-integration";

export const installationColumns = "id,website,method,platform,step,page_url,checks,checked_at,connected_at,updated_at";

export function integrationProofHash(verifier: string) {
  return createHash("sha256").update(verifier).digest("hex");
}

export async function connectedInstallation(id: string, slug: string) {
  const { data, error } = await privilegedSupabase().from("workspace_website_integrations")
    .select("website,form:workspace_quote_forms!inner(slug)").eq("id", id)
    .eq("form.slug", slug).not("connected_at", "is", null).maybeSingle();
  if (error) throw error;
  return data ? websiteAddress(data.website)?.origin ?? null : null;
}

export async function verifyInstallation(installation: WebsiteInstallation, page: URL, slug: string, version: number) {
  const site = websiteAddress(installation.website);
  const path = quoteIntegrationPath(slug, installation.method, installation.connected_at ? installation.id : undefined);
  const target = new URL(path, appOrigin);
  const [scanned, publicPage] = await Promise.all([
    scanWebsite(page),
    fetch(target, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4500) }).then(async (response) =>
      response.ok ? await response.text() : "").catch(() => ""),
  ]);
  const reachable = Boolean(scanned && site && sameWebsite(scanned.url, site));
  const found = reachable && scanned && linksToQuotation(scanned.html, scanned.url, target, installation.method);
  const versionMatch = publicPage.includes(`data-published-version="${version}"`);
  const renderer = versionMatch && publicPage.includes('class="customer-card"');
  const checks: WebsiteChecks = {
    website: reachable ? "pass" : "unverified",
    placement: !reachable ? "unverified" : found ? "pass" : "failed",
    publication: versionMatch ? "pass" : "unverified",
    rendering: renderer && installation.method === "button" ? "pass" : "unverified",
    ...(versionMatch && { version }),
  };
  return checks;
}
