import { test } from "node:test";
import assert from "node:assert/strict";
import { enquiryRate, reportPeriod } from "../src/domain/conversion-report.ts";

test("BA04/07 · supported periods, empty denominators and uncapped period rates", () => {
  assert.equal(reportPeriod(null), 30);
  assert.equal(reportPeriod("7"), 7);
  assert.equal(reportPeriod("90"), 90);
  for (const invalid of ["", "-7", "31", "30.0", "09", "1e2"]) assert.equal(reportPeriod(invalid), null);
  assert.equal(enquiryRate(0, 0), null);
  assert.equal(enquiryRate(2, 0), null);
  assert.equal(enquiryRate(0, 4), 0);
  assert.equal(enquiryRate(5, 4), 1.25);
  const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
  assert.equal(percent.format(enquiryRate(187, 1350)!), "13.9%");
});
