import assert from "node:assert/strict";
import { test } from "node:test";
import { quotationOutcomeInput } from "../src/domain/quotation-outcome.ts";

test("private quotation outcomes are tied to a valid revision and optimistic version", () => {
  const draft = { status: "declined", version: 0, revision: 1 };
  assert.deepEqual(quotationOutcomeInput(draft), draft);
  assert.equal(quotationOutcomeInput({ ...draft, status: "accepted" }), null);
  assert.equal(quotationOutcomeInput({ ...draft, revision: 0 }), null);
  assert.equal(quotationOutcomeInput({ ...draft, version: -1 }), null);
  assert.equal(quotationOutcomeInput({ ...draft, actorId: "forged" }), null);
});
