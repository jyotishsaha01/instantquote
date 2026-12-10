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

import { tradeFixtures as fixtures } from "../src/domain/template-pricing-fixtures.ts";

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
  const unknownHvac = estimate("TPL-HVAC-002", { scope: "unknown", units: "999", removal: true });
  assert.equal(unknownHvac?.estimate?.outcome, "manual");
  assert.ok(!unknownHvac?.answers.some(({ fieldId }) => ["units", "removal"].includes(fieldId)));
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
    assert.equal(template.search.normalizedName, template.title.toLowerCase());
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
