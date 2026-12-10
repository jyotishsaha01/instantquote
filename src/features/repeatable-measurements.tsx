"use client";

import { useId, useState } from "react";
import { groupPrefix, repeatRows, type LibraryRule } from "../domain/pricing-library";

export function RepeatableMeasurements({ rule, disabled, onChange, initial, invalid }: {
  rule: Extract<LibraryRule, { capability: "PC28" }>; disabled: boolean; onChange: (value: string) => void; initial?: string | boolean;
  invalid?: boolean;
}) {
  const helpId = useId();
  const [rows, setRows] = useState<{ id: string; length: string; width: string }[]>(() => repeatRows(initial, rule.max) ?? []);
  function update(next: typeof rows) {
    setRows(next);
    onChange(JSON.stringify(next));
  }
  return <fieldset className="space-y-3" disabled={disabled} data-estimate-field={groupPrefix + rule.id} aria-describedby={helpId}>
    <legend className="font-semibold">{rule.name}</legend>
    <p id={helpId} className={invalid ? "quote-field-error" : undefined} aria-live="polite">
      Enter {rule.min ? `${rule.min} to ${rule.max}` : `up to ${rule.max}`} items. {invalid
        ? "Fill in a length and width for each item, using up to three decimal places."
        : "Each item is priced separately."}
    </p>
    {rows.map((row, i) => <div className="input-grid" key={row.id}>
      {(["length","width"] as const).map((side) => <label className="input-field" key={side}>
        <span>{`Item ${i + 1} ${side} (${rule.inputUnit})`}</span>
        <input type="number" min={0} max={999} step=".001" required value={row[side]}
          onChange={(event) => update(rows.map((entry) => entry.id === row.id ? { ...row, [side]: event.target.value } : entry))} />
      </label>)}
      <button type="button" className="text-link" onClick={() => update(rows.filter((entry) => entry.id !== row.id))}>Remove item {i + 1}</button>
    </div>)}
    <button type="button" className="button button-outline" disabled={rows.length >= rule.max}
      onClick={() => update([...rows, { id: crypto.randomUUID(), length: "", width: "" }])}>Add measured item</button>
  </fieldset>;
}
