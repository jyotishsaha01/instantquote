import { isPricingCapability, pricingCapabilities, type PricingCapabilityId } from "./pricing-capabilities.ts";
import { activeField, activeOptions, sellingField } from "./field-library.ts";
import type { DraftConfiguration } from "./quote-draft.ts";
import { templateFor } from "./templates.ts";
import { activeDeposit, activePriceValue, activeQuantityTiers, activeTip } from "./pricing-model.ts";

type TemplatePlan = "free" | "starter" | "growth" | "agency";
export type PricingAccess = { allowed: PricingCapabilityId[]; compositions: boolean; templates: string[]; premium: boolean;
  authorConditions: boolean; plan?: TemplatePlan };
export const existingPricingAccess: PricingAccess = {
  allowed: pricingCapabilities.filter(({ entitlement }) => entitlement === "existing").map(({ id }) => id),
  compositions: false, templates: [], premium: false, authorConditions: false,
};

export function configuredPricingAccess(policy: unknown): PricingAccess {
  if (policy === null) return existingPricingAccess;
  if (!policy || typeof policy !== "object") throw new Error("Pricing policy is unavailable.");
  const { allowed, premium, allowCompositions, templates, authorConditions, plan } = policy as Record<string, unknown>;
  if (!Array.isArray(allowed) || !allowed.every(isPricingCapability) || !Array.isArray(templates)
    || !templates.every((template) => typeof template === "string") || typeof premium !== "boolean"
    || typeof allowCompositions !== "boolean") throw new Error("Pricing policy is unavailable.");
  const effectivePlan = premium && (plan === "starter" || plan === "growth" || plan === "agency") ? plan : "free";
  return { allowed: [...new Set(allowed)], compositions: premium && allowCompositions, templates, premium,
    authorConditions: authorConditions === true, plan: effectivePlan };
}

export function templateTierRestriction(id: string, access: PricingAccess, release?: { title: string; tier: string }) {
  const template = templateFor(id);
  const tier = release?.tier ?? template?.plannedTier;
  if (!tier || tier === "Free") return null;
  const order = ["free","starter","growth","agency"];
  if (order.indexOf(access.plan ?? "free") >= order.indexOf(tier.toLowerCase())) return null;
  return `${release?.title ?? template?.title ?? "This template"} requires ${tier} or higher to publish. You can keep working in the draft.`;
}

function usedPricing(configuration: DraftConfiguration) {
  const used = new Set<PricingCapabilityId>();
  const { pricing, pricingModel, fields } = configuration;
  if (activePriceValue(pricing, "base")) used.add("PC01");
  if (activePriceValue(pricing, "minimum")) used.add("PC11");
  if (activePriceValue(pricing, "surcharge")) used.add("PC08");
  if (activePriceValue(pricing, "discount")) used.add("PC10");

  const activeLibrary = new Set(pricingModel?.library?.rules.filter(({ enabled }) => enabled).map(({ id }) => id));
  for (const field of fields) {
    if (!activeField(field) || (field.settings?.pricingInputFor && !activeLibrary.has(field.settings.pricingInputFor))) continue;
    if (field.when) used.add("PC12");
    if (!sellingField(field)) continue;
    if ((field.kind === "select" || field.kind === "multi") && activeOptions(field).some(({ cents }) => cents > 0)) {
      used.add(field.kind === "select" ? "PC05" : "PC06");
    }
    if (field.kind === "checkbox" && field.rate) used.add("PC06");
    if (field.kind === "quantity" && (field.rate || activeQuantityTiers(field.measure)?.length)) {
      const unit = field.measure?.unit;
      used.add(unit === "hours" ? "PC03" : unit === "sq ft" || unit === "m²" || unit === "sq yd" ? "PC04" :
        unit === "days" || unit === "minutes" ? "PC15" : unit === "miles" || unit === "km" ? "PC16" : "PC02");
      if (activeQuantityTiers(field.measure)?.length) used.add("PC13");
    }
  }
  for (const { then } of configuration.conditions?.rules ?? []) {
    used.add("PC12");
    if (then.action === "outcome" && then.outcome === "range") used.add("PC14");
    if (then.action === "outcome" && then.outcome === "manual") used.add("PC19");
  }
  if (pricingModel) {
    for (const rule of pricingModel.rules.filter(({ enabled }) => enabled !== false)) {
      if (rule.when) used.add("PC12");
      if (rule.season) used.add("PC17");
      if (rule.direction === "discount") used.add(rule.mode === "percent" ? "PC10" : "PC09");
      else used.add(rule.mode === "percent" ? "PC08" : "PC07");
      if (rule.quantityField) used.add("PC02");
    }
    if (activeDeposit(pricingModel)) used.add("PC18");
    if (pricingModel.outcome === "range") used.add("PC14");
    if (pricingModel.outcome === "manual") used.add("PC19");
    if (pricingModel.taxes.some(({ enabled }) => enabled !== false) || activeTip(pricingModel)) used.add("PC20");
    for (const rule of pricingModel.library?.rules ?? []) if (rule.enabled) used.add(rule.capability);
  }
  return used;
}

export function pricingRestriction(configuration: DraftConfiguration, access: PricingAccess, origin = "custom", release?: { title: string; tier: string }) {
  for (const id of new Set([origin, configuration.industry, configuration.design?.templateId ?? ""])) {
    const issue = templateTierRestriction(id, access, id === origin ? release : undefined);
    if (issue) return issue;
  }
  const templateKey = (value: string) => templateFor(value)?.id ?? value;
  const approvedTemplates = new Set(access.templates.map(templateKey));
  if (approvedTemplates.size && (!approvedTemplates.has(templateKey(origin)) ||
    (origin !== "custom" && !approvedTemplates.has(templateKey(configuration.industry))))) {
    return "This form’s template is outside the workspace’s approved pricing policy. Your draft is saved.";
  }
  if (configuration.pricingModel?.library?.composition && !access.compositions) {
    return "Publishing a named advanced composition requires an approved premium policy. Your draft is saved.";
  }
  if (!access.premium && configuration.pricingModel?.library?.rules.some((rule) => rule.enabled && rule.capability === "PC28")) {
    return "Publishing repeatable measurement groups requires an approved premium policy with PC28 access. Your draft is saved.";
  }
  const allowed = new Set(access.allowed);
  const restricted = [...usedPricing(configuration)].filter((id) => !allowed.has(id));
  const labels = restricted.map((id) => pricingCapabilities.find((entry) => entry.id === id)!.label.toLowerCase());
  return labels.length ? `Publishing ${labels.join(", ")} requires an approved workspace pricing policy. Your draft is saved.` : null;
}
