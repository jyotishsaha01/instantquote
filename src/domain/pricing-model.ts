import { evaluateLibrary, libraryConfiguration, type PricingLibrary } from "./pricing-library.ts";
import { activeOptions, multipleChoices, quantityBounds, sellingField } from "./field-library.ts";
import { parseDecimal } from "./currency.ts";
import type { Answers, BasePrice, Field, Line, Pricing, Quote } from "./quote.ts";

export const pricingLimit = 100_000_000;
export const quantityLimit = 999_000;
export const tipAnswer = "__tip";
const bps = 10_000n;
const thousand = 1000n;

export const pricingUnits = ["items", "hours", "sq ft", "m²", "days", "miles", "km", "people",
  "minutes", "in", "ft", "yd", "mm", "cm", "m", "sq yd", "oz", "lb", "g", "kg", "US gal", "L"] as const;
export type PricingUnit = typeof pricingUnits[number];
export type PriceCondition = { field: string; equals: string | boolean };
export type QuantityPricing = { unit: PricingUnit; step: number; tiers?: { from: number; rate: number }[]; tiersEnabled?: boolean };
export type PriceRule = {
  id: string; name: string; direction: "charge" | "discount"; mode: "fixed" | "percent" | "units";
  value: number; taxable?: boolean; quantityField?: string; when?: PriceCondition; enabled?: boolean;
  season?: { field: string; from: string; through: string };
};
export type PriceTax = { id: string; name: string; mode: "inclusive" | "exclusive" | "fixed"; value: number; enabled?: boolean };
export type PriceTip = { fixed: number[]; percentages: number[]; customMaximum: number; enabled?: boolean };
export type PricingModel = {
  version: 2; outcome: "exact" | "range" | "manual"; rangeAllowance: number;
  rules: PriceRule[]; taxes: PriceTax[]; deposit: number; depositEnabled?: boolean; tip: PriceTip | null; library?: PricingLibrary;
};
export type EstimateDetails = { conditionVersion?: 1; outcome: "exact" | "range" | "manual"; upperCents?: number; depositCents?: number; tipCents?: number; libraryVersion?: number };
export type EvaluatedPrice = EstimateDetails & { total: number | null; lines: Line[] };

export function standardPricing(): PricingModel {
  return { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null };
}

export const basePrices = ["base", "minimum", "surcharge", "discount"] as const;
export const activePriceValue = (pricing: Pricing, key: BasePrice) => pricing.disabled?.includes(key) ? 0 : pricing[key];
export const activeTip = (model?: PricingModel) => model?.tip?.enabled === false ? null : model?.tip ?? null;
export const activeDeposit = (model: PricingModel) => model.depositEnabled === false ? 0 : model.deposit;
export const activeQuantityTiers = (measure?: QuantityPricing) => measure?.tiersEnabled === false ? undefined : measure?.tiers;

const records = (value: unknown, allowed: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).every((key) => allowed.includes(key));
const bounded = (value: unknown, max: number, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const identifier = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
const named = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 70
  && value.isWellFormed() && !/[\u0000-\u001f\u007f]/u.test(value);
const unique = (values: unknown[]) => new Set(values).size === values.length;

export function pricingDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === value;
}

export function priceCondition(value: unknown): value is PriceCondition {
  return records(value, ["field", "equals"]) && identifier(value.field)
    && (typeof value.equals === "boolean" || identifier(value.equals));
}

export function quantityPricing(value: unknown): value is QuantityPricing {
  if (!records(value, ["unit", "step", "tiers", "tiersEnabled"]) || !pricingUnits.some((unit) => unit === value.unit)
    || (value.tiersEnabled !== undefined && typeof value.tiersEnabled !== "boolean")
    || !bounded(value.step, 1000, 1) || 1000 % value.step !== 0) return false;
  if (value.tiers === undefined) return true;
  if (!Array.isArray(value.tiers) || !value.tiers.length || value.tiers.length > 8) return false;
  const step = value.step;
  return value.tiers.every((tier, index, list) => records(tier, ["from","rate"])
    && bounded(tier.from, quantityLimit) && bounded(tier.rate, pricingLimit)
    && (index === 0 ? tier.from === 0 : tier.from > list[index - 1].from) && tier.from % step === 0);
}

