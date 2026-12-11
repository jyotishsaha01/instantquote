import { after } from "next/server";
import type { WebsiteHealthResult } from "../../../../../src/domain/website-integration";
import { recordHostedHealth, probePublishedPage } from "../../../../../src/server/website-integrations";
import { addsCustomConditions, conditionAccessMessage } from "../../../../../src/domain/condition-access";
import { builderConditionPolicy, builderPricingAccess, workspacePricingAccess } from "../../../../../src/server/pricing-entitlements";
import { currentCatalogue, productPricingRestriction, productTemplateBaseline, productTemplateRelease } from "../../../../../src/server/product-catalogue";
import { quoteCurrencyChange } from "../../../../../src/domain/quote";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { personalName } from "../../../../../src/server/auth";
import { brandOverrides } from "../../../../../src/domain/branding";
import { fieldRegion } from "../../../../../src/domain/field-library";
import { workspaceCountry } from "../../../../../src/domain/markets";
import { draftConfiguration, quoteDraft } from "../../../../../src/domain/quote-draft";
import { publicationError, quoteUnavailable } from "../../../../../src/domain/quote-publication";
import { fromTemplate, fromTemplateWithConditions, templateFor } from "../../../../../src/domain/templates";
import { readQuoteDraft, saveQuoteDraft } from "../../../../../src/server/quote-drafts";
import { quoteForms, quoteHistory } from "../../../../../src/server/quote-publications";
import { evaluateStudioCase, studioAnswers } from "../../../../../src/domain/pricing-studio";
import { quoteFromSavedDraft } from "../../../../../src/server/quote-setup";
import { pricingDigest, studioCases } from "../../../../../src/server/pricing-studio";
import { readJsonObject } from "../../../../../src/server/request-json";
import { appOrigin, privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { asProfile, failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the form details and try again." }, 400);
const conflict = () => json({ error: "The form changed in another tab or session. Reload it before continuing." }, 409);

function version(value: unknown, minimum = 1): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value < 2_147_483_647;
}

// Older clients can still send configuration, but publication always uses the saved draft.
const publicationRequestFields = new Set([
  "action", "template", "form", "lastVersion", "publishedVersion", "revision", "restoreVersion",
  "pricingChecked", "configuration", "confirmed", "pausedVersion", "unavailable",
]);

function publicationFailure(status: unknown) {
  if (status === "forbidden") return failed(403);
  if (status === "not-found") return failed(404);
  if (status === "conflict") return conflict();
  if (status === "retention") return json({ error: "That version is outside your plan’s restoration window. You can still preview its history." }, 409);
  if (status === "test-conflict") return json({ error: "A required pricing check changed. Try publishing again." }, 409);
  if (status === "policy-conflict") return json({ error: "Your workspace’s pricing access changed. Reload and try again." }, 409);
  if (status === "limit") return json({ error: "This workspace has reached its active form limit. Pause or archive a form to free a slot." }, 409);
  return failed(503);
}

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const form = query.get("form");
    if (!form) return json(await quoteForms(access.supabase, access.row.id));
    if (!workspaceIdFormat.test(form)) return failed(404);
    const { data: selected, error } = await access.supabase.from("workspace_quote_forms").select("id,last_version,published_version,paused_version")
      .eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
    if (error) return failed(503);
    if (!selected) return failed(404);
    const before = query.get("before");
    if (before !== null && (!/^\d+$/.test(before) || !version(Number(before)))) return invalid();
    return json(await quoteHistory(access.supabase, access.row.id, form, access.user.id, selected.last_version,
      selected.published_version ?? selected.paused_version, before === null ? undefined : Number(before)));
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 2048);
    if (!input || Object.keys(input).some((key) => !publicationRequestFields.has(key))) return invalid();
    const workspace = access.row.id;
    const client = privilegedSupabase();
    if (input.action === "create") {
      if (typeof input.template !== "string") return invalid();
      const catalogue = await currentCatalogue();
      const idOrAlias = templateFor(input.template)?.id ?? input.template;
      if (input.template !== "blank" && !catalogue.cards.some(({id}) => id === idOrAlias)) return invalid();
      const product = catalogue.samples[idOrAlias];
      const start = input.template === "blank" ? { industry: "custom", title: "Service estimate", fields: [],
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 } } : product
        ? { ...product, ...quoteCurrencyChange(product, access.row.currency) } : fromTemplateWithConditions(input.template, access.row.currency, access.row.country_code);
      const id = randomUUID();
      const { data, error } = await client.rpc("create_quote_form", {
        p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: id,
        p_configuration: quoteDraft({ ...start, appearance: "branding" in start ? start.branding : undefined,
          fieldRegion: { countryCode: access.row.country_code, timeZone: access.row.time_zone } }, access.row.currency),
      });
      if (error) return failed(503);
      return data ? json({ id }, 201) : failed(403);
    }
    if (input.action === "reset-defaults") {
      const { form, revision } = input;
      if (typeof form !== "string" || !workspaceIdFormat.test(form) || !version(revision) || input.confirmed !== true) return invalid();
      const { data: source, error } = await access.supabase.from("workspace_quote_forms").select("pricing_origin,product_version")
        .eq("workspace_id", workspace).eq("id", form).maybeSingle();
      if (error) return failed(503);
      if (!source) return failed(404);
      if (templateFor(source.pricing_origin)?.id !== source.pricing_origin) {
        return json({ error: "Choose a saved industry template to restore suggested defaults." }, 422);
      }
      const draft = await readQuoteDraft(access.supabase, workspace, form);
      if (!draft) return failed(404);
      if (draft.revision !== revision) return conflict();
      const currency = draft.configuration.currencyOverride ?? access.row.currency;
      const fieldRegion = draft.configuration.fieldRegion ?? { countryCode: access.row.country_code, timeZone: access.row.time_zone };
      const defaults = fromTemplateWithConditions(source.pricing_origin, currency, fieldRegion.countryCode);
      const configuration = {
        ...draft.configuration, industry: defaults.industry, currencyOverride: currency, fieldRegion,
        fields: defaults.fields, pricing: defaults.pricing, pricingModel: defaults.pricingModel, conditions: defaults.conditions,
      };
      let token: string | undefined;
      if (addsCustomConditions(draft.configuration, configuration)) {
        const policy = await builderConditionPolicy(workspace, access);
        if (!policy.access.authorConditions) return json({ error: conditionAccessMessage }, 403);
        token = policy.token;
      }
      const result = await saveQuoteDraft(workspace, access.user.id, { configuration, revision }, form, token);
      if (result.error) return failed(503);
      if (result.data === "conflict" || result.data === "policy-conflict") return conflict();
      if (result.data === "not-found") return failed(404);
      return result.data === "saved" ? json({ updated: true }) : failed(403);
    }
    if (input.action === "duplicate") {
      if (typeof input.form !== "string" || !workspaceIdFormat.test(input.form)) return invalid();
      const source = await readQuoteDraft(access.supabase, workspace, input.form);
      if (!source) return failed(404);
      const { configuration, revision } = source;
      const { data: origin, error: originError } = await access.supabase.from("workspace_quote_forms").select("pricing_origin,product_version")
        .eq("workspace_id", workspace).eq("id", input.form).maybeSingle();
      if (originError) return failed(503);
      if (!origin) return failed(404);
      const baseline = await productTemplateBaseline(origin.pricing_origin,configuration,origin.product_version) ?? (templateFor(origin.pricing_origin) ? quoteDraft(fromTemplate(origin.pricing_origin)) : null);
      if (addsCustomConditions(configuration, baseline) && !(await builderPricingAccess(workspace, access)).authorConditions) {
        return json({ error: conditionAccessMessage }, 403);
      }
      const id = randomUUID();
      const { data, error } = await client.rpc("copy_quote_form", {
        p_workspace_id: workspace, p_actor_id: access.user.id, p_source: input.form, p_revision: revision, p_form_id: id,
        p_configuration: { ...configuration, title: configuration.title.slice(0, 74) + " copy" },
      });
      if (error) return failed(503);
      return data === "saved" ? json({ id }, 201) : data === "conflict" ? conflict() : failed(403);
    }
    const { action, form, lastVersion, publishedVersion, pausedVersion = null, revision, restoreVersion } = input;
    if (action !== "publish" && action !== "archive" && action !== "restore"
      && action !== "pause" && action !== "resume" && action !== "availability") return invalid();
    if (typeof form !== "string" || !workspaceIdFormat.test(form) || !version(lastVersion, 0)
      || (publishedVersion !== null && !version(publishedVersion)) || (pausedVersion !== null && !version(pausedVersion))
      || (publishedVersion !== null && pausedVersion !== null)) return invalid();
    const { data: sourceForm, error: sourceError } = await access.supabase.from("workspace_quote_forms")
      .select("slug,pricing_origin,product_version,last_version,published_version,paused_version,hosted_health")
      .eq("workspace_id", workspace).eq("id", form).maybeSingle();
    if (sourceError) return failed(503);
    if (!sourceForm) return failed(404);

    const scope = {
      p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: form,
      p_last_version: lastVersion, p_published_version: publishedVersion, p_paused_version: pausedVersion,
    };
    const invalidatePublic = () => {
      revalidatePath(`/quote/${sourceForm.slug}`);
      revalidatePath(`/embed/${sourceForm.slug}`);
    };

    if (action === "publish") {
      if (!version(revision) || lastVersion === 0 && input.pricingChecked !== true) return invalid();
      const intent = createHash("sha256").update(JSON.stringify([
        workspace, access.user.id, form, lastVersion, publishedVersion, pausedVersion, revision,
      ])).digest("hex");
      const sessionClient = access.supabase;
      const slug = sourceForm.slug;
      async function publicationResult(outcome: string) {
        const { data, error } = await sessionClient.from("workspace_quote_forms").select("published_version,paused_version")
          .eq("workspace_id", workspace).eq("id", form).maybeSingle();
        if (error || !data) return failed(503);
        const committed = outcome === "unchanged" ? publishedVersion ?? pausedVersion : Number(lastVersion) + 1;
        return json({ updated: true, outcome, version: committed, slug,
          live: data.published_version === committed, paused: data.paused_version === committed });
      }
      const { data: receipt, error: receiptError } = await access.supabase.from("workspace_quote_versions").select("version")
        .eq("workspace_id", workspace).eq("form_id", form).eq("publication_intent", intent).eq("published_by", access.user.id).maybeSingle();
      if (receiptError) return failed(503);
      if (receipt) {
        invalidatePublic();
        return publicationResult("replay");
      }
      if (sourceForm.last_version !== lastVersion || sourceForm.published_version !== publishedVersion || sourceForm.paused_version !== pausedVersion) return conflict();
      const draft = await readQuoteDraft(access.supabase, workspace, form);
      if (!draft) return failed(404);
      if (draft.revision !== revision) return conflict();
      const { configuration } = draft;
      const release = await productTemplateRelease(sourceForm.pricing_origin,configuration,sourceForm.product_version);
      const policy = await workspacePricingAccess(workspace);
      if (configuration.conditions?.template && configuration.conditions.template.id !== sourceForm.pricing_origin)
        return json({ error: "Reset industry conditions or use a form created from the matching template." }, 422);
      const issue = publicationError(configuration, access.row.currency, access.row.time_zone);
      if (issue) return json({ error: issue }, 422);
      if (addsCustomConditions(configuration) && !(await builderPricingAccess(workspace, access)).authorConditions) {
        const preset = release?.configuration ?? (templateFor(sourceForm.pricing_origin) ? quoteDraft(fromTemplate(sourceForm.pricing_origin)) : null);
        const { data, error } = lastVersion > 0 ? await access.supabase.from("workspace_quote_versions").select("configuration")
          .eq("workspace_id", workspace).eq("form_id", form).eq("version", lastVersion).maybeSingle() : { data: null, error: null };
        if (error) return failed(503);
        if (addsCustomConditions(configuration, preset, draftConfiguration(data?.configuration) ? data.configuration : null))
          return json({ error: conditionAccessMessage }, 403);
      }
      const restriction = await productPricingRestriction(configuration,policy.access,sourceForm.pricing_origin,sourceForm.product_version);
      if (restriction) return json({ code: "pricing-policy", error: restriction }, 403);
      const digest = pricingDigest(configuration, access.row.currency, access.row.time_zone);
      const scenarios = await studioCases(workspace, { kind: "form", id: form }, undefined, true);
      const staleCases = scenarios.filter(({ result, pricing_digest }) => !result || pricing_digest !== digest);
      if (staleCases.length > 0) {
        const quote = quoteFromSavedDraft(draft, asProfile(access.row));
        if (staleCases.some(({ answers }) => !studioAnswers(answers, quote))) {
          return json({ code: "required-pricing-tests", error: "A required pricing check uses inputs that are missing or have changed. Restore the inputs or ask a teammate with Pricing Testing Studio access to update the scenario." }, 422);
        }
        const { data: checked, error: checkError } = await client.rpc("record_publication_scenario_checks", {
          p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: form, p_revision: revision,
          p_digest: digest, p_currency: access.row.currency, p_time_zone: access.row.time_zone,
          p_results: staleCases.map((scenario) => ({ id: scenario.id, revision: scenario.revision,
            result: evaluateStudioCase(quote, scenario.answers, scenario.expected) })),
        });
        if (checkError) return failed(503);
        if (checked !== "saved") return publicationFailure(checked);
      }
      const { data, error } = await client.rpc("publish_generator", {
        ...scope, p_revision: revision, p_policy_token: policy.token,
        p_pricing_digest: digest,
        p_workspace_currency: access.row.currency, p_workspace_time_zone: access.row.time_zone,
        p_intent: intent, p_publisher_label: personalName(access.user.user_metadata?.display_name)
          || (access.role === "owner" ? "Workspace owner" : "Workspace manager"),
      });
      if (error?.code === "23514" && error.message.includes("quote_version_automatic_limit_precision"))
        return json({ error: "Review and save the automatic issuance maximum in the current currency before publishing." }, 422);
      if (error) return failed(503);
      if (data === "required-tests") return json({ code: "required-pricing-tests", error: "A required pricing check didn’t pass. Review the draft prices or ask a teammate with Pricing Testing Studio access to review the expected result." }, 422);
      if (data === "saved" || data === "replay" || data === "unchanged") {
        if (data !== "unchanged") invalidatePublic();
        if (data === "saved" && lastVersion > 0) after(async () => {
          try {
            const { data: connected } = await client.from("workspace_website_integrations").select("id")
              .eq("workspace_id", workspace).eq("form_id", form).limit(1).maybeSingle();
            const previous = sourceForm.hosted_health as WebsiteHealthResult | null;
            if (connected || previous) {
              const route = new URL("/quote/" + sourceForm.slug, appOrigin);
              const nextVersion = lastVersion + 1;
              const probe = await probePublishedPage(route);
              if (probe?.version && probe.version < nextVersion) invalidatePublic();
              if (previous) await recordHostedHealth({ workspace_id: workspace, form_id: form }, sourceForm.slug, nextVersion, previous);
            }
          } catch { /* Publication has committed. The owner can retry the health check. */ }
        });
        return publicationResult(data);
      }
      return publicationFailure(data);
    }

    let policyToken: string | null = null;
    let configuration = null;
    let backupTitle: string | null = null;
    const unavailable = action === "availability" ? quoteUnavailable(input.unavailable) : null;
    if (action === "availability" && !unavailable) return json({ error: "Check the message and contact details." }, 400);
    if (action === "restore" || action === "resume") {
      const target = action === "restore" ? restoreVersion : pausedVersion;
      if (!version(target) || action === "restore" && (!version(revision) || input.confirmed !== true)) return invalid();
      const { data: source, error } = await access.supabase.from("workspace_quote_versions").select("configuration,currency,time_zone,branding,brand_color")
        .eq("workspace_id", workspace).eq("form_id", form).eq("version", target).maybeSingle();
      if (error) return failed(503);
      if (!source) return failed(404);
      if (!draftConfiguration(source.configuration)) return failed(422);
      const policy = await builderConditionPolicy(workspace, access);
      policyToken = policy.token;
      const release = await productTemplateRelease(sourceForm.pricing_origin,source.configuration,sourceForm.product_version);
      const baseline = release?.configuration ?? (templateFor(sourceForm.pricing_origin) ? quoteDraft(fromTemplate(sourceForm.pricing_origin)) : null);
      if (addsCustomConditions(source.configuration, baseline) && !policy.access.authorConditions)
        return json({ error: conditionAccessMessage }, 403);
      const restriction = await productPricingRestriction(source.configuration,policy.access,sourceForm.pricing_origin,sourceForm.product_version);
      if (restriction) return json({ code: "pricing-policy", error: restriction }, 403);
      const restoreRegion = { countryCode: workspaceCountry(undefined, source.time_zone ?? access.row.time_zone),
        timeZone: source.time_zone ?? access.row.time_zone };
      configuration = { ...source.configuration, currencyOverride: source.currency,
        ...(action === "restore" && {
          ...(!source.configuration.fieldRegion && fieldRegion(restoreRegion) && { fieldRegion: restoreRegion }),
          appearance: brandOverrides(source.branding) ?? { primary: source.brand_color },
        }) };
      const issue = publicationError(configuration, source.currency, source.time_zone ?? access.row.time_zone);
      if (issue) return json({ error: issue }, 422);
      if (action === "restore") {
        const draft = await readQuoteDraft(access.supabase, workspace, form);
        if (!draft || draft.revision !== revision) return conflict();
        backupTitle = (draft.configuration.title.trim() || "Quotation").slice(0, 60).toWellFormed().trimEnd() + " (before restore)";
      }
    }
    const { data, error } = await client.rpc("manage_generator_publication", {
      ...scope, p_action: action, p_revision: action === "restore" ? revision : null,
      p_restore_version: action === "restore" ? restoreVersion : null, p_policy_token: policyToken,
      p_configuration: configuration, p_backup_title: backupTitle, p_unavailable_settings: unavailable,
    });
    if (error) return failed(503);
    if (data?.status !== "saved") return publicationFailure(data?.status);
    if (action !== "restore") invalidatePublic();
    return json({ updated: true, ...(data.backup && { backup: data.backup }) });
  } catch {
    return failed(503);
  }
}
