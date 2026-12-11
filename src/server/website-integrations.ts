import "server-only";

import { createHash } from "node:crypto";
import { appOrigin, privilegedSupabase } from "./supabase";
import { inspectWebsite, quotationPlacement } from "./website-scan";
import { readPublishedQuote } from "./quote-publications";
import { enquiryEstimate } from "../domain/quote-enquiry";
import { generatorShareUrl } from "../domain/generator-sharing";
import { defaultAnswers } from "../domain/quote";
import { websiteHealthStatus } from "../domain/website-health";
import { quoteIntegrationPath, sameWebsite, websiteAddress, wordpressPlatform, type WebsiteChecks, type WebsiteHealthResult, type WebsiteInstallation } from "../domain/website-integration";

export const installationColumns = "id,website,method,platform,step,page_url,checks,checked_at,connected_at,updated_at,widget_mode,popup_settings";

export function integrationProofHash(verifier: string) {
  return createHash("sha256").update(verifier).digest("hex");
}

export async function readConnectedWidget(id: string) {
  const { data, error } = await privilegedSupabase().from("workspace_website_integrations")
    .select("website,widget_mode,popup_settings,form:workspace_quote_forms!inner(slug)")
    .eq("id", id).eq("method", "inline").not("connected_at", "is", null).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const origin = websiteAddress(data.website)?.origin;
  const form = data.form as unknown as { slug: string } | null;
  if (!origin || !form) return null;
  return { origin, slug: form.slug, mode: data.widget_mode, popup: data.popup_settings };
}

export async function connectedInstallation(id: string, slug: string) {
  const widget = await readConnectedWidget(id);
  return widget?.slug === slug ? widget.origin : null;
}

export async function probePublishedPage(target: URL) {
  try {
    const response = await fetch(target, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4500) });
    if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/html")) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 1048576) return null;
        html += decoder.decode(part.value, { stream: true });
      }
      html += decoder.decode();
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    const version = Number(/<main\s[^>]*\bdata-published-version="(\d+)"/i.exec(html)?.[1]);
    return { version: Number.isSafeInteger(version) && version > 0 ? version : null,
      renderer: /class="customer-card"/.test(html) && /class="customer-form"/.test(html),
      viewport: /<meta\s[^>]*name="viewport"[^>]*width=device-width/i.test(html),
      frameDenied: ["DENY", "SAMEORIGIN"].includes(response.headers.get("x-frame-options")?.toUpperCase() ?? "")
        || /(?:^|;)\s*frame-ancestors\s+'none'\s*(?:;|$)/i.test(response.headers.get("content-security-policy") ?? ""),
    };
  } catch {
    return null;
  }
}

