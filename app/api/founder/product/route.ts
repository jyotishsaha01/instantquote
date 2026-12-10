import { studioArtwork } from "../../../../src/domain/template-design";
import { productArtRecord } from "../../../../src/server/product-artwork";
import { configuredPricingAccess, existingPricingAccess, pricingRestriction } from "../../../../src/domain/pricing-entitlements";
import { revalidatePath } from "next/cache";
import { fixtureQuote, productActivationProblem, productKey, productKinds, productPayload, productQuote, releaseFeaturePlans, type ProductEntitlement, type ProductEnvironment, type ProductKind, type ProductTemplate } from "../../../../src/domain/product-configuration";
import { evaluateStudioCase } from "../../../../src/domain/pricing-studio";
import { founderAccess, productEpoch, productRecords, studioHistory } from "../../../../src/server/founder-studio";
import { readJsonObject } from "../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../src/server/supabase";
import { failed, json } from "../../../../src/server/workspaces";

const env = (value: unknown): value is ProductEnvironment => value === "live" || value === "sandbox";
const kindOf = (value: unknown): value is ProductKind => productKinds.some((kind) => kind === value);
const keyOf = (value: unknown): value is string => typeof value === "string" && productKey.test(value);
const revisionOf = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) < 2147483647;

export async function GET(request: Request) {
  try {
    const authority = await founderAccess();
    if (authority.status !== 200) return failed(authority.status);
    const query = new URL(request.url).searchParams;
    const environment = query.get("environment");
    if (!env(environment)) return failed(400);
    const kind = query.get("kind");
    const key = query.get("key");
    if (kind !== null || key !== null) {
      if (!kindOf(kind) || !keyOf(key)) return failed(400);
      return json(await studioHistory(environment,kind,key));
    }
    return json(await productRecords(environment));
  } catch { return failed(503); }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const authority = await founderAccess();
    if (authority.status !== 200) return failed(authority.status);
    const body = await readJsonObject(request,120000);
    if (!body) return failed(400);
    const { environment,kind,key,revision,action,configuration,version } = body;
    if (!env(environment) || !kindOf(kind) || !keyOf(key) || !revisionOf(revision)
      || !["save","activate","retire","restore","test"].includes(String(action))) return failed(400);
    const db = privilegedSupabase();
    const epoch = await productEpoch(environment);
    const records = await productRecords(environment);
    const record = records.find((item) => item.kind === kind && item.key === key);
    if ((record?.revision ?? 0) !== revision) return json({ error: "This configuration changed. Reload Studio before continuing." },409);

    let snapshot = null;
    if (action !== "restore") {
      const source = action === "save" ? configuration : action === "retire" ? record?.snapshot : record?.draft;
      snapshot = productPayload(kind,key,source);
      if (!snapshot) return json({ error: "Check the supported fields and values in this configuration." },422);
      const artwork = kind === "template" && (snapshot as ProductTemplate).configuration.design?.artwork;
      if (studioArtwork(artwork) && (await productArtRecord(artwork))?.environment !== environment)
        return json({error:"Choose artwork from this Studio environment."},422);
    }
    if (action === "restore" && (!revisionOf(version) || version === 0)) return failed(400);
    if (action === "test") {
      if (kind !== "template" || !snapshot) return failed(400);
      const template = snapshot as ProductTemplate;
      const quote = productQuote(template);
      return json({ results: template.fixtures.map(({ name,plan,answers,expected,country }) => {
        const policy = records.find((row) => row.kind === "entitlement" && row.active &&
          row.key === template.industry.toLowerCase() + "-" + plan)?.snapshot as ProductEntitlement | undefined;
        const profile = policy ? configuredPricingAccess({...policy,authorConditions:plan === "agency"})
          : {...existingPricingAccess,plan};
        const allowed = releaseFeaturePlans(template,records);
        const eligibility = allowed && !allowed.includes(plan) ? "This plan is outside an attached feature’s eligibility."
          : pricingRestriction(template.configuration,profile,key,{title:template.name,tier:template.tier});
        return { name,plan,country,eligibility,...evaluateStudioCase(fixtureQuote(quote,country),answers,expected) };
      }), issue: productActivationProblem(kind,key,template,records,environment) });
    }
    if ((action === "activate" || action === "retire") && snapshot) {
      const issue = productActivationProblem(kind,key,snapshot,records,environment,action === "retire");
      if (issue) return json({ error: issue },422);
      if (action === "retire" && record?.active !== true) return failed(409);
      if (kind === "template" && action === "activate") {
        const previous = record?.version ?? 0;
        const template = structuredClone(snapshot as ProductTemplate);
        template.configuration.design!.revision = Math.max(2, previous + 2);
        const plans = releaseFeaturePlans(template,records);
        if (plans) template.eligiblePlans = plans;
        else delete template.eligiblePlans;
        const theme = records.find((item) => item.kind === "theme" && item.key === template.theme && item.active)?.snapshot;
        if (theme && "appearance" in theme) template.configuration.appearance = { ...theme.appearance, ...template.configuration.appearance };
        snapshot = template;
      }
    }
    const { data,error } = await db.rpc("change_product_configuration", {
      p_environment: environment,p_kind: kind,p_key:key,p_revision:revision,p_action:action,
      p_snapshot: snapshot,p_actor: authority.account.user.id,p_restore_version: action === "restore" ? version : null,
      p_catalogue_epoch: epoch,
    });
    if (error) return failed(503);
    if (data?.status === "conflict") return json({ error: "The catalogue changed during review. Reload and review it again." },409);
    if (data?.status === "missing") return failed(404);
    if (data?.status !== "saved") return failed(503);
    if (environment === "live" && (action === "activate" || action === "retire")) {
      revalidatePath("/templates","layout");
      revalidatePath("/sample");
      revalidatePath("/app","layout");
      revalidatePath("/help");
    }
    return json(data);
  } catch { return failed(503); }
}
