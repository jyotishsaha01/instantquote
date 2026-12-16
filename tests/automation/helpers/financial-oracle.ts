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

export interface OraclePricingRule {
  id: string;
  name: string;
  direction: "charge" | "discount";
  mode: "fixed" | "percent" | "units";
  value: number;
  taxable?: boolean;
  quantity?: number;
  active?: boolean;
}

export interface OracleTaxRule {
  id: string;
  name: string;
  mode: "inclusive" | "exclusive" | "fixed";
  value: number;
  active?: boolean;
}

export interface OracleConfiguredResult {
  outcome: "exact" | "range" | "manual";
  subtotalCents: number;
  surchargeCents: number;
  discountCents: number;
  minimumAdjustmentCents: number;
  taxAddedCents: number;
  taxIncludedCents: number;
  totalCents: number | null;
  upperCents: number | null;
}

function roundBigHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Independent BigInt half-up financial oracle covering Stage 3.1/4.2 configurable pricing
 * semantics: quantity × rate (milli-units / 1000), fixed/percent rules, surcharge (bps),
 * minimum floor, exclusive/inclusive/fixed taxes, exact/range/manual outcomes.
 */
export function calculateConfiguredQuoteOracle(input: {
  baseCents: number;
  minimumCents?: number;
  surchargeBps?: number;
  outcome?: "exact" | "range" | "manual";
  rangeAllowanceCents?: number;
  lineItems?: readonly { cents: number; taxable?: boolean }[];
  rules?: readonly OraclePricingRule[];
  taxes?: readonly OracleTaxRule[];
}): OracleConfiguredResult {
  const outcome = input.outcome ?? "exact";
  if (outcome === "manual") {
    return {
      outcome: "manual",
      subtotalCents: 0,
      surchargeCents: 0,
      discountCents: 0,
      minimumAdjustmentCents: 0,
      taxAddedCents: 0,
      taxIncludedCents: 0,
      totalCents: null,
      upperCents: null,
    };
  }

  const BPS = 10_000n;
  const THOUSAND = 1000n;
  let gross = BigInt(input.baseCents);
  let taxable = BigInt(input.baseCents);

  for (const item of input.lineItems ?? []) {
    const c = BigInt(item.cents);
    gross += c;
    if (item.taxable !== false) taxable += c;
  }

  const activeRules = (input.rules ?? []).filter((r) => r.active !== false);
  for (const r of activeRules) {
    if (r.direction !== "charge" || r.mode === "percent") continue;
    const val = BigInt(r.value);
    const charge = r.mode === "units" ? roundBigHalfUp(val * BigInt(r.quantity ?? 0), THOUSAND) : val;
    gross += charge;
    if (r.taxable !== false) taxable += charge;
  }

  const subtotal = gross;
  const baseSurcharge = input.surchargeBps ? roundBigHalfUp(subtotal * BigInt(input.surchargeBps), BPS) : 0n;
  gross += baseSurcharge;
  taxable += baseSurcharge;

  let pctChargeTotal = 0n;
  for (const r of activeRules) {
    if (r.direction !== "charge" || r.mode !== "percent") continue;
    const c = roundBigHalfUp(subtotal * BigInt(r.value), BPS);
    gross += c;
    pctChargeTotal += c;
    if (r.taxable !== false) taxable += c;
  }

  let discountTotal = 0n;
  const applyDiscount = (raw: bigint) => {
    const bounded = raw > gross ? gross : raw;
    if (bounded <= 0n) return;
    taxable -= gross > 0n ? roundBigHalfUp(taxable * bounded, gross) : 0n;
    gross -= bounded;
    discountTotal += bounded;
  };

  for (const r of activeRules) {
    if (r.direction === "discount" && r.mode === "fixed") applyDiscount(BigInt(r.value));
  }
  for (const r of activeRules) {
    if (r.direction !== "discount" || r.mode !== "percent") continue;
    const retainedPrice = roundBigHalfUp(gross * (BPS - BigInt(r.value)), BPS);
    applyDiscount(gross - retainedPrice);
  }

  let minimumAdjustment = 0n;
  if (input.minimumCents && BigInt(input.minimumCents) > gross) {
    minimumAdjustment = BigInt(input.minimumCents) - gross;
    taxable += minimumAdjustment;
    gross = BigInt(input.minimumCents);
  }

  const activeTaxes = (input.taxes ?? []).filter((t) => t.active !== false);
  const includedRate = activeTaxes.filter((tax) => tax.mode === "inclusive")
    .reduce((sum, tax) => sum + BigInt(tax.value), 0n);
  const netOfIncludedTax = (amount: bigint) => roundBigHalfUp(amount * BPS, BPS + includedRate);
  const addedTaxes = (amount: bigint) => activeTaxes.reduce((sum, tax) => {
    if (tax.mode === "inclusive") return sum;
    if (tax.mode === "exclusive") return sum + roundBigHalfUp(netOfIncludedTax(amount) * BigInt(tax.value), BPS);
    return sum + (amount > 0n ? BigInt(tax.value) : 0n);
  }, 0n);
  const taxIncluded = taxable - netOfIncludedTax(taxable);
  const taxAdded = addedTaxes(taxable);
  const total = gross + taxAdded;
  const allowance = BigInt(input.rangeAllowanceCents ?? 0);
  const upper = outcome === "range" ? gross + allowance + addedTaxes(taxable + allowance) : null;

  return {
    outcome,
    subtotalCents: Number(subtotal),
    surchargeCents: Number(baseSurcharge + pctChargeTotal),
    discountCents: Number(discountTotal),
    minimumAdjustmentCents: Number(minimumAdjustment),
    taxAddedCents: Number(taxAdded),
    taxIncludedCents: Number(taxIncluded),
    totalCents: Number(total),
    upperCents: upper === null ? null : Number(upper),
  };
}
