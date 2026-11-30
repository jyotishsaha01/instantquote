import type { DraftConfiguration } from "./quote-draft.ts";
import type { ConditionalRule } from "./condition-rules.ts";
import type { Field } from "./quote.ts";
import type { PriceCondition } from "./pricing-model.ts";

export const conditionAccessMessage = "Custom conditions can be authored on Agency. You can still use the template’s existing conditions.";

function packageExtra(field: Field, fields: Field[]) {
  if (!field.when || (field.kind !== "quantity" && field.kind !== "checkbox") || field.when.equals !== "included") return false;
  const anchor = /^(library-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-extra-[1-8]$/.exec(field.id)?.[1];
  if (!anchor || field.when.field !== anchor) return false;
  // This generated prerequisite only applies to the built-in choices of its own package.
  // Other fields, compound predicates and adjustments retain the existing permission checks.
  return fields.some((source) => source.id === anchor && source.kind === "select" && source.settings?.preset === "package"
    && !source.when && source.options[0]?.id === "included" && (source.options.length === 1
      || (source.options.length === 2 && source.options[1].id === "skip" && source.options[1].cents === 0)));
}

export function addsCustomConditions(next: DraftConfiguration, ...baselines: (DraftConfiguration | null)[]) {
  function signature(value: PriceCondition | ConditionalRule): string {
    return JSON.stringify(value, (_key, entry) => entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left.localeCompare(right, "en"))) : entry);
  }
  const terms = (configuration: DraftConfiguration | null) => new Map<string, PriceCondition | ConditionalRule>([
    ...(configuration?.conditions?.rules.map((rule) => [`compound:${rule.id}`, rule] as const) ?? []),
    ...(configuration?.fields.flatMap((field) => field.when && !packageExtra(field, configuration.fields) ? [[`field:${field.id}`, field.when] as const] : []) ?? []),
    ...(configuration?.pricingModel?.rules.flatMap(({ id, when }) => when ? [[`rule:${id}`, when] as const] : []) ?? []),
  ]);
  const allowed = baselines.map(terms);
  return [...terms(next)].some(([key, condition]) => !allowed.some((previous) => {
    const match = previous.get(key);
    return Boolean(match && signature(match) === signature(condition));
  }));
}
