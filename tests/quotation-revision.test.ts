import { test } from "node:test";
import assert from "node:assert/strict";
import type { FormalQuotation } from "../src/domain/formal-quotation.ts";
import { quotationRevisionChange, quotationRevisionPricing, requestedQuotationRevision } from "../src/domain/quotation-revision.ts";

test("revision inputs preserve existing prices unless valid replacement pricing is selected", () => {
  const base = { terms: " Updated ", validUntil: "2028-02-29", pricing: null };
  assert.deepEqual(quotationRevisionChange(base), { ...base, terms: "Updated" });
  assert.equal(quotationRevisionChange({ ...base, currency: "EUR" }), null);
  assert.equal(quotationRevisionChange({ ...base, validUntil: "2028-02-30" }), null);
  const pricing = { items: [{ label: "Visit", quantity: 2, unitCents: 175 }], discountCents: 100, taxCents: 25 };
  assert.deepEqual(quotationRevisionChange({ ...base, pricing })?.pricing, pricing);
  assert.equal(quotationRevisionChange({ ...base, pricing: { ...pricing, discountCents: 400 } }), null);
  assert.equal(quotationRevisionChange({ ...base, pricing: { ...pricing, totalCents: 1 } }), null);
  assert.equal(requestedQuotationRevision(null), undefined);
  assert.equal(requestedQuotationRevision("2"), 2);
  assert.equal(requestedQuotationRevision("02"), null);
  assert.equal(requestedQuotationRevision("2147483647"), null);
});

test("editable pricing uses quantities from legacy manual quotations and separates tax and discounts", () => {
  const quotation = {
    sourceVersion: null,
    lines: [{ label: "Visit × 2", quantity: 2, unitCents: 175, cents: 350 },
      { label: "Tax", quantity: 1, unitCents: 200, cents: 200 },
      { label: "Discount", cents: -100 }, { label: "Tax", cents: 25 }],
  } as FormalQuotation;
  assert.deepEqual(quotationRevisionPricing(quotation), {
    items: [{ label: "Visit", quantity: 2, unitCents: 175 }, { label: "Tax", quantity: 1, unitCents: 200 }],
    discountCents: 100, taxCents: 25,
  });
});

test("QM14–15 keeps accepted history and expires on the quotation's local calendar date", async () => {
  const { issuedQuotationStatus } = await import("../src/domain/formal-quotation.ts");
  const version = { acceptedAt: null, latest: true, validUntil: "2026-11-01", timeZone: "America/New_York" };
  assert.equal(issuedQuotationStatus(version, new Date("2026-11-02T04:59:59Z")), "issued");
  assert.equal(issuedQuotationStatus(version, new Date("2026-11-02T05:00:00Z")), "expired");
  assert.equal(issuedQuotationStatus({ ...version, latest: false }), "superseded");
  assert.equal(issuedQuotationStatus({ ...version, latest: false, acceptedAt: "2026-11-01T18:00:00Z" }), "accepted");
});
