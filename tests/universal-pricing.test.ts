import assert from "node:assert/strict";
import { test } from "node:test";
import { currencyDigits, formatMoney, minorDecimal, parseDecimal, regionalPricing } from "../src/domain/currency.ts";
import { fallingTierTotal, pricingModel, standardPricing, tipAnswer, type PriceRule } from "../src/domain/pricing-model.ts";
import { calculate, legacyCurrencyPrices, quoteCurrencyChange, type Field, type Quote } from "../src/domain/quote.ts";
import { draftConfiguration, pricedDraft, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";

const blank = (): Quote => ({
  industry: "cleaning", title: "Estimate", business: "Example Workshop", color: "#225642", logo: "",
  currency: "USD", fields: [], pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: standardPricing(),
});

const quantity = (id: string, rate: number, unit: NonNullable<Field["measure"]>["unit"] = "items", step = 1000): Field =>
  ({ id, label: id, kind: "quantity", required: true, rate, options: [], measure: { unit, step } });
const extra = (id: string, rate: number): Field => ({ id, label: id, kind: "checkbox", required: false, rate, options: [] });
const rule = (id: string, direction: PriceRule["direction"], mode: PriceRule["mode"], value: number): PriceRule =>
  ({ id, name: id, direction, mode, value, ...(direction === "charge" && { taxable: true }) });

test("PC01–PC11 fixed, quantities, packages, add-ons, adjustments and minimum", () => {
  const quote = blank();
  quote.pricing.base = 10000;
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 10000);
  for (const [configured, expected] of [
    [rule("charge", "charge", "fixed", 5000), 15000],
    [rule("charge", "charge", "percent", 2000), 12000],
    [rule("discount", "discount", "fixed", 3000), 7000],
    [rule("discount", "discount", "percent", 1500), 8500],
    [rule("discount", "discount", "fixed", 11000), 0],
  ] as const) {
    quote.pricingModel!.rules = [configured];
    assert.equal(enquiryEstimate(quote, {})?.totalCents, expected);
  }
  quote.pricingModel!.rules = [];
  quote.pricing.minimum = 10000;
  quote.pricing.base = 9500;
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 10000);
  quote.pricing.base = 16500;
  assert.equal(enquiryEstimate(quote, {})?.totalCents, 16500);
  quote.pricing = blank().pricing;
  for (const [field, input, result] of [
    [quantity("count", 2500), "3", 7500],
    [quantity("hours", 8000, "hours", 500), "2.5", 20000],
    [quantity("area", 200, "sq ft"), "50", 10000],
    [quantity("days", 5000, "days"), "3", 15000],
    [quantity("trip", 200, "miles"), "12", 2400],
  ] as const) {
    quote.fields = [field];
    assert.equal(enquiryEstimate(quote, { [field.id]: input })?.totalCents, result);
    assert.equal(enquiryEstimate(quote, { [field.id]: "0" })?.totalCents, 0);
    for (const value of ["-1", "999.001", "1.1", "Infinity", "1e2"]) assert.equal(enquiryEstimate(quote, { [field.id]: value }), null);
  }
  quote.fields = [{ id: "package", label: "Package", kind: "select", required: true, rate: 0,
    options: [{ id: "signature", label: "Signature", cents: 149900 }] }, extra("oven", 3000), extra("windows", 4000)];
  assert.equal(enquiryEstimate(quote, { package: "signature" })?.totalCents, 149900);
  assert.equal(enquiryEstimate(quote, { package: "signature", oven: true, windows: true })?.totalCents, 156900);
  assert.equal(enquiryEstimate(quote, { package: "unknown" }), null);
  assert.equal(enquiryEstimate(quote, { package: "signature", oven: "true,true" }), null);
  assert.equal(enquiryEstimate(quote, { package: "signature", injected: "0" }), null);
});

