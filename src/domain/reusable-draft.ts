import { minorDecimal, type Currency } from "./currency.ts";
import { activeField, fieldLimit } from "./field-library.ts";
import { draftConfiguration, pricedDraft, type DraftConfiguration } from "./quote-draft.ts";
import { pricingDependencyProblem } from "./pricing-lifecycle.ts";
import { quantityLimit, standardPricing, type PriceCondition, type PriceRule } from "./pricing-model.ts";
import type { Field } from "./quote.ts";
import {
  componentIdentity, packageTotal, type DraftSource, type ReusableCopy, type ReusableItem, type ServiceRate,
} from "./reusable-service.ts";

export type DraftPriceChange = { name: string; before: number | null; after: number; kept: boolean };
type Placement = { anchor: string; fields: Field[]; rule?: PriceRule; copy: ReusableCopy };
const anchorFor = (id: string) => "library-" + id;
const packageOption = "included";

function serviceField(id: string, name: string, description: string, rate: ServiceRate, when?: PriceCondition): Field {
  const optional = rate.method === "optional";
  const measure = rate.measure ?? { unit: "items", step: 1000 };
  return {
    id, label: name, rate: rate.amount, kind: optional ? "checkbox" : "quantity", required: !optional && !when, options: [],
    ...(!optional && { measure }), ...(when && { when }), taxable: rate.taxable,
    settings: {
      preset: optional ? "checkbox" : rate.method === "area" ? "measurement" : "quantity",
      defaultValue: optional ? false : when ? "0" : "1",
      ...(description && { description }),
    },
  };
}

function placement(item: ReusableItem): Placement {
  const { definition, id } = item;
  const anchor = anchorFor(id);
  const fields: Field[] = [];
  let rule: PriceRule | undefined;
  let signature: unknown;
  let identities: string[];
  let rates: number[];
  let includedQuantities: number[] | undefined;
  if (definition.kind === "service") {
    const { rate, name, description } = definition;
    if (rate.method === "fixed") rule = { id: anchor, name, direction: "charge", mode: "fixed", value: rate.amount, taxable: rate.taxable };
    else fields.push(serviceField(anchor, name, description, rate));
    signature = ["service", rate.method, rate.measure ?? null];
    identities = [id];
    rates = [rate.amount];
  } else {
    const { name, description, components } = definition;
    const price = packageTotal(definition)!;
    const included = components.filter(({ included }) => included > 0).map((entry) =>
      `${minorDecimal(entry.included, 3).replace(/\.?0+$/, "")} ${entry.rate.measure?.unit ?? "×"} ${entry.name}`).join(" · ");
    fields.push({
      id: anchor, label: name, kind: "select", required: true, rate: 0, taxable: definition.price.taxable,
      options: [{ id: packageOption, label: name, cents: price, description: included.slice(0, 200).toWellFormed() },
        ...(definition.price.optional ? [{ id: "skip", label: "No package", cents: 0 }] : [])],
      settings: { preset: "package", defaultValue: definition.price.optional ? "skip" : packageOption, ...(description && { description }) },
    });
    for (const component of components.filter(({ extra }) => extra)) {
      const extraId = `${anchor}-extra-${fields.length}`;
      const extraName = component.included ? ("Additional " + component.name).slice(0, 60).toWellFormed() : component.name;
      fields.push(serviceField(extraId, extraName, "", component.rate, { field: anchor, equals: packageOption }));
    }
    signature = ["package", Boolean(definition.price.optional), components.map((entry) => [componentIdentity(entry), entry.extra,
      entry.rate.method, entry.rate.measure ?? null])];
    identities = components.map(componentIdentity);
    rates = [price, ...fields.slice(1).map(({ rate }) => rate)];
    includedQuantities = components.map(({ included }) => included);
  }
  return { anchor, fields, rule, copy: { id, currency: definition.currency, identities, rates, ...(includedQuantities && { included: includedQuantities }), signature: JSON.stringify(signature) } };
}

function hasPlacement(draft: DraftConfiguration, anchor: string) {
  return draft.fields.some(({ id }) => id === anchor) || draft.pricingModel?.rules.some(({ id }) => id === anchor);
}

