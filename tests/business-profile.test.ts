import assert from "node:assert/strict";
import { test } from "node:test";
import { applyBusiness, businessDefaults, businessValues } from "../src/domain/business-profile.ts";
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
  const result = applyBusiness(quote, { ...businessDefaults, name: "Lakeview Studio", id: "opaque", logoUrl: "/logo", currency: "GBP" });
  assert.equal(result.business, "Lakeview Studio");
  assert.equal(result.logo, "/logo");
  assert.equal(result.pricing.base, quote.pricing.base);
  assert.notEqual(quote.business, result.business);
});
