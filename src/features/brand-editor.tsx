"use client";

import { useId, useState, type ReactNode } from "react";
import { ImagePlus, X } from "lucide-react";
import { BrandIcon } from "../components/ui";
import { brandImageFormats, brandImages } from "../domain/branding";
import type { Quote } from "../domain/quote";

const swatches = ["#225642", "#214e75", "#69448d", "#a94533", "#876227", "#26322d"];

function BrandImage({ kind, preview, hasImage, change }: {
  kind: "logo" | "cover"; preview?: ReactNode; hasImage: boolean; change: (url: string, file: File | null) => void;
}) {
  const [error, setError] = useState("");
  const labelId = useId();
  const label = kind === "logo" ? "logo" : "cover image";
  const { inputBytes, displayLimit } = brandImages[kind];

  function select(file?: File) {
    if (!file) return;
    if (!brandImageFormats.some((type) => type === file.type) || file.size > inputBytes) {
      setError("Choose a PNG, JPG or WebP image up to " + displayLimit + ".");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const result = reader.result;
      const image = new Image();
      image.onload = () => { change(result, file); setError(""); };
      image.onerror = () => setError("That image couldn’t be opened.");
      image.src = result;
    };
    reader.onerror = () => setError("That image couldn’t be opened.");
    reader.readAsDataURL(file);
  }

  return <div className="input-field">
    <span id={labelId}>{kind === "logo" ? "Business logo" : "Cover image"}</span>
    {kind === "cover" && preview}
    <div className="logo-row" role="group" aria-labelledby={labelId}>
      {kind === "logo" && preview}
      <label className="button button-outline upload-button">
        <ImagePlus size={16} /> Upload {label}
        <input type="file" aria-label={"Upload " + label} accept={brandImageFormats.join(",")}
          onChange={(event) => { select(event.target.files?.[0]); event.target.value = ""; }} />
      </label>
      {hasImage && <button className="icon-button" type="button" aria-label={"Remove " + label}
        onClick={() => { change("", null); setError(""); }}><X size={16} /></button>}
    </div>
    {error ? <small className="field-error" role="alert">{error}</small> : <small>PNG, JPG or WebP up to {displayLimit}</small>}
  </div>;
}

export function BrandEditor({ quote, onChange, onLogoFile, onCoverFile }: {
  quote: Quote; onChange: (patch: Partial<Quote>) => void;
  onLogoFile?: (file: File | null) => void; onCoverFile?: (file: File | null) => void;
}) {
  const colourId = useId();
  return <div className="brand-editor">
    <label className="input-field"><span>Business name</span><input maxLength={70} required value={quote.business} onChange={(event) => onChange({ business: event.target.value })} /></label>
    <BrandImage kind="logo" hasImage={Boolean(quote.logo)}
      preview={<BrandIcon logo={quote.logo} color={quote.color} business={quote.business} />}
      change={(logo, file) => { onLogoFile?.(file); onChange({ logo }); }} />
    {onCoverFile && <BrandImage kind="cover" hasImage={Boolean(quote.cover)}
      preview={quote.cover && <img src={quote.cover} className="brand-cover" alt="" />}
      change={(cover, file) => { onCoverFile(file); onChange({ cover }); }} />}
    <div className="input-field">
      <span id={colourId}>Primary colour</span>
      <div className="color-row" role="group" aria-labelledby={colourId}>
        {swatches.map((color) => <button type="button" aria-label={`Use ${color} brand colour`} aria-pressed={quote.color === color}
          className="swatch" key={color} style={{ backgroundColor: color }} onClick={() => onChange({ color })} />)}
        <input className="color-picker" aria-label="Custom brand colour" type="color" value={quote.color} onChange={(event) => onChange({ color: event.target.value })} />
        <code>{quote.color.toUpperCase()}</code>
      </div>
    </div>
  </div>;
}
