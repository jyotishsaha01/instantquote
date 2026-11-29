import type { DraftConfiguration } from "./quote-draft.ts";
import type { ConditionalRule } from "./condition-rules.ts";
import type { PriceCondition } from "./pricing-model.ts";

export const conditionAccessMessage = "Custom conditions can be authored on Agency. You can still use the template’s existing conditions.";

export function addsCustomConditions(next: DraftConfiguration, ...baselines: (DraftConfiguration | null)[]) {
  function signature(value: PriceCondition | ConditionalRule): string {
    return JSON.stringify(value, (_key, entry) => entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left.localeCompare(right, "en"))) : entry);
  }
  const terms = (configuration: DraftConfiguration | null) => new Map<string, PriceCondition | ConditionalRule>([
    ...(configuration?.conditions?.rules.map((rule) => [`compound:${rule.id}`, rule] as const) ?? []),
    ...(configuration?.fields.flatMap(({ id, when }) => when ? [[`field:${id}`, when] as const] : []) ?? []),
    ...(configuration?.pricingModel?.rules.flatMap(({ id, when }) => when ? [[`rule:${id}`, when] as const] : []) ?? []),
  ]);
  const allowed = baselines.map(terms);
  return [...terms(next)].some(([key, condition]) => !allowed.some((previous) => {
    const match = previous.get(key);
    return Boolean(match && signature(match) === signature(condition));
  }));
}
