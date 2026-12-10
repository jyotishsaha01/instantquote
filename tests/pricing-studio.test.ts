import assert from "node:assert/strict";
import test from "node:test";
import { pricingIntegrityProblem, pricingSuggestions } from "../src/domain/pricing-readiness.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { evaluateStudioCase, studioAnswers, studioDefaults, studioPresets } from "../src/domain/pricing-studio.ts";
import { quoteDraft } from "../src/domain/quote-draft.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { fromTemplateWithConditions, officialTemplates } from "../src/domain/templates.ts";
import type { Quote } from "../src/domain/quote.ts";

function quote(): Quote {
  return { industry: "custom", title: "Sample estimate", business: "Fictional business", color: "#225642",
    logo: "", currency: "USD", fields: [], pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: standardPricing() };
}

test("F312-05–06 · all 70 official templates run against independently calculated fixtures", () => {
  assert.equal(officialTemplates.length, 70);
  let used = 0;
  for (const { id } of officialTemplates) {
    const sample = fromTemplateWithConditions(id);
    const cases = studioPresets(sample, id).filter(({ name }) => name.startsWith("Official "));
    assert.ok(cases.length, id);
    for (const { answers, expected } of cases) {
      assert.ok(expected && studioAnswers(answers, sample), id);
      const outcome = evaluateStudioCase(sample, answers, expected);
      assert.equal(outcome.passed, true, id + " " + outcome.differences.join(" "));
      used++;
    }
  }
  assert.equal(used, 109);
});

test("F312-11–13 · discount, taxes and deposit reconcile in integer units", () => {
  const sample = quote();
  sample.pricing.base = 199900;
  sample.pricing.discount = 1000;
  sample.pricingModel!.taxes = [{ id: "tax", name: "Sales tax", value: 500, mode: "exclusive" }];
  sample.pricingModel!.deposit = 2500;
  // 1,999 × 90% = 1,799.10; 5% tax rounds to 89.96; 25% deposit rounds to 472.27.
  const exact = evaluateStudioCase(sample, {}, { outcome: "exact", total: 188906, deposit: 47227 });
  assert.equal(exact.passed, true);
  assert.equal(exact.actual.lines.reduce((total, { cents }) => total + cents, 0), 188906);
  const mismatch = evaluateStudioCase(sample, {}, { outcome: "exact", total: 188905, deposit: 47228 });
  assert.equal(mismatch.passed, false);
  assert.match(mismatch.differences[0], /\$1,889.05.*\$1,889.06/);
  assert.equal(mismatch.differences.length, 2);
  sample.pricing.base = 1235;
  sample.pricing.discount = 0;
  sample.pricingModel = { ...standardPricing(), taxes: [{ id: "tax", name: "Tax", value: 500, mode: "exclusive" }] };
  for (const currency of ["JPY", "USD", "KWD"] as const) {
    sample.currency = currency;
    // 1,235 minor units plus 5%, rounded to 62 minor units.
    const output = evaluateStudioCase(sample, {}, { outcome: "exact", total: 1297 });
    assert.equal(output.passed, true);
    assert.equal(output.currency, currency);
  }
  assert.match(pricingIntegrityProblem({ ...exact.actual, total: 188905 }) ?? "", /does not add up/);
});

test("F312-10/15–19 · tier and conditional boundaries, neutral suggestions and distinct technical errors", () => {
  const sample = quote();
  sample.fields = [
    { id: "access", label: "Access", kind: "checkbox", required: false, rate: 0, options: [] },
    { id: "count", label: "Count", kind: "quantity", required: true, rate: 1000, options: [],
      measure: { unit: "items", step: 1000, tiers: [{ from: 0, rate: 1000 }, { from: 10000, rate: 800 }] }, when: { field: "access", equals: true } },
  ];
  assert.equal(evaluateStudioCase(sample, { access: true, count: "9" }, { outcome: "exact", total: 9000 }).passed, true);
  assert.equal(evaluateStudioCase(sample, { access: true, count: "10" }, { outcome: "exact", total: 8000 }).passed, true);
  assert.equal(evaluateStudioCase(sample, { access: false, count: "10" }, { outcome: "exact", total: 0 }).passed, true);
  assert.equal(evaluateStudioCase(sample, { access: true, count: "1000" }, { outcome: "invalid" }).passed, true);
  assert.match(pricingSuggestions(sample.pricing, sample.fields).join(" "), /tier boundary/);
  sample.fields = [];
  sample.pricing = { ...sample.pricing, base: 20000, discount: 7000 };
  assert.deepEqual(pricingSuggestions(sample.pricing, sample.fields), ["Your discount is unusually high."]);
  assert.equal(evaluateStudioCase(sample, {}, { outcome: "exact", total: 6000 }).passed, true);
  assert.equal(publicationError(quoteDraft(sample, sample.currency)), null);
  const charge = { id: "first", name: "Fictional fee", direction: "charge", mode: "fixed", value: 500, taxable: true } as const;
  sample.pricingModel!.rules = [charge, { ...charge, id: "duplicate" }];
  assert.match(publicationError(quoteDraft(sample, sample.currency)) ?? "", /applied twice/);
  sample.pricingModel!.rules[1].enabled = false;
  assert.equal(publicationError(quoteDraft(sample, sample.currency)), null);
});

