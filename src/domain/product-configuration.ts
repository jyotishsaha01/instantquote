import { brandOverrides, resolveBrandTheme, type BrandOverrides } from "./branding.ts";
import { currencies } from "./currency.ts";
import { launchCountry, regionalSettings, suggestedLocale } from "./markets.ts";
import { isPricingCapability, type PricingCapabilityId } from "./pricing-capabilities.ts";
import { evaluateStudioCase, studioAnswers, studioExpectation, type StudioExpected } from "./pricing-studio.ts";
import { draftConfiguration, type DraftConfiguration } from "./quote-draft.ts";
import { standardPricing } from "./pricing-model.ts";
import { publicationError } from "./quote-publication.ts";
import { quotationEmailTemplate, type QuotationEmailTemplate } from "./quotation-email-template.ts";
import { officialTemplates } from "./templates.ts";
import type { Answers, Currency, Quote } from "./quote.ts";

export const productKinds = ["industry", "template", "theme", "capability", "market", "limits", "entitlement", "feature", "help", "notification"] as const;
export const productPlans = ["free", "starter", "growth", "agency"] as const;
export const productKey = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
export const officialId = /^TPL-[A-Z0-9]{1,16}-[0-9]{3,6}$/;
export type ProductKind = typeof productKinds[number];
export type ProductPlan = typeof productPlans[number];
export type ProductEnvironment = "live" | "sandbox";
export type ProductFixture = { name: string; plan: ProductPlan; country?: string; answers: Answers; expected: StudioExpected };
export type ProductIndustry = { name: string; description: string; category: string; defaults: string; essentials: PricingCapabilityId[]; recommendations: PricingCapabilityId[] };
export type ProductTemplate = { industry: string; name: string; description: string; business: string;
  tier: "Free" | "Starter" | "Growth" | "Agency"; aliases: string[]; services: string[]; related: string[]; theme: string;
  configuration: DraftConfiguration; fixtures: ProductFixture[]; visualReview: boolean; eligiblePlans?: ProductPlan[] };
export type PlanLimits = { privateTemplates: number; services: number; packages: number; versions: number };
export const approvedLimits: Record<ProductPlan, PlanLimits> = {
  free: { privateTemplates: 3, services: 10, packages: 2, versions: 5 },
  starter: { privateTemplates: 25, services: 30, packages: 10, versions: 15 },
  growth: { privateTemplates: 50, services: 100, packages: 30, versions: 30 },
  agency: { privateTemplates: 100, services: 300, packages: 75, versions: 50 },
};
export type ProductMarket = { name: string; currency: Currency; terminology: string; unit: "metric" | "imperial" | "mixed";
  postal: string; phone: string; timeZone: string; taxLabel: string; taxBasisPoints: number };
export type ProductDiscount = { name: string; enabled: boolean; threshold: number; percentage: number; industries: string[];
  plans: ProductPlan[]; expectedBelow: number; expectedAt: number; expectedAbove: number };
export type PackageCapacity = { enabled: boolean; blockSize: number; monthlyPrice: number };
export type ProductEntitlement = { industryKey: string; plan: ProductPlan; premium: boolean; allowCompositions: boolean;
  allowed: PricingCapabilityId[]; templates: string[]; decision: string };
export type ProductHelp = { title: string; body: string; context: "builder" | "templates" | "onboarding" };
export type ProductCapability = { label: string; description: string; recommended: string[] };
export type ProductTheme = { name: string; appearance: BrandOverrides };
export type ProductSettings = {
  industry: ProductIndustry; template: ProductTemplate; theme: ProductTheme; market: ProductMarket; limits: PlanLimits;
  entitlement: ProductEntitlement; feature: PackageCapacity | ProductDiscount; help: ProductHelp; notification: QuotationEmailTemplate; capability: ProductCapability;
};
export type ProductRecord<K extends ProductKind = ProductKind> = { key: string; kind: K; revision: number; draft: ProductSettings[K];
  active: boolean | null; version: number | null; snapshot: ProductSettings[K] | null };
export type ProductVersion = { version: number; active: boolean; recorded_at: string; actor: string; action: "activate" | "retire" };
export type ProductAudit = { kind: ProductKind; key: string; revision: number; version: number | null; actor: string; action: string; recorded_at: string };

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max
  && value.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
