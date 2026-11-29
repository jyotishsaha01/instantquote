"use client";

import { useId, useState } from "react";
import { minorDecimal, parseDecimal } from "../domain/currency";
import { maxCents } from "../domain/quote";

export function AmountInput({ label, value, change, max = maxCents, hint, digits = 2 }: {
  label: string; value: number; change: (value: number) => void; max?: number; hint?: string; digits?: number;
}) {
  const id = useId();
  const [input, setInput] = useState<string>();
  const raw = input ?? minorDecimal(value, digits);
  const amount = raw === "" ? 0 : parseDecimal(raw.startsWith(".") ? "0" + raw : raw, digits, max);
  return <label className="input-field"><span id={id}>{label}</span>
    <input aria-labelledby={id} aria-describedby={amount === null || hint ? id + "-hint" : undefined} inputMode="decimal" value={raw} aria-invalid={amount === null || undefined} maxLength={13}
      onChange={(event) => {
        const text = event.target.value;
        setInput(text);
        const parsed = text === "" ? 0 : parseDecimal(text.startsWith(".") ? "0" + text : text, digits, max);
        if (parsed !== null) change(parsed);
      }} onBlur={() => { if (amount !== null) setInput(undefined); }} />
    {amount === null ? <small id={id + "-hint"} role="alert">Enter a supported amount with up to {digits} decimal places. The last valid price is retained.</small>
      : hint && <small id={id + "-hint"}>{hint}</small>}
  </label>;
}
