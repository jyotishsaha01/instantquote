import type { BrandTheme } from "./branding.ts";

export type FieldKind = "quantity" | "select" | "checkbox" | "text";
export type Option = { id: string; label: string; cents: number };
export type Field = {
  id: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  rate: number;
  options: Option[];
};
export type Answers = Record<string, string | boolean>;
export type Pricing = { base: number; minimum: number; surcharge: number; discount: number };
export type Currency = "USD" | "GBP" | "EUR" | "AUD";
export type Quote = {
  industry: string;
  title: string;
  business: string;
  color: string;
  logo: string;
  branding?: BrandTheme;
  cover?: string;
  description?: string;
  currency: Currency;
  fields: Field[];
  pricing: Pricing;
};
export type Line = { label: string; cents: number };

export const maxCents = 100_000_000;

export function amount(raw: string, max = maxCents) {
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(raw)) return 0;
  const [whole, fraction = ""] = raw.split(".");
  return Math.min(max, Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
}

export function money(cents: number, currency: Currency) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export function calculate(quote: Quote, answers: Answers) {
  const lines: Line[] = [{ label: "Base price", cents: quote.pricing.base }];
  for (const field of quote.fields) {
    const answer = answers[field.id];
    if (field.kind === "quantity" && typeof answer === "string" && /^\d{1,3}$/.test(answer)) {
      const quantity = Number(answer);
      if (quantity > 0) lines.push({ label: `${field.label} × ${quantity}`, cents: quantity * field.rate });
    }
    if (field.kind === "checkbox" && answer === true) {
      lines.push({ label: field.label, cents: field.rate });
    }
    if (field.kind === "select") {
      const option = field.options.find((entry) => entry.id === answer);
      if (option) lines.push({ label: option.label, cents: option.cents });
    }
  }
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  // Carry the two percentage operations at full precision until the final rounding.
  const adjustmentDenominator = 100_000_000n;
  const surcharge = BigInt(subtotal) * BigInt(10_000 + quote.pricing.surcharge);
  const discounted = surcharge * BigInt(10_000 - quote.pricing.discount);
  const adjusted = Number((discounted + adjustmentDenominator / 2n) / adjustmentDenominator);
  if (adjusted !== subtotal) lines.push({ label: "Pricing adjustments", cents: adjusted - subtotal });
  if (quote.pricing.minimum > adjusted) {
    lines.push({ label: "Minimum charge adjustment", cents: quote.pricing.minimum - adjusted });
  }
  return { total: Math.max(adjusted, quote.pricing.minimum), lines };
}

export function defaultAnswers(fields: Field[]): Answers {
  return Object.fromEntries(fields.map((field) => [
    field.id,
    field.kind === "quantity" ? "1" : field.kind === "select" ? field.options[0]?.id ?? "" : field.kind === "checkbox" ? false : "",
  ]));
}