const required = (value: unknown, max: number): value is string => text(value, max) && Boolean(value.trim());
const integer = (value: unknown, min: number, max: number) => Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
function object(value: unknown, keys: string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value as object, key)));
}
function list(value: unknown, valid: (item: unknown) => boolean, maximum = 32): value is string[] {
  return Array.isArray(value) && value.length <= maximum && value.every(valid) && new Set(value).size === value.length;
}
const ids = (value: unknown, max = 32) => list(value, (key) => typeof key === "string" && productKey.test(key), max);
const names = (value: unknown) => list(value, (item) => required(item, 80));
const plan = (value: unknown) => productPlans.some((entry) => entry === value);
const has = (choices: readonly string[], value: unknown) => typeof value === "string" && choices.includes(value);

export function productQuote(template: ProductTemplate, theme?: ProductTheme): Quote {
  const { configuration: c } = template;
  const color = c.design?.accent ?? "#225642";
  return { ...c, color, currency: c.currencyOverride ?? "USD", logo: "", business: template.business, description: template.description,
    ...(c.fieldRegion && { countryCode: c.fieldRegion.countryCode, timeZone: c.fieldRegion.timeZone }),
    branding: resolveBrandTheme(color, theme?.appearance, c.appearance) };
}

export function productPayload(kind: ProductKind, key: string, input: unknown): ProductSettings[ProductKind] | null {
  if (!productKey.test(key)) return null;
  switch (kind) {
    case "industry":
      return object(input, ["name","description","category","defaults","essentials","recommendations"]) && required(input.name, 70)
        && text(input.description, 260) && required(input.category, 60) && text(input.defaults, 64)
        && (!input.defaults || officialId.test(input.defaults)) && list(input.essentials, isPricingCapability)
        && list(input.recommendations, isPricingCapability) ? input as ProductIndustry : null;
    case "template": {
      if (!officialId.test(key) || !object(input, ["industry","name","description","business","tier","aliases","services","related","theme",
        "configuration","fixtures","visualReview", ...(input && Object.hasOwn(input,"eligiblePlans") ? ["eligiblePlans"] : [])])
        || typeof input.industry !== "string" || !productKey.test(input.industry) || !required(input.name,80)
        || !required(input.description,260) || !required(input.business,70) || !has(["Free","Starter","Growth","Agency"],input.tier)
        || !names(input.aliases) || !names(input.services) || !ids(input.related) || !text(input.theme,64)
        || (input.theme && !productKey.test(input.theme)) || typeof input.visualReview !== "boolean"
        || (input.eligiblePlans !== undefined && !list(input.eligiblePlans,plan,4))
        || !draftConfiguration(input.configuration) || input.configuration.industry !== key || input.configuration.design?.templateId !== key
        || input.configuration.automaticIssuance || input.configuration.reusableCopies
        || !Array.isArray(input.fixtures) || input.fixtures.length > 10) return null;
      const template = input as ProductTemplate;
      const quote = productQuote(template);
      if (template.configuration.conditions?.template && template.configuration.conditions.template.id !== key) return null;
      return template.fixtures.every((fixture) => Boolean(fixture) && object(fixture, ["name","plan","answers","expected",
        ...(fixture.country === undefined ? [] : ["country"])]) && required(fixture.name,80) && plan(fixture.plan)
        && (fixture.country === undefined || typeof fixture.country === "string" && /^[A-Z]{2}$/.test(fixture.country) && regionalSettings(fixture.country).zones.length > 0)
        && studioAnswers(fixture.answers,fixtureQuote(quote,fixture.country)) && studioExpectation(fixture.expected)) ? template : null;
    }
    case "theme":
      return object(input, ["name","appearance"]) && required(input.name, 70) && brandOverrides(input.appearance) ? input as ProductTheme : null;
    case "market":
      return /^[A-Z]{2}$/.test(key) && regionalSettings(key).zones.length > 0
        && object(input, ["name","currency","terminology","unit","postal","phone","timeZone","taxLabel","taxBasisPoints"])
        && required(input.name,70) && has(currencies,input.currency) && text(input.terminology,60)
        && has(["metric","imperial","mixed"],input.unit) && required(input.postal,70)
        && typeof input.phone === "string" && /^\+[1-9]\d{0,3}$/.test(input.phone)
        && has(regionalSettings(key).zones,input.timeZone) && required(input.taxLabel,60) && integer(input.taxBasisPoints,0,10000) ? input as ProductMarket : null;
    case "limits":
      return plan(key) && object(input, ["privateTemplates","services","packages","versions"])
        && Object.values(input).every((item) => integer(item,0,1000)) ? input as PlanLimits : null;
    case "entitlement":
      return object(input, ["industryKey","plan","premium","allowCompositions","allowed","templates","decision"])
        && typeof input.industryKey === "string" && /^[a-z0-9][a-z0-9-]{0,49}$/.test(input.industryKey)
        && plan(input.plan) && key === input.industryKey + "-" + input.plan
        && typeof input.premium === "boolean" && (input.plan !== "free" || !input.premium)
        && typeof input.allowCompositions === "boolean" && (!input.allowCompositions || input.premium)
        && list(input.allowed,isPricingCapability) && ids(input.templates,1000) && required(input.decision,200) ? input as ProductEntitlement : null;
    case "feature":
      if (key === "package-capacity") return object(input, ["enabled","blockSize","monthlyPrice"]) && typeof input.enabled === "boolean"
        && integer(input.blockSize,1,1000) && integer(input.monthlyPrice,0,100000000) ? input as PackageCapacity : null;
      return /^[a-z0-9][a-z0-9-]{0,38}$/.test(key)
        && object(input, ["name","enabled","threshold","percentage","industries","plans","expectedBelow","expectedAt","expectedAbove"])
        && required(input.name,60) && typeof input.enabled === "boolean" && integer(input.threshold,2,998)
        && integer(input.percentage,1,10000) && ids(input.industries) && list(input.plans,plan,4) && input.plans.length > 0
        && [input.expectedBelow,input.expectedAt,input.expectedAbove].every((value) => integer(value,0,100000000))
        ? input as ProductDiscount : null;
    case "capability":
      return isPricingCapability(key) && object(input, ["label","description","recommended"]) && required(input.label, 70)
        && required(input.description,260) && ids(input.recommended) ? input as ProductCapability : null;
    case "help":
      return object(input, ["title","body","context"]) && required(input.title, 80) && required(input.body, 1800)
        && has(["builder","templates","onboarding"],input.context) ? input as ProductHelp : null;
    case "notification":
      return key === "quotation-email" ? quotationEmailTemplate(input) : null;
  }
}

