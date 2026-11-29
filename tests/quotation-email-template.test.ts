import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultQuotationEmailTemplate, quotationEmailTemplate, renderQuotationEmail } from "../src/domain/quotation-email-template.ts";

const values = {
  customer_name: "Alex <script> & {{business_name}}", business_name: "Example Cleaning", quotation_title: "Home cleaning",
  quotation_total: "$125.00", valid_until: "December 15, 2026", quotation_link: "https://example.test/quotation#" + "A".repeat(43),
};

test("renders a branded plain-text subject and body without recursively substituting customer text", () => {
  const result = renderQuotationEmail(defaultQuotationEmailTemplate, values);
  assert.equal(result?.subject, "Your quotation from Example Cleaning");
  assert.ok(result?.body.includes(values.customer_name));
  assert.ok(result?.body.includes(values.quotation_total));
  assert.ok(result?.body.includes(values.quotation_link));
});

test("rejects unknown or malformed placeholders and missing quotation link", () => {
  for (const subject of ["{{unknown}}", "{{ business_name }}", "{{quotation_link}}", "{business_name}", "Hi\r\nBcc: a@example.test", "Hi\u2028Bcc: a@example.test"]) {
    assert.equal(quotationEmailTemplate({ ...defaultQuotationEmailTemplate, subject }), null);
  }
  assert.equal(quotationEmailTemplate({ subject: "Quote", body: "No link" }), null);
  assert.equal(quotationEmailTemplate({ ...defaultQuotationEmailTemplate, extra: true }), null);
});

test("rejects unsafe substitution values and unexpected link formats", () => {
  for (const quotation_link of ["javascript:alert(1)", "http://example.test/quotation#" + "A".repeat(43), "https://user@example.test/quotation#" + "A".repeat(43), "https://example.test/other#" + "A".repeat(43), "https://example.test/quotation#short"]) {
    assert.equal(renderQuotationEmail(defaultQuotationEmailTemplate, { ...values, quotation_link }), null);
  }
  assert.equal(renderQuotationEmail(defaultQuotationEmailTemplate, { ...values, business_name: "Business\r\nBcc: a@example.test" }), null);
  assert.ok(renderQuotationEmail(defaultQuotationEmailTemplate, { ...values, quotation_link: "http://127.0.0.1:3014/quotation#" + "A".repeat(43) }));
});

test("enforces template and rendered length limits", () => {
  assert.equal(quotationEmailTemplate({ ...defaultQuotationEmailTemplate, subject: "a".repeat(201) }), null);
  assert.equal(quotationEmailTemplate({ ...defaultQuotationEmailTemplate, body: "a".repeat(4001) + "{{quotation_link}}" }), null);
  assert.equal(renderQuotationEmail(defaultQuotationEmailTemplate, { ...values, business_name: "a".repeat(201) }), null);
});
