import assert from "node:assert/strict";
import { test } from "node:test";
import { enquiryFollowUpInput, isEnquiryDate } from "../src/domain/quote-enquiry.ts";

test("follow-up input validates its version and status, bounds notes, and preserves line breaks", () => {
  const draft = { version: 1, status: "contacted", notes: "  Call Tuesday.\r\nConfirm access. " };
  assert.deepEqual(enquiryFollowUpInput(draft), { version: 1, status: "contacted", notes: "Call Tuesday.\nConfirm access." });
  assert.equal(enquiryFollowUpInput({ ...draft, version: 1.5 }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, status: "declined" }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, notes: "a".repeat(2001) }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, totalCents: 1 }), null);
});

test("lead filters accept real calendar days and the quotation-sent status", () => {
  assert.ok(isEnquiryDate("2024-02-29"));
  for (const value of ["2026-02-29", "2026-04-31", "2026-01-01T00:00:00Z", "2026-1-1", "0000-01-01"]) {
    assert.equal(isEnquiryDate(value), false);
  }
  const input = { version: 1, status: "quotation-sent", notes: "" };
  assert.deepEqual(enquiryFollowUpInput(input), input);
});
