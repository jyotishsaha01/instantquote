import assert from "node:assert/strict";
import test from "node:test";
import { enquiryContactIssue, enquiryContactSettings, normalizeEnquiryPhone, enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { experienceConfiguration } from "../src/domain/quote-experience.ts";
import { defaultAnswers } from "../src/domain/quote.ts";
import { fromTemplateWithConditions } from "../src/domain/templates.ts";

test("ES03–05/25 · published contact settings require a usable configured way to reply", () => {
  const name = "Zoë 李";
  const email = "zoe@example.test";
  const phone = "+44 (7700) 900-123";
  const contact = { name, email, phone, consent: true };
  assert.equal(normalizeEnquiryPhone(phone), "+447700900123");
  assert.equal(enquiryContactIssue(contact, enquiryContactSettings()), undefined);
  assert.equal(enquiryContactIssue({ ...contact, email: "" }, enquiryContactSettings())?.fieldId, "email");
  assert.equal(enquiryContactIssue({ ...contact, email: "" }, enquiryContactSettings({ contactMethod: "phone" })), undefined);
  assert.equal(enquiryContactIssue({ ...contact, phone: "" }, enquiryContactSettings({ contactMethod: "phone" }))?.fieldId, "phone");
  assert.equal(enquiryContactIssue({ ...contact, email: "", phone: "" }, enquiryContactSettings({ contactMethod: "either" }))?.fieldId, "email");
  assert.equal(enquiryContactIssue({ ...contact, phone: "1" }, enquiryContactSettings())?.fieldId, "phone");
  assert.equal(enquiryContactIssue({ ...contact, consent: false }, enquiryContactSettings())?.fieldId, "consent");
  assert.equal(enquiryContactIssue({ ...contact, notes: "Question about lighting" }, enquiryContactSettings())?.fieldId, "notes");
  assert.equal(enquiryContactIssue({ ...contact, notes: "Line 1\nLine 2" }, enquiryContactSettings({ askNotes: true })), undefined);
  assert.equal(experienceConfiguration({ contactMethod: "either", askNotes: true }), true);
  assert.equal(experienceConfiguration({ contactMethod: "none" }), false);
});

test("ES07/09 · Eleanor & Lucas Signature, album and cinematic film total $2,349.00", () => {
  const quote = fromTemplateWithConditions("TPL-EVT-001");
  const estimate = enquiryEstimate(quote, { ...defaultAnswers(quote.fields), "wedding-film": true, "wedding-album": true });
  assert.equal(estimate?.totalCents, 234900);
  assert.deepEqual(estimate?.lineItems.map(({ cents }) => cents), [149900, 20000, 65000]);
});
