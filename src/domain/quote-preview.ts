import { activeOptions, fieldPreset, multipleChoices, quantityBounds, validateFieldAnswer } from "./field-library.ts";
import { quoteFieldRegion } from "./markets.ts";
import { groupPrefix, repeatRows } from "./pricing-library.ts";
import { retainConditionAnswers } from "./quote-conditions.ts";
import { defaultAnswers, type Answers, type Quote } from "./quote.ts";
import type { enquiryEstimate } from "./quote-enquiry.ts";

export const previewContact = { name: "Alex Taylor", email: "alex@example.test" } as const;
export type QuotePreviewResult = Pick<NonNullable<ReturnType<typeof enquiryEstimate>>, "totalCents" | "lineItems" | "estimate"> & {
  answers: Answers;
};

export function retainPreviewAnswers(previous: Quote, next: Quote, edited: Answers) {
  const before = new Map(previous.fields.map((field) => [field.id, field]));
  const after = new Map(next.fields.map((field) => [field.id, field]));
  const region = quoteFieldRegion(next);
  const previousRegion = quoteFieldRegion(previous);
  const groupRules = next.pricingModel?.library?.rules ?? [];
  const oldGroups = previous.pricingModel?.library?.rules ?? [];
  const compatible = Object.fromEntries(Object.entries(edited).filter(([id, value]) => {
    if (id.startsWith(groupPrefix)) {
      const key = id.slice(groupPrefix.length);
      const oldGroup = oldGroups.find((rule) => rule.id === key);
      const group = groupRules.find((rule) => rule.id === key);
      if (oldGroup?.capability !== "PC28" || group?.capability !== "PC28" || !group.enabled || oldGroup.inputUnit !== group.inputUnit) return false;
      return oldGroup.max === group.max || repeatRows(value, group.max) !== null;
    }
    const prior = before.get(id);
    const field = after.get(id);
    if (!prior || !field || prior.kind !== field.kind || fieldPreset(prior) !== fieldPreset(field)) return false;
    if (prior.measure?.unit !== field.measure?.unit) return false;
    if (field.kind === "select" && value && !activeOptions(field).some(({ id }) => id === value)) return false;
    const fieldsChanged = prior.required !== field.required || (field.kind === "quantity"
      && JSON.stringify(quantityBounds(prior)) !== JSON.stringify(quantityBounds(field)))
      || (field.kind === "multi" && (prior.settings?.minimumChoices !== field.settings?.minimumChoices
        || prior.settings?.maximumChoices !== field.settings?.maximumChoices))
      || (field.kind === "date" || field.kind === "text") && (prior.settings?.minimumDate !== field.settings?.minimumDate
        || prior.settings?.maximumDate !== field.settings?.maximumDate || prior.settings?.textLimit !== field.settings?.textLimit
        || previousRegion.timeZone !== region.timeZone
        || (fieldPreset(field) === "postal" && previousRegion.countryCode !== region.countryCode));
    // Keep incomplete typing until a setting affecting validation actually changes.
    return !fieldsChanged || typeof validateFieldAnswer(field, value, region) !== "string";
  }));
  for (const [id, value] of Object.entries(compatible)) {
    const field = after.get(id);
    if (field?.kind !== "multi") continue;
    const selected = multipleChoices(value);
    if (!selected) continue;
    const enabled = new Set(activeOptions(field).map(({ id }) => id));
    if (selected.some((option) => !enabled.has(option))) compatible[id] = JSON.stringify(selected.filter((option) => enabled.has(option)));
  }
  return retainConditionAnswers(next, defaultAnswers(next.fields), compatible);
}
