import assert from "node:assert/strict";
import { test } from "node:test";
import { countryForTimeZone, timeZoneCountries, timeZonesForCountry } from "../src/domain/country-time-zones.ts";
import { formatWorkspaceTimestamp } from "../src/domain/workspace-timestamps.ts";

test("TC-GM05-01 country options contain compatible IANA zones and keep saved aliases", () => {
  assert.deepEqual(timeZonesForCountry("IN"), ["Asia/Kolkata"]);
  assert.ok(timeZonesForCountry("US").includes("America/Los_Angeles"));
  assert.ok(timeZonesForCountry("US").includes("America/New_York"));
  assert.ok(timeZonesForCountry("CA").includes("America/Toronto"));
  assert.ok(!timeZonesForCountry("US").includes("America/Toronto"));
  assert.equal(countryForTimeZone("Asia/Calcutta"), "IN");
  assert.equal(countryForTimeZone("US/Pacific"), "US");
  assert.equal(countryForTimeZone("UTC"), "");
  for (const { code } of timeZoneCountries) {
    for (const timeZone of timeZonesForCountry(code)) {
      assert.equal(countryForTimeZone(timeZone), code);
      assert.doesNotThrow(() => new Intl.DateTimeFormat("en", { timeZone }));
    }
  }
});

test("TC-GM04-01 the same UTC instant uses the workspace locale and local calendar date", () => {
  const timestamp = "2026-11-28T20:30:00Z";
  assert.equal(formatWorkspaceTimestamp(timestamp, { locale: "en-GB", timeZone: "Asia/Kolkata" }), "29 Nov 2026, 02:00 GMT+5:30");
  assert.equal(formatWorkspaceTimestamp(timestamp, { locale: "en-GB", timeZone: "UTC" }), "28 Nov 2026, 20:30 UTC");
  assert.equal(formatWorkspaceTimestamp(timestamp, { locale: "en-US", timeZone: "America/New_York" }), "Nov 28, 2026, 3:30 PM EST");
});

test("TC-GM31-01 timestamps follow spring-forward and distinguish repeated autumn times", () => {
  const settings = { locale: "en-GB", timeZone: "Europe/London" };
  assert.equal(formatWorkspaceTimestamp("2026-03-29T00:59:00Z", settings), "29 Mar 2026, 00:59 GMT");
  assert.equal(formatWorkspaceTimestamp("2026-03-29T01:00:00Z", settings), "29 Mar 2026, 02:00 BST");
  assert.equal(formatWorkspaceTimestamp("2026-10-25T00:30:00Z", settings), "25 Oct 2026, 01:30 BST");
  assert.equal(formatWorkspaceTimestamp("2026-10-25T01:30:00Z", settings), "25 Oct 2026, 01:30 GMT");
});