export function productActivationProblem(kind: ProductKind, key: string, settings: ProductSettings[ProductKind],
  records: ProductRecord[], environment: ProductEnvironment, retiring = false): string | null {
  const current = <K extends ProductKind>(type: K, id: string) =>
    records.find((item) => item.kind === type && item.key === id && item.active)?.snapshot as ProductSettings[K] | undefined;
  const disabled = (type: ProductKind, id: string) => records.some((item) => item.kind === type && item.key === id && item.active === false);
  const industry = (id: string) => current("industry",id) || (!disabled("industry",id) && officialTemplates.some(({ industryId }) => industryId === id));
  const template = (id: string) => current("template",id) || (!disabled("template",id) && officialTemplates.some((item) => item.id === id));
  if (retiring) {
    if (["limits","entitlement"].includes(kind) || kind === "feature" && key === "package-capacity") return "Use a replacement configuration to change this policy.";
    // Live catalogue items may retire together with their industry. A template
    // keeps its immutable configuration so customer forms can remain independent.
    return null;
  }
  if (kind === "market" && environment === "live" && !launchCountry(key)) return "This country needs commercial launch approval. Use the sandbox to test it.";
  if (kind === "industry") {
    const spec = settings as ProductIndustry;
    if (spec.defaults && (!template(spec.defaults) || !(
      current("template",spec.defaults)?.industry === key || officialTemplates.some(({ id,industryId }) => id === spec.defaults && industryId === key)
    ))) return "Choose an active default template for this industry.";
  }
  if (kind === "entitlement" && (settings as ProductEntitlement).templates.some((id) => !template(id))) return "Choose active templates for this policy.";
  if (kind === "capability" && (settings as ProductCapability).recommended.some((id) => !industry(id))) return "Choose active industries for recommendations.";
  if (kind === "feature" && key !== "package-capacity") {
    const offer = settings as ProductDiscount;
    if (offer.industries.some((id) => !industry(id))) return "Choose active industries for this feature.";
    if (discountScenarios(key,offer).some(({passed}) => !passed)) return "Enter passing independent totals below, at and above the threshold.";
  }
  if (kind !== "template") return null;
  const spec = settings as ProductTemplate;
  if (!industry(spec.industry)) return "Activate the industry before releasing this template.";
  if (spec.theme && !current("theme",spec.theme)) return "Choose an active theme.";
  if (spec.related.some((id) => id !== key && !template(id))) return "Choose active related templates.";
  const quote = productQuote(spec);
  for (const rule of quote.pricingModel?.rules ?? []) {
    if (!rule.id.startsWith("offer-")) continue;
    const feature = current("feature",rule.id.slice(6));
    if (!feature || !("percentage" in feature) || !feature.enabled || !feature.plans.includes(spec.tier.toLowerCase() as ProductPlan)
      || (feature.industries.length && !feature.industries.includes(spec.industry))) return "Review the eligibility of the configured discount features.";
  }
  if (!quote.fields.length || !quote.title.trim()) return "Add a title and customer fields before activation.";
  const issue = publicationError(spec.configuration,quote.currency,quote.timeZone ?? "UTC");
  if (issue) return issue;
  if (!spec.visualReview) return "Review the desktop and mobile preview and confirm accessibility.";
  if (!spec.fixtures.some(({expected}) => expected.outcome !== "invalid")) return "Save an independently calculated successful quotation scenario before activation.";
  if (spec.fixtures.some(({ answers,expected,country }) => !evaluateStudioCase(fixtureQuote(quote,country),answers,expected).passed)) return "Resolve the failing pricing scenarios before activation.";
  return null;
}

