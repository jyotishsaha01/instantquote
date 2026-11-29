import { conditionPredicates } from "./condition-rules.ts";
import { fieldDefault, fieldLimit, fieldPreset, newQuoteField } from "./field-library.ts";
import { libraryFieldIds, libraryProblem, type LibraryRule, type PricingLibrary } from "./pricing-library.ts";
import { activePriceValue, activeQuantityTiers, standardPricing } from "./pricing-model.ts";
import type { Field, Quote } from "./quote.ts";

type PricingContext = Pick<Quote, "fields" | "pricing" | "pricingModel" | "conditions">;
type NewId = () => string;

export const serviceMethods = {
  optional: { label: "Optional add-on", capability: "PC06", preset: "checkbox" },
  fixed: { label: "Fixed service price", capability: "PC07", preset: null },
  quantity: { label: "Price per item", capability: "PC02", preset: "quantity" },
  hourly: { label: "Price per hour", capability: "PC03", preset: "duration" },
  area: { label: "Price per area", capability: "PC04", preset: "measurement" },
  package: { label: "Customer chooses a package", capability: "PC05", preset: "package" },
  daily: { label: "Price per day", capability: "PC15", preset: "duration" },
} as const;
export type ServiceMethod = keyof typeof serviceMethods;

export function namedService(quote: PricingContext, input: {
  name: string; method: ServiceMethod; rate: number; country: string; collectAddress: boolean;
}, id: NewId): Partial<Quote> | string {
  const name = input.name.trim();
  if (!name || name.length > 60) return "Give the service a name of up to 60 characters.";
  const { preset } = serviceMethods[input.method];
  if (!preset) {
    const model = quote.pricingModel ?? standardPricing();
    if (model.rules.length >= 16) return "Remove an adjustment to add another fixed service.";
    return { pricingModel: { ...model, rules: [...model.rules,
      { id: "PC07-" + id(), name, direction: "charge", mode: "fixed", value: input.rate, taxable: true },
    ] } };
  }
  const address = input.collectAddress && input.method === "optional";
  if (quote.fields.length + (address ? 2 : 1) > fieldLimit) return "Remove a question to make room for the service.";
  const field = newQuoteField(preset, input.country, id(), id);
  const service: Field = { ...field, label: name, rate: field.kind === "select" ? 0 : input.rate,
    required: field.kind !== "checkbox",
    options: field.kind === "select" ? [{ id: id(), label: "Standard package", cents: input.rate }] : field.options,
    settings: { ...field.settings!, defaultValue: field.kind === "quantity" ? "1" : field.kind === "select" ? undefined : false },
  };
  if (service.kind === "select") service.settings!.defaultValue = service.options[0].id;
  if (input.method === "daily") service.measure = { unit: "days", step: 1000 };
  const fields = [...quote.fields, service];
  if (address) {
    const followUp = newQuoteField("address", input.country, id(), id);
    fields.push({ ...followUp, required: true, settings: { ...followUp.settings!, serviceAddressFor: service.id } });
  }
  return { fields };
}

export function pricingDependencyProblem(quote: PricingContext): string | null {
  const fields = new Map(quote.fields.map((field) => [field.id, field]));
  const library = quote.pricingModel?.library?.rules ?? [];
  for (const field of quote.fields) {
    const addressFor = field.settings?.serviceAddressFor;
    if (addressFor) {
      const service = fields.get(addressFor);
      if (service?.kind !== "checkbox" || service.settings?.informationOnly || service.settings?.pricingInputFor) {
        return `Link ${field.label} to an optional service or remove the follow-up question.`;
      }
    }
    const price = field.settings?.pricingInputFor;
    if (!price) continue;
    const rule = library.find(({ id }) => id === price);
    if (!rule || !libraryFieldIds(rule).includes(field.id) || library.some((item) =>
      item.id !== price && libraryFieldIds(item).includes(field.id))) {
      return `Review the pricing option linked to ${field.label} before changing its questions.`;
    }
  }
  return null;
}

