import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogueServiceChange, serviceCatalogueFilters } from "../src/domain/service-catalogue.ts";

test("catalogue service changes validate currencies, minor units, action and optimistic version", () => {
  const create = { action: "save", name: "  Garden service  ", currency: "AUD", unitCents: 2995, version: 0 };
  assert.deepEqual(catalogueServiceChange(create), { ...create, name: "Garden service" });
  assert.deepEqual(catalogueServiceChange({ action: "archive", version: 2 }),
    { action: "archive", version: 2, currency: null, name: null, unitCents: null });
  for (const change of [{ unitCents: 0.02 }, { currency: "ZZZ" }, { version: -1 }, { unitCents: -1 },
    { name: "\u0000" }, { unitCents: 100000001 }, { injected: true }]) assert.equal(catalogueServiceChange({ ...create, ...change }), null);
  assert.equal(catalogueServiceChange({ action: "restore", version: 0 }), null);
  assert.deepEqual(serviceCatalogueFilters(new URLSearchParams("status=active&currency=GBP&q=drain")),
    { status: "active", currency: "GBP", query: "drain", page: 1 });
  assert.equal(serviceCatalogueFilters(new URLSearchParams("page=0")), null);
});
