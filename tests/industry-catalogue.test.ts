import assert from "node:assert/strict";
import { test } from "node:test";
import { launchMarkets, regionalSettings } from "../src/domain/markets.ts";
import { industryRecommendations } from "../src/domain/industry-configs/catalogue.ts";
import { isPricingCapability } from "../src/domain/pricing-capabilities.ts";
import { existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import { quickSample, sampleDraft, sampleQuote } from "../src/domain/quick-sample.ts";
import { quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { resolveQuoteConditions } from "../src/domain/quote-conditions.ts";
import { defaultAnswers } from "../src/domain/quote.ts";
import { fromTemplateWithConditions, templateFor, templates } from "../src/domain/templates.ts";

type Fixture = [stem: string, lower: number | null, upper?: number];

// Expected amounts in cents, calculated independently from the Addendum-compatible US examples.
const fixtures: Fixture[] = [
  ["CLN", 12000],                 // 50 + 2 × 25 + 20
  ["AUT", 8900],                  // 59 + 30
  ["PW", 18750],                  // 65 + 350 × .35
  ["COM", 18300, 23300],          // 75 + 900 × .12, upper + 50
  ["CRP", 10500],                 // 45 + 2 × 30
  ["WIN", 11000],                 // 40 + 10 × 7
  ["MOVC", 23000, 31000],         // 110 + 3 × 40, upper + 80
  ["WASH", 5000],                 // 25 + 25
  ["CER", 16000, 28000],          // 160, upper + 120
  ["LAND", 26700, 35700],         // 95 + 900 × .08 + 2 × 50, upper + 90
  ["LAWN", 5200],                 // 25 + 900 × .03
  ["PEST", null],                 // Inspection requested with manual pricing
  ["PAINT", 29250, 37750],        // 80 + 250 × .85, upper + 85
  ["FLOOR", 122000, 142000],      // 120 + 200 × 5.50, upper + 200
  ["FENCE", 87000, 103000],       // 150 + 30 × 24, upper + 160
  ["HAND", 17000],                // 40 + 2 × 65
  ["EVT", 25000],                 // 250 portrait package
  ["VID", 52000, 64000],          // 220 + 3 × 100, upper + 120
  ["CAT", 59000],                 // 110 + 20 × 24
  ["EVENT", 45000, 65000],        // 250 + 40 × 5, upper + 200
  ["WEB", 60000, 78000],          // 200 + 4 × 100, upper + 180
  ["GRAPH", 24000],               // 240 core logo package
  ["MKT", 44000, 56000],          // 280 + 160, upper + 120
  ["CONS", 15500],                // 35 + 120
  ["EQ", 15000],                  // 30 + 2 × 60
  ["FURN", 12500],                // 45 + 4 × 15 + 20
  ["MOVE", 36500, 46500],         // 110 + 3 × 75 + 15 × 2, upper + 100
  ["DEL", 4500],                  // 22 + 10 × 1.70 + 5 × 1.20
  ["PRINT", 6900],                // 24 + 100 × .45
  ["PET", 5800],                  // 38 + 20
];

test("F36-01–03/F36-23/F381-01 · original IDs and the expanded catalogue", () => {
  // Search metadata is required on both the original and trade templates.
  const tradeStems = new Set(["JUNK","HVAC","PLUMB","ELEC","ROOF"]);
  const originalTemplates = templates.filter(({ id }) => !tradeStems.has(id.split("-")[1]));
  assert.deepEqual(new Set(templates.filter(({id}) => tradeStems.has(id.split("-")[1])).map(({id}) => id)),
    new Set([...tradeStems].map((stem) => `TPL-${stem}-001`)));
  assert.deepEqual(new Set(originalTemplates.map(({ id }) => id)), new Set(fixtures.map(([stem]) => `TPL-${stem}-001`)));
  assert.equal(templates.length, 35);
  assert.equal(new Set(templates.flatMap(({ id, secondaryId }) => [id, secondaryId])).size, 70);
  assert.equal(templates.filter(({ plannedTier }) => plannedTier === "Free").length, 25);
  for (const item of templates) {
    assert.equal(item.revision, item.design.revision);
    assert.equal(item.secondaryId, item.id.replace("-001", "-002"));
    assert.equal(templateFor(item.secondaryId)?.plannedTier, "Growth");
    assert.ok(industryRecommendations(item.id).every(isPricingCapability));
    assert.ok(industryRecommendations(item.id).length > 1);
  }
});

for (const [stem, lower, upper] of fixtures) {
  const template = `TPL-${stem}-001`;
  test(`F36-04–07/F36-15/F36-26/F36-30 · ${template} sample, optional price and follow-up`, () => {
    const quote = fromTemplateWithConditions(template);
    const answers = defaultAnswers(quote.fields);
    const estimate = enquiryEstimate(quote, answers);
    assert.equal(estimate?.totalCents, lower);
    assert.equal(estimate?.estimate?.upperCents, upper);
    assert.equal(estimate?.estimate?.outcome, lower === null ? "manual" : upper === undefined ? "exact" : "range");
    const details = quote.fields.find(({ when, kind }) => when && kind === "text");
    assert.ok(details?.when);
    const option = quote.fields.find(({ id }) => id === details.when?.field);
    assert.equal(option?.kind, "checkbox");
    const plain = resolveQuoteConditions(quote, answers);
    assert.ok(!plain.fields.some(({ id }) => id === details.id));
    const tailored = { ...answers, [option.id]: true, [details.id]: "Fictional customer detail" };
    const withService = enquiryEstimate(quote, tailored);
    assert.ok(withService?.answers.some(({ fieldId }) => fieldId === details.id));
    assert.equal(withService?.totalCents, lower === null ? null : lower + option.rate);
    assert.equal(publicationError(quoteDraft(quote, quote.currency)), null);
  });
}

test("F36-08–10/F36-16/F36-19/F36-33/F36-36 · regional samples round trip and preserve current policy", () => {
  const countries = launchMarkets.flatMap(({ countries }) => [...countries]);
  assert.equal(countries.length, 5);
  for (const template of templates) for (const country of countries) {
    const region = regionalSettings(country);
    const input = quickSample({ template: template.id, country, timeZone: region.zones[0], business: "" });
    assert.ok(input, template.id + " " + country);
    const quote = sampleQuote(input);
    const saved = sampleDraft(input);
    assert.equal(quote.currency, region.currency);
    assert.equal(saved.title, quote.title);
    assert.equal(saved.fieldRegion?.countryCode, country);
    assert.deepEqual(saved.fields, quote.fields);
    assert.equal(publicationError(saved), null, template.id + " " + country);
    assert.equal(pricingRestriction(saved, { ...existingPricingAccess, plan: "starter" }, template.id), null);
    assert.ok(enquiryEstimate(quote, defaultAnswers(quote.fields)));
  }
  const america = fromTemplateWithConditions("TPL-PAINT-001", "USD", "US");
  const australia = fromTemplateWithConditions("TPL-PAINT-001", "AUD", "AU");
  assert.equal(america.fields[0].measure?.unit, "sq ft");
  assert.equal(australia.fields[0].measure?.unit, "m²");
  assert.equal(enquiryEstimate(australia, defaultAnswers(australia.fields))?.totalCents, 30875);
  const transport = fromTemplateWithConditions("TPL-DEL-001", "GBP", "GB");
  assert.equal(transport.fields[0].measure?.unit, "km");
  assert.equal(transport.fields[1].measure?.unit, "kg");
  const publishedPolicy = { ...existingPricingAccess, templates: ["detailing"] };
  const official = quoteDraft(fromTemplateWithConditions("TPL-AUT-001"), "USD");
  assert.equal(pricingRestriction(official, publishedPolicy, "TPL-AUT-001"), null);
  assert.ok(pricingRestriction({ ...official, industry: "TPL-DEL-001" }, publishedPolicy, "TPL-AUT-001"));
  assert.ok(pricingRestriction(official, publishedPolicy, "TPL-DEL-001"));
});

test("F36-06/F36-14/F36-26 · the Wedding Signature sample uses its own hours and album", () => {
  const quote = fromTemplateWithConditions("TPL-EVT-001");
  assert.ok(quote.pricingModel);
  quote.pricingModel.deposit = 2500;
  const answers = {
    package: "wedding", hours: "2", album: true, "wedding-hours": "2", "wedding-album": true,
  };
  const estimate = enquiryEstimate(quote, answers);
  assert.equal(estimate?.totalCents, 199900); // $1,499 + 2 × $150 + $200
  assert.equal(estimate.estimate?.depositCents, 49975);
  assert.ok(estimate.answers.every(({ fieldId }) => fieldId !== "hours" && fieldId !== "album"));
  assert.equal(publicationError(quoteDraft(quote, "USD")), null);
});
