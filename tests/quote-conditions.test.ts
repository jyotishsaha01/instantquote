import assert from "node:assert/strict";
import { test } from "node:test";
import { conditionsConfiguration, type ConditionalRule, type Effect, type Match } from "../src/domain/condition-rules.ts";
import { addsCustomConditions } from "../src/domain/condition-access.ts";
import { copyConditionRule } from "../src/domain/condition-presets.ts";
import { conditionProblem, previewConditionAnswers, resolveQuoteConditions, retainConditionAnswers } from "../src/domain/quote-conditions.ts";
import { newQuoteField } from "../src/domain/field-library.ts";
import { quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { fromTemplateWithConditions } from "../src/domain/templates.ts";
import type { Answers, Field, Quote } from "../src/domain/quote.ts";

const option = (id: string) => ({ id, label: id, cents: 0 });
const field = (id: string, kind: Field["kind"], choices: string[] = []): Field =>
  ({ id, label: id, kind, options: choices.map(option), rate: 0, required: false });
const newField = (preset: Parameters<typeof newQuoteField>[0], id: string) => newQuoteField(preset, "US", id, () => "option");
const rule = (id: string, when: Match, then: Effect): ConditionalRule => ({ id, name: id, when, then });
const equal = (field: string, value: string | boolean): Match => ({ field, operator: "eq", value });
function fixture(fields: Field[], rules: ConditionalRule[]): Quote {
  return { title: "Fictional conditioned estimate", industry: "custom", business: "Fictional business", color: "#225642",
    logo: "", currency: "USD", timeZone: "America/New_York", fields,
    pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: standardPricing(),
    conditions: { version: 1, rules } };
}

test("F35-01–11 · condition matching reveals a section, requires its address and charges once", () => {
  const delivery = equal("method", "delivery");
  const quote = fixture([
    field("method", "select", ["pickup","delivery"]), newField("heading", "delivery"), newField("address", "address"),
    field("add-ons", "checkbox"), newField("heading", "confirmation"), field("notes", "text"),
  ], [
    rule("show-delivery", delivery, { action: "show", target: "delivery" }),
    rule("require-address", delivery, { action: "require", target: "address" }),
    rule("should-have-note", delivery, { action: "optional", target: "notes" }),
    rule("enable-from-method", delivery, { action: "enable", target: "transport" }),
    rule("enable-from-both", { match: "all", terms: [delivery, equal("add-ons", true)] }, { action: "enable", target: "transport" }),
  ]);
  quote.pricingModel!.rules.push({ id: "transport", name: "Delivery", direction: "charge", mode: "fixed", value: 3000, taxable: true });
  assert.equal(conditionProblem(quote), null);
  const pickup = enquiryEstimate(quote, { method: "pickup", address: "Fictional street", "add-ons": true });
  assert.equal(pickup?.totalCents, 10000);
  assert.deepEqual(pickup?.answers.map(({ fieldId }) => fieldId), ["method"]);
  assert.equal(enquiryEstimate(quote, { method: "delivery" }), null);
  const delivered = enquiryEstimate(quote, { method: "delivery", address: "Fictional street", "add-ons": true });
  assert.equal(delivered?.totalCents, 13000);
  assert.equal(delivered?.lineItems.filter(({ label }) => label === "Delivery").length, 1);
  assert.deepEqual(retainConditionAnswers(quote, {}, { method: "pickup", address: "Fictional street" }), { method: "pickup" });
  quote.conditions!.rules.push(rule("show-address", equal("notes", "Request delivery"), { action: "show", target: "address" }));
  assert.equal(conditionProblem(quote), null);
  const visible = (method: string, notes: string) => resolveQuoteConditions(quote, { method, notes })
    .fields.some(({ id }) => id === "address");
  assert.equal(visible("delivery", "Request delivery"), true);
  assert.equal(visible("delivery", ""), false);
  assert.equal(visible("pickup", "Request delivery"), false);
});

test("F35-08/F35-19–23 · dependent options clear on the browser and reject incompatible submitted choices", () => {
  const quote = fromTemplateWithConditions("detailing");
  assert.equal(conditionProblem(quote), null);
  const stale = { vehicles: "1", vehicle: "large", "finish-option": "compact" };
  assert.equal(enquiryEstimate(quote, stale), null);
  const interactive = previewConditionAnswers(quote, stale);
  assert.equal(interactive.answers["finish-option"], "");
  const options = interactive.resolution.fields.find(({ id }) => id === "finish-option")?.options.map(({ id }) => id);
  assert.deepEqual(options, ["no-preference", "large-fit"]);
  assert.equal(enquiryEstimate(quote, { ...stale, "finish-option": "large-fit" })?.totalCents, 11400);
  const cleaning = fromTemplateWithConditions("cleaning");
  assert.ok(resolveQuoteConditions(cleaning, { oven: true }).fields.some(({ id }) => id === "oven-details"));
  cleaning.conditions!.template!.followUps = false;
  assert.ok(!resolveQuoteConditions(cleaning, { oven: true }).fields.some(({ id }) => id === "oven-details"));
  cleaning.conditions!.template!.reviewAbove = 5000;
  assert.equal(enquiryEstimate(cleaning, { rooms: "5", service: "regular" })?.totalCents, 17500);
  assert.equal(enquiryEstimate(cleaning, { rooms: "6", service: "regular" })?.totalCents, null);
  assert.equal(enquiryEstimate(cleaning, { rooms: "6", service: "regular" })?.estimate?.outcome, "manual");
});

test("F35-09–11/F35-26 · disabling a charge preserves scoped discounts and rejects ambiguous toggles", () => {
  const pickup = equal("method", "pickup");
  const delivery = equal("method", "delivery");
  const quote = fixture([field("method", "select", ["pickup", "delivery"])], [
    rule("skip-fee", pickup, { action: "disable", target: "service-fee" }),
    rule("pickup-discount", pickup, { action: "enable", target: "discount" }),
  ]);
  quote.pricingModel!.rules = [
    { id: "service-fee", name: "Service fee", direction: "charge", mode: "fixed", value: 3000 },
    { id: "discount", name: "Collection discount", direction: "discount", mode: "percent", value: 1000 },
  ];
  assert.equal(conditionProblem(quote), null);
  assert.equal(enquiryEstimate(quote, { method: "pickup" })?.totalCents, 9000);
  assert.equal(enquiryEstimate(quote, { method: "delivery" })?.totalCents, 13000);
  quote.conditions!.rules.push(rule("apply-fee", delivery, { action: "enable", target: "service-fee" }));
  assert.equal(conditionProblem(quote), null);
  quote.conditions!.rules[2].when = pickup;
  assert.match(conditionProblem(quote) ?? "", /conflicts/);
  assert.equal(enquiryEstimate(quote, { method: "pickup" }), null);
});

test("F35-12–16/F35-28–29 · compound outcomes use numeric boundaries and emit safe messages", () => {
  const area = newField("measurement", "area");
  const mode = field("mode", "select", ["standard","review","range"]);
  const selected = field("express", "checkbox");
  const quote = fixture([area, mode, selected], [
    rule("manual", { match: "all", terms: [equal("mode", "review"), { match: "any", terms: [
      { field: "area", operator: "gte", value: "50" }, { field: "express", operator: "selected" },
    ] }] }, { action: "outcome", outcome: "manual" }),
    rule("range", equal("mode", "range"), { action: "outcome", outcome: "range", allowance: 5000 }),
    rule("message", equal("mode", "review"), { action: "message", text: "A larger job needs a site review." }),
  ]);
  quote.pricingModel!.deposit = 2500;
  assert.equal(conditionProblem(quote), null);
  const low = enquiryEstimate(quote, { mode: "review", area: "49.9", express: false });
  assert.equal(low?.estimate?.depositCents, 2500);
  const boundary = enquiryEstimate(quote, { mode: "review", area: "50", express: false });
  assert.deepEqual(boundary?.estimate, { outcome: "manual", conditionVersion: 1 });
  assert.equal(enquiryEstimate(quote, { mode: "review", area: "1", express: true })?.totalCents, null);
  assert.deepEqual(enquiryEstimate(quote, { mode: "range", area: "10" })?.estimate, {
    outcome: "range", conditionVersion: 1, upperCents: 15000,
  });
  assert.deepEqual(resolveQuoteConditions(quote, { mode: "review" }).messages, ["A larger job needs a site review."]);
  assert.deepEqual(resolveQuoteConditions(quote, { mode: "standard" }).messages, []);
});

test("F35-04/F35-28 · supported comparators distinguish explicit false, zero, empty and invalid answers", () => {
  const quantity = newField("number", "count");
  quantity.settings!.minimum = -3000;
  const date = newField("date", "day");
  const selection = newField("multiple", "services");
  selection.options.push(option("b"));
  const source = [quantity, date, selection, field("optional", "checkbox")];
  const examples: [Match, Answers, boolean][] = [
    [{ field: "count", operator: "between", value: "-1", end: "0" }, { count: "0" }, true],
    [{ field: "count", operator: "gt", value: "0" }, { count: "0" }, false],
    [{ field: "count", operator: "lte", value: "0" }, { count: "0" }, true],
    [{ field: "count", operator: "ne", value: "5" }, { count: "bad" }, false],
    [{ field: "day", operator: "dateRange", value: "2028-02-28", end: "2028-02-29" }, { day: "2028-02-29" }, true],
    [{ field: "day", operator: "before", value: "2028-02-29" }, { day: "2028-02-28" }, true],
    [{ field: "day", operator: "after", value: "2028-02-28" }, { day: "2028-02-29" }, true],
    [{ field: "services", operator: "contains", value: "b" }, { services: '["b"]' }, true],
    [{ field: "services", operator: "notContains", value: "b" }, { services: '["option"]' }, true],
    [{ field: "optional", operator: "notSelected" }, { optional: false }, true],
    [{ field: "optional", operator: "notSelected" }, {}, false],
    [{ field: "optional", operator: "empty" }, {}, true],
    [{ field: "optional", operator: "notEmpty" }, { optional: false }, true],
  ];
  for (const [when, answers, matched] of examples) {
    const quote = fixture(source, [rule("shown", when, { action: "message", text: "Matched" })]);
    assert.equal(conditionProblem(quote), null);
    assert.deepEqual(resolveQuoteConditions(quote, answers).messages, matched ? ["Matched"] : [], JSON.stringify(when));
  }
  const visit = fixture([newField("dateTime", "visit")], [
    rule("time", { field: "visit", operator: "after", value: "2026-11-01T03:00" }, { action: "message", text: "Later visit" }),
  ]);
  assert.equal(conditionProblem(visit), null);
  assert.deepEqual(resolveQuoteConditions(visit, { visit: "2026-11-01T03:30" }).messages, ["Later visit"]);
  assert.deepEqual(resolveQuoteConditions(visit, { visit: "2026-11-01T01:30" }).messages, []);
});

test("F35-16/F35-24–27/F35-36–37 · invalid references, conflicts, unsupported syntax and cycles fail closed", () => {
  const fields = [field("a", "checkbox"), field("b", "checkbox"), field("c", "checkbox")];
  const first = rule("show", equal("a", true), { action: "show", target: "b" });
  const second = rule("hide", equal("c", true), { action: "hide", target: "b" });
  const quote = fixture(fields, [first, second]);
  assert.match(conditionProblem(quote) ?? "", /conflicts/);
  assert.equal(enquiryEstimate(quote, { a: true, c: true }), null);
  quote.conditions!.rules = [first, rule("cycle", equal("b", true), { action: "show", target: "a" })];
  assert.match(conditionProblem(quote) ?? "", /form a loop/);
  quote.conditions!.rules = [rule("missing", equal("x", true), { action: "show", target: "b" })];
  assert.match(conditionProblem(quote) ?? "", /Restore the field/);
  quote.conditions!.rules = [rule("invalid", { field: "a", operator: "between", value: "1", end: "2" }, { action: "show", target: "b" })];
  assert.match(conditionProblem(quote) ?? "", /comparison/);
  assert.equal(conditionsConfiguration({ version: 1, rules: [{ ...first, then: { action: "script", script: "example" } }] }), false);
  assert.equal(conditionsConfiguration({ version: 1, rules: [{ ...first, when: {
    match: "all", terms: [{ match: "any", terms: [{ match: "all", terms: [first.when] }] }],
  } }] }), false);
});

test("F35-18/F35-32–33/F35-48 · reusable rules remap field and option identities without mutating source history", () => {
  const source = field("service", "select", ["delivery"]);
  const target = field("method", "select");
  target.options = [{ id: "ship", label: "delivery", cents: 0 }];
  const original = rule("original", equal("service", "delivery"), { action: "show", target: "details" });
  const address = newField("address", "details");
  const next = copyConditionRule(original, [source,address], [target,newField("address","destination")], {
    service: "method", details: "destination",
  }, "copy");
  assert.deepEqual(next, { id: "copy", name: "original copy", when: equal("method","ship"), then: { action: "show", target: "destination" } });
  assert.deepEqual(original.when, equal("service","delivery"));
  const before = quoteDraft(fixture([source,address], [original]), "USD");
  assert.equal(addsCustomConditions(before, JSON.parse(JSON.stringify(before))), false);
  assert.equal(addsCustomConditions(before, null), true);
});

test("F35-35 · a bounded condition program evaluates locally within the representative budget", (t) => {
  const fields = [newField("dateTime", "visit"), newField("measurement", "area"), field("scope", "select", ["home","business"])];
  const rules = Array.from({ length: 16 }, (_, index) => rule("advice-" + index, {
    match: "all", terms: [{ field: "visit", operator: "after", value: "2026-11-01T03:00" },
      { field: "area", operator: "between", value: "50", end: "100" }, equal("scope", "business")],
  }, { action: "message", text: "Business appointment" }));
  const quote = fixture(fields, rules);
  const answers = { visit: "2026-11-01T03:30", area: "50", scope: "business" };
  let slowest = 0;
  for (let iteration = 0; iteration < 60; iteration++) {
    const start = performance.now();
    assert.deepEqual(resolveQuoteConditions(quote, answers).messages, ["Business appointment"]);
    slowest = Math.max(slowest, performance.now() - start);
  }
  t.diagnostic(`Slowest of 60 bounded evaluations: ${slowest.toFixed(2)} ms`);
  assert.ok(slowest < 200);
});

test("Validates postal condition operands in the configured field region", () => {
  const quote = fixture([newField("postal", "zip")], [
    rule("local-delivery", equal("zip", "SW1A 1AA"), { action: "message", text: "Local delivery" }),
  ]);
  assert.match(conditionProblem(quote) ?? "", /Choose a valid value/);
  assert.deepEqual(resolveQuoteConditions(quote, { zip: "SW1A 1AA" }).messages, []);
  quote.fieldRegion = { countryCode: "GB", timeZone: "Europe/London" };
  assert.equal(conditionProblem(quote), null);
  assert.deepEqual(resolveQuoteConditions(quote, { zip: "SW1A 1AA" }).messages, ["Local delivery"]);
});
