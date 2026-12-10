import assert from "node:assert/strict";
import { test } from "node:test";
import { changeFieldUnit } from "../src/domain/field-units.ts";
import {
  copyPricedField, copyPricingOption, managedFieldDependency, namedService, pricingDependencyProblem,
  reenablePricingProblem, removePricingOption, serviceFieldsWithout,
} from "../src/domain/pricing-lifecycle.ts";
import { existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import type { LibraryRule } from "../src/domain/pricing-library.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { standardPricing, tipAnswer } from "../src/domain/pricing-model.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { resolveQuoteConditions } from "../src/domain/quote-conditions.ts";
import { quoteCurrencyChange, type Field, type Quote } from "../src/domain/quote.ts";

const make = (): Quote => ({
  industry: "custom", title: "Fictional estimate", business: "Fictional Studio", color: "#225642", logo: "",
  currency: "USD", fields: [], pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
  pricingModel: standardPricing(), conditions: { version: 1, rules: [] },
});
function sequence() {
  let count = 0;
  return () => "copy-" + ++count;
}

test("F37-02–04/F37-18/F37-20 · paused amounts remain editable and never affect the estimate", () => {
  const quote = make();
  quote.pricingModel = { ...standardPricing(),
    rules: [
      { id: "service", name: "Delivery", direction: "charge", mode: "fixed", value: 2000, taxable: true },
      { id: "discount", name: "Member discount", direction: "discount", mode: "percent", value: 1000 },
    ],
    taxes: [{ id: "tax", name: "Fictional tax", mode: "exclusive", value: 500 }],
    deposit: 2500, tip: { fixed: [500], percentages: [], customMaximum: 0 },
  };
  const active = enquiryEstimate(quote, { [tipAnswer]: "fixed:500" });
  assert.equal(active?.totalCents, 11840); // (100 + 20) × .90 × 1.05 + 5
  assert.equal(active.estimate?.depositCents, 2835);
  quote.pricingModel.rules[0].enabled = false;
  quote.pricingModel.taxes[0].enabled = false;
  quote.pricingModel.depositEnabled = false;
  quote.pricingModel.tip!.enabled = false;
  const paused = enquiryEstimate(quote, {});
  assert.equal(paused?.totalCents, 9000);
  assert.equal(paused.estimate?.depositCents, undefined);
  assert.equal(enquiryEstimate(quote, { [tipAnswer]: "fixed:500" }), null);
  assert.ok(draftConfiguration(quoteDraft(quote, "USD")));
  assert.equal(quote.pricingModel.rules[0].value, 2000);
  quote.pricingModel.rules[0].enabled = true;
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 10800);
  quote.pricing = { ...quote.pricing, minimum: 20000, disabled: ["base", "minimum"] };
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 1800);
  assert.equal(enquiryEstimate({ ...quote, pricingModel: undefined }, {})?.totalCents, 0);
});

test("F37-05–08/F37-17–18 · optional delivery controls its own address, price and copy", () => {
  const quote = make();
  const ids = sequence();
  const service = namedService(quote, { name: "Local delivery", method: "optional", rate: 3000, country: "US", collectAddress: true }, ids);
  assert.ok(typeof service !== "string" && service.fields);
  quote.fields = service.fields;
  const [delivery, address] = quote.fields;
  const answered = { [delivery.id]: true, [address.id]: "123 Fictional Way" };
  assert.equal(pricingDependencyProblem(quote), null);
  assert.equal(enquiryEstimate(quote, { [delivery.id]: true }), null);
  assert.equal(enquiryEstimate(quote, answered)?.totalCents, 13000);
  assert.equal(enquiryEstimate(quote, { ...answered, [delivery.id]: false })?.totalCents, 10000);
  delivery.settings!.disabled = true;
  assert.deepEqual(resolveQuoteConditions(quote, answered).fields, []);
  assert.deepEqual(enquiryEstimate(quote, answered)?.answers, []);
  delivery.settings!.disabled = false;
  const copy = copyPricedField(quote, delivery, ids, false);
  assert.ok(Array.isArray(copy));
  assert.equal(copy[2].settings?.disabled, true);
  assert.equal(copy[3].settings?.serviceAddressFor, copy[2].id);
  assert.equal(enquiryEstimate({ ...quote, fields: copy }, answered)?.totalCents, 13000);
  assert.deepEqual(serviceFieldsWithout(quote.fields, delivery.id), []);
  assert.match(pricingDependencyProblem({ ...quote, fields: [address] }) ?? "", /optional service/);
  quote.conditions!.rules.push({ id: "dependent", name: "Delivery message",
    when: { field: delivery.id, operator: "selected" }, then: { action: "message", text: "Delivery selected." } });
  assert.match(managedFieldDependency(quote, delivery.id) ?? "", /linked/);
});

