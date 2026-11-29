import { regionalSettings } from "./markets.ts";
import { libraryFieldIds } from "./pricing-library.ts";
import { pricingUnits, type PricingModel, type PricingUnit } from "./pricing-model.ts";
import type { Field } from "./quote.ts";
import { conditionPredicates, operatorNeedsValue, type Conditions } from "./condition-rules.ts";

const measurement: Partial<Record<PricingUnit, [string, bigint]>> = {
  mm: ["length", 1000000n], cm: ["length", 10000000n], m: ["length", 1000000000n],
  in: ["length", 25400000n], ft: ["length", 304800000n], yd: ["length", 914400000n],
  km: ["length", 1000000000000n], miles: ["length", 1609344000000n],
  "sq ft": ["area", 92903040000n], "sq yd": ["area", 836127360000n], "m²": ["area", 1000000000000n],
  oz: ["weight", 28349523125n], lb: ["weight", 453592370000n], g: ["weight", 1000000000n], kg: ["weight", 1000000000000n],
  "US gal": ["volume", 3785411784n], L: ["volume", 1000000000n],
  minutes: ["time", 60n], hours: ["time", 3600n], days: ["time", 86400n],
};
const customary = new Set<PricingUnit>(["in", "ft", "yd", "sq ft", "sq yd", "miles", "oz", "lb", "US gal"]);
const neutral = new Set<PricingUnit>(["items", "people", "minutes", "hours", "days"]);

export function suggestedFieldUnits(country: string) {
  const preference = regionalSettings(country).measurement;
  return [...pricingUnits].sort((left, right) => score(left) - score(right));
  function score(unit: PricingUnit) {
    return neutral.has(unit) || preference === "mixed" || customary.has(unit) === (preference === "imperial") ? 0 : 1;
  }
}

export function linkedSellingRates(id: string, model?: PricingModel) {
  return [
    ...(model?.rules.filter((rule) => rule.quantityField === id).map(({ name }) => name) ?? []),
    ...(model?.library?.rules.filter((rule) => libraryFieldIds(rule).includes(id)).map(({ name }) => name) ?? []),
  ];
}

export function changeFieldUnit(field: Field, unit: PricingUnit, model?: PricingModel, conditions?: Conditions): Field | string {
  const current = field.measure ?? { unit: "items", step: 1000 };
  if (unit === current.unit) return field;
  const references = linkedSellingRates(field.id, model);
  if (references.length) return `Review or unlink ${references.join(", ")} in Pricing before changing this unit.`;
  if (conditions?.rules.some(({ when }) => conditionPredicates(when).some(({ field: id, operator }) => id === field.id && operatorNeedsValue(operator)))) {
    return `Review the conditions for ${field.label} before changing its unit.`;
  }
  const settings = field.settings;
  const source = measurement[current.unit];
  const target = measurement[unit];
  const configured = Boolean(field.rate || current.tiers || settings?.minimum !== undefined
    || settings?.maximum !== undefined || settings?.defaultValue);
  if (!configured) return { ...field, measure: { ...current, unit } };
  const incompatible = "This unit change needs new rates or bounds. Clear them or add a new field in the new unit.";
  if (!source || !target || source[0] !== target[0]) return incompatible;

  function convert(value: number, numerator: bigint, denominator: bigint, limit: number): number | null {
    const amount = BigInt(value) * numerator;
    if (amount % denominator !== 0n || amount / denominator > BigInt(limit) || amount / denominator < -BigInt(limit)) return null;
    return Number(amount / denominator);
  }
  const rate = convert(field.rate, target[1], source[1], 100_000_000);
  const quantity = (value: number) => convert(value, source[1], target[1], 999000);
  const minimum = settings?.minimum === undefined ? undefined : quantity(settings.minimum);
  const maximum = settings?.maximum === undefined ? undefined : quantity(settings.maximum);
  const defaultValue = settings?.defaultValue;
  const rawDefault = defaultValue !== undefined && defaultValue !== "" ? Number(defaultValue) : undefined;
  const defaultAmount = rawDefault === undefined ? undefined : Number.isFinite(rawDefault) ? quantity(Math.round(rawDefault * 1000)) : null;
  const tiers = current.tiers?.map((tier) => ({ from: quantity(tier.from), rate: convert(tier.rate, target[1], source[1], 100_000_000) }));
  if (rate === null || minimum === null || maximum === null || defaultAmount === null
    || tiers?.some((tier) => tier.from === null || tier.rate === null)
    || [minimum, maximum, defaultAmount, ...tiers?.map(({ from }) => from) ?? []].some((value) => typeof value === "number" && value % current.step)) {
    return "This conversion cannot preserve the selling rate or quantity at the selected precision. Review the rate, increment and bounds first.";
  }
  return { ...field, rate, measure: { ...current, unit, ...(tiers && { tiers: tiers as { from: number; rate: number }[] }) }, ...(settings && {
    settings: { ...settings, minimum, maximum, ...(defaultAmount !== undefined && { defaultValue: String(defaultAmount / 1000) }) },
  }) };
}
