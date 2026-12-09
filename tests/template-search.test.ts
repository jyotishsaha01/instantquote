import { test } from "node:test";
import assert from "node:assert/strict";
import { builtInCatalogue } from "../src/domain/product-catalogue.ts";
import { officialTemplates } from "../src/domain/templates.ts";
import { matchesTemplateText, searchOfficialTemplates } from "../src/domain/template-search.ts";

test("Finds every official template by title, ranks exact ahead of partial and keeps filters", () => {
  assert.equal(officialTemplates.length, 70);
  assert.equal(new Set(officialTemplates.map(({ industryId }) => industryId)).size, 35);
  for (const { id, title } of officialTemplates) {
    assert.equal(searchOfficialTemplates(officialTemplates, title.toUpperCase()).matches[0]?.id, id, title);
  }
  const free = officialTemplates.filter(({ plannedTier }) => plannedTier === "Free");
  assert.equal(searchOfficialTemplates(free, "housekeeping").matches[0]?.plannedTier, "Free");
  assert.match(searchOfficialTemplates(officialTemplates, "roof re").matches[0]?.name ?? "", /roof/i);
  assert.equal(searchOfficialTemplates(officialTemplates, "  landscape — project estimate ").matches[0]?.id, "TPL-LAND-002");
});

test("Resolves approved regional and business vocabulary with stable relevance", () => {
  const examples = {
    "rubbish removal": ["TPL-JUNK-001", "TPL-JUNK-002"],
    aircon: ["TPL-HVAC-001", "TPL-HVAC-002"],
    faucet: ["TPL-PLUMB-001", "TPL-PLUMB-002"],
    plumber: ["TPL-PLUMB-001", "TPL-PLUMB-002"],
    electrician: ["TPL-ELEC-001", "TPL-ELEC-002"],
    shingle: ["TPL-ROOF-001", "TPL-ROOF-002"],
    "roof repair": ["TPL-ROOF-001", "TPL-ROOF-002"],
    logistics: ["TPL-DEL-001", "TPL-DEL-002"],
    housekeeping: ["TPL-CLN-001", "TPL-CLN-002"],
    "packers and movers": ["TPL-MOVE-001", "TPL-MOVE-002"],
    marriage: ["TPL-EVT-002", "TPL-CAT-002", "TPL-EVENT-002"],
  };
  for (const [query, expected] of Object.entries(examples)) {
    const { matches, related } = searchOfficialTemplates(officialTemplates, query);
    assert.equal(matches[0]?.id, expected[0], query);
    assert.ok(matches.every(({ id }) => expected.includes(id)), query);
    assert.deepEqual(related, []);
  }
});

test("Recommends relevant corrections and returns a genuine empty result for unrelated searches", () => {
  for (const [query, industry] of [["photograpy", "TPL-EVT-001"], ["electrictian", "TPL-ELEC-001"]]) {
    const result = searchOfficialTemplates(officialTemplates, query);
    assert.deepEqual(result.matches, []);
    assert.ok(result.related.length > 0 && result.related.every(({ industryId }) => industryId === industry), query);
  }
  assert.equal(searchOfficialTemplates(officialTemplates, "property maintenance").related.length, 2);
  for (const query of ["dentistry", "quzxwv", "zx"]) {
    assert.deepEqual(searchOfficialTemplates(officialTemplates, query), { matches: [], related: [] });
  }
  assert.equal(matchesTemplateText("follow up", "Quarterly follow-up", "Maintenance"), true);
  assert.equal(matchesTemplateText("Maintenance", "Quarterly quote", "Maintenance"), true);
  assert.equal(matchesTemplateText("Specialist", "Quarterly quote", "Maintenance"), false);
});

test("House cleaning and house clean return both residential cleaning templates in catalogue order", () => {
  for (const query of ["house cleaning", "house clean"]) {
    const { matches, related } = searchOfficialTemplates(officialTemplates, query);
    assert.deepEqual(matches.map(({ id }) => id), ["TPL-CLN-001", "TPL-CLN-002"], query);
    assert.deepEqual(related, []);
  }
});

test("Phase 3 catalogue search keeps partial, typo and unrelated results distinct", () => {
  const { cards } = builtInCatalogue;
  assert.equal(searchOfficialTemplates(cards, "car detail").matches[0]?.id, "TPL-AUT-001");
  const typo = searchOfficialTemplates(cards, "cleening");
  assert.equal(typo.related[0]?.id, "TPL-CLN-001");
  assert.deepEqual(typo.matches, []);
  for (const query of ["zzzznonexistent999", "quantum nuclear reactor"]) {
    assert.deepEqual(searchOfficialTemplates(cards, query), { matches: [], related: [] });
  }
  for (const [query, id] of [["hou cleanign", "TPL-CLN-001"], ["detaling inter", "TPL-AUT-002"],
    ["weddi photogaphy", "TPL-EVT-002"], ["cera coatnig", "TPL-CER-001"]]) {
    const result = searchOfficialTemplates(cards, query);
    assert.deepEqual(result.matches, [], query);
    assert.equal(result.related[0]?.id, id, query);
  }
});
