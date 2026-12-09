import assert from "node:assert/strict";
import { test } from "node:test";
import { activeOptions, fieldDefault, fieldPresets, localInstant, newQuoteField, validateFieldAnswer } from "../src/domain/field-library.ts";
import { changeFieldUnit, suggestedFieldUnits } from "../src/domain/field-units.ts";
import { launchCountry, launchMarkets, marketTimeZone, regionalSettings } from "../src/domain/markets.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import type { Field, Quote } from "../src/domain/quote.ts";

const quoteWith = (...fields: Field[]): Quote => ({
  industry: "cleaning", title: "Home visit estimate", currency: "USD", business: "Fictional services",
  color: "#225642", logo: "", timeZone: "America/New_York", fields,
  pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: standardPricing(),
});
const make = (preset: Exclude<keyof typeof fieldPresets, "repeat">) => newQuoteField(preset, "US", preset, () => "first");
const save = (quote: Quote) => quoteDraft(quote, quote.currency);

test("every field preset round-trips through the shared draft and answer schema", () => {
  const sample: Record<Exclude<keyof typeof fieldPresets, "repeat">, string | boolean | undefined> = {
    shortText: "ओरियन 清掃", longText: "Floor 1\nPlease call first", number: "1.5", email: "δοκιμή@example.com",
    phone: "+44 (20) 7123-4567", dropdown: "first", single: "first", multiple: '["first"]', checkbox: true,
    yesNo: false, quantity: "3", measurement: "10.5", slider: "0", duration: "2", package: "first",
    services: '["first"]', date: "2028-02-29", time: "14:05", dateTime: "2026-11-01T03:15",
    address: "Unit 2\nLondon", postal: "02108", heading: undefined, instructions: undefined, cards: "first", divider: undefined,
  };
  assert.equal(Object.keys(fieldPresets).length, 26);
  for (const [preset, value] of Object.entries(sample)) {
    const field = make(preset as keyof typeof sample);
    const quote = quoteWith(field);
    assert.equal(draftConfiguration(JSON.parse(JSON.stringify(save(quote)))), true, preset);
    assert.equal(publicationError(save(quote)), null, preset);
    const answers = value === undefined ? {} : { [field.id]: value };
    const result = enquiryEstimate(quote, answers);
    assert.equal(result?.totalCents, 0, preset);
    assert.equal(result?.answers.length, value === undefined ? 0 : 1, preset);
  }
});

test("validates defaults, blanks, numeric precision, contact formats and disabled selections", () => {
  const toggle = { ...make("yesNo"), required: true };
  assert.match(String(validateFieldAnswer(toggle, "")), /Enter/);
  assert.deepEqual(validateFieldAnswer(toggle, false), { value: false, displayValue: "No" });
  const number = make("number");
  number.settings = { ...number.settings!, minimum: -2000, maximum: 2000, defaultValue: "0" };
  assert.equal(fieldDefault(number), "0");
  assert.deepEqual(validateFieldAnswer(number, "-1.1"), { value: "-1.1", displayValue: "-1.1" });
  assert.equal(validateFieldAnswer(number, ""), null);
  for (const answer of ["2.1", "1.01", "1e1", "NaN"]) assert.equal(typeof validateFieldAnswer(number, answer), "string");
  assert.deepEqual(validateFieldAnswer(make("phone"), "+44 (20) 7123-4567"), { value: "+442071234567", displayValue: "+442071234567" });
  assert.equal(typeof validateFieldAnswer(make("phone"), "xx1234567890"), "string");
  assert.equal(typeof validateFieldAnswer(make("email"), "bad@example"), "string");
  assert.equal(typeof validateFieldAnswer(make("time"), "24:00"), "string");
  assert.equal(typeof validateFieldAnswer(make("date"), "2027-02-29"), "string");
  const multi = { ...make("multiple"), required: true };
  multi.options.push({ id: "second", label: "Second", cents: 0, disabled: true });
  assert.deepEqual(activeOptions(multi).map(({ id }) => id), ["first"]);
  for (const invalid of ["[]", '["first","first"]', '["second"]', '["forged"]']) assert.equal(typeof validateFieldAnswer(multi, invalid), "string");
  multi.settings!.defaultValue = '["second"]';
  assert.match(publicationError(save(quoteWith(multi))) ?? "", /invalid default/);
  assert.equal(draftConfiguration(save(quoteWith({ ...multi, options: [{ ...multi.options[0], image: "https://example.com/tracking.png" } as unknown as Field["options"][number]] }))), false);
});

