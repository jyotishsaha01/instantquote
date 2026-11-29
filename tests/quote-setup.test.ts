import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteSetupProgress } from "../src/domain/quote-setup.ts";

test("setup progress reflects saved actions and current versions", () => {
  assert.deepEqual(quoteSetupProgress(0, null, {}), {
    workspace: true, template: false, pricing: false, publish: false, share: false, enquiry: false,
  });
  const checks = { pricing: 2, share: 3, enquiry: 3 };
  assert.deepEqual(quoteSetupProgress(2, null, checks), {
    workspace: true, template: true, pricing: true, publish: false, share: false, enquiry: false,
  });
  assert.equal(quoteSetupProgress(3, null, checks).pricing, false);
  assert.ok(Object.values(quoteSetupProgress(3, 3, checks)).every(Boolean));
  assert.deepEqual(quoteSetupProgress(3, 4, checks), {
    workspace: true, template: true, pricing: true, publish: true, share: false, enquiry: false,
  });
});
