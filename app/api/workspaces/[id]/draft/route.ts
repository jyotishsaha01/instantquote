import { currentCatalogue, productTemplateBaseline } from "../../../../../src/server/product-catalogue";
import { draftAccountHeader } from "../../../../../src/domain/draft-recovery";
import { conditionProblem } from "../../../../../src/domain/quote-conditions";
import { addsCustomConditions, conditionAccessMessage } from "../../../../../src/domain/condition-access";
import { builderConditionPolicy } from "../../../../../src/server/pricing-entitlements";
import { draftUpdate, quoteDraft } from "../../../../../src/domain/quote-draft";
import { pricingDependencyProblem, reenablePricingProblem } from "../../../../../src/domain/pricing-lifecycle";
import { fromTemplate, templateFor } from "../../../../../src/domain/templates";
import { sameDesign } from "../../../../../src/domain/template-design";
import { readQuoteDraft, saveQuoteDraft } from "../../../../../src/server/quote-drafts";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const conflict = () => json({ error: "This draft changed in another tab or session." }, 409);

export async function GET(request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    const editorAccount = request.headers.get(draftAccountHeader);
    if (editorAccount !== null && editorAccount !== access.user.id) return failed(401);
    const form = new URL(request.url).searchParams.get("form") ?? access.row.id;
    if (!workspaceIdFormat.test(form)) return failed(404);
    const draft = await readQuoteDraft(access.supabase, access.row.id, form);
    return !draft && form !== access.row.id ? failed(404) : json(draft);
  } catch {
    return failed(503);
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const editorAccount = request.headers.get(draftAccountHeader);
    if (editorAccount !== null && editorAccount !== access.user.id) return failed(401);
    const form = new URL(request.url).searchParams.get("form") ?? access.row.id;
    if (!workspaceIdFormat.test(form)) return failed(404);
    const draft = draftUpdate(await readJsonObject(request, 64 * 1024));
    if (!draft) return json({ error: "Some draft settings are invalid. Check the form fields and prices." }, 400);
    let policyToken: string | undefined;
    const before = await readQuoteDraft(access.supabase, access.row.id, form);
    if (before && before.revision !== draft.revision) return conflict();
    const previous = before?.configuration ?? null;
    const design = draft.configuration.design;
    if (design && !sameDesign(design, previous?.design)
      && !sameDesign(design,(await currentCatalogue()).cards.find(({id}) => id === design.templateId)?.design)) {
      return json({ error: "Choose a released template appearance." }, 422);
    }
    const dependency = pricingDependencyProblem(draft.configuration)
      ?? reenablePricingProblem(draft.configuration, previous);
    if (dependency) return json({ error: dependency }, 422);
    const rulesChanged = addsCustomConditions(draft.configuration, previous)
      || (previous !== null && addsCustomConditions(previous, draft.configuration));
    if (rulesChanged) {
      const { data: source, error } = await access.supabase.from("workspace_quote_forms").select("pricing_origin,product_version")
        .eq("workspace_id", access.row.id).eq("id", form).maybeSingle();
      if (error) return failed(503);
      const origin = source?.pricing_origin;
      const defaults = origin ? await productTemplateBaseline(origin,draft.configuration,source.product_version)
        ?? (templateFor(origin) ? quoteDraft(fromTemplate(origin)) : null) : null;
      if (addsCustomConditions(draft.configuration, previous, defaults)
        || (previous && addsCustomConditions(previous, draft.configuration, defaults))) {
        const policy = await builderConditionPolicy(access.row.id, access);
        if (!policy.access.authorConditions) return json({ error: conditionAccessMessage, code: "pricing-policy" }, 403);
        policyToken = policy.token;
      }
    }
    if (draft.configuration.conditions && rulesChanged) {
      const problem = conditionProblem({ ...draft.configuration, timeZone: access.row.time_zone });
      if (problem) return json({ error: problem }, 422);
    }
    const { data, error } = await saveQuoteDraft(access.row.id, access.user.id, draft, form, policyToken);
    if (error) return failed(503);
    if (data === "policy-conflict") return json({ code: "policy-conflict", error: "Your workspace’s pricing access changed. Reload before saving custom conditions." }, 409);
    if (data === "forbidden") return failed(403);
    if (data === "not-found") return failed(404);
    if (data === "conflict") return conflict();
    if (data !== "saved") return failed(503);
    return json({ configuration: draft.configuration, revision: draft.revision + 1 });
  } catch {
    return failed(503);
  }
}
