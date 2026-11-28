import assert from "node:assert/strict";
import { test } from "node:test";
import { applyBusiness, businessDefaults, businessDetails, businessValues } from "../src/domain/business-profile.ts";
import { fromTemplate } from "../src/domain/templates.ts";

test("business profiles normalize the company name and brand colour", () => {
  const profile = businessValues({ ...businessDefaults, name: "  Lakeview Studio  ", color: "#214E75", currency: "GBP" });
  assert.equal(profile?.name, "Lakeview Studio");
  assert.equal(profile?.color, "#214e75");
  assert.equal(profile?.currency, "GBP");
});

test("business profiles reject invalid currencies, contact fields, locales and time zones", () => {
  const base = { ...businessDefaults, name: "Lane Studio" };
  for (const patch of [{ name: " " }, { currency: "ZZZ" }, { contactEmail: "wrong" }, { locale: "?" }, { timeZone: "Not/A_Zone" }, { color: "green" }]) {
    assert.equal(businessValues({ ...base, ...patch }), undefined);
  }
});

test("live business branding overlays a simulated quote without modifying its prices", () => {
  const quote = fromTemplate("cleaning");
  const result = applyBusiness(quote, { ...businessDefaults, name: "Lakeview Studio", logoUrl: "/logo" });
  assert.equal(result.business, "Lakeview Studio");
  assert.equal(result.logo, "/logo");
  assert.equal(result.pricing.base, quote.pricing.base);
  assert.notEqual(quote.business, result.business);
});

test("workspace creation requires an industry and listed country and validates the optional website", () => {
  const details = { industry: "  製作 studio  ", countryCode: "IN", website: "https://business.example.com" };
  assert.deepEqual(businessDetails(details, true), { ...details, industry: "製作 studio", website: "https://business.example.com/" });
  for (const patch of [{ industry: "" }, { countryCode: "ZZ" }, { website: "javascript:alert(1)" }, { website: "https://person:secret@example.com" }]) {
    assert.equal(businessDetails({ ...details, ...patch }, true), undefined);
  }
  assert.deepEqual(businessDetails({}), {});
  assert.deepEqual(businessDetails({ ...details, website: "" }, true)?.website, "");
});
