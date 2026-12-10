import { currencyDigits, formatMoney, minorDecimal, parseDecimal, type Currency } from "./currency.ts";
import { activePriceValue, calculateConfiguredPrice, pricingLimit,
  type EvaluatedPrice, type PriceCondition, type PricingModel, type QuantityPricing } from "./pricing-model.ts";
export type { Currency } from "./currency.ts";
import type { Conditions } from "./condition-rules.ts";
import { resolveQuoteConditions, type ConditionResolution } from "./quote-conditions.ts";
import { redenominateLibrary } from "./pricing-library.ts";
import { activeField, activeOptions, fieldDefault, multipleChoices, sellingField, type FieldRegion, type FieldSettings } from "./field-library.ts";
import type { CustomerExperience } from "./quote-experience.ts";
import type { BrandTheme } from "./branding.ts";
import type { TemplateDesign } from "./template-design.ts";

export type FieldKind = "quantity" | "select" | "checkbox" | "text" | "date" | "multi" | "content";
export type Option = { id: string; label: string; cents: number; description?: string; disabled?: boolean; image?: "cover" | "logo" };
export type Field = {
  id: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  rate: number;
  options: Option[];
  measure?: QuantityPricing;
  when?: PriceCondition;
  taxable?: boolean;
  settings?: FieldSettings;
};
export type Answers = Record<string, string | boolean>;
export type BasePrice = "base" | "minimum" | "surcharge" | "discount";
export type Pricing = Record<BasePrice, number> & { disabled?: BasePrice[] };
export type Quote = {
  industry: string;
  title: string;
  business: string;
  color: string;
  logo: string;
  branding?: BrandTheme;
  cover?: string;
  description?: string;
  currency: Currency;
  fields: Field[];
  pricing: Pricing;
  pricingModel?: PricingModel;
  locale?: string;
  timeZone?: string;
  countryCode?: string;
  fieldRegion?: FieldRegion;
  experience?: CustomerExperience;
  conditions?: Conditions;
  design?: TemplateDesign;
};
export type Line = { label: string; cents: number; kind?: "charge" | "discount" | "minimum" | "cap" | "tax" | "tip" };

export const maxCents = pricingLimit;

export function amount(raw: string, max = maxCents) {
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(raw)) return 0;
  const [whole, fraction = ""] = raw.split(".");
  return Math.min(max, Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
}

export const money = formatMoney;

export function priceEstimate(quote: Quote, answers: Answers, resolved: ConditionResolution = resolveQuoteConditions(quote, answers)): EvaluatedPrice | null {
  if (resolved.conflict) return null;
  const override = resolved.outcomes;
  if (override?.outcome === "manual") return { outcome: "manual", total: null, lines: [], conditionVersion: 1 };
  if (quote.pricingModel) {
    const baseline = quote.pricingModel;
    const model = {
      ...baseline,
      rules: baseline.rules.filter(({ id, enabled }) => enabled !== false && resolved.allowsRule(id)),
      ...(baseline.library && { library: { ...baseline.library, rules: baseline.library.rules.filter(({ id }) => resolved.allowsRule(id)) } }),
      ...(override && { outcome: override.outcome, rangeAllowance: override.allowance ?? 0,
        ...(override.outcome !== "exact" && { deposit: 0, tip: null }) }),
    };
    const estimate = calculateConfiguredPrice(quote, model, answers, resolved.fields);
    return estimate && { ...estimate, ...(quote.conditions && { conditionVersion: quote.conditions.version }) };
  }
  const { total, lines } = calculate({ ...quote, fields: resolved.fields }, answers);
  return { outcome: "exact", total, lines, ...(override && { conditionVersion: 1 }) };
}

export function legacyMinorAmount(cents: number, currency: Currency) {
  return Number((BigInt(cents) * 10n ** BigInt(currencyDigits[currency]) + 50n) / 100n);
}

export function legacyCurrencyPrices<T extends Pick<Quote, "fields" | "pricing" | "pricingModel">>(config: T, currency: Currency): T {
  const digits = currencyDigits[currency];
  if (config.pricingModel || digits === 2) return config;
  const minor = (cents: number) => legacyMinorAmount(cents, currency);
  return { ...config,
    pricing: { ...config.pricing, base: minor(config.pricing.base), minimum: minor(config.pricing.minimum) },
    fields: config.fields.map((field) => ({ ...field, rate: minor(field.rate),
      options: field.options.map((option) => ({ ...option, cents: minor(option.cents) })) })),
  };
}

