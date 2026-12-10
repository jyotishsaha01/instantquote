import { draftAccountHeader } from "../../../../../src/domain/draft-recovery";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { addsCustomConditions, conditionAccessMessage } from "../../../../../src/domain/condition-access";
import { conditionProblem } from "../../../../../src/domain/quote-conditions";
import { privateTemplateDetails, reusableConfiguration } from "../../../../../src/domain/private-template";
import { pricingRestriction } from "../../../../../src/domain/pricing-entitlements";
import { draftConfiguration, quoteDraft } from "../../../../../src/domain/quote-draft";
import { publicationError } from "../../../../../src/domain/quote-publication";
import { pricingDependencyProblem, reenablePricingProblem } from "../../../../../src/domain/pricing-lifecycle";
import { sameDesign } from "../../../../../src/domain/template-design";
import { fromTemplateWithConditions, templateFor } from "../../../../../src/domain/templates";
import { builderConditionPolicy } from "../../../../../src/server/pricing-entitlements";
import { privateTemplateSource, privateTemplates, readPrivateTemplate } from "../../../../../src/server/private-templates";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const validId = (value: unknown): value is string => typeof value === "string" && workspaceIdFormat.test(value);
const missing = () => json({ error: "This template is unavailable in your workspace." }, 404);
const invalid = () => json({ error: "Check the template details and try again." }, 400);
const conflict = () => json({ error: "The saved form, template or plan changed. Refresh and try again." }, 409);

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const editorAccount = request.headers.get(draftAccountHeader);
    if (editorAccount !== null && editorAccount !== access.user.id) return failed(401);
    const id = new URL(request.url).searchParams.get("template");
    if (id !== null) {
      if (!validId(id)) return missing();
      const record = await readPrivateTemplate(access, id);
      return record ? json({ configuration: record.configuration, revision: record.revision, name: record.name, archived: Boolean(record.archived_at) }) : missing();
    }
    const list = await privateTemplates(access);
    return list ? json(list) : missing();
  } catch {
    return failed(503);
  }
}

