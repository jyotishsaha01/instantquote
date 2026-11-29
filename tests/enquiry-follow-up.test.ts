import assert from "node:assert/strict";
import { test } from "node:test";
import { enquiryFollowUpInput } from "../src/domain/quote-enquiry.ts";

test("follow-up input validates its version and status, bounds notes, and preserves line breaks", () => {
  const draft = { version: 1, status: "contacted", notes: "  Call Tuesday.\r\nConfirm access. " };
  assert.deepEqual(enquiryFollowUpInput(draft), { version: 1, status: "contacted", notes: "Call Tuesday.\nConfirm access." });
  assert.equal(enquiryFollowUpInput({ ...draft, version: 1.5 }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, status: "declined" }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, notes: "a".repeat(2001) }), null);
  assert.equal(enquiryFollowUpInput({ ...draft, totalCents: 1 }), null);
});