export function calculate(quote: Quote, answers: Answers) {
  const lines: Line[] = [{ label: "Base price", cents: activePriceValue(quote.pricing, "base") }];
  for (const field of quote.fields) {
    if (!sellingField(field)) continue;
    const answer = answers[field.id];
    if (field.kind === "quantity" && typeof answer === "string" && /^\d{1,3}$/.test(answer)) {
      const quantity = Number(answer);
      if (quantity > 0) lines.push({ label: `${field.label} × ${quantity}`, cents: quantity * field.rate });
    }
    if (field.kind === "checkbox" && answer === true) {
      lines.push({ label: field.label, cents: field.rate });
    }
    if (field.kind === "select" || field.kind === "multi") {
      const selected = field.kind === "multi" ? multipleChoices(answer) ?? [] : [answer];
      for (const option of activeOptions(field)) {
        if (selected.includes(option.id)) lines.push({ label: option.label, cents: option.cents });
      }
    }
  }
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  // Carry the two percentage operations at full precision until the final rounding.
  const adjustmentDenominator = 100_000_000n;
  const surcharge = BigInt(subtotal) * BigInt(10_000 + activePriceValue(quote.pricing, "surcharge"));
  const discounted = surcharge * BigInt(10_000 - activePriceValue(quote.pricing, "discount"));
  const adjusted = Number((discounted + adjustmentDenominator / 2n) / adjustmentDenominator);
  if (adjusted !== subtotal) lines.push({ label: "Pricing adjustments", cents: adjusted - subtotal });
  const minimum = activePriceValue(quote.pricing, "minimum");
  if (minimum > adjusted) {
    lines.push({ label: "Minimum charge adjustment", cents: minimum - adjusted });
  }
  return { total: Math.max(adjusted, minimum), lines };
}

export function defaultAnswers(fields: Field[]): Answers {
  return Object.fromEntries(fields.filter((field) => activeField(field) && field.kind !== "content").map((field) => [field.id, fieldDefault(field)]));
}

// Re-denomination keeps the same displayed numeric amounts without applying exchange rates.
export function quoteCurrencyChange(quote: Quote, currency: Currency) {
  const from = currencyDigits[quote.currency];
  const to = currencyDigits[currency];
  const minor = (value: number) => {
    const exact = minorDecimal(value, from).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
    const normalized = parseDecimal(exact, to, maxCents);
    if (normalized === null) throw new Error("Some prices use more precision than this currency supports. Update those amounts before switching.");
    return normalized;
  };
  const pricingModel = quote.pricingModel;
  return {
    currency,
    pricing: { ...quote.pricing, base: minor(quote.pricing.base), minimum: minor(quote.pricing.minimum) },
    fields: quote.fields.map((field) => ({ ...field, rate: minor(field.rate),
      options: field.options.map((option) => ({ ...option, cents: minor(option.cents) })),
      ...(field.measure?.tiers && { measure: { ...field.measure, tiers: field.measure.tiers.map((tier) => ({ ...tier, rate: minor(tier.rate) })) } }),
    })),
    ...(quote.conditions && { conditions: { ...quote.conditions, rules: quote.conditions.rules.map((rule) =>
      rule.then.action === "outcome" && rule.then.allowance !== undefined
        ? { ...rule, then: { ...rule.then, allowance: minor(rule.then.allowance) } } : rule) } }),
    ...(pricingModel && { pricingModel: { ...pricingModel, rangeAllowance: minor(pricingModel.rangeAllowance),
      rules: pricingModel.rules.map((rule) => ({ ...rule, value: rule.mode === "percent" ? rule.value : minor(rule.value) })),
      taxes: pricingModel.taxes.map((tax) => ({ ...tax, value: tax.mode === "fixed" ? minor(tax.value) : tax.value })),
      ...(pricingModel.library && { library: redenominateLibrary(pricingModel.library, minor) }),
      tip: pricingModel.tip && { ...pricingModel.tip, fixed: pricingModel.tip.fixed.map(minor), customMaximum: minor(pricingModel.tip.customMaximum) },
    } }),
  };
}

export function estimateLabel(total: number | null, currency: Currency, estimate?: Pick<EvaluatedPrice, "upperCents">, locale?: string): string {
  if (total === null) return "Manual review";
  const lower = money(total, currency, locale);
  return estimate?.upperCents === undefined ? lower : lower + " – " + money(estimate.upperCents, currency, locale);
}