test("F37-06/F37-14/F37-15 · library copies remap fields and option IDs, with paused questions", () => {
  const quote = make();
  const select = (id: string, label: string): Field =>
    ({ id, label, required: true, kind: "select", rate: 0, options: [{ id: "small", label: "Small", cents: 0 }] });
  quote.fields = [select("item", "Item"), select("size", "Size")];
  const rule: LibraryRule = { id: "matrix", name: "Package sizes", capability: "PC27", revision: 1,
    enabled: true, taxable: true, row: "item", column: "size", cells: [{ row: "small", column: "small", price: 2000 }] };
  quote.pricingModel!.library = { version: 1, rules: [rule] };
  const result = copyPricingOption(quote, rule, sequence(), false);
  assert.ok(typeof result !== "string" && result.rule.capability === "PC27");
  const { rule: copy, fields } = result;
  assert.equal(copy.enabled, false);
  assert.equal(copy.row, fields[2].id);
  assert.equal(copy.cells[0].row, fields[2].options[0].id);
  assert.notEqual(copy.cells[0].row, rule.cells[0].row);
  quote.fields = fields;
  quote.pricingModel!.library.rules.push(copy);
  assert.equal(pricingDependencyProblem(quote), null);
  const answers = { item: "small", size: "small" };
  assert.equal(enquiryEstimate(quote, answers)?.totalCents, 12000);
  assert.deepEqual(resolveQuoteConditions(quote, answers).fields.map(({ id }) => id), ["item", "size"]);
  assert.deepEqual(removePricingOption(quote, copy), fields.slice(0, 2));
  rule.enabled = false;
  assert.equal(pricingRestriction(quoteDraft(quote, "USD"), existingPricingAccess), null);
  copy.enabled = true;
  assert.match(pricingRestriction(quoteDraft(quote, "USD"), existingPricingAccess) ?? "", /pricing matrix/);
  assert.equal(enquiryEstimate(quote, { ...answers, [copy.row]: copy.cells[0].row, [copy.column]: copy.cells[0].column })?.totalCents, 12000);
});

test("F37-04–06 · invalid resumes and removal of condition-linked rules are actionable", () => {
  const quote = make();
  const first: LibraryRule = { id: "fee", name: "One-time fee", capability: "PC32", revision: 1,
    enabled: true, taxable: true, field: "", price: 1200 };
  const copy = { ...first, id: "copy", enabled: false };
  quote.pricingModel!.library = { version: 1, rules: [first, copy] };
  const previous = structuredClone(quote.pricingModel!);
  copy.enabled = true;
  assert.match(reenablePricingProblem(quote, { ...quote, pricingModel: previous }) ?? "", /only one/);
  copy.enabled = false;
  const { fields } = namedService(quote, { name: "Add installation", method: "optional", rate: 0, country: "US", collectAddress: false }, sequence()) as Partial<Quote>;
  quote.fields = fields!;
  quote.conditions!.rules.push({ id: "skip-fee", name: "Skip fee", when: { field: fields![0].id, operator: "selected" },
    then: { action: "disable", target: first.id } });
  assert.match(String(removePricingOption(quote, first)), /linked condition/);
  first.enabled = false;
  assert.equal(publicationError(quoteDraft(quote, "USD")), null);
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 10000);
});

