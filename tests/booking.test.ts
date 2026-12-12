import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingDefaults, bookingDetails, bookingPrefill, bookingSettings, bookingToday, formatBookingDate } from "../src/domain/booking.ts";

test("BR01–05 · booking settings are opt-in, use industry terminology and reject unknown fields", () => {
  const wedding = bookingDefaults({ title: "Wedding photography" });
  assert.deepEqual(wedding, { enabled: false, kind: "wedding", time: true, location: true, notes: true });
  assert.equal(bookingDefaults({ title: "Service", industry: "Plumbing" }).kind, "site");
  assert.equal(bookingDefaults({ title: "Service", industry: "Home cleaning" }).kind, "cleaning");
  assert.equal(bookingSettings({ ...wedding, requiresDeposit: true }), null);
  assert.equal(bookingSettings({ ...wedding, kind: "unknown" }), null);
});

test("BR04–07 · prefills intended future fields and validates date and bounded text", () => {
  const settings = bookingDefaults({ title: "Wedding photography" });
  const answers = [
    { fieldId: "start-date", label: "Old date", value: "2026-12-01", displayValue: "2026-12-01" },
    { fieldId: "date", label: "Wedding date", value: "2027-02-14", displayValue: "2027-02-14" },
    { fieldId: "wedding-venue", label: "Venue", value: "Rosewood Gardens", displayValue: "Rosewood Gardens" },
    { fieldId: "private", label: "Private note", value: "Do not carry forward", displayValue: "hidden" },
  ];
  const today = "2026-12-12";
  assert.deepEqual(bookingPrefill(settings, today, answers), { settings, today, preferredDate: "2027-02-14", preferredLocation: "Rosewood Gardens" });
  assert.equal(bookingPrefill({ ...settings, location: false }, today, answers).preferredLocation, undefined);
  const details = { date: "2028-02-29", time: "morning", location: " Rosewood Gardens ", notes: "Gate 2\r\nReception" };
  assert.deepEqual(bookingDetails(details), { ...details, location: "Rosewood Gardens", notes: "Gate 2\nReception" });
  assert.equal(bookingDetails({ ...details, date: "2027-02-29" }), null);
  assert.equal(bookingDetails({ ...details, time: "06:00" }), null);
  assert.equal(bookingDetails({ ...details, notes: "x".repeat(501) }), null);
  assert.equal(bookingDetails({ ...details, workspaceId: "another-tenant" }), null);
  assert.equal(bookingToday("Pacific/Kiritimati", new Date("2026-12-12T12:00:00Z")), "2026-12-13");
  assert.equal(bookingToday("America/New_York", new Date("2026-12-12T02:00:00Z")), "2026-12-11");
  assert.equal(formatBookingDate("2027-02-14", "en-US"), "February 14, 2027");
});
