import assert from "node:assert/strict";
import test from "node:test";
import { launchMarkets, regionalSettings } from "../src/domain/markets.ts";
import { existingPricingAccess, pricingRestriction, templateTierRestriction } from "../src/domain/pricing-entitlements.ts";
import { quickSample, sampleDraft, sampleQuote } from "../src/domain/quick-sample.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { defaultAnswers } from "../src/domain/quote.ts";
import { resolveQuoteConditions } from "../src/domain/quote-conditions.ts";
import { isTemplatePhoto, templateDesign } from "../src/domain/template-design.ts";
import { templateDesignBatches } from "../src/domain/industry-configs/portfolio-designs.ts";
import { fromTemplateWithConditions, officialTemplates, templateFor, templates } from "../src/domain/templates.ts";

type Expected = [total: number | null, upper?: number];
const prices: Record<string, [first: Expected, second: Expected, upgrade: number]> = {
  CLN: [[12000], [16150], 3400],           // ($75 + 2 × $25 + $20 + $45) × 85%; scope adds $40 × 85%
  AUT: [[8900], [13900], 8800],            // $109 + $30
  PW: [[18750], [21750], 8500],            // $95 + 350 × $.35
  COM: [[18300,23300], [22300,29800],6500],// $115 + 900 × $.12
  CRP: [[10500], [12500], 6800],           // $65 + 2 × $30
  WIN: [[11000], [14000], 5200],           // $70 + 10 × $7
  MOVC: [[23000,31000], [26500,36500],6500], // $145 + 3 × $40
  WASH: [[5000], [7000], 5500],            // $45 + $25
  CER: [[16000,28000], [21000,36000],13500],
  LAND: [[26700,35700], [31700,45700],18000], // $145 + 900 × $.08 + 2 × $50
  LAWN: [[5200], [7500], 4200],            // $48 + 900 × $.03
  PEST: [[null], [12500,19000],4500],      // inspection request vs recurring estimate
  PAINT: [[29250,37750], [34750,47250],15500], // $135 + 250 × $.85
  FLOOR: [[122000,142000], [128500,153500],18500], // $185 + 200 × $5.50
  FENCE: [[87000,103000], [94000,116000],16000], // $220 + 30 × $24
  HAND: [[17000], [21500], 3800],          // $85 + 2 × $65
  EVT: [[25000], [149900], 0],             // $1,499 Signature package
  VID: [[52000,64000], [63000,81000],18000], // $330 + 3 × $100
  CAT: [[59000], [67000], 16000],          // $190 + 20 × $24
  EVENT: [[45000,65000], [60000,85000],18500], // $400 + 40 × $5
  WEB: [[60000,78000], [82000,107000],22000], // $420 + 4 × $100
  GRAPH: [[24000], [42000], 17000],
  MKT: [[44000,56000], [58000,76000],12000], // $420 + $160
  CONS: [[15500], [22500], 16000],         // $105 + $120
  EQ: [[15000], [18500], 11500],           // $65 + 2 × $60
  FURN: [[12500], [17000], 12500],         // $90 + 4 × $15 + $20
  MOVE: [[36500,46500], [44000,58000],22000], // $185 + 3 × $75 + 15 × $2
  DEL: [[4500], [6000], 2500],             // $37 + 10 × $1.70 + 5 × $1.20
  PRINT: [[6900], [9200], 3800],           // $47 + 100 × $.45
  PET: [[5800], [8400], 3200],             // $64 + $20
};

test("F38-01–06/F38-25/F38-30/F38-36 · official IDs, tiers, revisions, slugs and asset rights", () => {
  assert.equal(templates.length, 35);
  assert.equal(officialTemplates.length, 70);
  assert.equal(new Set(officialTemplates.map(({ id }) => id)).size, 70);
  assert.equal(new Set(officialTemplates.map(({ slug }) => slug)).size, 70);
  assert.equal(new Set(officialTemplates.map(({ design }) => design.layout)).size, 4);
  const counts = Object.fromEntries(["Free", "Starter", "Growth"].map((tier) =>
    [tier, officialTemplates.filter(({ plannedTier }) => plannedTier === tier).length]));
  assert.deepEqual(counts, { Free: 25, Starter: 10, Growth: 35 });
  for (const item of officialTemplates) {
    const photographed = templateDesignBatches.some((batch) => batch.includes(item.id));
    assert.equal(isTemplatePhoto(item.design.artwork), photographed);
    assert.equal(item.revision, photographed ? item.id === "TPL-PW-002" ? 3 : 2 : 1);
    assert.equal(item.state, "released");
    assert.equal(templateFor(item.slug)?.id, item.id);
    assert.ok(templateDesign(item.design));
    assert.equal(item.artworkLicense, "/template-artwork-license.txt");
    assert.match(item.artworkSource, photographed ? /Original InstantQuote cover/ : /InstantQuote CSS.*Lucide/);
  }
});