export async function verifyInstallation(installation: WebsiteInstallation | null, page: URL | null, slug: string, version: number | null) {
  const hosted = new URL(generatorShareUrl(appOrigin, slug));
  const parent = installation && websiteAddress(installation.website);
  const inline = installation?.method === "inline";
  const popup = inline && installation.widget_mode === "popup";
  const managed = inline && wordpressPlatform(installation.platform);
  const target = inline ? new URL(quoteIntegrationPath(slug, "inline", installation.connected_at ? installation.id : undefined), appOrigin) : hosted;
  const [live, embed, external, publication] = await Promise.all([
    probePublishedPage(hosted),
    inline && version !== null ? probePublishedPage(target) : null,
    page && parent && sameWebsite(page, parent) && version !== null ? inspectWebsite(page) : null,
    version !== null ? readPublishedQuote(slug).catch(() => null) : null,
  ]);
  const current = inline ? embed : live;
  const matched = current?.version === version && version !== null;
  const typedVersion = version !== null && live?.version === version && matched;
  const stale = version !== null && (Boolean(live?.version && live.version !== version)
    || Boolean(current?.version && current.version !== version));
  const estimate = publication?.version === version && publication && enquiryEstimate(publication.quote, defaultAnswers(publication.quote.fields));
  const pageProof = external?.kind === "page" && external.page;
  const observedPlacement = pageProof && installation && quotationPlacement(pageProof.html, pageProof.url, target,
    installation.method, installation.connected_at ? installation.id : undefined, popup);
  const placement = observedPlacement === "expected";
  const wrongPlacement = observedPlacement === "other";
  const dynamic = pageProof && /<script\b[^>]*(?:type=["']module["']|src=)|<iframe\b/i.test(pageProof.html);
  const needsPublishedPage = page?.href === parent?.href && installation?.page_url === null && managed;
  const scopedOriginWrong = pageProof && managed && installation.connected_at && pageProof.url.origin !== parent?.origin;
  const notes: NonNullable<WebsiteChecks["notes"]> = {};
  const checks: WebsiteChecks = {
    hosted: version === null ? "failed" : live?.renderer && live.version ? "pass" : "unverified",
    publication: version === null || stale ? "failed" : typedVersion ? "pass" : "unverified",
    rendering: !inline && typedVersion && current?.renderer && estimate ? "pass" : "unverified",
    website: pageProof ? "pass" : external?.kind === "missing" ? "failed" : "unverified",
    placement: placement ? "pass" : wrongPlacement || (pageProof && !dynamic && !needsPublishedPage) ? "failed" : "unverified",
    verifiedVersion: version,
    ...(typedVersion && { version }),
    notes,
  };
  notes.hosted = version === null ? "This quotation is paused or archived. Resume it from the builder to make it available."
    : checks.hosted === "pass" ? "The public quotation opened without signing in." : "The hosted quotation could not be confirmed.";
  notes.publication = stale ? "The public renderer returned a different version. Check again after the latest publication is available."
    : typedVersion ? `Published version ${version} is available.`
      : version === null ? "There is no live version for this quotation." : "The active version could not be confirmed at this destination.";
  notes.rendering = checks.rendering === "pass" ? "The hosted form rendered and the pricing engine could calculate its sample inputs."
    : inline ? "Check the quotation on your website in a browser. A page scan cannot establish that an embedded widget runs."
      : "A sample estimate could not be confirmed. Open the hosted form and try entering your service details.";
  if (page) {
    notes.website = pageProof ? "The published website page responded."
      : external?.kind === "missing" ? "This website page returned a page-not-found response." : "The page could not be reached or it blocked verification.";
    notes.placement = placement ? "The expected quotation link or widget was found in the page."
      : wrongPlacement ? "The page uses another quotation or a widget that does not support this display mode."
        : needsPublishedPage ? "Choose the published page where you placed your quotation."
        : dynamic ? "The page uses scripts or frames. The checker could not confirm a quotation there."
          : pageProof ? "The page does not contain the expected quotation link or widget." : "The checker could not inspect the page for this quotation.";
    const pageBlocksFrames = inline && pageProof && /(?:^|;)\s*frame-src\s+'none'\s*(?:;|$)/i
      .test(String(pageProof.headers["content-security-policy"] ?? ""));
    checks.security = (inline && current?.frameDenied) || pageBlocksFrames || scopedOriginWrong || (pageProof && pageProof.url.protocol !== "https:") ? "failed"
      : pageProof && new URL(appOrigin).protocol === "https:" ? "pass" : "unverified";
    notes.security = scopedOriginWrong ? "The site redirects to a different address. Connect the plugin to the final website address."
      : (inline && current?.frameDenied) || pageBlocksFrames ? "Browser security settings block quotation frames on this page."
        : checks.security === "failed" ? "Enable HTTPS on the published website."
          : checks.security === "pass" ? "The site and quotation use HTTPS." : "The HTTPS connection could not be confirmed.";
  } else {
    checks.qr = checks.hosted;
    notes.qr = checks.hosted === "pass" ? "The stable address encoded by the QR code opens the hosted quotation."
      : "The QR code points to the hosted quotation. That page is currently unavailable or could not be checked.";
  }
  if (managed) {
    checks.plugin = scopedOriginWrong || !installation.connected_at ? "failed" : placement ? "pass" : "unverified";
    notes.plugin = checks.plugin === "pass" ? "The approved WordPress or Elementor connection matches this page."
      : scopedOriginWrong ? "Approve the connection again using the final HTTPS site address."
        : !installation.connected_at ? "Connect the InstantQuote plugin in WordPress and publish the selected page."
          : "The connection is approved. Check that the current plugin and quotation block are active on the published page.";
  }
  if (live?.renderer) {
    checks.mobile = !inline && live.viewport ? "pass" : "unverified";
    notes.mobile = checks.mobile === "pass" ? "The hosted form includes its mobile viewport and responsive layout."
      : "Open the published website on a phone to check the size and placement.";
  }
  return checks;
}

export async function recordInstallationCheck(scope: { workspace_id: string; form_id: string }, installation: WebsiteInstallation,
  page: URL, slug: string, version: number | null) {
  const checks = await verifyInstallation(installation, page, slug, version);
  const now = new Date().toISOString();
  if (websiteHealthStatus(checks, false, version) === "healthy") checks.lastSuccessful = now;
  else if (installation.checks?.lastSuccessful) checks.lastSuccessful = installation.checks.lastSuccessful;
  const { data, error } = await privilegedSupabase().from("workspace_website_integrations")
    .update({ page_url: page.href, checks, checked_at: now, step: "verify", updated_at: now })
    .match({ ...scope, id: installation.id, website: installation.website, method: installation.method, platform: installation.platform })
    .eq("updated_at", installation.updated_at).select(installationColumns).maybeSingle<WebsiteInstallation>();
  if (error) throw error;
  return data;
}

export async function recordHostedHealth(scope: { workspace_id: string; form_id: string }, slug: string,
  version: number | null, previous: WebsiteHealthResult | null) {
  const checks = await verifyInstallation(null, null, slug, version);
  const now = new Date().toISOString();
  if (websiteHealthStatus(checks, true, version) === "healthy") checks.lastSuccessful = now;
  else if (previous?.checks.lastSuccessful) checks.lastSuccessful = previous.checks.lastSuccessful;
  const result: WebsiteHealthResult = { checks, checked_at: now };
  let write = privilegedSupabase().from("workspace_quote_forms").update({ hosted_health: result })
    .eq("workspace_id", scope.workspace_id).eq("id", scope.form_id);
  write = version === null ? write.is("published_version", null) : write.eq("published_version", version);
  write = previous ? write.eq("hosted_health->>checked_at", previous.checked_at) : write.is("hosted_health", null);
  const saved = await write.select("id").maybeSingle();
  if (saved.error) throw saved.error;
  return saved.data ? result : null;
}

export async function takeWebsiteScan(workspace: string) {
  const { data, error } = await privilegedSupabase().rpc("take_website_scan", { p_workspace_id: workspace });
  if (error) throw error;
  return data === true;
}
