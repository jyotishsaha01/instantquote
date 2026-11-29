import type { DraftConfiguration } from "./quote-draft.ts";
import type { PriceCondition } from "./pricing-model.ts";

export const conditionAccessMessage = "Custom conditions can be authored on Agency. You can still use the template’s existing conditions.";

export function addsCustomConditions(next: DraftConfiguration, ...baselines: (DraftConfiguration | null)[]) {
  const terms = (configuration: DraftConfiguration | null) => new Map<string, PriceCondition>([
    ...(configuration?.fields.flatMap(({ id, when }) => when ? [[`field:${id}`, when] as const] : []) ?? []),
    ...(configuration?.pricingModel?.rules.flatMap(({ id, when }) => when ? [[`rule:${id}`, when] as const] : []) ?? []),
  ]);
  const allowed = baselines.map(terms);
  return [...terms(next)].some(([key, condition]) => !allowed.some((previous) => {
    const match = previous.get(key);
    return match?.field === condition.field && match.equals === condition.equals;
  }));
}
