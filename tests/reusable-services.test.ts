import { test } from "node:test";
import assert from "node:assert/strict";
import { addsCustomConditions } from "../src/domain/condition-access.ts";
import { priceEstimate } from "../src/domain/quote.ts";
import { quoteDraft } from "../src/domain/quote-draft.ts";
import { copyReusableIntoDraft } from "../src/domain/reusable-draft.ts";
import { packageTotal, reusableDefinition, type ReusableItem, type ReusablePackage } from "../src/domain/reusable-service.ts";

const id = "af000000-0000-4000-a000-000000000001";
const hoursId = "af000000-0000-4000-a000-000000000002";
const albumId = "af000000-0000-4000-a000-000000000003";
const droneId = "af000000-0000-4000-a000-000000000004";
const form = "af000000-0000-4000-a000-000000000005";
const settings = { currency: "USD" as const, form, replaceOverrides: false };
const blank = quoteDraft({ industry: "custom", title: "Example", fields: [], pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 } });
const offer: ReusablePackage = { kind: "package", name: "Photography", description: "All-day coverage", category: "Events",
  currency: "USD", price: { mode: "fixed", amount: 149900, taxable: true }, discount: null,
  components: [
    { id: hoursId, serviceId: hoursId, name: "Coverage", rate: { method: "hourly", amount: 15000, measure: { unit: "hours", step: 250 }, taxable: true }, included: 8000, extra: true },
    { id: albumId, name: "Album", rate: { method: "fixed", amount: 18000, taxable: true }, included: 1000, extra: false },
    { id: droneId, name: "Drone", rate: { method: "fixed", amount: 22000, taxable: true }, included: 1000, extra: false },
  ],
};
const item: ReusableItem = { id, revision: 1, definition: offer, enabled: true, archived: false, source: null };
function applied(draft = blank, offerItem = item, override = false) {
  const result = copyReusableIntoDraft(draft, offerItem, { ...settings, replaceOverrides: override });
  if (typeof result === "string") assert.fail(result);
  return result;
}

test("Charges a fixed package once and bills only additional hours", () => {
  assert.equal(reusableDefinition(offer), true);
  const optional = applied(blank, { ...item, definition: { ...offer, price: { ...offer.price, optional: true } } }).configuration;
  const skipped = { ...optional, currency: "USD" as const, business: "Example", color: "#225642", logo: "" };
  assert.equal(priceEstimate(skipped, { [optional.fields[0].id]: "skip", [optional.fields[1].id]: "2" })?.total, 0);
  const { configuration } = applied();
  const [packageField, extra] = configuration.fields;
  const quote = { ...configuration, currency: "USD" as const, business: "Example", color: "#225642", logo: "" };
  assert.equal(priceEstimate(quote, { [packageField.id]: "included", [extra.id]: "0" })?.total, 149900);
  const estimate = priceEstimate(quote, { [packageField.id]: "included", [extra.id]: "2" });
  assert.equal(estimate?.total, 179900);
  assert.deepEqual(estimate?.lines.map(({ cents }) => cents), [149900, 30000]);
  assert.equal(addsCustomConditions(configuration), false);
  assert.equal(addsCustomConditions({ ...configuration, fields: [packageField, { ...extra, id: "arbitrary" }] }), true);
  const duplicateService = copyReusableIntoDraft(configuration, { ...item, id: hoursId, definition: {
    kind: "service", name: "Extra coverage", description: "", category: "", currency: "USD", rate: offer.components[0].rate,
  } }, settings);
  assert.match(String(duplicateService), /already charges/);
  assert.equal(reusableDefinition({ ...offer, components: [offer.components[0], { ...offer.components[0], id: albumId }] }), false);
});

test("Uses exact quantity, tier and scoped discount calculations", () => {
  const calculated: ReusablePackage = { ...offer, price: { mode: "calculated", amount: 0, taxable: true },
    components: [{ ...offer.components[0], included: 1250, rate: { ...offer.components[0].rate, amount: 1001 } }, ...offer.components.slice(1)] };
  assert.equal(packageTotal(calculated), 41251);
  assert.equal(packageTotal({ ...calculated, discount: { mode: "fixed", amount: 50000 } }), 0);
  assert.equal(packageTotal({ ...calculated, discount: { mode: "percent", amount: 1000 } }), 37126);
  const withTier = { ...calculated, components: [{ ...calculated.components[0], rate: { ...calculated.components[0].rate,
    measure: { unit: "hours" as const, step: 250, tiers: [{ from: 0, rate: 1001 }, { from: 1000, rate: 900 }] } } }, ...calculated.components.slice(1)] };
  assert.equal(packageTotal(withTier), 41125);
});

test("Reviews rate changes without overwriting custom prices or mixing currencies and units", () => {
  const { configuration } = applied();
  const [anchor, extra] = configuration.fields;
  const customized = { ...configuration, fields: [anchor, { ...extra, rate: 18500, label: "Overtime" }] };
  const updated: ReusableItem = { ...item, revision: 2, definition: {
    ...offer, price: { ...offer.price, amount: 159900 },
    components: [{ ...offer.components[0], rate: { ...offer.components[0].rate, amount: 16500 } }, ...offer.components.slice(1)],
  } };
  const review = applied(customized, updated);
  assert.deepEqual(review.changes, [
    { name: "Photography", before: 149900, after: 159900, kept: false },
    { name: "Overtime", before: 18500, after: 18500, kept: true },
  ]);
  assert.equal(applied(customized, updated, true).configuration.fields[1].rate, 16500);
  assert.match(String(copyReusableIntoDraft({ ...blank, currencyOverride: "GBP" }, item, settings)), /priced in USD/);
  assert.match(String(copyReusableIntoDraft(customized, { ...item, definition: { ...offer, components: offer.components.slice(0, 2) } }, settings)), /structure/);
});

test("Keeps independently configured package quantities when applying rate updates", () => {
  const calculated = { ...item, definition: {
    ...offer, price: { mode: "calculated" as const, amount: 0, taxable: true },
  } };
  const custom = copyReusableIntoDraft(blank, calculated, { ...settings, included: [7000, 1000, 1000] });
  if (typeof custom === "string") assert.fail(custom);
  assert.equal(custom.changes[0].after, 145000);
  const latest = { ...calculated, revision: 2, definition: { ...calculated.definition,
    components: [{ ...offer.components[0], included: 9000, rate: { ...offer.components[0].rate, amount: 16000 } }, ...offer.components.slice(1)],
  } };
  const update = applied(custom.configuration, latest);
  assert.deepEqual(update.included, [7000, 1000, 1000]);
  assert.equal(update.changes[0].after, 152000);
  const invalid = copyReusableIntoDraft(blank, calculated, { ...settings, included: [7005, 1000, 1000] });
  assert.match(String(invalid), /unit increments/);
});
