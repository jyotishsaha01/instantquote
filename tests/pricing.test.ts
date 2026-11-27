import assert from "node:assert/strict";
import { test } from "node:test";
import { amount, calculate, defaultAnswers, money } from "../src/domain/quote.ts";
import { fromTemplate } from "../src/domain/templates.ts";

test("room count and selected add-on contribute once, then apply the two percentage rules", () => {
  const quote = fromTemplate("cleaning");
  quote.pricing = { base: 5000, minimum: 10_000, surcharge: 2000, discount: 1000 };
  const result = calculate(quote, { rooms: "3", service: "regular", oven: true });
  assert.equal(result.total, 16_740);
  assert.equal(result.lines.reduce((sum, line) => sum + line.cents, 0), result.total);
});

test("rounds an exact half-cent up after adjustment", () => {
  const quote = fromTemplate("cleaning");
  quote.pricing = { base: 5, minimum: 0, surcharge: 1000, discount: 0 };
  quote.fields = [];
  assert.equal(calculate(quote, {}).total, 6);
});

test("applies the minimum after a discount, even for a fully discounted estimate", () => {
  const quote = fromTemplate("cleaning");
  quote.pricing = { base: 6000, minimum: 10_000, surcharge: 0, discount: 10_000 };
  assert.equal(calculate(quote, { rooms: "0", service: "regular" }).total, 10_000);
});

test("keeps template defaults independent and uses choice prices", () => {
  const original = fromTemplate("detailing");
  const copy = fromTemplate("detailing");
  copy.fields[0].rate = 0;
  assert.equal(calculate(original, defaultAnswers(original.fields)).total, 8900);
  assert.equal(calculate(original, { vehicles: "1", vehicle: "large", interior: true }).total, 14_900);
});

test("ignores unsupported answers and rejects invalid decimal input", () => {
  const quote = fromTemplate("washing");
  assert.equal(calculate(quote, { area: "-1", surface: "missing", treatment: "true" }).total, 8500);
  assert.equal(calculate(quote, { area: "1000", surface: "missing" }).total, 8500);
  assert.equal(amount("1.005"), 0);
  assert.equal(amount("7.7"), 770);
  assert.equal(amount("123", 10000), 10000);
  assert.equal(money(16740, "USD"), "$167.40");
});
