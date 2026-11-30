import { addsCustomConditions, conditionAccessMessage } from "../../../../../src/domain/condition-access";
import { pricingRestriction } from "../../../../../src/domain/pricing-entitlements";
import { builderConditionPolicy, builderPricingAccess, workspacePricingAccess } from "../../../../../src/server/pricing-entitlements";
import { randomUUID } from "node:crypto";
import { draftConfiguration, quoteDraft } from "../../../../../src/domain/quote-draft";
import { publicationError } from "../../../../../src/domain/quote-publication";
import { fromTemplate, fromTemplateWithConditions, templateFor } from "../../../../../src/domain/templates";
import { readQuoteDraft, saveQuoteDraft } from "../../../../../src/server/quote-drafts";
import { quoteForms, quoteHistory } from "../../../../../src/server/quote-publications";
import { pricingDigest } from "../../../../../src/server/pricing-studio";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the form details and try again." }, 400);
const conflict = () => json({ error: "The form changed in another tab or session. Reload it before continuing." }, 409);

function version(value: unknown, minimum = 1): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value < 2_147_483_647;
}

// Older clients can still send configuration, but publication always uses the saved draft.
const publicationRequestFields = new Set([
  "action", "template", "form", "lastVersion", "publishedVersion", "revision", "restoreVersion",
  "pricingChecked", "configuration", "confirmed",
]);

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const form = query.get("form");
    if (!form) return json(await quoteForms(access.supabase, access.row.id));
    if (!workspaceIdFormat.test(form)) return failed(404);
    const { data: selected, error } = await access.supabase.from("workspace_quote_forms").select("id")
      .eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
    if (error) return failed(503);
    if (!selected) return failed(404);
    const before = query.get("before");
    if (before !== null && (!/^\d+$/.test(before) || !version(Number(before)))) return invalid();
    return json(await quoteHistory(access.supabase, access.row.id, form, before === null ? undefined : Number(before)));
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
      if (typeof input.template !== "string" || (input.template !== "blank" && !templateFor(input.template))) return invalid();
      const start = input.template === "blank" ? { industry: "custom", title: "Service estimate", fields: [],
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 } } : fromTemplateWithConditions(input.template, access.row.currency, access.row.country_code);
      const id = randomUUID();
      const { data, error } = await client.rpc("create_quote_form", {
        p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: id,
        p_configuration: quoteDraft({ ...start,
          fieldRegion: { countryCode: access.row.country_code, timeZone: access.row.time_zone } }, access.row.currency),
      });
      if (error) return failed(503);
      return data ? json({ id }, 201) : failed(403);
    }
    if (input.action === "reset-defaults") {
      const { form, revision } = input;
      if (typeof form !== "string" || !workspaceIdFormat.test(form) || !version(revision) || input.confirmed !== true) return invalid();
      const { data: source, error } = await access.supabase.from("workspace_quote_forms").select("pricing_origin")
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
      const { data: origin, error: originError } = await access.supabase.from("workspace_quote_forms").select("pricing_origin")
        .eq("workspace_id", workspace).eq("id", input.form).maybeSingle();
      if (originError) return failed(503);
      if (!origin) return failed(404);
      const baseline = templateFor(origin.pricing_origin) ? quoteDraft(fromTemplate(origin.pricing_origin)) : null;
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
    const { action, form, lastVersion, publishedVersion, revision, restoreVersion } = input;
    if (action !== "publish" && action !== "archive" && action !== "restore") return invalid();
    if (typeof form !== "string" || !workspaceIdFormat.test(form) || !version(lastVersion, 0)
      || (publishedVersion !== null && !version(publishedVersion))) return invalid();
    let policyToken: string | null = null;
    let validatedPricingDigest: string | null = null;
    if (action !== "archive") {
      const policy = await workspacePricingAccess(workspace);
      policyToken = policy.token;
      let pricingOrigin = "custom";
      const { data: sourceForm, error: sourceError } = await access.supabase.from("workspace_quote_forms").select("pricing_origin")
        .eq("workspace_id", workspace).eq("id", form).maybeSingle();
      if (sourceError) return failed(503);
      if (!sourceForm) return failed(404);
      pricingOrigin = sourceForm.pricing_origin;
      if (action === "publish") {
        if (!version(revision) || input.pricingChecked !== true) return invalid();
        const draft = await readQuoteDraft(access.supabase, workspace, form);
        if (!draft) return failed(404);
        if (draft.revision !== revision) return conflict();
        if (draft.configuration.conditions?.template && draft.configuration.conditions.template.id !== pricingOrigin) {
          return json({ error: "Reset industry conditions or use a form created from the matching template." }, 422);
        }
        const issue = publicationError(draft.configuration, access.row.currency, access.row.time_zone);
        if (issue) return json({ error: issue }, 422);
        validatedPricingDigest = pricingDigest(draft.configuration, access.row.currency, access.row.time_zone);
        if (addsCustomConditions(draft.configuration) && !(await builderPricingAccess(workspace, access)).authorConditions) {
          const preset = templateFor(pricingOrigin) ? quoteDraft(fromTemplate(pricingOrigin)) : null;
          const { data: published, error } = lastVersion > 0 ? await access.supabase.from("workspace_quote_versions").select("configuration")
            .eq("workspace_id", workspace).eq("form_id", form).eq("version", lastVersion).maybeSingle() : { data: null, error: null };
          if (error) return failed(503);
          const baseline = draftConfiguration(published?.configuration) ? published.configuration : null;
          if (addsCustomConditions(draft.configuration, preset, baseline)) return json({ error: conditionAccessMessage }, 403);
        }
        const restriction = pricingRestriction(draft.configuration, policy.access, pricingOrigin);
        if (restriction) return json({ code: "pricing-policy", error: restriction }, 403);
      } else {
        if (!version(restoreVersion)) return invalid();
        const { data: source, error } = await access.supabase.from("workspace_quote_versions").select("configuration,currency")
          .eq("workspace_id", workspace).eq("form_id", form).eq("version", restoreVersion).maybeSingle();
        if (error) return failed(503);
        if (!source) return failed(404);
        if (!draftConfiguration(source.configuration)) return failed(422);
        const issue = publicationError(source.configuration, source.currency, access.row.time_zone);
        if (issue && (source.configuration.conditions || source.configuration.fields.some((field) => field.settings))) return json({ error: issue }, 422);
        const restriction = pricingRestriction(source.configuration, policy.access, pricingOrigin);
        if (restriction) return json({ code: "pricing-policy", error: restriction }, 403);
      }
    }

    const scope = {
      p_policy_token: policyToken, p_workspace_id: workspace, p_actor_id: access.user.id, p_form_id: form,
      p_last_version: lastVersion, p_published_version: publishedVersion,
    };
    const { data, error } = action === "publish"
      ? await client.rpc("publish_tested_quote", {
        ...scope, p_revision: revision, p_pricing_digest: validatedPricingDigest,
        p_workspace_currency: access.row.currency, p_workspace_time_zone: access.row.time_zone,
      })
      : await client.rpc("change_entitled_quote_publication", {
        ...scope, p_action: action, p_revision: null, p_restore_version: action === "restore" ? restoreVersion : null,
      });
    if (error?.code === "23514" && error.message.includes("quote_version_automatic_limit_precision")) {
      return json({ error: "Review and save the automatic issuance maximum in the current currency before publishing." }, 422);
    }
    if (error) return failed(503);
    if (data === "forbidden") return failed(403);
    if (data === "not-found") return failed(404);
    if (data === "conflict") return conflict();
    if (data === "required-tests") return json({ code: "required-pricing-tests", error: "Run the required pricing tests for the current prices and resolve any failures before publishing." }, 422);
    if (data === "policy-conflict") return json({ error: "The workspace pricing policy changed. Reload before publishing." }, 409);
    if (data === "limit") return json({ error: "This workspace has reached its active form limit. Archive a published form to free a slot. Your draft is saved." }, 409);
    return data === "saved" ? json({ updated: true }) : failed(503);
  } catch {
    return failed(503);
  }
}
