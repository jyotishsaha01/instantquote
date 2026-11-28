import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptanceRate, formatEstimatedRevenue, reportPeriod } from "../src/domain/conversion-report.ts";

test("conversion periods and empty ratios use supported boundaries", () => {
  assert.equal(reportPeriod(null), 30);
  assert.equal(reportPeriod("7"), 7);
  assert.equal(reportPeriod("90"), 90);
  for (const invalid of ["", "-7", "31", "30.0", "09", "1e2"]) assert.equal(reportPeriod(invalid), null);
  assert.equal(acceptanceRate(0, 0), null);
  assert.equal(acceptanceRate(0, 4), 0);
  assert.equal(acceptanceRate(1, 4), 0.25);
});

test("estimated won value formats separately by currency without floating-point loss", () => {
  assert.equal(formatEstimatedRevenue("100001", "USD", "en-US"), "$1,000.01");
  assert.equal(formatEstimatedRevenue("125", "EUR", "fr-FR"), "1,25\u00a0€");
  assert.equal(formatEstimatedRevenue("900719925474099101", "GBP", "en-GB"), "£9,007,199,254,740,991.01");
});
