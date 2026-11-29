"use client";

import { Plus, Trash2 } from "lucide-react";
import { currencyDigits, minorDecimal } from "../domain/currency";
import type { Currency } from "../domain/quote";
import { CatalogueItemPicker } from "./service-catalogue";
import { manualQuotationPrice, maxManualQuotationItems, parseManualPrice, type ManualQuotationPrice } from "../domain/manual-quotation";

export type QuotationPriceFields = {
  items: { key: string; label: string; quantity: string; unitPrice: string }[];
  discount: string; tax: string;
};
function priceText(cents: number, currency: Currency) {
  return cents ? minorDecimal(cents, currencyDigits[currency]) : "";
}

function itemFields(label = "", quantity = 1, unitCents = 0, currency: Currency = "USD") {
  return { key: crypto.randomUUID(), label, quantity: String(quantity), unitPrice: priceText(unitCents, currency) };
}

export function readQuotationPriceFields({ items, discount, tax }: QuotationPriceFields, currency: Currency = "USD") {
  return manualQuotationPrice({
    items: items.map(({ label, quantity, unitPrice }) => ({
      label, quantity: /^\d{1,4}$/.test(quantity) ? Number(quantity) : null, unitCents: parseManualPrice(unitPrice, currency),
    })),
    discountCents: parseManualPrice(discount, currency), taxCents: parseManualPrice(tax, currency),
  });
}

export function quotationPriceFields({ items, discountCents, taxCents }: ManualQuotationPrice, currency: Currency = "USD"): QuotationPriceFields {
  return { items: items.map(({ label, quantity, unitCents }) => itemFields(label, quantity, unitCents, currency)),
    discount: priceText(discountCents, currency), tax: priceText(taxCents, currency) };
}

export function QuotationPriceEditor({ value, onChange, catalogue }: {
  value: QuotationPriceFields; onChange: (value: QuotationPriceFields) => void;
  catalogue?: { url: string; currency: Currency };
}) {
  const setItems = (items: QuotationPriceFields["items"]) => onChange({ ...value, items });
  return <>
      <div className="space-y-3">
        <h3 className="font-semibold">Line items</h3>
        {value.items.map(({ key, ...item }, index) => {
          const update = (change: Partial<typeof item>) => setItems(value.items.map((line) =>
            line.key === key ? { ...line, ...change } : line));
          return <div key={key} className="grid items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,0.65fr)_minmax(0,1fr)_auto]">
            <label className="input-field"><span>Description</span><input aria-label={`Item ${index + 1} description`} maxLength={120}
              value={item.label} onChange={(event) => update({ label: event.target.value })} /></label>
            <label className="input-field"><span>Quantity</span><input aria-label={`Item ${index + 1} quantity`} inputMode="numeric"
              value={item.quantity} onChange={(event) => update({ quantity: event.target.value })} /></label>
            <label className="input-field"><span>Unit price</span><input aria-label={`Item ${index + 1} unit price`} inputMode="decimal"
              value={item.unitPrice} onChange={(event) => update({ unitPrice: event.target.value })} /></label>
            <button type="button" className="button button-quiet" aria-label={`Remove item ${index + 1}`}
              onClick={() => setItems(value.items.filter((line) => line.key !== key))}><Trash2 size={16} /></button>
          </div>;
        })}
        <div className="space-y-2">
          <button type="button" className="button button-outline" disabled={value.items.length >= maxManualQuotationItems}
            onClick={() => setItems([...value.items, itemFields()])}><Plus size={16} /> Add line item</button>
          {catalogue && value.items.length < maxManualQuotationItems && <CatalogueItemPicker {...catalogue} onPick={(service) => {
            const item = itemFields(service.name, 1, service.unitCents, catalogue.currency);
            const first = value.items[0];
            setItems(value.items.length === 1 && !first.label && !first.unitPrice ? [item] : [...value.items, item]);
          }} />}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="input-field"><span>Discount amount</span><input inputMode="decimal" value={value.discount}
          onChange={(event) => onChange({ ...value, discount: event.target.value })} /></label>
        <label className="input-field"><span>Tax amount</span><input inputMode="decimal" value={value.tax}
          onChange={(event) => onChange({ ...value, tax: event.target.value })} /></label>
      </div>
  </>;
}