test("F312-16/23/30 · sample outcomes and synthetic-only inputs", () => {
  const sample = quote();
  sample.pricing.base = 12000;
  sample.fields = [{ id: "email", label: "Email", kind: "text", required: true, rate: 0, options: [], settings: { preset: "email" } }];
  assert.deepEqual(studioDefaults(sample), {});
  assert.equal(studioAnswers({ email: "synthetic@example.test" }, sample), false);
  assert.equal(studioAnswers({ unrelated: "1" }, sample), false);
  sample.pricingModel = { ...standardPricing(), outcome: "range", rangeAllowance: 3500 };
  assert.equal(evaluateStudioCase(sample, {}, { outcome: "range", total: 12000, upper: 15500 }).passed, true);
  sample.pricingModel = { ...standardPricing(), outcome: "manual" };
  const manual = evaluateStudioCase(sample, {}, { outcome: "manual" });
  assert.equal(manual.passed, true);
  assert.deepEqual(manual.actual.lines, []);
  assert.equal(manual.actual.total, null);
});

test("F312-15/23 · text-dependent conditions can be tested without storing free-text answers", () => {
  const sample = quote();
  sample.pricing.base = 8000;
  sample.fields = [{ id: "scope", label: "Scope notes", kind: "text", required: false, rate: 0, options: [], settings: { preset: "shortText" } }];
  sample.conditions = { version: 1, rules: [{
    id: "site-review", name: "Review unusual access", when: { field: "scope", operator: "eq", value: "Site review" },
    then: { action: "outcome", outcome: "manual" },
  }] };
  assert.equal(studioAnswers({ scope: "Site review" }, sample), false);
  assert.equal(studioAnswers({ scope: "match-0" }, sample), true);
  assert.equal(evaluateStudioCase(sample, { scope: "match-0" }, { outcome: "manual" }).passed, true);
  assert.equal(evaluateStudioCase(sample, { scope: "blank" }, { outcome: "exact", total: 8000 }).passed, true);
});

test("Uses a regional fictional postal code for required fields and conditional requirements", () => {
  const sample = quote();
  sample.fields = [{ id: "site", label: "Visit on site", kind: "checkbox", required: false, rate: 0, options: [] },
    { id: "code", label: "Postcode", kind: "text", required: true, rate: 0, options: [], settings: { preset: "postal" } }];
  sample.fieldRegion = { countryCode: "GB", timeZone: "Europe/London" };
  const expected = { outcome: "exact", total: 0 } as const;
  assert.equal(evaluateStudioCase(sample, {}, expected).passed, true);
  sample.fields[1].required = false;
  sample.conditions = { version: 1, rules: [{ id: "onsite", name: "On-site visit", when: { field: "site", operator: "selected" },
    then: { action: "require", target: "code" } }] };
  assert.equal(evaluateStudioCase(sample, { site: true }, expected).passed, true);
  assert.equal(evaluateStudioCase(sample, { site: true, code: "blank" }, { outcome: "invalid" }).passed, true);

  sample.fieldRegion = { countryCode: "AE", timeZone: "Asia/Dubai" };
  sample.conditions.rules.push({ id: "box", name: "Has a P.O. box", when: { field: "code", operator: "notEmpty" },
    then: { action: "outcome", outcome: "manual" } });
  assert.equal(evaluateStudioCase(sample, { site: true }, expected).passed, true);
  assert.equal(evaluateStudioCase(sample, { site: true, code: "sample" }, { outcome: "manual" }).passed, true);
});
