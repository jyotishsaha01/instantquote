import { quotationPopupSettings } from "../../../../../src/domain/quotation-popup";
import { connectionProof, sameWebsite, websiteAddress, websiteInstallationId, websitePlatform, wordpressPlatform, type WebsiteHealthResult, type WebsiteInstallation } from "../../../../../src/domain/website-integration";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { installationColumns, recordHostedHealth, recordInstallationCheck, takeWebsiteScan } from "../../../../../src/server/website-integrations";
import { platformFromPage, scanWebsite } from "../../../../../src/server/website-scan";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the website address and try again." }, 400);
const notAvailable = () => json({ error: "This website connection or quotation is unavailable." }, 404);
const validId = (id: unknown): id is string => typeof id === "string" && websiteInstallationId.test(id);
const requestLimit = () => json({ error: "Too many website checks. Wait a minute and try again." }, 429);
const responseError = () => json({ error: "Website setup couldn’t be saved. Your published link is still available." }, 503);

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const form = query.get("form");
    if (!validId(form)) return invalid();
    if (query.get("scope") === "hosted") {
      const result = await access.supabase.from("workspace_quote_forms").select("hosted_health")
        .eq("workspace_id", id).eq("id", form).maybeSingle<{ hosted_health: WebsiteHealthResult | null }>();
      if (result.error) throw result.error;
      return result.data ? json(result.data.hosted_health) : notAvailable();
    }
    const { data, error } = await privilegedSupabase().from("workspace_website_integrations")
      .select(installationColumns).eq("workspace_id", id).eq("form_id", form).order("updated_at", { ascending: false });
    if (error) throw error;
    return json(data);
  } catch {
    return responseError();
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 4096);
    if (!input || !validId(input.form)) return invalid();
    const { data: form, error: formError } = await access.supabase.from("workspace_quote_forms")
      .select("id,slug,published_version,hosted_health").eq("workspace_id", id).eq("id", input.form)
      .maybeSingle<{ id: string; slug: string; published_version: number | null; hosted_health: WebsiteHealthResult | null }>();
    if (formError) throw formError;
    if (!form) return notAvailable();
    const service = privilegedSupabase();
    const scoped = () => service.from("workspace_website_integrations");
    const scope = { workspace_id: id, form_id: input.form };
    if (input.action === "remove" && validId(input.id)) {
      const { data, error } = await scoped().delete().match({ ...scope, id: input.id }).select("id").maybeSingle();
      if (error) throw error;
      return data ? json({ removed: true }) : notAvailable();
    }
    if (input.action === "health" && input.id === undefined) {
      if (!await takeWebsiteScan(id)) return requestLimit();
      const checked = await recordHostedHealth(scope, form.slug, form.published_version, form.hosted_health);
      return checked ? json(checked) : json({ error: "The published quotation changed. Check it again." }, 409);
    }
    if (!form.published_version && input.action !== "verify") return notAvailable();

    if (input.action === "detect") {
      const website = websiteAddress(input.website);
      if (!website) return invalid();
      if (!await takeWebsiteScan(id)) return requestLimit();
      const scanned = await scanWebsite(website);
      return json({ platform: scanned ? platformFromPage(scanned) : "unknown", reachable: Boolean(scanned),
        ...(scanned && sameWebsite(website, scanned.url) && { website: scanned.url.href }) });
    }

    if (input.action === "save") {
      const website = websiteAddress(input.website);
      if (!website || !websitePlatform(input.platform) || !["button", "inline"].some((value) => value === input.method)
        || !["platform", "install", "verify"].some((value) => value === input.step)) return invalid();
      if (input.id !== undefined && !validId(input.id)) return invalid();
      const details = { website: website.href, method: input.method, platform: input.platform, step: input.step, updated_at: new Date().toISOString() };
      if (validId(input.id)) {
        const { data: current, error } = await scoped().select(installationColumns).match({ ...scope, id: input.id }).maybeSingle<WebsiteInstallation>();
        if (error) throw error;
        if (!current) return notAvailable();
        const changed = current.website !== details.website || current.method !== details.method || current.platform !== details.platform;
        if (changed && current.connected_at) return json({ error: "Add a new installation to connect a different site or method." }, 409);
        const query = scoped().update({ ...details, ...(changed && { page_url: null, checks: null, checked_at: null,
          connection_hash: null, connection_expires_at: null, widget_mode: "inline" }) }).match({ ...scope, id: input.id });
        const updated = await (changed ? query.is("connected_at", null) : query).select(installationColumns).maybeSingle();
        if (updated.error) throw updated.error;
        return updated.data ? json(updated.data) : notAvailable();
      }
      const inserted = await scoped().insert({ ...scope, ...details }).select(installationColumns).single();
      if (inserted.error) throw inserted.error;
      return json(inserted.data, 201);
    }

    if (!validId(input.id)) return invalid();
    const { data: installation, error: installationError } = await scoped().select(installationColumns)
      .match({ ...scope, id: input.id }).maybeSingle<WebsiteInstallation>();
    if (installationError) throw installationError;
    if (!installation) return notAvailable();
    if (input.action === "widget") {
      if (installation.method !== "inline" || !wordpressPlatform(installation.platform)) return notAvailable();
      const settings = quotationPopupSettings(input.settings);
      if (!settings || (input.mode !== "inline" && input.mode !== "popup")) {
        return json({ error: "Choose a supported widget mode and check the button settings." }, 400);
      }
      const modeChanged = input.mode !== installation.widget_mode;
      const updated = await scoped().update({ widget_mode: input.mode, popup_settings: settings,
        ...(modeChanged && { checked_at: null }),
        updated_at: new Date().toISOString() })
        .match({ ...scope, id: installation.id, method: "inline", platform: installation.platform })
        .eq("updated_at", installation.updated_at).select(installationColumns).maybeSingle<WebsiteInstallation>();
      if (updated.error) throw updated.error;
      if (!updated.data) return json({ error: "Setup changed. Reload it and try again." }, 409);
      const page = modeChanged && websiteAddress(installation.page_url);
      if (page && await takeWebsiteScan(id)) {
        const refreshed = await recordInstallationCheck(scope, updated.data, page, form.slug, form.published_version).catch(() => null);
        if (refreshed) return json(refreshed);
      }
      return json(updated.data);
    }
    if (input.action === "authorize") {
      if (installation.method !== "inline" || !wordpressPlatform(installation.platform) || installation.connected_at
        || typeof input.challenge !== "string" || !connectionProof.test(input.challenge)) return invalid();
      const site = websiteAddress(input.website);
      if (!site || site.protocol !== "https:" || site.href !== installation.website) return invalid();
      const updated = await scoped().update({ connection_hash: input.challenge,
        connection_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), updated_at: new Date().toISOString() })
        .match({ ...scope, id: input.id, website: site.href, method: "inline", platform: installation.platform })
        .is("connected_at", null).select("id").maybeSingle();
      if (updated.error?.code === "23505") return json({ error: "That request has already been authorized. Start again in WordPress." }, 409);
      if (updated.error) throw updated.error;
      return updated.data ? json({ approved: true }) : notAvailable();
    }
    if (input.action === "verify") {
      const page = websiteAddress(input.page === undefined ? installation.page_url ?? installation.website : input.page);
      const site = websiteAddress(installation.website);
      if (!page || !site || !sameWebsite(page, site)) return json({ error: "Enter a published page on the website you selected." }, 400);
      if (!await takeWebsiteScan(id)) return requestLimit();
      const checked = await recordInstallationCheck(scope, installation, page, form.slug, form.published_version);
      return checked ? json(checked) : json({ error: "Setup changed. Reload it and try again." }, 409);
    }
    return invalid();
  } catch {
    return responseError();
  }
}
