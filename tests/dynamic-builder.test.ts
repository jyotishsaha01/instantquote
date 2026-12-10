import assert from "node:assert/strict";
import { test } from "node:test";
import { addsCustomConditions } from "../src/domain/condition-access.ts";
import { copyField, dropFieldOrSection, fieldSections, moveField } from "../src/domain/field-sections.ts";
import { experienceConfiguration, publicExperience } from "../src/domain/quote-experience.ts";
import { quickSample, sampleDraft, sampleQuote } from "../src/domain/quick-sample.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { fromTemplate } from "../src/domain/templates.ts";
import { newQuoteField } from "../src/domain/field-library.ts";

test("F34-41–50 samples use approved templates, market defaults and the same estimate and persisted pricing", () => {
  const accepted = { template: "cleaning", country: "GB", timeZone: "Europe/London", business: " Example Workshop ", base: 7000, colour: "#235543" };
  const sample = quickSample(accepted)!;
  assert.equal(sample.business, "Example Workshop");
  const quote = sampleQuote(sample);
  assert.equal(quote.currency, "GBP");
  assert.equal(enquiryEstimate(quote, { rooms: "3", service: "regular", oven: false })?.totalCents, 14500);
  const draft = sampleDraft(sample);
  assert.ok(draftConfiguration(draft));
  assert.deepEqual(draft.pricing, quote.pricing);
  assert.deepEqual(draft.appearance, { primary: "#235543" });
  for (const patch of [{ country: "DE" }, { timeZone: "America/New_York" }, { fields: [] }, { template: "custom" },
    { business: "A".repeat(71) }, { base: -1 }, { colour: "url(https://example.com/tracker)" }]) {
    assert.equal(quickSample({ ...accepted, ...patch }), null);
  }
});

test("F34-07–08 and F34-17 moves retain stable field links and copies require pricing review", () => {
  const starter = fromTemplate("cleaning");
  const heading = newQuoteField("heading", "US", "details", () => "choice");
  const fields = [starter.fields[0], heading, ...starter.fields.slice(1)];
  assert.deepEqual(fieldSections(fields).map((section) => section.map(({ id }) => id)), [["rooms"], ["details", "service", "oven"]]);
  assert.deepEqual(moveField(fields, "oven", "service").map(({ id }) => id), ["rooms", "details", "oven", "service"]);
  assert.equal(moveField(fields, "invalid", "rooms"), fields);
  const following = newQuoteField("heading", "US", "timing", () => "choice");
  const lastField = newQuoteField("date", "US", "request-date", () => "choice");
  const grouped = [...fields, following, lastField];
  const moved = dropFieldOrSection(grouped, "timing", "details");
  assert.deepEqual(moved.map(({ id }) => id), ["rooms", "timing", "request-date", "details", "service", "oven"]);
  assert.equal(dropFieldOrSection(grouped, "timing", "rooms"), grouped);
  let sequence = 0;
  const copy = copyField(starter.fields[1], () => "copy-" + ++sequence, " copy");
  assert.equal(copy.label, "Service type copy");
  assert.equal(copy.rate, 0);
  assert.ok(copy.options.every(({ id, cents }) => id.startsWith("copy-") && cents === 0));
  assert.equal(copy.when, undefined);
});

test("F34-11 and F34-32 preserves existing conditions while identifying proposed custom changes", () => {
  const quote = fromTemplate("cleaning");
  const baseline = quoteDraft({ ...quote, pricingModel: standardPricing(), fields: quote.fields.map((field) =>
    field.id === "rooms" ? { ...field, when: { field: "oven", equals: true } } : field) }, "USD");
  assert.equal(addsCustomConditions({ ...baseline, fields: [...baseline.fields].reverse() }, baseline), false);
  const changed = { ...baseline, fields: baseline.fields.map((field) =>
    field.id === "rooms" ? { ...field, when: { field: "oven", equals: false } } : field) };
  assert.equal(addsCustomConditions(changed, baseline), true);
  assert.equal(addsCustomConditions(changed, baseline, changed), false);
});

test("F34-16–23 and F34-37 validate customer settings and keep formal quote defaults private", () => {
  const experience = { layout: "steps", confirmation: "Thank you", marketingOptIn: true, formalTerms: "Private formal defaults", validityDays: 30 } as const;
  assert.ok(experienceConfiguration(experience));
  assert.deepEqual(publicExperience(experience), { layout: "steps", confirmation: "Thank you", marketingOptIn: true });
  assert.equal(experienceConfiguration({ ...experience, source: "external script" }), false);
  assert.equal(experienceConfiguration({ ...experience, validityDays: 366 }), false);
  assert.ok(draftConfiguration(quoteDraft({ ...fromTemplate("cleaning"), experience }, "USD")));
});