test("F37-19 · currency, unit conversions and bound conditions keep their monetary meaning", () => {
  const quote = make();
  quote.pricingModel!.rules = [{ id: "paused", name: "Optional fee", direction: "charge", mode: "fixed",
    value: 1250, taxable: true, enabled: false }];
  assert.throws(() => quoteCurrencyChange(quote, "JPY"), /precision/);
  quote.pricingModel!.rules[0].value = 1200;
  const yen = quoteCurrencyChange(quote, "JPY");
  assert.equal(yen.pricingModel?.rules[0].value, 12);
  assert.equal(yen.pricingModel?.rules[0].enabled, false);
  const field: Field = { id: "length", label: "Length", required: true, kind: "quantity", rate: 10000, options: [],
    measure: { unit: "m", step: 1000 }, settings: { preset: "measurement", defaultValue: "1" } };
  const converted = changeFieldUnit(field, "cm");
  assert.ok(typeof converted !== "string");
  assert.equal(converted.rate, 100);
  assert.equal(converted.settings?.defaultValue, "100");
  const conditions = { version: 1 as const, rules: [{
    id: "threshold", name: "Review amount", when: { field: "length", operator: "gt" as const, value: "2" },
    then: { action: "outcome" as const, outcome: "manual" as const },
  }] };
  assert.match(String(changeFieldUnit(field, "cm", undefined, conditions)), /Review the conditions/);
});

test("F37-03–05 · pausing bulk bands restores the single rate and retains the configured rates", () => {
  const quote = make();
  const field: Field = { id: "items", kind: "quantity", label: "Items", required: true, rate: 500,
    options: [], measure: { unit: "items", step: 1000, tiers: [{ from: 0, rate: 500 }, { from: 10000, rate: 300 }] } };
  quote.fields = [field];
  assert.equal(enquiryEstimate(quote, { items: "10" })?.totalCents, 13000);
  field.measure!.tiersEnabled = false;
  assert.equal(enquiryEstimate(quote, { items: "10" })?.totalCents, 15000);
  assert.equal(field.measure!.tiers![1].rate, 300);
  const access = { ...existingPricingAccess, allowed: existingPricingAccess.allowed.filter((id) => id !== "PC13") };
  assert.equal(pricingRestriction(quoteDraft(quote, "USD"), access), null);
  quote.pricingModel!.library = { version: 1, rules: [{
    id: "graduated", name: "Graduated price", capability: "PC21", revision: 1, enabled: true, taxable: true,
    field: "items", bands: [{ from: 0, rate: 500 }, { from: 8000, rate: 300 }],
  }] };
  const paused = structuredClone(quote);
  field.measure!.tiersEnabled = true;
  assert.match(reenablePricingProblem(quote, paused) ?? "", /Graduated price/);
});

test("F37-03/F37-17 · a paused template choice suppresses straightforward dependent prices and questions", () => {
  const quote = make();
  quote.fields = [
    { id: "extra", label: "Equipment setup", kind: "checkbox", required: false, rate: 3000, options: [],
      settings: { preset: "checkbox", disabled: true } },
    { id: "details", label: "Equipment details", kind: "text", required: true, rate: 0, options: [],
      when: { field: "extra", equals: true } },
  ];
  quote.pricingModel!.rules = [{ id: "handling", name: "Handling", direction: "charge", mode: "fixed",
    value: 1500, taxable: true, when: { field: "extra", equals: true } }];
  assert.equal(publicationError(quoteDraft(quote, "USD")), null);
  const inputs = { extra: true, details: "Fictional equipment" };
  assert.equal(enquiryEstimate(quote, inputs)?.totalCents, 10000);
  assert.deepEqual(enquiryEstimate(quote, inputs)?.answers, []);
  quote.fields[0].settings!.disabled = false;
  assert.equal(enquiryEstimate(quote, inputs)?.totalCents, 14500);
});
