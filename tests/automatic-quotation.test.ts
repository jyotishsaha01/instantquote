import { test } from "node:test";
import assert from "node:assert/strict";
import { automaticQuotationSettings } from "../src/domain/automatic-quotation.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import { fromTemplate } from "../src/domain/templates.ts";

test("automatic issuance is an optional, validated setting on immutable quote form versions", () => {
  const original = quoteDraft(fromTemplate("cleaning"));
  assert.equal(draftConfiguration(original), true);
  assert.equal(Object.hasOwn(original, "automaticIssuance"), false);
  const automaticIssuance = { validityDays: 14, maxTotalCents: 75000, terms: "Terms for this quotation", acceptanceEnabled: true };
  assert.equal(automaticQuotationSettings(automaticIssuance), true);
  for (const value of [{ validityDays: 0 }, { validityDays: 91 }, { maxTotalCents: -1 }, { maxTotalCents: 0.1 },
    { actorId: "unexpected" }, { acceptanceEnabled: "true" }, { terms: "x".repeat(2001) }]) {
    assert.equal(automaticQuotationSettings({ ...automaticIssuance, ...value }), false);
  }
  const enabled = quoteDraft({ ...original, automaticIssuance });
  assert.deepEqual(enabled.automaticIssuance, automaticIssuance);
  assert.equal(draftConfiguration(enabled), true);
  assert.equal(publicationError(enabled), null);
  assert.match(publicationError({ ...enabled, automaticIssuance: { ...automaticIssuance, terms: "  " } }) ?? "", /terms/);
});
