import { activeField } from "./field-library.ts";
import { activePriceValue, fallingTierTotal, type EstimateDetails, type PriceRule } from "./pricing-model.ts";
import type { Field, Line, Pricing, Quote } from "./quote.ts";

export type PricingCheck = {
  outcome: EstimateDetails["outcome"] | "invalid"; total: number | null; upper?: number; deposit?: number; lines: Line[];
};

export function pricingIntegrityProblem(actual: PricingCheck) {
  const { outcome, total, upper, deposit, lines } = actual;
  if (outcome === "invalid") return null;
  if (outcome === "manual") return total === null && upper === undefined && deposit === undefined && lines.length === 0
    ? null : "A manual-review result must not show a price.";
  if (total === null || !Number.isSafeInteger(total) || total < 0
    || lines.some(({ cents }) => !Number.isSafeInteger(cents))
    || lines.reduce((sum, { cents }) => sum + BigInt(cents), 0n) !== BigInt(total)) return "The price breakdown does not add up to the total.";
  if (outcome === "range" && (upper === undefined || !Number.isSafeInteger(upper) || upper < total)) return "The upper estimate is below its lower estimate.";
  if (deposit !== undefined && (!Number.isSafeInteger(deposit) || deposit < 0 || deposit > total)) return "The deposit exceeds the quoted price.";
  return null;
}

export function pricingSuggestions(pricing: Pricing, fields: Field[], model?: Quote["pricingModel"]) {
  const suggestions: string[] = [];
  if (activePriceValue(pricing, "discount") >= 6000 || model?.rules.some((rule) => rule.enabled !== false
    && rule.direction === "discount" && rule.mode === "percent" && rule.value >= 6000)) {
    suggestions.push("Your discount is unusually high.");
  }
  if (fields.some((field) => activeField(field) && field.kind === "quantity" && fallingTierTotal(field.measure))) {
    suggestions.push("A higher quantity can cost less at a whole-volume tier boundary.");
  }
  return suggestions;
}

export function duplicatePricingRule(rules: PriceRule[]) {
  const active = new Set<string>();
  for (const rule of rules) {
    if (rule.enabled === false || !rule.value) continue;
    const key = JSON.stringify([rule.name.trim().toLowerCase(), rule.direction, rule.mode, rule.value, rule.quantityField,
      rule.when?.field, rule.when?.equals, rule.season?.field, rule.season?.from, rule.season?.through]);
    if (active.has(key)) return `“${rule.name}” is applied twice with the same pricing and conditions. Disable or remove the duplicate rule.`;
    active.add(key);
  }
  return null;
}
