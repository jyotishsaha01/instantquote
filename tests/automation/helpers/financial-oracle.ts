/**
 * Independent financial calculation and deterministic PRNG utilities for Phase 4 QA.
 * Intentionally decoupled from application pricing code under `src/` so test assertions
 * verify server calculations against an independent mathematical oracle.
 */

export const DEFAULT_PHASE4_SEED = 412;

export interface OracleLineItem {
  label: string;
  quantity: number;
  unitCents: number;
}

export interface OracleQuotationTotals {
  subtotalCents: number;
  discountCents: number;
  taxableCents: number;
  taxCents: number;
  totalCents: number;
}

export interface OracleAnalyticsSnapshot {
  views: number;
  enquiries: number;
  acceptances: number;
  enquiryRatePercent: number | null;
  acceptanceRatePercent: number | null;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible monkey, chaos, and randomized tests.
 */
export function createSeededPrng(seed = DEFAULT_PHASE4_SEED): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickSeeded<T>(rng: () => number, items: readonly T[]): T {
  if (!items.length) {
    throw new Error("Cannot sample from an empty array.");
  }
  const index = Math.floor(rng() * items.length);
  return items[Math.min(index, items.length - 1)];
}

export function roundHalfUp(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    throw new Error(`Invalid denominator for roundHalfUp: ${denominator}`);
  }
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
}

export function applyPercentageCents(baseCents: number, basisPointsPercent: number): number {
  // basisPointsPercent: e.g. 10 -> 10%, 25 -> 25%, 12.5 -> 12.5%
  return Math.round((baseCents * basisPointsPercent) / 100);
}

/**
 * Independently verifies fixed-point integer cent totals for manual / revised quotations.
 * Golden fixtures (§14.6):
 *   Signature ($1,499) + Cinematic film ($650) + Album ($200) = $2,349 (234,900 cents)
 *   10% discount => $234.90 (23,490 cents) off => $2,114.10 (211,410 cents)
 *   25% on $1,999 (199,900 cents) => $499.75 (49,975 cents)
 */
export function calculateItemizedQuotation(input: {
  items: readonly OracleLineItem[];
  discountCents?: number;
  discountPercent?: number;
  taxCents?: number;
  taxPercent?: number;
}): OracleQuotationTotals {
  let subtotalCents = 0;
  for (const item of input.items) {
    if (!Number.isInteger(item.unitCents) || item.quantity < 0) {
      throw new Error(`Invalid oracle line item: ${JSON.stringify(item)}`);
    }
    subtotalCents += Math.round(item.quantity * item.unitCents);
  }

  let discountCents = input.discountCents ?? 0;
  if (input.discountPercent !== undefined) {
    discountCents += Math.round((subtotalCents * input.discountPercent) / 100);
  }
  discountCents = Math.min(Math.max(0, discountCents), subtotalCents);

  const taxableCents = Math.max(0, subtotalCents - discountCents);
  let taxCents = input.taxCents ?? 0;
  if (input.taxPercent !== undefined) {
    taxCents += Math.round((taxableCents * input.taxPercent) / 100);
  }
  taxCents = Math.max(0, taxCents);

  return {
    subtotalCents,
    discountCents,
    taxableCents,
    taxCents,
    totalCents: taxableCents + taxCents,
  };
}

/**
 * Independent analytics rate reconciliation (§14.6):
 * 1,350 views / 187 enquiries / 74 acceptances => 13.9% enquiry rate (187 / 1350 = 13.8518..% -> 13.9%)
 */
export function calculateConversionRates(
  views: number,
  enquiries: number,
  acceptances: number,
): OracleAnalyticsSnapshot {
  const enquiryRatePercent = views > 0 ? Number(((enquiries / views) * 100).toFixed(1)) : null;
  const acceptanceRatePercent = enquiries > 0 ? Number(((acceptances / enquiries) * 100).toFixed(1)) : null;
  return {
    views,
    enquiries,
    acceptances,
    enquiryRatePercent,
    acceptanceRatePercent,
  };
}

export function formatUsdCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const remainder = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}$${dollars}.${remainder}`;
}
