import { test } from "node:test";
import assert from "node:assert/strict";
import type { FormalQuotation } from "../src/domain/formal-quotation.ts";
import { defaultQuotationEmailTemplate, issuedQuotationEmailValues, renderQuotationEmail } from "../src/domain/quotation-email-template.ts";

test("quotation emails use the issued snapshot amount, localised validity date and secure link", () => {
  const values = issuedQuotationEmailValues({
    title: "Service visit", customerName: "Casey Example", businessName: "Example Studio",
    totalCents: 2501, validUntil: "2027-08-01", currency: "GBP", locale: "en-GB",
  } as FormalQuotation, "http://127.0.0.1:3014/quotation#" + "B".repeat(43));
  assert.equal(values.quotation_total, "GBP 25.01");
  assert.equal(values.valid_until, "1 Aug 2027");
  const message = renderQuotationEmail(defaultQuotationEmailTemplate, values);
  assert.equal(message?.subject, "Your quotation from Example Studio");
  assert.ok(message?.body.includes(values.quotation_link));
});