function priceRule(value: unknown): value is PriceRule {
  return records(value, ["id","name","direction","mode","value","taxable","quantityField","when","season","enabled"])
    && identifier(value.id) && named(value.name)
    && (value.enabled === undefined || typeof value.enabled === "boolean")
    && (value.direction === "charge" || value.direction === "discount")
    && (value.mode === "fixed" || value.mode === "percent" || value.mode === "units")
    && bounded(value.value, value.mode === "percent" ? Number(bps) : pricingLimit)
    && (value.direction === "charge" ? typeof value.taxable === "boolean" : value.taxable === undefined)
    && (value.mode === "units" ? identifier(value.quantityField) && value.direction === "charge" : value.quantityField === undefined)
    && (value.when === undefined || priceCondition(value.when))
    && (value.season === undefined || (value.mode !== "units" && records(value.season, ["field","from","through"])
      && identifier(value.season.field) && pricingDate(value.season.from) && pricingDate(value.season.through)
      && value.season.from <= value.season.through));
}

export function pricingModel(value: unknown, fields: Field[]): value is PricingModel {
  if (!records(value, ["version","outcome","rangeAllowance","rules","taxes","deposit","depositEnabled","tip","library"]) || value.version !== 2
    || (value.outcome !== "exact" && value.outcome !== "range" && value.outcome !== "manual")
    || !bounded(value.rangeAllowance, pricingLimit, value.outcome === "range" ? 1 : 0)
    || !bounded(value.deposit, Number(bps)) || (value.depositEnabled !== undefined && typeof value.depositEnabled !== "boolean")
    || !Array.isArray(value.rules) || value.rules.length > 16
    || !value.rules.every(priceRule) || !Array.isArray(value.taxes) || value.taxes.length > 6
    || !unique(value.rules.map((rule) => rule.id))
    || (value.library !== undefined && !libraryConfiguration(value.library))) return false;

  const taxes = value.taxes as PriceTax[];
  if (!taxes.every((tax) => records(tax, ["id","name","mode","value","enabled"]) && identifier(tax.id) && named(tax.name)
    && (tax.enabled === undefined || typeof tax.enabled === "boolean")
    && (tax.mode === "fixed" || tax.mode === "inclusive" || tax.mode === "exclusive")
    && bounded(tax.value, tax.mode === "fixed" ? pricingLimit : Number(bps)))
    || !unique(taxes.map(({ id }) => id)) || !unique(taxes.map(({ name }) => name.trim().toLowerCase()))) return false;

  const tip = value.tip;
  if (tip !== null && (!records(tip, ["fixed","percentages","customMaximum","enabled"]) || !Array.isArray(tip.fixed)
    || (tip.enabled !== undefined && typeof tip.enabled !== "boolean")
    || tip.fixed.length > 4 || !unique(tip.fixed) || !tip.fixed.every((choice) => bounded(choice, pricingLimit, 1))
    || !Array.isArray(tip.percentages) || tip.percentages.length > 4 || !unique(tip.percentages)
    || !tip.percentages.every((choice) => bounded(choice, Number(bps), 1))
    || !bounded(tip.customMaximum, pricingLimit) || !(tip.fixed.length || tip.percentages.length || tip.customMaximum))) return false;
  if (value.outcome !== "exact" && ((value.depositEnabled !== false && value.deposit !== 0) || (tip !== null && tip.enabled !== false))) return false;

  const byId = new Map(fields.map((field) => [field.id, field]));
  function validCondition(condition: PriceCondition) {
    const source = byId.get(condition.field);
    return Boolean(source && (source.kind === "checkbox" ? typeof condition.equals === "boolean"
      : source.kind === "select" && source.options.some(({ id }) => condition.equals === id)));
  }
  for (const field of fields) {
    const seen = new Set([field.id]);
    let condition = field.when;
    while (condition) {
      if (!validCondition(condition) || seen.has(condition.field)) return false;
      seen.add(condition.field);
      condition = byId.get(condition.field)?.when;
    }
  }
  const rules: PriceRule[] = value.rules;
  return rules.every((rule, index) => {
    if (rule.enabled === false) return true;
    if (rule.when && !validCondition(rule.when)) return false;
    if (rule.quantityField && byId.get(rule.quantityField)?.kind !== "quantity") return false;
    const season = rule.season;
    return !season || (byId.get(season.field)?.kind === "date" && !rules.slice(0, index).some(({ season: other, enabled }) =>
      enabled !== false && other && other.field === season.field && other.from <= season.through && season.from <= other.through));
  });
}