test("PC12–PC19 conditions, whole-volume tiers, seasons, range, deposit and manual review", () => {
  const quote = blank();
  const suv: Field = { ...extra("suv", 3000), when: { field: "eligible", equals: true }, required: true };
  const eligible = extra("eligible", 0);
  quote.fields = [eligible, suv];
  assert.equal(enquiryEstimate(quote, { eligible: false, suv: true })?.totalCents, 0);
  assert.equal(enquiryEstimate(quote, { eligible: true, suv: true })?.totalCents, 3000);
  assert.equal(enquiryEstimate(quote, { eligible: true }), null);
  assert.equal(pricingModel(quote.pricingModel, [{ ...eligible, when: { field: "suv", equals: true } }, suv]), false);
  assert.equal(pricingModel(quote.pricingModel, [suv]), false);

  const count = quantity("count", 1000);
  count.measure!.tiers = [{ from: 0, rate: 1000 }, { from: 10000, rate: 800 }];
  quote.fields = [count];
  assert.equal(fallingTierTotal(count.measure), true);
  assert.equal(enquiryEstimate(quote, { count: "9" })?.totalCents, 9000);
  assert.equal(enquiryEstimate(quote, { count: "10" })?.totalCents, 8000);
  const badBand = structuredClone(quote);
  badBand.fields[0].measure!.tiers![1].from = 0;
  assert.equal(draftConfiguration(quoteDraft(badBand, "USD")), false);

  quote.fields = [{ id: "date", label: "Service date", kind: "date", rate: 0, required: true, options: [] }];
  quote.pricingModel!.rules = [{ ...rule("season", "charge", "fixed", 1000), season: { field: "date", from: "2027-01-01", through: "2027-01-31" } }];
  assert.equal(enquiryEstimate(quote, { date: "2026-12-31" })?.totalCents, 0);
  assert.equal(enquiryEstimate(quote, { date: "2027-01-01" })?.totalCents, 1000);
  assert.equal(enquiryEstimate(quote, { date: "2027-01-31" })?.totalCents, 1000);
  assert.equal(enquiryEstimate(quote, { date: "2027-02-01" })?.totalCents, 0);
  assert.equal(enquiryEstimate(quote, { date: "2027-02-29" }), null);
  assert.equal(pricingModel({ ...quote.pricingModel, rules: [...quote.pricingModel!.rules, { ...quote.pricingModel!.rules[0], id: "overlap" }] }, quote.fields), false);

  quote.fields = [];
  quote.pricing.base = 20000;
  quote.pricingModel = { ...standardPricing(), outcome: "range", rangeAllowance: 5000 };
  assert.deepEqual(enquiryEstimate(quote, {})?.estimate, { outcome: "range", upperCents: 25000 });
  assert.equal(draftConfiguration(quoteDraft({ ...quote, pricingModel: { ...quote.pricingModel, deposit: 2500 } }, "USD")), false);
  assert.match(publicationError({ ...quoteDraft(quote, "USD"), automaticIssuance: {
    terms: "Terms", validityDays: 30, acceptanceEnabled: false, maxTotalCents: null,
  } }) ?? "", /exact estimate/);
  quote.pricingModel = { ...standardPricing(), outcome: "manual" };
  assert.deepEqual(enquiryEstimate(quote, {}), { answers: [], lineItems: [], totalCents: null, estimate: { outcome: "manual" }, pricingEngineVersion: 2 });
  quote.pricingModel = { ...standardPricing(), deposit: 2500 };
  quote.pricing.base = 149900;
  assert.equal(enquiryEstimate(quote, {})?.estimate?.depositCents, 37475);
});

test("required cleaning and wedding combined golden fixtures reconcile exactly", () => {
  const quote = blank();
  quote.pricing = { ...quote.pricing, base: 5000, minimum: 10000 };
  quote.fields = [quantity("beds", 2500), quantity("baths", 2000),
    extra("oven", 3000), extra("windows", 4000), extra("deep", 0), extra("weekly", 0)];
  quote.pricingModel!.rules = [
    { ...rule("deep", "charge", "percent", 5000), when: { field: "deep", equals: true } },
    { ...rule("weekly", "discount", "percent", 1500), when: { field: "weekly", equals: true } },
  ];
  const fixtures = [
    [{ beds: "1", baths: "1" }, 10000], [{}, 16500], [{ oven: true }, 19500], [{ windows: true }, 20500],
    [{ deep: true }, 24750], [{ weekly: true }, 14025], [{ oven: true, windows: true, deep: true, weekly: true }, 29963],
  ] as const;
  for (const [additions, expected] of fixtures) {
    const result = enquiryEstimate(quote, { beds: "3", baths: "2", ...additions })!;
    assert.equal(result.totalCents, expected);
    assert.equal(result.lineItems.reduce((total, line) => total + line.cents, 0), expected);
  }
  quote.pricing = blank().pricing;
  quote.fields = [{ id: "package", label: "Package", kind: "select", required: true, rate: 0,
    options: [{ id: "signature", label: "Signature", cents: 149900 }] }, quantity("time", 15000, "hours"), extra("album", 20000)];
  quote.pricingModel = { ...standardPricing(), deposit: 2500 };
  assert.equal(enquiryEstimate(quote, { package: "signature", time: "2", album: true })?.totalCents, 199900);
  assert.equal(enquiryEstimate(quote, { package: "signature", time: "2", album: true })?.estimate?.depositCents, 49975);
});

