import { test } from "node:test";
import assert from "node:assert/strict";
import {
  manualQuotationDefaults, manualQuotationDraft, manualQuotationReady, manualQuotationTotal, parseManualPrice,
} from "../src/domain/manual-quotation.ts";

test("manual drafts use bounded integer minor units and issue only complete quotations", () => {
  const blank = manualQuotationDefaults("GBP");
  assert.deepEqual(manualQuotationDraft(blank), blank);
  assert.equal(manualQuotationReady(blank), false);
  assert.equal(parseManualPrice("0.29"), 29);
  assert.equal(parseManualPrice("10.5"), 1050);
  for (const invalid of ["1e2", "1.009", "-1", "1000000.01"]) assert.equal(parseManualPrice(invalid), null);
  assert.equal(parseManualPrice("1000000.00"), 100000000);

  const ready = {
    ...blank, title: "  Service visit  ", customerName: "Casey", validUntil: "2028-02-29",
    items: [{ label: "Visit", quantity: 3, unitCents: 101 }], discountCents: 2, taxCents: 13,
  };
  const normalized = manualQuotationDraft(ready);
  assert.ok(normalized);
  assert.equal(normalized.title, "Service visit");
  assert.equal(manualQuotationTotal(normalized), 314);
  assert.equal(manualQuotationReady(normalized), true);
  assert.equal(manualQuotationReady({ ...normalized, discountCents: 304 }), false);
  assert.equal(manualQuotationDraft({ ...normalized, validUntil: "2027-02-29" }), null);
  assert.equal(manualQuotationDraft({ ...normalized, items: [{ ...ready.items[0], quantity: 0.1 }] }), null);
  assert.equal(manualQuotationDraft({ ...normalized, totalCents: 1 }), null);
  assert.equal(manualQuotationDraft({ ...normalized, customerEmail: "bad email" }), null);
});