export function quantityValue(answer: string | boolean, field: Field): number | null {
  if (typeof answer !== "string" || !/^\d{1,3}(?:\.\d{1,3})?$/.test(answer)) return null;
  const units = parseDecimal(answer, 3, quantityLimit);
  const { min, max, step } = quantityBounds(field);
  return units !== null && units >= min && units <= max && units % step === 0
    && (field.measure || !answer.includes(".")) ? units : null;
}

export function fallingTierTotal(measure?: QuantityPricing) {
  return activeQuantityTiers(measure)?.some((tier, i, tiers) => i > 0
    && BigInt(tiers[i - 1].rate) * BigInt(tier.from - (measure?.step ?? 1000)) > BigInt(tier.rate) * BigInt(tier.from)) ?? false;
}

export { round as roundPricing };

function round(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

function tipAmount(config: PriceTip | null, input: string | boolean | undefined, net: bigint): bigint | null {
  if (input === undefined || input === "" || input === "none") return 0n;
  if (!config || typeof input !== "string") return null;
  const match = /^(fixed|percent|custom):(\d{1,9})$/.exec(input);
  if (!match) return null;
  const value = Number(match[2]);
  if (match[1] === "fixed" && config.fixed.includes(value)) return BigInt(value);
  if (match[1] === "percent" && config.percentages.includes(value)) return round(net * BigInt(value), bps);
  if (match[1] === "custom" && config.customMaximum > 0 && value <= config.customMaximum) return BigInt(value);
  return null;
}

export function calculateConfiguredPrice(quote: Quote, model: PricingModel, answers: Answers, visible: Field[]): EvaluatedPrice | null {
  const advanced = evaluateLibrary(quote, model, answers, visible);
  if (!advanced) return null;
  const visibleIds = new Set(visible.map(({ id }) => id));
  const quantities = new Map<string, bigint>();
  const amounts: { label: string; cents: bigint; kind: Line["kind"] }[] = [];
  let gross = 0n;
  let taxable = 0n;
  function add(label: string, amount: bigint, kind: NonNullable<Line["kind"]>, taxableAmount = 0n) {
    gross += amount;
    taxable += taxableAmount;
    if (amount) amounts.push({ label, cents: amount, kind });
  }

  const base = advanced.base ?? BigInt(activePriceValue(quote.pricing, "base"));
  add("Base price", base, "charge", base);
  for (const field of visible) {
    if (!sellingField(field) || !Object.hasOwn(answers, field.id)) continue;
    const answer = answers[field.id];
    let charge = 0n;
    let label = field.label;
    if (field.kind === "quantity") {
      const units = quantityValue(answer, field);
      if (units === null) return null;
      const count = BigInt(units);
      quantities.set(field.id, count);
      const rate = activeQuantityTiers(field.measure)?.findLast(({ from }) => units >= from)?.rate ?? field.rate;
      charge = round(count * BigInt(rate), thousand);
      label += ` × ${units / 1000}${field.measure ? " " + field.measure.unit : ""}`;
    } else if (field.kind === "checkbox" && answer === true) charge = BigInt(field.rate);
    else if (field.kind === "select" || field.kind === "multi") {
      const selected = field.kind === "multi" ? multipleChoices(answer) ?? [] : [answer];
      if (!advanced.replace.has(field.id)) {
        for (const option of activeOptions(field)) {
          if (!selected.includes(option.id)) continue;
          const amount = BigInt(option.cents);
          add(option.label, amount, "charge", field.taxable === false ? 0n : amount);
        }
      }
      continue;
    }
    if (!advanced.replace.has(field.id)) add(label, charge, "charge", field.taxable === false ? 0n : charge);
  }

  const rules = model.rules.filter(({ when, season, quantityField, enabled }) =>
    enabled !== false && (!when || (visibleIds.has(when.field) && answers[when.field] === when.equals))
    && (!season || (visibleIds.has(season.field) && pricingDate(answers[season.field])
      && (answers[season.field] as string) >= season.from && (answers[season.field] as string) <= season.through))
    && (!quantityField || quantities.has(quantityField)));
  for (const rule of rules) {
    if (rule.direction !== "charge" || rule.mode === "percent") continue;
    const value = BigInt(rule.value);
    const charge = rule.quantityField ? round(value * quantities.get(rule.quantityField)!, thousand) : value;
    add(rule.name, charge, "charge", rule.taxable ? charge : 0n);
  }
  for (const charge of advanced.charges) add(charge.name, charge.cents, "charge", charge.taxable ? charge.cents : 0n);
  const subtotal = gross;
  const baseSurcharge = round(subtotal * BigInt(activePriceValue(quote.pricing, "surcharge")), bps);
  add("Surcharge", baseSurcharge, "charge", baseSurcharge);
  for (const rule of rules) {
    if (rule.direction !== "charge" || rule.mode !== "percent") continue;
    const charge = round(subtotal * BigInt(rule.value), bps);
    add(rule.name, charge, "charge", rule.taxable ? charge : 0n);
  }
  function discount(label: string, effect: bigint) {
    const bounded = effect > gross ? gross : effect;
    add(label, -bounded, "discount", gross ? -round(taxable * bounded, gross) : 0n);
  }
  for (const rule of rules) {
    if (rule.direction === "discount" && rule.mode === "fixed") discount(rule.name, BigInt(rule.value));
  }
  discount("Discount", gross - round(gross * (bps - BigInt(activePriceValue(quote.pricing, "discount"))), bps));
  for (const rule of rules) {
    if (rule.direction === "discount" && rule.mode === "percent") {
      discount(rule.name, gross - round(gross * (bps - BigInt(rule.value)), bps));
    }
  }
  if (advanced.rateDiscount > 0) discount("Frequency discount", gross - round(gross * (bps - BigInt(advanced.rateDiscount)), bps));
  const minimum = BigInt(activePriceValue(quote.pricing, "minimum"));
  if (minimum > gross) add("Minimum charge adjustment", minimum - gross, "minimum", minimum - gross);

  if (advanced.cap !== undefined && gross > advanced.cap) {
    const reduction = gross - advanced.cap;
    add("Maximum charge adjustment", -reduction, "cap", -round(taxable * reduction, gross));
  }

  function taxesFor(base: bigint) {
    const inclusive = model.taxes.filter(({ mode, enabled }) => mode === "inclusive" && enabled !== false);
    const denominator = bps + inclusive.reduce((sum, row) => sum + BigInt(row.value), 0n);
    const net = round(base * bps, denominator);
    const included = base - net;
    let prior = net;
    let cumulative = bps;
    const namedTaxes = inclusive.map((tax) => {
      cumulative += BigInt(tax.value);
      const next = round(base * cumulative, denominator);
      const amount = next - prior;
      prior = next;
      return { label: tax.name + " (included)", amount };
    });
    let added = 0n;
    for (const tax of model.taxes) {
      if (tax.mode === "inclusive" || tax.enabled === false) continue;
      const amount = tax.mode === "exclusive" ? round(net * BigInt(tax.value), bps) : base ? BigInt(tax.value) : 0n;
      added += amount;
      namedTaxes.push({ label: tax.name, amount });
    }
    return { included, added, namedTaxes };
  }
  const libraryVersion = model.library?.version;
  if (model.outcome === "manual") return answers[tipAnswer] === undefined
    ? { outcome: "manual", total: null, lines: [], ...(libraryVersion && { libraryVersion }) } : null;

  const requestedAllowance = BigInt(model.rangeAllowance);
  const allowance = advanced.cap !== undefined && gross + requestedAllowance > advanced.cap ? advanced.cap - gross : requestedAllowance;
  const upper = model.outcome === "range" ? gross + allowance + taxesFor(taxable + allowance).added : undefined;
  const taxes = taxesFor(taxable);
  const net = gross - taxes.included;
  add("Separate included taxes", -taxes.included, "tax");
  for (const tax of taxes.namedTaxes) add(tax.label, tax.amount, "tax");
  const depositRate = activeDeposit(model);
  const deposit = round(gross * BigInt(depositRate), bps);
  const tip = tipAmount(activeTip(model), Object.hasOwn(answers, tipAnswer) ? answers[tipAnswer] : undefined, net);
  if (tip === null) return null;
  add("Voluntary tip", tip, "tip");
  const safe = BigInt(Number.MAX_SAFE_INTEGER);
  if (gross > safe || (upper !== undefined && upper > safe) || amounts.some(({ cents }) => cents > safe || cents < -safe)) return null;
  return { outcome: model.outcome, total: Number(gross), lines: amounts.map((line) => ({ ...line, cents: Number(line.cents) })),
    ...(libraryVersion && { libraryVersion }),
    ...(upper !== undefined && { upperCents: Number(upper) }),
    ...(depositRate > 0 && { depositCents: Number(deposit) }), ...(tip > 0n && { tipCents: Number(tip) }) };
}