for (const item of officialTemplates.filter(({ id }) => Object.hasOwn(prices, id.split("-")[1]))) {
  const [first, second, upgrade] = prices[item.id.split("-")[1]];
  const growth = item.plannedTier === "Growth";
  const [expected, upper] = growth ? second : first;
  test(`F38-09–14/F38-33/F38-35 · ${item.id} ${item.title}`, () => {
    const quote = fromTemplateWithConditions(item.id);
    const input = defaultAnswers(quote.fields);
    const estimate = enquiryEstimate(quote, input);
    assert.ok(estimate);
    assert.equal(estimate.totalCents, expected);
    assert.equal(estimate.estimate?.upperCents, upper);
    assert.equal(estimate.estimate?.outcome, item.recommendedOutcome);
    assert.equal(publicationError(quoteDraft(quote, "USD")), null);
    assert.equal(quote.design?.templateId, item.id);
    assert.ok(quote.conditions && quote.experience?.formalTerms);
    const resolution = resolveQuoteConditions(quote, input);
    const driver = resolution.fields.find(({ required, kind }) => required && (kind === "quantity" || kind === "select"));
    assert.ok(driver);
    assert.equal(enquiryEstimate(quote, { ...input, [driver.id]: "tampered-input" }), null);
    const followUp = quote.fields.find((field) => field.when && field.kind === "text"
      && (!growth || item.id === "TPL-EVT-002" || field.id === "template-extra-details"));
    assert.ok(followUp?.when);
    assert.ok(!resolution.fields.some(({ id }) => id === followUp.id));
    const withExtra = enquiryEstimate(quote, { ...input, [followUp.when.field]: true, [followUp.id]: "Fictional preference" });
    assert.ok(withExtra?.answers.some(({ fieldId }) => fieldId === followUp.id));
    if (growth && item.id !== "TPL-EVT-002" && expected !== null) {
      const extended = enquiryEstimate(quote, { ...input, "template-scope": "extended" });
      assert.equal(extended?.totalCents, expected + upgrade);
      if (upper !== undefined) assert.equal(extended?.estimate?.upperCents, upper + upgrade);
    }
  });
}

test("F38-14/F38-20/F38-24–28 · regional handoffs and independent copies keep pricing and design", () => {
  for (const item of officialTemplates) for (const country of launchMarkets.flatMap((market) => [...market.countries])) {
    const region = regionalSettings(country);
    const prepared = quickSample({ template: item.id, country, timeZone: region.zones[0], business: "" });
    assert.ok(prepared);
    const quote = sampleQuote(prepared);
    const draft = sampleDraft(prepared);
    assert.ok(draftConfiguration(draft));
    assert.equal(publicationError(draft), null, item.id + " " + country);
    assert.ok(enquiryEstimate(quote, defaultAnswers(quote.fields)));
    assert.equal(quote.currency, region.currency);
    assert.deepEqual(draft.design, item.design);
    assert.equal(draft.fieldRegion?.countryCode, country);
  }
  const quote = fromTemplateWithConditions("TPL-WEB-001");
  const baseline = quoteDraft(quote, quote.currency);
  const alternate = templateFor("TPL-GRAPH-001");
  assert.ok(alternate);
  const styled = quoteDraft({ ...quote, design: alternate.design }, quote.currency);
  const { design: _before, ...unchanged } = baseline;
  const { design: _after, ...priced } = styled;
  assert.deepEqual(priced, unchanged);
  quote.fields[0].rate = 0;
  assert.equal(fromTemplateWithConditions("TPL-WEB-001").fields[0].rate, 10000);
  assert.equal(templateDesign({ ...alternate.design, script: "arbitrary content" }), false);
});