test("PC20 tax scopes, included amounts, tips, charges and exact currency precision", () => {
  const quote = blank();
  quote.pricing.base = 12000;
  quote.fields = [quantity("trip", 0, "miles")];
  quote.pricingModel = { ...standardPricing(),
    rules: [{ ...rule("Travel", "charge", "units", 200), taxable: false, quantityField: "trip" }],
    taxes: [{ id: "vat", name: "Included tax", mode: "inclusive", value: 2000 },
      { id: "local", name: "Local tax", mode: "exclusive", value: 500 },
      { id: "fixed", name: "Local levy", mode: "fixed", value: 100 }],
    tip: { fixed: [500], percentages: [1000], customMaximum: 2000 },
    deposit: 2500,
  };
  const neutral = enquiryEstimate(quote, { trip: "12" })!;
  assert.equal(neutral.totalCents, 15000);
  assert.equal(neutral.estimate?.depositCents, 3750);
  assert.equal(neutral.lineItems.reduce((sum, { cents }) => sum + cents, 0), 15000);
  assert.ok(neutral.lineItems.some(({ label,cents }) => label === "Included tax (included)" && cents === 2000));
  assert.equal(enquiryEstimate(quote, { trip: "12", [tipAnswer]: "percent:1000" })?.totalCents, 16240);
  assert.equal(enquiryEstimate(quote, { trip: "12", [tipAnswer]: "fixed:500" })?.totalCents, 15500);
  assert.equal(enquiryEstimate(quote, { trip: "12", [tipAnswer]: "custom:0" })?.totalCents, 15000);
  assert.equal(enquiryEstimate(quote, { trip: "12", [tipAnswer]: "custom:2001" }), null);
  assert.equal(enquiryEstimate(quote, { trip: "12", [tipAnswer]: "percent:1" }), null);
  const included = blank();
  included.pricing.base = 101;
  included.pricingModel!.taxes = [1, 2].map((i) => ({ id: String(i), name: "Tax " + i, mode: "inclusive", value: 333 }));
  const split = enquiryEstimate(included, {})!;
  assert.equal(split.totalCents, 101);
  assert.equal(split.lineItems.reduce((sum, line) => sum + line.cents, 0), 101);
  assert.equal(draftConfiguration({ ...quoteDraft(quote, "USD"), pricingModel: { ...quote.pricingModel, margin: 120 } }), false);
  assert.equal(draftConfiguration({ ...quoteDraft(quote, "USD"), pricingModel: {
    ...quote.pricingModel, taxes: [{ id: "ambiguous", name: "Fixed included", mode: "inclusive-fixed", value: 100 }],
  } }), false);
  for (const [currency, raw, minor] of [["JPY", "1234", 1234], ["USD", "1.23", 123], ["KWD", "1.234", 1234]] as const) {
    assert.equal(parseDecimal(raw, currencyDigits[currency], 10000), minor);
    assert.equal(minorDecimal(minor, currencyDigits[currency]), raw);
    assert.equal(regionalPricing[currency === "JPY" ? "JP" : currency === "USD" ? "US" : "KW"]?.currency, currency);
    assert.match(formatMoney(minor, currency, "en-US", "code"), new RegExp(currency));
  }
  const previous = blank();
  previous.pricingModel = undefined;
  previous.pricing.base = 123400;
  assert.equal(legacyCurrencyPrices(previous, "JPY").pricing.base, 1234);
  assert.equal(quoteCurrencyChange(previous, "KWD").pricing.base, 1234000);
  assert.equal(calculate(previous, {}).total, 123400);
  const legacyAutomatic = { ...quoteDraft(previous), automaticIssuance: { terms: "Terms", validityDays: 14,
    acceptanceEnabled: false, maxTotalCents: 5000 } };
  assert.equal(pricedDraft(legacyAutomatic, "JPY").automaticIssuance?.maxTotalCents, 50);
  assert.match(publicationError(legacyAutomatic, "JPY") ?? "", /issuance maximum/);

  previous.pricing.base = 123450;
  assert.throws(() => quoteCurrencyChange(previous, "JPY"), /precision/);
});

test("representative bounded quote calculation stays within the 200 ms local target", (t) => {
  const quote = blank();
  quote.fields = Array.from({ length: 12 }, (_, index) => quantity("field" + index, 7500, "hours", 500));
  quote.pricingModel!.rules = Array.from({ length: 16 }, (_, index) => rule("fee" + index, "charge", "percent", 200));
  quote.pricingModel!.taxes = Array.from({ length: 6 }, (_, index) => ({
    id: "tax" + index, name: "Tax " + index, value: 200, mode: index % 2 ? "inclusive" : "exclusive",
  }));
  const inputs = Object.fromEntries(quote.fields.map(({ id }) => [id, "9.5"]));
  let slowest = 0;
  for (let index = 0; index < 200; index++) {
    const start = performance.now();
    assert.ok(enquiryEstimate(quote, inputs)?.totalCents);
    slowest = Math.max(slowest, performance.now() - start);
  }
  t.diagnostic(`Slowest of 200 calculations: ${slowest.toFixed(2)} ms`);
  assert.ok(slowest < 200);
});
