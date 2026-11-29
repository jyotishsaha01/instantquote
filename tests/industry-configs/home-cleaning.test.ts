/**
 * Phase 3.6 — Home Cleaning industry config: pricing fixtures
 *
 * References: F36-26 (independent expected pricing fixtures per released industry)
 *             Section 2.4 (3.1 cleaning verification fixture — reused here)
 *             F31-21 (automated per-rule, combined, boundary, rounding tests)
 *
 * Each fixture is independently calculated from first principles (integer-cent arithmetic).
 * Expected values are derived below, not from the engine output.
 * Tests use the same calculate() engine as production (F31-12).
 *
 * Pricing rates (cents) used throughout — must match home-cleaning.ts exactly:
 *   base            =  5_000  ($50.00)
 *   bedroom         =  2_500  ($25.00/room)   — quantity field
 *   bathroom        =  2_000  ($20.00/room)   — quantity field
 *   deep_clean      =  4_500  ($45.00)        — select option surcharge
 *   oven_cleaning   =  3_000  ($30.00)        — checkbox add-on
 *   window_cleaning =  4_000  ($40.00)        — checkbox add-on
 *   minimum         = 10_000  ($100.00)
 *   surcharge       =      0  (default)
 *   discount        =      0  (default; weekly −15% requires owner to set pricing.discount = 1500)
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FIXTURE 1: 1 bedroom, 1 bathroom, standard, one-time — hits minimum
 *   Subtotal = 5_000 + 1×2_500 + 1×2_000 + 0 (standard) = 9_500
 *   No surcharge, no discount → adjusted = 9_500
 *   Minimum = 10_000 > 9_500 → total = 10_000  ($100.00)
 *
 * FIXTURE 2: 3 bedrooms, 2 bathrooms, deep clean, oven add-on, one-time
 *   Subtotal = 5_000 + 3×2_500 + 2×2_000 + 4_500 (deep) + 3_000 (oven)
 *            = 5_000 + 7_500 + 4_000 + 4_500 + 3_000
 *            = 24_000
 *   No surcharge, no discount → adjusted = 24_000
 *   Minimum = 10_000 < 24_000 → total = 24_000  ($240.00)
 *
 * FIXTURE 3: 3 bedrooms, 2 bathrooms, deep clean, windows add-on, weekly (−15%)
 *   Subtotal = 5_000 + 3×2_500 + 2×2_000 + 4_500 (deep) + 4_000 (windows)
 *            = 5_000 + 7_500 + 4_000 + 4_500 + 4_000
 *            = 25_000
 *   discount = 1_500 basis points (15.00%)  — owner sets quote.pricing.discount = 1500
 *   Engine BigInt path:
 *     surcharge factor = 10_000 + 0      = 10_000  (no surcharge)
 *     discount  factor = 10_000 − 1_500  =  8_500
 *     denominator      = 100_000_000
 *     numerator        = 25_000 × 10_000 × 8_500 = 2_125_000_000_000
 *     raw              = (2_125_000_000_000 + 50_000_000) / 100_000_000 = 21_250  (exact, no rounding needed)
 *   Minimum = 10_000 < 21_250 → total = 21_250  ($212.50)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import assert from "node:assert/strict";
import { test }      from "node:test";
import { calculate } from "../../src/domain/quote.ts";
import {
  homeCleaning,
  homeCleaning_sampleAnswers,
} from "../../src/domain/industry-configs/home-cleaning.ts";

// ─── helpers ────────────────────────────────────────────────────────────────

/** Deep-clone the shared homeCleaning config so each test is fully independent. */
function cloneConfig() {
  return structuredClone(homeCleaning);
}

// ─── Fixture 1: 1 bed / 1 bath / standard / one-time → minimum applies ───────
test("F36-26 fixture 1: 1 bedroom + 1 bathroom + standard, hits minimum $100.00", () => {
  const quote = cloneConfig();
  // Pricing defaults: base 5_000, minimum 10_000, surcharge 0, discount 0
  const answers = {
    bedrooms:        "1",
    bathrooms:       "1",
    cleaning_type:   "standard",
    frequency:       "one_time",
    oven_cleaning:   false,
    window_cleaning: false,
  };

  // Expected derivation (independent):
  //   base 5_000 + 1×2_500 + 1×2_000 + 0 = 9_500 < minimum 10_000 → 10_000
  const { total, lines } = calculate(quote, answers);

  assert.equal(total, 10_000, "total should be minimum $100.00 when subtotal $95.00 < minimum");

  // Line sum must reconcile to total (F31-07, F31-04)
  assert.equal(
    lines.reduce((s, l) => s + l.cents, 0),
    total,
    "line items must sum to total",
  );
});

