"use client";

import { useId } from "react";
import { brandButtons, brandFonts, type BrandTheme } from "../domain/branding";
export { BrandPreview } from "./quote-live-preview";

const colours = {
  primary: "Primary colour", secondary: "Secondary colour", background: "Background colour", text: "Text colour",
} as const;

export function BrandAppearance({ value, change, reset, resetLabel, includePrimary = true }: {
  value: BrandTheme; change: <K extends keyof BrandTheme>(key: K, value: BrandTheme[K]) => void;
  reset: () => void; resetLabel: string; includePrimary?: boolean;
}) {
  const fontId = useId();
  const buttonId = useId();
  const ctaId = useId();
  return <div className="brand-appearance">
    <div className="input-grid">
      {(Object.keys(colours) as (keyof typeof colours)[]).filter((key) => includePrimary || key !== "primary").map((key) =>
        <label key={key} className="input-field"><span>{colours[key]}</span><div className="color-row">
          <input className="color-picker" type="color" aria-label={colours[key]} value={value[key]}
            onChange={(event) => change(key, event.target.value)} />
          <code>{value[key].toUpperCase()}</code>
        </div></label>)}
      <div className="input-field"><label htmlFor={fontId}>Font</label><select id={fontId} value={value.font}
        onChange={(event) => change("font", event.target.value as BrandTheme["font"])}>
        {Object.entries(brandFonts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></div>
      <div className="input-field"><label htmlFor={buttonId}>Button style</label><select id={buttonId} value={value.button}
        onChange={(event) => change("button", event.target.value as BrandTheme["button"])}>
        {Object.entries(brandButtons).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></div>
      <div className="input-field"><label htmlFor={ctaId}>Enquiry button text</label>
        <input id={ctaId} maxLength={40} defaultValue={value.cta} key={value.cta}
          onBlur={(event) => {
            const cta = event.target.value.trim();
            if (cta && cta !== value.cta) change("cta", cta);
            else event.target.value = value.cta;
          }} />
      </div>
    </div>
    <button className="button button-outline" type="button" onClick={reset}>{resetLabel}</button>
  </div>;
}