export function copyReusableIntoDraft(current: DraftConfiguration, item: ReusableItem, settings: {
  currency: Currency; form: string; linkedSources?: DraftSource[]; replaceOverrides: boolean; included?: number[];
}): { configuration: DraftConfiguration; changes: DraftPriceChange[]; quantitiesChanged: boolean; included?: number[] } | string {
  const currency = current.currencyOverride ?? settings.currency;
  if (currency !== item.definition.currency) return `This item is priced in ${item.definition.currency}. Set its rates explicitly in ${currency} before reuse.`;
  if (!item.enabled || item.archived) return "Re-enable or restore this item before using it.";
  const draft = pricedDraft(current, currency);
  const tracked = (draft.reusableCopies ?? []).filter(({ id }) => hasPlacement(draft, anchorFor(id)));
  const original = tracked.find(({ id }) => id === item.id);
  const included = settings.included ?? original?.included;
  let quantitiesChanged = false;
  if (included) {
    const { definition } = item;
    if (!settings.included && (definition.kind !== "package" || included.length !== definition.components.length))
      return "This item’s structure changed. Remove the draft copy before applying the new setup.";
    if (definition.kind !== "package" || included.length !== definition.components.length || !included.some((count) => count > 0)
      || included.some((count, index) => {
        const { extra, rate } = definition.components[index];
        return !Number.isInteger(count) || count < (extra ? 0 : 1) || count > quantityLimit || count % (rate.measure?.step ?? 1000) !== 0;
      })) return "Check the included quantities and the unit increments for this package.";
    const components = definition.components.map((entry, index) => ({ ...entry, included: included[index] }));
    const customized = { ...definition, components };
    if (packageTotal(customized) === null) return "The included quantities exceed the maximum package price.";
    quantitiesChanged = Boolean(settings.included && included.some((count, index) =>
      count !== (original?.included ?? definition.components.map((entry) => entry.included))[index]));
    item = { ...item, definition: customized };
  }
  const next = placement(item);
  const changes: DraftPriceChange[] = [];
  const model = draft.pricingModel ?? standardPricing();
  let fields = draft.fields;
  let rules = model.rules;

  if (original) {
    if (original.signature !== next.copy.signature || original.currency !== currency)
      return "This item’s structure, measurement units or currency changed. Remove the draft copy before applying the new setup.";
    const fieldIds = new Set(next.fields.map(({ id }) => id));
    const matchingFields = fields.filter(({ id }) => fieldIds.has(id));
    if (matchingFields.length !== next.fields.length || next.fields.some((field) => {
      const currentField = matchingFields.find(({ id }) => id === field.id);
      return !currentField || currentField.kind !== field.kind || currentField.measure?.unit !== field.measure?.unit
        || currentField.measure?.step !== field.measure?.step || (field.kind === "select" && !currentField.options.some(({ id }) => id === packageOption));
    }) || (next.rule && !rules.some(({ id, direction, mode }) => id === next.anchor && direction === "charge" && mode === "fixed")))
      return "This draft copy was restructured. Review it in the builder before replacing its prices.";
    function updateRate(index: number, name: string, before: number) {
      const kept = !settings.replaceOverrides && before !== original!.rates[index];
      const after = kept ? before : next.copy.rates[index];
      changes.push({ name, before, after, kept });
      return after;
    }
    fields = fields.map((field) => {
      const index = next.fields.findIndex(({ id }) => id === field.id);
      if (index === -1) return field;
      if (field.kind === "select") return { ...field, options: field.options.map((option) =>
        option.id === packageOption ? { ...option, cents: updateRate(index, option.label, option.cents),
          ...(quantitiesChanged && { description: next.fields[index].options[0].description }) } : option) };
      return { ...field, rate: updateRate(index, field.label, field.rate) };
    });
    rules = rules.map((rule) => rule.id === next.rule?.id ? { ...rule, value: updateRate(0, rule.name, rule.value) } : rule);
  } else {
    const identities = new Set(next.copy.identities);
    const native = [...(settings.linkedSources ?? []), ...(item.source ? [item.source] : [])];
    if (hasPlacement(draft, next.anchor) || tracked.some((copy) => copy.identities.some((id) => identities.has(id)))
      || native.some((source) => source.form === settings.form && (
        fields.some((field) => field.id === source.field && activeField(field)
          && (!source.option || field.options.some(({ id, disabled }) => id === source.option && !disabled)))
        || rules.some((rule) => rule.id === source.field && rule.enabled !== false)
        || model.library?.rules.some((rule) => rule.id === source.field && rule.enabled)
      ))) return "This draft already charges for one of these services. Use an explicit additional quantity or remove the existing charge before applying it.";
    if (fields.length + next.fields.length > fieldLimit || rules.length + Number(Boolean(next.rule)) > 16)
      return "This form needs room for the item’s fields or charges. Remove an unused question or charge before adding it.";
    fields = [...fields, ...next.fields];
    if (next.rule) rules = [...rules, next.rule];
    changes.push(...next.copy.rates.map((after, index) => ({
      name: next.fields[index]?.label ?? item.definition.name, before: null, after, kept: false,
    })));
  }
  const configuration: DraftConfiguration = {
    ...draft, currencyOverride: currency, fields, pricingModel: { ...model, rules },
    reusableCopies: [...tracked.filter(({ id }) => id !== item.id), next.copy],
  };
  const dependency = pricingDependencyProblem(configuration);
  if (dependency) return dependency;
  if (!draftConfiguration(configuration)) return "This item conflicts with the draft’s fields or pricing. Review the draft before applying it.";
  return { configuration, changes, quantitiesChanged, included: next.copy.included };
}
