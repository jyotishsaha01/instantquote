"use client";

import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { BrandIcon } from "../components/ui";
import type { Quote } from "../domain/quote";

const swatches = ["#225642", "#214e75", "#69448d", "#a94533", "#876227", "#26322d"];

export function BrandEditor({ quote, onChange, onLogoFile }: { quote: Quote; onChange: (patch: Partial<Quote>) => void; onLogoFile?: (file: File | null) => void }) {
  const [error, setError] = useState("");

  function selectLogo(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 256_000) {
      setError("Choose a PNG, JPG or WebP image under 250 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const result = reader.result;
      const image = new Image();
      image.onload = () => { onLogoFile?.(file); onChange({ logo: result }); setError(""); };
      image.onerror = () => setError("That image couldn’t be opened.");
      image.src = result;
    };
    reader.onerror = () => setError("That image couldn’t be opened.");
    reader.readAsDataURL(file);
  }

  return <div className="brand-editor">
    <label className="input-field"><span>Business name</span><input maxLength={70} required value={quote.business} onChange={(event) => onChange({ business: event.target.value })} /></label>
    <div className="input-field">
      <span id="logo-label">Business logo</span>
      <div className="logo-row" role="group" aria-labelledby="logo-label">
        <BrandIcon logo={quote.logo} color={quote.color} business={quote.business} />
        <label className="button button-outline upload-button">
          <ImagePlus size={16} /> Upload logo
          <input type="file" aria-label="Upload logo" accept="image/png,image/jpeg,image/webp" onChange={(event) => { selectLogo(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {quote.logo && <button className="icon-button" type="button" aria-label="Remove logo" onClick={() => { onLogoFile?.(null); onChange({ logo: "" }); }}><X size={16} /></button>}
      </div>
      {error ? <small className="field-error" role="alert">{error}</small> : <small>PNG, JPG or WebP up to 250 KB</small>}
    </div>
    <div className="input-field">
      <span id="color-label">Brand colour</span>
      <div className="color-row" role="group" aria-labelledby="color-label">
        {swatches.map((color) => <button type="button" aria-label={`Use ${color} brand colour`} aria-pressed={quote.color === color}
          className="swatch" key={color} style={{ backgroundColor: color }} onClick={() => onChange({ color })} />)}
        <input className="color-picker" aria-label="Custom brand colour" type="color" value={quote.color} onChange={(event) => onChange({ color: event.target.value })} />
        <code>{quote.color.toUpperCase()}</code>
      </div>
    </div>
  </div>;
}