test("validates configured postal formats while preserving spelling and separators", () => {
  const postal = { ...make("postal"), required: true };
  for (const [countryCode, valid, invalid] of [
    ["US", "02108-1234", "02108-123"],
    ["GB", "sw1a 1aa", "SW1A AA1"],
    ["AU", "0800", "08000"],
    ["IN", "110 001", "010001"],
    ["CA", "K1A 0B1", "K1D 0B1"],
    ["DE", "01067", "D-01067"],
    ["FR", "06000", "0600"],
  ]) {
    const region = { countryCode, timeZone: "UTC" };
    assert.deepEqual(validateFieldAnswer(postal, valid, region), { value: valid, displayValue: valid });
    assert.equal(typeof validateFieldAnswer(postal, invalid, region), "string");
    assert.equal(typeof validateFieldAnswer(postal, " ", region), "string");
    assert.equal(validateFieldAnswer({ ...postal, required: false }, undefined, region), null);
    assert.equal(typeof validateFieldAnswer({ ...postal, required: false }, invalid, region), "string");
  }
  const uae = { countryCode: "AE", timeZone: "Asia/Dubai" };
  assert.equal(validateFieldAnswer(postal, undefined, uae), null);
  assert.deepEqual(validateFieldAnswer(postal, "P.O. Box 12345", uae),
    { value: "P.O. Box 12345", displayValue: "P.O. Box 12345" });
});

test("validates a conditionally visible postal field only when it applies", () => {
  const hasVisit = make("yesNo");
  const postal = { ...make("postal"), required: true, when: { field: hasVisit.id, equals: true } };
  const quote = quoteWith(hasVisit, postal);
  assert.equal(enquiryEstimate(quote, { yesNo: false, postal: "INVALID!" })?.answers.some(({ fieldId }) => fieldId === postal.id), false);
  assert.equal(enquiryEstimate(quote, { yesNo: true }), null);
  assert.equal(enquiryEstimate(quote, { yesNo: true, postal: "INVALID!" }), null);
  assert.equal(enquiryEstimate(quote, { yesNo: true, postal: "02108" })?.answers.at(-1)?.value, "02108");
});

test("pricing uses eligible stable option IDs and excludes information and disabled answers", () => {
  const rooms = { ...make("quantity"), label: "Bedrooms", rate: 2500, required: true };
  const extras = make("services");
  extras.options = [{ id: "oven", label: "Oven", cents: 3000 }, { id: "windows", label: "Windows", cents: 4000 },
    { id: "hidden", label: "Old extra", cents: 9000, disabled: true }];
  const optional = { ...make("checkbox"), rate: 30000 };
  optional.settings!.disabled = true;
  const info = { ...make("number"), rate: 29000 };
  const quote = quoteWith(rooms, extras, info, optional, make("instructions"));
  const result = enquiryEstimate(quote, { quantity: "3", services: '["windows","oven"]', number: "5", checkbox: true, instructions: "irrelevant" });
  assert.equal(result?.totalCents, 14500);
  assert.deepEqual(result?.answers.map(({ fieldId, displayValue }) => [fieldId, displayValue]), [
    ["quantity", "3"], ["services", "Oven, Windows"], ["number", "5"],
  ]);
  assert.equal(enquiryEstimate(quote, { quantity: "3", services: '["hidden"]' }), null);
  assert.equal(enquiryEstimate(quote, { quantity: "3", injected: "9" }), null);
  const conditional = { ...make("shortText"), when: { field: optional.id, equals: true }, required: true };
  quote.fields.push(conditional);
  assert.equal(enquiryEstimate(quote, { quantity: "3", checkbox: true })?.totalCents, 7500);
  // F37-03/17 supersede the earlier restriction for paused sources.
  assert.equal(publicationError(save(quote)), null);
  quote.fields = quote.fields.filter(({id}) => id !== optional.id);
  assert.equal(draftConfiguration(save(quote)), false);
  assert.equal(publicationError(save(quote)), "Check the form structure and prices before publishing.");
});