test("F38-04/F38-28/F38-34 · tier, template provenance and capability permissions are separate", () => {
  for (const item of officialTemplates) {
    const free = { ...existingPricingAccess, plan: "free" as const };
    const starter = { ...existingPricingAccess, plan: "starter" as const };
    const growth = { ...existingPricingAccess, plan: "growth" as const };
    const agency = { ...existingPricingAccess, plan: "agency" as const };
    assert.equal(Boolean(templateTierRestriction(item.id, free)), item.plannedTier !== "Free");
    assert.equal(Boolean(templateTierRestriction(item.id, starter)), item.plannedTier === "Growth");
    assert.equal(templateTierRestriction(item.id, growth), null);
    assert.equal(templateTierRestriction(item.id, agency), null);
  }
  const base = quoteDraft(fromTemplateWithConditions("TPL-WEB-001"), "USD");
  const lifted = templateFor("TPL-WEB-002");
  assert.ok(lifted);
  assert.match(pricingRestriction(base, existingPricingAccess, lifted.id) ?? "", /Growth/);
  assert.match(pricingRestriction({ ...base, design: lifted.design }, existingPricingAccess, base.industry) ?? "", /Growth/);
  assert.match(pricingRestriction(base, { ...existingPricingAccess, plan: "agency", templates: ["TPL-CLN-001"] }, base.industry) ?? "", /outside/);
});

test("F38-15–18/F38-25/F38-27/F38-33 · wedding portfolio packages, add-ons, deposit and saved design compatibility", () => {
  const quote = fromTemplateWithConditions("TPL-EVT-002");
  const defaults = defaultAnswers(quote.fields);
  const price = (answers: typeof defaults) => enquiryEstimate(quote, { ...defaults, ...answers });
  assert.equal(price({ package: "essential" })?.totalCents, 79900);
  assert.equal(price({ package: "luxury" })?.totalCents, 249900);
  const signature = price({ "wedding-hours": "2", "wedding-album": true });
  assert.equal(signature?.totalCents, 199900);
  assert.equal(signature?.estimate?.depositCents, 49975);
  assert.equal(price({ "wedding-hours": "9" }), null);
  const hidden = price({ "wedding-drone-details": "Hidden data" });
  assert.equal(hidden?.totalCents, 149900);
  assert.ok(!hidden?.answers.some(({ fieldId }) => fieldId === "wedding-drone-details"));
  assert.equal(quote.design?.frame, "portfolio");
  const draft = quoteDraft(quote, "USD");
  const previousDesign = { templateId: "TPL-EVT-002", revision: 1, artwork: "events",
    frame: "editorial", layout: "packages", accent: "#6b5845" } as const;
  assert.ok(draftConfiguration({ ...draft, design: previousDesign }));
  assert.notDeepEqual(draft.design, previousDesign);
});

test("F38-15–18/F38-25/F38-27 · Clearstone portfolio preserves configured rates and previous design compatibility", () => {
  const quote = fromTemplateWithConditions("TPL-PW-002");
  assert.equal(quote.design?.frame, "portfolio");
  assert.equal(quote.design?.revision, 3);
  assert.equal(quote.fields.find(({ id }) => id === "surface")?.settings?.presentation, "cards");
  const defaults = defaultAnswers(quote.fields);
  assert.equal(enquiryEstimate(quote, defaults)?.totalCents, 21750);
  const customized = { ...defaults, surface: "paver", treatment: true, "template-scope": "extended", "template-extra": true };
  assert.equal(enquiryEstimate(quote, customized)?.totalCents, 41050);
  assert.equal(enquiryEstimate(quote, { ...defaults, area: "-1" }), null);
  const previousDesign = { templateId: "TPL-PW-002", revision: 1, artwork: "property",
    frame: "bold", layout: "calculator", accent: "#255480" } as const;
  const draft = quoteDraft(quote, "USD");
  assert.ok(draftConfiguration({ ...draft, design: previousDesign }));
  assert.ok(draftConfiguration({ ...draft, design: {
    templateId: quote.industry, revision: 2, artwork: "clearstone-patio", frame: "showcase", layout: "calculator", accent: "#2359d2",
  } }));
});

test("F38-15–16/F38-30/F38-35 · every review batch contains six unique photo-led templates", () => {
  const ordered = templateDesignBatches.flat();
  assert.equal(new Set(ordered).size, ordered.length);
  for (const batch of templateDesignBatches) {
    assert.equal(batch.length, 6);
    const photos = batch.map((id) => {
      const template = templateFor(id);
      assert.ok(template);
      assert.equal(template.design.frame, "portfolio");
      assert.ok(isTemplatePhoto(template.design.artwork));
      return template.design.artwork;
    });
    assert.equal(new Set(photos).size, 6);
  }
});
