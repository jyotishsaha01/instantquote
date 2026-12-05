import "server-only";

import { createHash } from "node:crypto";
import { quoteDraft, type DraftConfiguration } from "../domain/quote-draft";
import { studioPresets, type SavedStudioCase, type StudioCase, type StudioResult, type StudioSource } from "../domain/pricing-studio";
import { copyReusableIntoDraft } from "../domain/reusable-draft";
import { standardPricing } from "../domain/pricing-model";
import { currentCatalogue } from "./product-catalogue";
import { fromTemplateWithConditions } from "../domain/templates";
import { workspacePricingAccess } from "./pricing-entitlements";
import { readPrivateTemplate } from "./private-templates";
import { readQuoteDraft } from "./quote-drafts";
import { quoteFromSavedDraft } from "./quote-setup";
import { listReusableItems, readReusableItem } from "./reusable-services";
import { privilegedSupabase } from "./supabase";
import { asProfile, workspaceIdFormat, type currentAccount, type workspaceAccess } from "./workspaces";

export type PricingStudioWorkspace = Extract<Awaited<ReturnType<typeof workspaceAccess>>, { status: 200 }>;
type Account = NonNullable<Awaited<ReturnType<typeof currentAccount>>>;
export type ScenarioRow = Pick<StudioCase, "name" | "answers" | "expected" | "required"> & {
  id: string; revision: number; result: StudioResult | null; pricing_digest: string | null;
  run_at: string | null; tested_revision: number | null;
};

export async function pricingStudioAccess(workspace: string, account: Account) {
  const policy = await workspacePricingAccess(workspace);
  if (policy.access.plan === "agency") return { policy: policy.token, founder: false };
  if (account.user.app_metadata.instantquote_founder !== true) return null;
  const { data, error } = await account.supabase.auth.getClaims();
  return !error && data?.claims.aal === "aal2" ? { policy: policy.token, founder: true } : null;
}

export async function studioSource(kind: unknown, id: unknown): Promise<StudioSource | null> {
  if (typeof id !== "string") return null;
  if (kind === "official") return (await currentCatalogue()).cards.some((item) => item.id === id) ? { kind,id } : null;
  return (kind === "form" || kind === "private" || kind === "reusable") && workspaceIdFormat.test(id)
    ? { kind, id: id.toLowerCase() } : null;
}

export async function studioSources(access: PricingStudioWorkspace) {
  const workspace = access.row.id;
  const [forms, templates, items, catalogue] = await Promise.all([
    access.supabase.from("workspace_quote_drafts").select("form_id,title:configuration->>title").eq("workspace_id", workspace).order("form_id"),
    access.supabase.from("workspace_quote_templates").select("id,name").eq("workspace_id", workspace).order("name"),
    listReusableItems(access, 0, 1000),
    currentCatalogue(),
  ]);
  if (forms.error || templates.error) throw forms.error ?? templates.error;
  return [
    ...forms.data.map(({ form_id, title }) => ({ kind: "form" as const, id: form_id, title })),
    ...catalogue.cards.map(({ id, title }) => ({ kind: "official" as const, id, title })),
    ...templates.data.map(({ id, name }) => ({ kind: "private" as const, id, title: name })),
    ...items.filter((item) => item.enabled && !item.archived).map(({ id, definition }) => ({
      kind: "reusable" as const, id, title: definition.name + (definition.kind === "package" ? " · Package" : " · Service"),
    })),
  ];
}

export async function studioConfiguration(access: PricingStudioWorkspace, source: StudioSource) {
  const { kind, id } = source;
  const profile = asProfile(access.row);
  if (kind === "official") {
    const catalogue = await currentCatalogue();
    const official = catalogue.cards.find((item) => item.id === id);
    if (!official) return null;
    const quote = catalogue.samples[id] ?? fromTemplateWithConditions(id);
    return { quote, configuration: quoteDraft(quote, quote.currency), revision: official.design.revision };
  }
  if (kind === "reusable") {
    const item = await readReusableItem(access, id);
    if (!item) return null;
    const { currency, name } = item.definition;
    const draft = quoteDraft({ industry: "custom", title: name, fields: [], pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
      pricingModel: standardPricing() }, currency);
    const copied = copyReusableIntoDraft(draft, item, { currency, form: id, replaceOverrides: false });
    if (typeof copied === "string") return null;
    const { configuration } = copied;
    return { quote: quoteFromSavedDraft({ configuration, revision: item.revision }, profile), configuration, revision: item.revision };
  }
  const draft = kind === "private" ? await readPrivateTemplate(access, id) : await readQuoteDraft(access.supabase, profile.id, id);
  return draft ? { ...draft, quote: quoteFromSavedDraft(draft, profile) } : null;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (!value || typeof value !== "object") return JSON.stringify(value);
  return "{" + Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
}

/** Increment the semantics revision when shared calculation or validation behavior changes. */
export function pricingDigest(configuration: DraftConfiguration, currency: string, timeZone: string) {
  const { fields, pricing, pricingModel, conditions, fieldRegion } = configuration;
  const inputs = fields.filter(({ kind }) => kind !== "content").map(({ label: _label, options, settings, ...field }) => {
    const { description: _description, placeholder: _placeholder, help: _help, width: _width,
      spacing: _spacing, presentation, ...validation } = settings ?? {};
    return { ...field, settings: { ...validation, ...(field.kind === "checkbox" && { presentation }) }, options: options.map(({ id, cents, disabled }) => ({ id, cents, disabled })) };
  });
  return createHash("sha256").update(canonical({ semantics: 1, inputs, pricing, pricingModel, conditions,
    currency: configuration.currencyOverride ?? currency, timeZone: fieldRegion?.timeZone ?? timeZone, country: fieldRegion?.countryCode })).digest("hex");
}

export async function studioCases(workspace: string, source: StudioSource, ids?: string[], requiredOnly = false) {
  const query = privilegedSupabase().from("workspace_pricing_scenarios")
    .select("id,name,answers,expected,required,revision,result,pricing_digest,run_at,tested_revision")
    .eq("workspace_id", workspace).eq("source_kind", source.kind).eq("source_id", source.id);
  if (requiredOnly) query.eq("required", true);
  const { data, error } = await (ids ? query.in("id", ids) : query.order("name").order("id")).returns<ScenarioRow[]>();
  if (error) throw error;
  return data;
}

export function studioView(record: NonNullable<Awaited<ReturnType<typeof studioConfiguration>>>, source: StudioSource, records: ScenarioRow[]) {
  const { quote: { fields, pricingModel, currency, locale, timeZone, fieldRegion, conditions }, revision, configuration } = record;
  const input = { fields, pricingModel, currency, locale, timeZone, fieldRegion, conditions };
  const digest = pricingDigest(configuration, currency, timeZone ?? "UTC");
  return { input, revision,
    presets: studioPresets(input, source.kind === "official" ? source.id : undefined),
    scenarios: records.map(({ pricing_digest, tested_revision, run_at, ...row }): SavedStudioCase =>
      ({ ...row, stale: Boolean(row.result && digest !== pricing_digest), testedRevision: tested_revision, runAt: run_at })),
  };
}