test("timezone conversion rejects daylight-saving gaps and ambiguities while date-only stays literal", () => {
  assert.match(JSON.stringify(localInstant("2026-03-08T02:30", "America/New_York")), /does not occur/);
  assert.match(JSON.stringify(localInstant("2026-11-01T01:30", "America/New_York")), /occurs twice/);
  assert.deepEqual(localInstant("2026-11-01T03:15", "America/New_York"), { utc: "2026-11-01T08:15:00.000Z" });
  const quote = quoteWith(make("date"), make("dateTime"));
  quote.fieldRegion = { countryCode: "AU", timeZone: "Australia/Perth" };
  assert.deepEqual(enquiryEstimate(quote, { date: "2026-11-01", dateTime: "2026-11-01T03:15" })?.answers.map(({ value }) => value),
    ["2026-11-01", "2026-10-31T19:15:00.000Z"]);
});

test("launch markets, regional units and exact unit conversion use one country policy", () => {
  assert.equal(launchMarkets.length, 6);
  for (const [country, currency, tax] of [["US","USD","Sales Tax"],["GB","GBP","VAT"],["AU","AUD","GST"],["IN","INR","GST"],["AE","AED","VAT"]]) {
    assert.ok(launchCountry(country));
    assert.equal(regionalSettings(country).currency, currency);
    assert.equal(regionalSettings(country).tax, tax);
  }
  for (const country of ["DE", "FR", "EU", "europe", "CA", "JP"]) assert.equal(launchCountry(country), false);
  assert.ok(marketTimeZone("US", "America/Phoenix"));
  assert.ok(marketTimeZone("AU", "Australia/Adelaide"));
  assert.equal(marketTimeZone("AU", "Europe/London"), false);
  assert.ok(suggestedFieldUnits("US").indexOf("ft") < suggestedFieldUnits("US").indexOf("m"));
  assert.ok(suggestedFieldUnits("AU").indexOf("m") < suggestedFieldUnits("AU").indexOf("ft"));
  const length: Field = { ...make("measurement"), rate: 200, measure: { unit: "ft", step: 100 },
    settings: { preset: "measurement", defaultValue: "9", maximum: 12000 } };
  const converted = changeFieldUnit(length, "yd");
  assert.equal(typeof converted, "object");
  if (typeof converted === "string") return;
  assert.equal(converted.rate, 600);
  assert.equal(converted.settings?.defaultValue, "3");
  assert.equal(converted.settings?.maximum, 4000);
  assert.equal(typeof changeFieldUnit(length, "m²"), "string");
  assert.equal(typeof changeFieldUnit(length, "m"), "string");
  const model = standardPricing();
  model.rules.push({ id: "per-unit", name: "Materials rate", direction: "charge", mode: "units",
    value: 300, taxable: true, quantityField: length.id });
  assert.match(String(changeFieldUnit(length, "yd", model)), /unlink Materials rate/);
});

test("repeatable pricing needs a published premium policy but preserves an existing draft", () => {
  const quote = quoteWith();
  quote.pricingModel!.library = { version: 1, rules: [{ capability: "PC28", revision: 1, id: "room", enabled: true,
    name: "Rooms", taxable: true, min: 1, max: 3, inputUnit: "ft", rateUnit: "ft", rate: 200 }] };
  const draft = save(quote);
  const access = { ...existingPricingAccess, allowed: [...existingPricingAccess.allowed, "PC28" as const] };
  assert.ok(draftConfiguration(draft));
  assert.match(pricingRestriction(draft, access) ?? "", /premium policy/);
  assert.equal(pricingRestriction(draft, { ...access, premium: true }), null);
  assert.equal(enquiryEstimate(quote, { "__group-room": '[{"id":"one","length":"10","width":"12"}]' })?.totalCents, 24000);
});
