import assert from "node:assert/strict";
import { test } from "node:test";
import { customerQuote } from "../src/domain/customer-quote.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { retainPreviewAnswers } from "../src/domain/quote-preview.ts";
import { previewConditionAnswers } from "../src/domain/quote-conditions.ts";
import { defaultAnswers, type Answers, type Quote } from "../src/domain/quote.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { fromTemplateWithConditions, officialTemplates } from "../src/domain/templates.ts";

const base: Quote = {
  industry: "custom", title: "Fixture estimate", business: "Fixture studio", currency: "USD", color: "#225642", logo: "",
  fields: [
    { id: "package", label: "Package", kind: "select", required: true, rate: 0, options: [{ id: "basic", label: "Basic", cents: 149900 }] },
    { id: "hours", label: "Additional hours", kind: "quantity", rate: 15000, required: true, options: [],
      settings: { preset: "duration", minimum: 1000 }, measure: { unit: "hours", step: 1000 } },
    { id: "extras", label: "Optional extras", kind: "multi", rate: 0, required: false,
      options: [{ id: "album", label: "Album", cents: 3000 }, { id: "drone", label: "Drone", cents: 1000 }], settings: { preset: "services" } },
  ],
  pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
  pricingModel: standardPricing(),
};

test("Preserves compatible selections and discards removed, hidden and incompatible answers", () => {
  const edit: Answers = { package: "basic", hours: "2", extras: '["album","drone"]' };
  const updated = { ...base, fields: base.fields.map((field) => {
    if (field.id === "hours") return { ...field, label: "Extra coverage", rate: 17000 };
    if (field.id === "extras") return { ...field, options: field.options.map((option) => option.id === "drone" ? { ...option, disabled: true } : option) };
    return field;
  }) };
  assert.deepEqual(retainPreviewAnswers(base, updated, edit), { package: "basic", hours: "2", extras: '["album"]' });
  const reshaped = { ...updated, fields: updated.fields.slice(0, 2).map((field) => {
    if (field.id === "hours") return { ...field, measure: { unit: "days" as const, step: 1000 } };
    return { ...field, options: [{ id: "premium", label: "Premium", cents: 200000 }] };
  }) };
  assert.deepEqual(retainPreviewAnswers(updated, reshaped, edit), {});
  assert.equal(retainPreviewAnswers(base, updated, { hours: "" }).hours, "", "An incomplete value can remain while typing");
  const guarded = { ...base, fields: base.fields.map((field) => field.id === "hours"
    ? { ...field, when: { field: "package", equals: "unknown" } } : field) };
  assert.equal(retainPreviewAnswers(base, guarded, edit).hours, undefined);
});

test("Uses independent exact, range and manual outcomes and withholds incomplete prices", () => {
  const input = { package: "basic", hours: "2", extras: '["album"]' };
  const exact = enquiryEstimate(customerQuote(base), input);
  assert.equal(exact?.totalCents, 182900);
  assert.equal(exact?.lineItems.reduce((sum, { cents }) => sum + cents, 0), 182900);
  assert.equal(enquiryEstimate(customerQuote(base), { ...input, hours: "" }), null);
  assert.equal(enquiryEstimate(customerQuote(base), { ...input, hours: "1.5" }), null);
  const range = customerQuote({ ...base, pricingModel: { ...standardPricing(), outcome: "range", rangeAllowance: 12000 } });
  assert.equal(enquiryEstimate(range, input)?.estimate?.upperCents, 194900);
  const manual = customerQuote({ ...base, pricingModel: { ...standardPricing(), outcome: "manual" } });
  assert.deepEqual(enquiryEstimate(manual, input)?.lineItems, []);
  assert.equal(enquiryEstimate(manual, input)?.totalCents, null);
});

test("CE08/CE16 · a published update preserves compatible submitted defaults for review", () => {
  const before = fromTemplateWithConditions("TPL-HVAC-002", "USD", "US");
  const submitted = { ...defaultAnswers(before.fields), units: "3", installation: "replacement", removal: true };
  const after = {
    ...before,
    fields: before.fields.map((field) => field.id === "scope" && field.settings ? { ...field, settings: { ...field.settings, defaultValue: "validated" } }
      : field.id === "units" ? { ...field, rate: 100_000 } : field),
  };
  assert.equal(defaultAnswers(after.fields).scope, "validated");
  const review = retainPreviewAnswers(before, after, submitted);
  assert.equal(review.scope, "estimate");
  assert.equal(review.units, "3");
  assert.equal(review.removal, true);
  const result = enquiryEstimate(after, { ...defaultAnswers(after.fields), ...review });
  assert.equal(result?.totalCents, 370_000);
  assert.equal(result?.estimate?.upperCents, 430_000);
});

test("Uses the same customer-safe projection across all official templates", (t) => {
  const elapsed: number[] = [];
  assert.equal(officialTemplates.length, 70);
  assert.equal(new Set(officialTemplates.map(({ industryId }) => industryId)).size, 35);
  for (const { id } of officialTemplates) {
    const quote = fromTemplateWithConditions(id, "USD", "US");
    const active = customerQuote({ ...quote, reusableCopies: [{ id: "private-copy" }], automaticIssuance: { terms: "private-term" } } as Quote);
    const answers = Object.fromEntries(Object.entries(defaultAnswers(active.fields)).filter(([key]) => active.fields.some(({ id }) => id === key)));
    const start = performance.now();
    const resolution = previewConditionAnswers(active, answers);
    const result = enquiryEstimate(active, resolution.answers, undefined, resolution.resolution);
    elapsed.push(performance.now() - start);
    const onServer = enquiryEstimate(active, resolution.answers);
    assert.deepEqual(result, onServer, id);
    const serialized = JSON.stringify(active);
    assert.doesNotMatch(serialized, /private-copy|private-term|formalTerms|automaticIssuance|reusableCopies/);
  }
  elapsed.sort((a, b) => a - b);
  const p95 = elapsed[Math.floor(elapsed.length * .95)];
  t.diagnostic(`70 fixture calculations p95 ${p95.toFixed(2)} ms`);
  assert.ok(p95 < 200, "Representative local pricing calculation target");
});

test("Revalidates postal answers when the preview country changes", () => {
  const original: Quote = { ...base, timeZone: "UTC", countryCode: "US",
    fields: [{ id: "code", label: "Postal code", kind: "text", required: false, rate: 0, options: [], settings: { preset: "postal" } }] };
  const edited = { code: "02108" };
  assert.deepEqual(retainPreviewAnswers(original, { ...original, countryCode: "GB" }, edited), {});
  assert.deepEqual(retainPreviewAnswers(original, { ...original, countryCode: "DE" }, edited), edited);
  assert.deepEqual(retainPreviewAnswers(original, original, { code: "02" }), { code: "02" });
});
