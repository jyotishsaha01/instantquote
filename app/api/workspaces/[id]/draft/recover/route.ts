import { addsCustomConditions, conditionAccessMessage } from "../../../../../../src/domain/condition-access";
import { draftAccountHeader, recoveredDraftTitle } from "../../../../../../src/domain/draft-recovery";
import { pricingRestriction } from "../../../../../../src/domain/pricing-entitlements";
import { pricingDependencyProblem, reenablePricingProblem } from "../../../../../../src/domain/pricing-lifecycle";
import { conditionProblem } from "../../../../../../src/domain/quote-conditions";
import { draftUpdate, quoteDraft } from "../../../../../../src/domain/quote-draft";
import { sameDesign } from "../../../../../../src/domain/template-design";
import { fromTemplate, templateFor } from "../../../../../../src/domain/templates";
import { builderConditionPolicy } from "../../../../../../src/server/pricing-entitlements";
import { readPrivateTemplate } from "../../../../../../src/server/private-templates";
import { readQuoteDraft } from "../../../../../../src/server/quote-drafts";
import { readJsonObject } from "../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const invalid = () => json({ error: "Check the draft and try again." }, 400);
const conflict = () => json({ error: "The source draft or your access changed. Reopen the editor and try again." }, 409);

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    if (request.headers.get(draftAccountHeader) !== access.user.id) return failed(401);
    const body = await readJsonObject(request, 65 * 1024);
    if (!body || Object.keys(body).some((key) => !["kind", "source", "id", "revision", "configuration"].includes(key))) return invalid();
    const { kind, source, id } = body;
    const edits = draftUpdate({ revision: body.revision, configuration: body.configuration });
    if (!edits || (kind !== "form" && kind !== "template") || typeof source !== "string" || !workspaceIdFormat.test(source)
      || typeof id !== "string" || !workspaceIdFormat.test(id) || source === id) return invalid();

    const workspace = access.row.id;
    const sourceRecord = kind === "template" ? await readPrivateTemplate(access, source) : await readQuoteDraft(access.supabase, workspace, source);
    if (!sourceRecord) return failed(404);
    if ("archived_at" in sourceRecord && sourceRecord.archived_at) return conflict();
    if (sourceRecord.revision <= edits.revision) return conflict();

    let origin: string;
    if ("pricing_origin" in sourceRecord && typeof sourceRecord.pricing_origin === "string") origin = sourceRecord.pricing_origin;
    else {
      const { data, error } = await access.supabase.from("workspace_quote_forms").select("pricing_origin")
        .eq("workspace_id", workspace).eq("id", source).maybeSingle();
      if (error) throw error;
      if (!data) return failed(404);
      origin = data.pricing_origin;
    }
    const previous = sourceRecord.configuration;
    const configuration = { ...edits.configuration, title: recoveredDraftTitle(edits.configuration.title) };
    if (kind === "template" && configuration.automaticIssuance) return invalid();
    if (configuration.conditions?.template && configuration.conditions.template.id !== origin)
      return json({ error: "The industry conditions no longer match the source form." }, 422);
    if (configuration.design && !sameDesign(configuration.design, previous.design)
      && !sameDesign(configuration.design, templateFor(configuration.design.templateId)?.design))
      return json({ error: "Choose a released template appearance." }, 422);
    const issue = pricingDependencyProblem(configuration) ?? reenablePricingProblem(configuration, previous)
      ?? conditionProblem({ ...configuration, timeZone: access.row.time_zone });
    if (issue) return json({ error: issue }, 422);

    const policy = await builderConditionPolicy(workspace, access);
    const baseline = templateFor(origin) ? quoteDraft(fromTemplate(origin)) : null;
    if (addsCustomConditions(configuration, baseline) && !policy.access.authorConditions)
      return json({ error: conditionAccessMessage }, 403);
    if (kind === "template") {
      const restriction = pricingRestriction(configuration, policy.access, origin);
      if (restriction) return json({ error: restriction, code: "pricing-policy" }, 403);
    }

    const { data, error } = await privilegedSupabase().rpc("recover_quote_draft", {
      p_workspace_id: workspace, p_actor_id: access.user.id, p_kind: kind, p_source: source,
      p_source_revision: sourceRecord.revision, p_form_id: id, p_configuration: configuration, p_policy_token: policy.token,
    });
    if (error) throw error;
    if (data === "forbidden") return failed(403);
    return data === "saved" ? json({ id }, 201) : conflict();
  } catch {
    return failed(503);
  }
}