// ─── Fixture 2: 3 bed / 2 bath / deep / oven add-on → $240.00 ────────────────
test("F36-26 fixture 2: 3 bedrooms + 2 bathrooms + deep clean + oven → $240.00", () => {
  const quote = cloneConfig();
  const answers = {
    bedrooms:        "3",
    bathrooms:       "2",
    cleaning_type:   "deep",
    frequency:       "one_time",
    oven_cleaning:   true,
    window_cleaning: false,
  };

  // Expected derivation (independent):
  //   5_000 + 3×2_500 + 2×2_000 + 4_500 (deep) + 3_000 (oven) = 24_000
  //   no surcharge/discount → 24_000 > minimum 10_000 → 24_000
  const { total, lines } = calculate(quote, answers);

  assert.equal(total, 24_000, "total should be $240.00");
  assert.equal(
    lines.reduce((s, l) => s + l.cents, 0),
    total,
    "line items must sum to total",
  );
});

// ─── Fixture 3: 3 bed / 2 bath / deep / windows / weekly −15% → $212.50 ──────
test("F36-26 fixture 3: 3 bedrooms + 2 bathrooms + deep + windows + 15% weekly discount → $212.50", () => {
  const quote = cloneConfig();
  // Owner configures weekly discount as −15% (1500 basis points) on pricing.discount
  quote.pricing.discount = 1_500;

  const answers = {
    bedrooms:        "3",
    bathrooms:       "2",
    cleaning_type:   "deep",
    frequency:       "weekly",
    oven_cleaning:   false,
    window_cleaning: true,
  };

  // Expected derivation (independent):
  //   subtotal = 5_000 + 7_500 + 4_000 + 4_500 + 4_000 = 25_000
  //   surcharge factor = 10_000 (no surcharge)
  //   discount  factor = 8_500  (15% off)
  //   adjusted = round_half_up(25_000 × 10_000 × 8_500 / 100_000_000)
  //            = round_half_up(21_250.0) = 21_250  (exact, no fractional half-cent)
  //   21_250 > minimum 10_000 → total = 21_250
  const { total, lines } = calculate(quote, answers);

  assert.equal(total, 21_250, "total should be $212.50 after 15% weekly discount");
  assert.equal(
    lines.reduce((s, l) => s + l.cents, 0),
    total,
    "line items must sum to total",
  );
});

// ─── Default sample answers produce a valid, positive result ─────────────────
test("F36-15 sample answers produce a valid non-negative result above minimum", () => {
  const quote = cloneConfig();
  const { total } = calculate(quote, homeCleaning_sampleAnswers);

  // 2 bed + 1 bath + standard + one-time = 5_000+5_000+2_000 = 12_000 ≥ minimum 10_000
  assert.equal(total, 12_000, "sample (2 bed, 1 bath, standard) should be $120.00");
  assert.ok(total >= quote.pricing.minimum, "result must meet or exceed minimum");
});

// ─── Minimum enforced: fully zeroed fields still return minimum ───────────────
test("F31-21/PC11 minimum: zero quantities still yield minimum $100.00", () => {
  const quote = cloneConfig();
  const answers = {
    bedrooms:        "0",
    bathrooms:       "0",
    cleaning_type:   "standard",
    frequency:       "one_time",
    oven_cleaning:   false,
    window_cleaning: false,
  };
  // base 5_000 + 0 + 0 = 5_000 < minimum 10_000 → total must be 10_000
  const { total } = calculate(quote, answers);
  assert.equal(total, 10_000, "minimum must apply even when all quantities are zero");
});

// ─── Invalid / tampered answer values are safely ignored ─────────────────────
test("F31-14 invalid answers are ignored; engine falls back to minimum", () => {
  const quote = cloneConfig();
  const answers = {
    bedrooms:        "-5",        // negative — rejected by engine /^\d{1,3}$/ regex
    bathrooms:       "abc",       // non-numeric — rejected
    cleaning_type:   "unknown",   // unknown option — no match, no charge
    frequency:       "unknown",
    oven_cleaning:   "yes" as unknown as boolean, // wrong type — checkbox expects boolean true
    window_cleaning: false,
  };
  // Only base 5_000 contributes; 5_000 < minimum 10_000 → total = 10_000
  const { total } = calculate(quote, answers as Record<string, string | boolean>);
  assert.equal(total, 10_000, "tampered/invalid answers must not inflate the total beyond minimum");
});