export function fixtureQuote(quote: Quote, country?: string): Quote {
  if (!country) return quote;
  const timeZone = regionalSettings(country).zones[0];
  if (!timeZone) return quote;
  return { ...quote,countryCode:country,timeZone,locale:suggestedLocale(country,quote.locale ?? "en"),fieldRegion:{countryCode:country,timeZone} };
}

export function applyProductDiscount(quote: Quote,key: string,offer: ProductDiscount,quantityField: string): Quote {
  const id = "offer-" + key;
  const model = quote.pricingModel ?? standardPricing();
  const conditions = quote.conditions ?? {version:1 as const,rules:[]};
  return { ...quote, pricingModel:{...model,rules:[...model.rules.filter((item) => item.id !== id),
    {id,name:offer.name,direction:"discount",mode:"percent",value:offer.percentage}]},
    conditions:{...conditions,rules:[...conditions.rules.filter((item) => item.id !== id),{
      id,name:offer.name,when:{field:quantityField,operator:"gte",value:String(offer.threshold)},then:{action:"enable",target:id},
    }]} };
}

export function discountScenarios(key: string,offer: ProductDiscount) {
  const template: Quote = { industry:"custom",title:"Synthetic bulk discount check",business:"Synthetic test",currency:"USD",color:"#225642",logo:"",
    pricing:{base:0,minimum:0,surcharge:0,discount:0},fields:[{id:"units",label:"Units",rate:100,kind:"quantity",options:[],required:true}] };
  const quote = applyProductDiscount(template,key,offer,"units");
  return [[offer.threshold - 1,offer.expectedBelow],[offer.threshold,offer.expectedAt],[offer.threshold + 1,offer.expectedAbove]]
    .map(([quantity,total]) => evaluateStudioCase(quote,{units:String(quantity)},{outcome:"exact",total}));
}

export function releaseFeaturePlans(template: ProductTemplate, records: ProductRecord[]) {
  const keys = new Set(template.configuration.pricingModel?.rules
    .filter(({id}) => id.startsWith("offer-")).map(({id}) => id.slice(6)) ?? []);
  if (!keys.size) return undefined;
  return productPlans.filter((plan) => [...keys].every((key) => records.some((item) => item.kind === "feature" && item.key === key
    && item.active && item.snapshot && "plans" in item.snapshot && item.snapshot.plans.includes(plan))));
}