export function pricingRuleDependency(quote: PricingContext, id: string): string | null {
  if (quote.conditions?.rules.some(({ then }) => (then.action === "enable" || then.action === "disable") && then.target === id)) {
    return "Review the linked condition in Conditions before removing or duplicating this pricing option.";
  }
  return null;
}

export function managedFieldDependency(quote: PricingContext, id: string): string | null {
  const own = quote.fields.find((field) => field.id === id);
  if (own?.settings?.pricingInputFor) return "Manage this question from its pricing option.";
  const ids = new Set([id, ...quote.fields.filter(({ settings }) => settings?.serviceAddressFor === id).map((field) => field.id)]);
  if (quote.pricingModel?.library?.rules.some((rule) => libraryFieldIds(rule).some((fieldId) => ids.has(fieldId)))) {
    return "Review the option linked to this question in Pricing before removing it.";
  }
  if (quote.fields.some(({ when }) => when && ids.has(when.field))
    || quote.pricingModel?.rules.some(({ when, quantityField, season }) => (when && ids.has(when.field))
      || (quantityField && ids.has(quantityField)) || (season && ids.has(season.field)))
    || quote.conditions?.rules.some(({ when, then }) => conditionPredicates(when).some(({ field }) => ids.has(field))
      || ("target" in then && ids.has(then.target) && then.action !== "enable" && then.action !== "disable"))) {
    return "Review the linked questions or pricing conditions before removing this service.";
  }
  return null;
}

export function serviceFieldsWithout(fields: Field[], id: string) {
  return fields.filter((field) => field.id !== id && field.settings?.serviceAddressFor !== id);
}

function duplicateInputs(originals: Field[], nextId: NewId, owner?: string) {
  const ids = new Map(originals.map(({ id }) => [id, nextId()]));
  const choices = new Map<string, Map<string, string>>();
  for (const field of originals) choices.set(field.id, new Map(field.options.map(({ id }) => [id, nextId()])));
  function field(id: string) { return ids.get(id) ?? id; }
  function option(source: string, id: string) { return choices.get(source)?.get(id) ?? id; }
  const copies = originals.map((original): Field => {
    const { when, settings, ...base } = structuredClone(original);
    const fallback = fieldDefault(original);
    const defaultValue = original.kind === "select" && typeof fallback === "string" ? option(original.id, fallback) : fallback;
    return { ...base, id: field(original.id), label: (original.label.slice(0, 55) + " copy"),
      options: base.options.map((item) => ({ ...item, id: option(original.id, item.id) })),
      ...(when && { when: { field: field(when.field), equals: typeof when.equals === "string" ? option(when.field, when.equals) : when.equals } }),
      settings: { preset: fieldPreset(original), ...settings, defaultValue,
        ...(owner ? { pricingInputFor: owner } : { disabled: !settings?.serviceAddressFor }),
        ...(settings?.serviceAddressFor && { serviceAddressFor: field(settings.serviceAddressFor) }),
      },
    };
  });
  return { field, option, copies };
}

