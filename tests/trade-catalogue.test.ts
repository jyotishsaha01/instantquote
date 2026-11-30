import assert from "node:assert/strict";
import { accessSync } from "node:fs";
import test from "node:test";
import { addsCustomConditions } from "../src/domain/condition-access.ts";
import { launchCountry, launchMarkets, regionalSettings } from "../src/domain/markets.ts";
import { existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { conditionProblem, previewConditionAnswers } from "../src/domain/quote-conditions.ts";
import { quickSample, sampleDraft, sampleQuote } from "../src/domain/quick-sample.ts";
import { defaultAnswers, type Answers } from "../src/domain/quote.ts";
import { fromTemplateWithConditions, officialTemplates, templateFor, templates } from "../src/domain/templates.ts";
import { tradeTemplate } from "../src/domain/industry-configs/trades.ts";
import { portfolioJourney } from "../src/domain/industry-configs/portfolio-designs.ts";

const fixtures: { id: string; answer: Answers; expected: number | null; standard: number | null }[] = [
  { id: "TPL-JUNK-001", answer: { "additional-item": true }, expected: 19_500, standard: 16_000 }, // $160 + $35
  { id: "TPL-JUNK-002", answer: { handling: "charge" }, expected: 35_000, standard: 31_000 }, // 4 × $30 + 2 × $45 + 2 × $50 + $40
  { id: "TPL-HVAC-001", answer: { filter: true }, expected: 19_000, standard: 16_000 }, // 2 × ($80 + $15)
  { id: "TPL-HVAC-002", answer: { scope: "validated", installation: "replacement", removal: true }, expected: 240_000, standard: 220_000 }, // 2 × ($900 + $250) + $100
  { id: "TPL-PLUMB-001", answer: { visit: "separate" }, expected: 17_500, standard: 14_000 }, // 2 × $70 + $35
  { id: "TPL-PLUMB-002", answer: { removal: true }, expected: 45_000, standard: 42_000 }, // 2 × $120 + 3 × $60 + $30
  { id: "TPL-ELEC-001", answer: { visit: "separate" }, expected: 16_000, standard: 13_500 }, // 3 × $45 + $25
  { id: "TPL-ELEC-002", answer: { scope: "validated", materials: "separate" }, expected: 60_000, standard: 54_000 }, // 6 × $40 + 4 × $75 + $60
  { id: "TPL-ROOF-001", answer: { problem: "leak", inspection: true }, expected: null, standard: null },
  { id: "TPL-ROOF-002", answer: { scope: "validated", removal: true, disposal: true }, expected: 520_000, standard: 480_000 }, // 10 × ($400 + $100) + $200
];

function estimate(id: string, answer: Answers = {}) {
  const quote = fromTemplateWithConditions(id);
  return enquiryEstimate(quote, { ...defaultAnswers(quote.fields), ...answer });
}

for (const { id, answer, expected, standard } of fixtures) {
  test(`F381 pricing and validation · ${id}`, () => {
    const quote = fromTemplateWithConditions(id);
    const draft = quoteDraft(quote, "USD");
    assert.ok(draftConfiguration(draft), "draft schema");
    assert.equal(conditionProblem(quote), null);
    assert.equal(publicationError(draft), null);
    const input = { ...defaultAnswers(quote.fields), ...answer };
    const browser = previewConditionAnswers(quote, input);
    assert.deepEqual(enquiryEstimate(quote, browser.answers, undefined, browser.resolution), enquiryEstimate(quote, input));
    assert.equal(estimate(id, answer)?.totalCents, expected);
    assert.equal(estimate(id)?.totalCents, standard);
    assert.equal(estimate(id, answer)?.estimate?.outcome, expected === null ? "manual" : "exact");
    assert.equal(estimate(id, { _unexpected: "9999" }), null);
    assert.equal(estimate(id, { [quote.fields[0].id]: "forged-option" }), null);
  });
}

test("F381-11–25 · unknown work, quantity bounds and mutually exclusive charges", () => {
  const item = estimate("TPL-JUNK-001", { method: "item", "bulky-items": "2", "load-size": "full", "additional-item": true });
  assert.equal(item?.totalCents, 13_000);
  assert.ok(!item?.answers.some(({ fieldId }) => ["load-size", "additional-item"].includes(fieldId)));
  assert.equal(estimate("TPL-JUNK-001", { method: "review" })?.totalCents, null);
  assert.equal(estimate("TPL-JUNK-002", { desks: "0", cabinets: "0" })?.totalCents, null);
  for (const id of ["HVAC-001","HVAC-002","PLUMB-001","PLUMB-002","ELEC-001","ELEC-002","ROOF-002"]) {
    const review = estimate("TPL-" + id, { scope: "unknown" });
    assert.equal(review?.estimate?.outcome, "manual", id);
    assert.equal(review?.totalCents, null);
    assert.deepEqual(review?.lineItems, []);
  }
  assert.equal(estimate("TPL-HVAC-002")?.estimate?.upperCents, 280_000);
  assert.equal(estimate("TPL-PLUMB-002", { supplier: "customer", removal: true })?.totalCents, 21_000);
  assert.equal(estimate("TPL-ELEC-002", { scope: "validated", access: "restricted" })?.estimate?.outcome, "manual");
  assert.equal(estimate("TPL-ROOF-002", { scope: "validated", removal: false, disposal: true })?.totalCents, 400_000);
  assert.equal(estimate("TPL-ROOF-002")?.estimate?.upperCents, 580_000);
  for (const units of ["-1", "0", "2.5", "21", "100000000000000"]) assert.equal(estimate("TPL-HVAC-001", { units }), null);
  assert.equal(estimate("TPL-PLUMB-002", { labour: "3.25" }), null);
  assert.equal(estimate("TPL-ROOF-002", { area: "0.01" }), null);
});

test("F381-01–06/F381-27–28/F381-34–38 · IDs, searchable metadata, regional sample and editable handoff", () => {
  assert.equal(templates.length, 35);
  assert.equal(officialTemplates.length, 70);
  assert.equal(new Set(officialTemplates.map(({ id }) => id)).size, 70);
  assert.deepEqual(Object.fromEntries(["Free", "Starter", "Growth"].map((tier) => [tier,
    officialTemplates.filter(({ plannedTier }) => plannedTier === tier).length])), { Free: 25, Starter: 10, Growth: 35 });
  for (const { id } of fixtures) {
    const template = templateFor(id);
    assert.ok(template?.search?.aliases.length && template.search.services.length);
    assert.equal(templateFor(template.slug)?.id, id);
    assert.ok(template.search.related.every((related) => templateFor(related)));
    assert.ok(portfolioJourney(id, template.design));
    for (const suffix of [".webp", "-small.webp"]) accessSync(new URL("../public/templates/" + template.design.artwork + suffix, import.meta.url));
    const countries = launchMarkets.flatMap(({ countries }) => [...countries]);
    for (const country of countries) {
      const region = regionalSettings(country);
      const prepared = quickSample({ template: id, country, timeZone: region.zones[0], business: "" });
      assert.ok(prepared, id + " " + country);
      const quote = sampleQuote(prepared);
      assert.equal(quote.currency, region.currency);
      assert.equal(quote.pricingModel?.taxes.length, 0);
      assert.deepEqual(sampleDraft(prepared).design, template.design);
      assert.equal(publicationError(sampleDraft(prepared)), null, id + " " + country);
      assert.ok(enquiryEstimate(quote, defaultAnswers(quote.fields)), id + " " + country);
    }
    assert.equal(launchCountry("DE"), false);
    assert.ok(enquiryEstimate(fromTemplateWithConditions(id, "EUR", "DE"), defaultAnswers(fromTemplateWithConditions(id, "EUR", "DE").fields)));
  }
  assert.equal(fromTemplateWithConditions("TPL-HVAC-001", "GBP", "GB").fields.find(({ id }) => id === "units")?.rate, 6_700);
  assert.equal(fromTemplateWithConditions("TPL-PLUMB-002").fields.find(({ id }) => id === "length")?.measure?.unit, "ft");
  assert.equal(fromTemplateWithConditions("TPL-PLUMB-002", "GBP", "GB").fields.find(({ id }) => id === "length")?.measure?.unit, "m");
});

test("F381-03/F381-10/F381-26/F381-39–43 · tier boundaries, seeded rules and detached drafts", () => {
  for (const { id } of fixtures) {
    assert.ok(tradeTemplate(id));
    const quote = fromTemplateWithConditions(id);
    const draft = quoteDraft(quote, "USD");
    for (const plan of ["free", "starter", "growth", "agency"] as const) {
      const blocked = id.endsWith("002") && (plan === "free" || plan === "starter");
      const access = { ...existingPricingAccess, plan, premium: plan !== "free" };
      assert.equal(Boolean(pricingRestriction(draft, access, id)), blocked);
    }
    assert.equal(addsCustomConditions(draft, quoteDraft(fromTemplateWithConditions(id, "GBP", "GB"), "GBP")), false);
    quote.fields[0].label = "Changed privately";
    assert.notEqual(fromTemplateWithConditions(id).fields[0].label, quote.fields[0].label);
    const forged = { ...draft, conditions: { version: 1 as const, rules: [...draft.conditions!.rules,
      { id: "unauthorized", name: "Custom pricing", when: {field: draft.fields[0].id, operator:"eq" as const, value: "x"},
        then: {action: "outcome" as const, outcome:"manual" as const} }] } };
    assert.equal(addsCustomConditions(forged, draft), true);
  }
  const restricted = quoteDraft(fromTemplateWithConditions("TPL-ROOF-001"), "USD");
  assert.match(pricingRestriction(restricted, { ...existingPricingAccess, allowed: [] }) ?? "", /manual review/);
});
