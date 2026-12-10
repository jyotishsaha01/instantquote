import assert from "node:assert/strict";
import { test } from "node:test";
import { homeCleaningTemplate } from "../src/domain/industry-configs/home-cleaning.ts";
import { existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import { quickSample, sampleDraft, sampleQuote } from "../src/domain/quick-sample.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { resolveQuoteConditions } from "../src/domain/quote-conditions.ts";
import { defaultAnswers, type Answers } from "../src/domain/quote.ts";
import { fromTemplateWithConditions, templates } from "../src/domain/templates.ts";

const home = () => fromTemplateWithConditions(homeCleaningTemplate.id);

function verifyEstimate(answers: Answers, expected: number) {
  const quote = home();
  const result = enquiryEstimate(quote, { ...defaultAnswers(quote.fields), ...answers });
  assert.ok(result);
  assert.equal(result.totalCents, expected);
  assert.equal(result.estimate?.outcome, "exact");
  assert.equal(result.lineItems.reduce((sum, line) => sum + line.cents, 0), expected);
  return result;
}

test("F36-26 · basic one-time cleaning applies the $100 minimum", () => {
  // $50 base + $25 bedroom + $20 bathroom = $95. The $100 minimum applies.
  const result = verifyEstimate({ bedrooms: "1", bathrooms: "1" }, 10000);
  assert.equal(result.lineItems.find(({ kind }) => kind === "minimum")?.cents, 500);
});

test("F36-26 · three bedrooms, two bathrooms, deep cleaning and oven total $240", () => {
  // $50 base + 3 × $25 + 2 × $20 + $45 deep cleaning + $30 oven = $240.
  const result = verifyEstimate({
    bedrooms: "3", bathrooms: "2", cleaning_type: "deep", oven_cleaning: true, oven_details: "Double oven",
  }, 24000);
  assert.ok(result.answers.some(({ fieldId }) => fieldId === "oven_details"));
  assert.ok(result.lineItems.every(({ kind }) => kind !== "discount"));
});

test("F36-26 · a $250 deep clean with windows costs $212.50 only when weekly", () => {
  // $50 base + 3 × $25 + 2 × $20 + $45 deep cleaning + $40 windows = $250.
  // The weekly choice reduces $250 by $37.50. A one-time visit keeps the same subtotal.
  const answers = { bedrooms: "3", bathrooms: "2", cleaning_type: "deep", window_cleaning: true };
  const weekly = verifyEstimate({ ...answers, frequency: "weekly" }, 21250);
  assert.equal(weekly.lineItems.find(({ kind }) => kind === "discount")?.cents, -3750);
  verifyEstimate(answers, 25000);
});

test("F36-05–06 · oven details apply only to oven cleaning and unsupported choices fail validation", () => {
  const quote = home();
  const answers = { ...defaultAnswers(quote.fields), oven_details: "Ignore this hidden value" };
  assert.ok(!resolveQuoteConditions(quote, answers).fields.some(({ id }) => id === "oven_details"));
  assert.ok(!enquiryEstimate(quote, answers)?.answers.some(({ fieldId }) => fieldId === "oven_details"));
  assert.equal(enquiryEstimate(quote, { ...answers, frequency: "unrecognised" }), null);
  assert.equal(enquiryEstimate(quote, { ...answers, bedrooms: "-1" }), null);
});

test("F36-08–10/F36-15–16/F36-23 · catalogue defaults are copyable, regional and eligible", () => {
  const template = homeCleaningTemplate.id;
  assert.equal(templates.find(({ id }) => id === template)?.name, "Home cleaning");
  const prepared = quickSample({ template, country: "GB", timeZone: "Europe/London", business: "" });
  assert.ok(prepared);
  const quote = sampleQuote(prepared);
  assert.equal(quote.currency, "GBP");
  assert.equal(enquiryEstimate(quote, defaultAnswers(quote.fields))?.totalCents, 12000);
  const yen = fromTemplateWithConditions(template, "JPY");
  assert.equal(enquiryEstimate(yen, defaultAnswers(yen.fields))?.totalCents, 120);
  const draft = sampleDraft(prepared);
  assert.ok(draftConfiguration(draft));
  assert.equal(publicationError(draft), null);
  assert.equal(pricingRestriction(draft, existingPricingAccess, template), null);
  assert.equal(pricingRestriction(draft, { ...existingPricingAccess, templates: ["cleaning"] }, template), null);
  assert.ok(pricingRestriction(draft, { ...existingPricingAccess, templates: ["detailing"] }, template));
  assert.ok(pricingRestriction(draft, { ...existingPricingAccess, allowed: existingPricingAccess.allowed.filter((id) => id !== "PC12") }, template));
  assert.equal(quoteDraft(home(), "USD").fields[0].rate, 2500);
  const edited = home();
  edited.fields[0].rate = 7000;
  assert.equal(home().fields[0].rate, 2500);
  assert.equal(fromTemplateWithConditions("cleaning").fields[0].id, "rooms");
});