export function copyPricingOption(quote: PricingContext, source: LibraryRule, nextId: NewId, canAuthorConditions: boolean) {
  const rules = quote.pricingModel?.library?.rules ?? [];
  if (rules.length >= 12) return "Remove a pricing option to make room for a copy.";
  const dependency = pricingRuleDependency(quote, source.id);
  if (dependency) return dependency;
  const id = nextId();
  const referenced = new Set(libraryFieldIds(source));
  const originals = quote.fields.filter(({ id }) => referenced.has(id));
  const { field, option, copies } = duplicateInputs(originals, nextId, id);
  if (quote.fields.length + copies.length > fieldLimit) return "Remove a question to make room for the copied pricing option.";
  if (!canAuthorConditions && copies.some(({ when }) => when)) return "This option uses custom question conditions. An authorized Agency editor can copy it.";
  const copy: LibraryRule = { ...structuredClone(source), id, name: source.name.slice(0, 65) + " copy", enabled: false };
  switch (copy.capability) {
    case "PC21":
    case "PC32": copy.field = field(copy.field); break;
    case "PC23":
      copy.choices = copy.choices.map((entry) => ({ ...entry, option: option(copy.field, entry.option) }));
      copy.field = field(copy.field);
      break;
    case "PC24":
      copy.field = field(copy.field);
      copy.components = copy.components.map(field);
      break;
    case "PC27":
      copy.cells = copy.cells.map((cell) => ({ ...cell, row: option(copy.row, cell.row), column: option(copy.column, cell.column) }));
      copy.row = field(copy.row);
      copy.column = field(copy.column);
      break;
    case "PC29":
      copy.lines = copy.lines.map((line) => ({ ...line, id: nextId(), field: field(line.field) }));
      break;
    case "PC30":
      copy.categories = copy.categories.map((line) => ({ ...line, id: nextId(), field: field(line.field) }));
      break;
    case "PC31":
      copy.length = field(copy.length);
      copy.width = field(copy.width);
      break;
  }
  return { rule: copy, fields: [...quote.fields, ...copies] };
}

export function copyPricedField(quote: PricingContext, source: Field, nextId: NewId, canAuthorConditions: boolean) {
  const originals = [source, ...quote.fields.filter(({ settings }) => settings?.serviceAddressFor === source.id)];
  if (source.settings?.pricingInputFor) return "Duplicate this question from its pricing option.";
  if (quote.fields.length + originals.length > fieldLimit) return "Remove a question to make room for the copied service.";
  if (!canAuthorConditions && originals.some(({ when }) => when)) return "This service uses custom conditions. An authorized Agency editor can copy it.";
  const { copies } = duplicateInputs(originals, nextId);
  return [...quote.fields, ...copies];
}

export function removePricingOption(quote: PricingContext, rule: LibraryRule): Field[] | string {
  const dependency = pricingRuleDependency(quote, rule.id);
  if (dependency) return dependency;
  const removed = new Set(quote.fields.filter(({ settings }) => settings?.pricingInputFor === rule.id).map(({ id }) => id));
  for (const field of quote.fields) {
    if (removed.has(field.id)) continue;
    if (field.when && removed.has(field.when.field)) return `Review the question linked to ${rule.name} before removing it.`;
  }
  if (quote.conditions?.rules.some(({ when, then }) => conditionPredicates(when).some(({ field }) => removed.has(field))
    || ("target" in then && removed.has(then.target)))) return `Review the conditions linked to ${rule.name} before removing it.`;
  if (quote.pricingModel?.rules.some(({ when, quantityField, season }) =>
    (when && removed.has(when.field)) || (quantityField && removed.has(quantityField)) || (season && removed.has(season.field)))) {
    return `Review the adjustments linked to ${rule.name} before removing it.`;
  }
  return quote.fields.filter(({ id }) => !removed.has(id));
}

export function reenablePricingProblem(quote: PricingContext, previous: PricingContext | null): string | null {
  const library = quote.pricingModel?.library;
  if (!library || !previous) return null;
  const resumedOption = library.rules.some(({ id, enabled }) => enabled && previous.pricingModel?.library?.rules
    .some((item) => item.id === id && !item.enabled));
  const resumedBands = quote.fields.some(({ id, measure }) => activeQuantityTiers(measure)
    && previous.fields.some((item) => item.id === id && item.measure?.tiersEnabled === false));
  if (!resumedOption && !resumedBands) return null;
  return pricingLibraryProblem(quote, library);
}

export function pricingLibraryProblem(quote: PricingContext, library: PricingLibrary): string | null {
  return libraryProblem(library, quote.fields, activePriceValue(quote.pricing, "minimum"), "publish", quote.pricingModel?.rules);
}