const keySets = {
  save: ["id", "revision", "details"],
  details: ["id", "revision", "details"],
  edit: ["id", "revision", "configuration"],
  favourite: ["id", "favourite"],
  archive: ["id", "revision"],
  restore: ["id", "revision"],
  delete: ["id", "revision", "confirmed"],
  duplicate: ["id", "revision"],
  copy: ["id", "revision", "destination", "confirmed"],
  use: ["id", "revision"],
} as const;

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const editorAccount = request.headers.get(draftAccountHeader);
    if (editorAccount !== null && editorAccount !== access.user.id) return failed(401);
    const body = await readJsonObject(request, 64 * 1024);
    if (!body || typeof body.action !== "string" || !Object.hasOwn(keySets, body.action) || !validId(body.id)) return invalid();
    const action = body.action as keyof typeof keySets;
    if (Object.keys(body).some((key) => key !== "action" && !(keySets[action] as readonly string[]).includes(key))) return invalid();
    const revision = body.revision;
    if (action !== "favourite" && (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 || revision >= 2147483647))
      return invalid();
    if ((action === "delete" || action === "copy") && body.confirmed !== true) return invalid();
    if (action === "favourite" && typeof body.favourite !== "boolean") return invalid();
    if (action === "copy" && (!validId(body.destination) || body.destination === access.row.id)) return invalid();
    const destination = action === "copy" && validId(body.destination) ? await workspaceAccess(body.destination, "manageForms") : access;
    if (destination.status !== 200) return failed(destination.status);

    const source = action === "save" ? await privateTemplateSource(access, body.id) : await readPrivateTemplate(access, body.id);
    if (!source) return missing();
    if (action !== "edit" && action !== "favourite" && source.revision !== revision) return conflict();
    const metadata = action === "save" || action === "details" ? privateTemplateDetails(body.details) : null;
    if ((action === "save" || action === "details") && !metadata) return invalid();

    const enforcePricing = action === "save" || action === "edit" || action === "restore" || action === "duplicate" || action === "copy" || action === "use";
    const policy = enforcePricing ? await builderConditionPolicy(access.row.id, access) : null;
    const targetPolicy = action === "copy" ? await builderConditionPolicy(destination.row.id, destination) : policy;
    if (action === "copy" && policy?.access.plan !== "agency")
      return json({ error: "Copying across workspaces requires an Agency source workspace." }, 403);

    let configuration = source.configuration;
    if (action === "edit") {
      if (!draftConfiguration(body.configuration) || body.configuration.automaticIssuance) return invalid();
      configuration = body.configuration;
      if (configuration.design && !sameDesign(configuration.design, source.configuration.design)
        && !sameDesign(configuration.design, templateFor(configuration.design.templateId)?.design))
        return json({ error: "Choose a released appearance." }, 422);
    }
    configuration = reusableConfiguration(configuration, access.row.currency, {
      countryCode: access.row.country_code, timeZone: access.row.time_zone,
    });
    if (action === "copy") delete configuration.reusableCopies;
    if (action === "edit" && source.revision !== revision) {
      // A lost response may cause the autosaver to retry a write that already committed.
      if (!source.archived_at && source.revision === Number(revision) + 1 && isDeepStrictEqual(source.configuration, configuration)) {
        return json({ configuration, revision: source.revision });
      }
      return conflict();
    }
    if (targetPolicy) {
      const error = action === "edit" ? pricingDependencyProblem(configuration) ?? reenablePricingProblem(configuration, source.configuration)
        ?? conditionProblem(configuration) : publicationError(configuration, destination.row.currency, destination.row.time_zone);
      if (error) return json({ error }, 422);
      const origin = templateFor(source.pricing_origin);
      if (configuration.conditions?.template && configuration.conditions.template.id !== source.pricing_origin)
        return json({ error: "Use conditions from the original template or reset them." }, 422);
      const baseline = origin ? quoteDraft(fromTemplateWithConditions(origin.id, configuration.currencyOverride ?? access.row.currency,
        configuration.fieldRegion?.countryCode ?? access.row.country_code)) : null;
      const unauthorizedConditions = action === "edit"
        ? addsCustomConditions(configuration, source.configuration, baseline) ||
          addsCustomConditions(source.configuration, configuration, baseline)
        : addsCustomConditions(configuration, baseline);
      if (unauthorizedConditions && !targetPolicy.access.authorConditions)
        return json({ error: conditionAccessMessage, code: "pricing-policy" }, 403);
      const restriction = (action === "copy" && policy ? pricingRestriction(configuration, policy.access, source.pricing_origin) : null)
        ?? pricingRestriction(configuration, targetPolicy.access, source.pricing_origin);
      if (restriction) return json({ error: restriction, code: "pricing-policy" }, 403);
    }

    const record = "name" in source ? source : null;
    const details = metadata ?? (record && (action === "copy" || action === "duplicate") ? {
      name: action === "duplicate" ? record.name.slice(0, 74).trimEnd() + " copy" : record.name,
      description: record.description, category: record.category,
    } : action === "favourite" ? { favourite: body.favourite } : {});
    const creates = action === "save" || action === "duplicate" || action === "copy" || action === "use";
    const newId = creates ? randomUUID() : body.id;
    const { data, error } = await privilegedSupabase().rpc("mutate_quote_template", {
      p_workspace_id: access.row.id, p_destination_id: destination.row.id, p_actor_id: access.user.id, p_action: action,
      p_id: body.id, p_new_id: newId, p_revision: revision ?? null, p_details: details, p_configuration: configuration,
      p_source_policy: policy?.token ?? null, p_destination_policy: targetPolicy?.token ?? null,
    });
    if (error) return failed(503);
    if (data === "not-found") return missing();
    if (data === "policy-conflict") return json({ error: "Your pricing access changed. Reload before saving.", code: "policy-conflict" }, 409);
    if (data === "conflict") return conflict();
    if (data === "limit") return json({ error: "Your private template allowance is full. Archived templates still count. Delete a template to free a slot.", code: "limit" }, 409);
    if (data === "forbidden") return failed(403);
    if (data !== "saved") return invalid();
    return action === "edit" ? json({ configuration, revision: source.revision + 1 }) : json({ id: newId }, creates ? 201 : 200);
  } catch {
    return failed(503);
  }
}
