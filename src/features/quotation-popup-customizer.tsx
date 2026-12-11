"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { defaultQuotationPopup, quotationMonogram, quotationPopupColors, resolveQuotationPopup, type QuotationPopupPreview,
  type QuotationPopupSettings, type WidgetMode } from "../domain/quotation-popup";
import { eleanorLucas } from "../domain/industry-configs/wedding-photography";
import type { WebsiteInstallation } from "../domain/website-integration";

function html(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function previewDocument(origin: string, hosted: string, brand: QuotationPopupPreview) {
  const choices = html(JSON.stringify(resolveQuotationPopup(defaultQuotationPopup, brand.color)));
  const image = brand.image
    ? `<img class="site-photo" src="${html(brand.smallImage || brand.image)}"${brand.smallImage ? ` srcset="${html(brand.smallImage)} 640w, ${html(brand.image)} 1360w" sizes="100vw"` : ""} alt="">` : "";
  const logo = brand.logo ? `<img class="site-logo" src="${html(brand.logo)}" alt="">`
    : brand.editorial ? `<span class="site-monogram" aria-hidden="true">${html(quotationMonogram(brand.business))}</span>` : "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="${origin}/widgets/quotation.css">
    <style>
      *{box-sizing:border-box}body{margin:0;background:${brand.background};color:${brand.ink};font-family:system-ui,sans-serif}
      .site-header{display:grid;justify-items:center;gap:7px;padding:16px 12px;text-align:center}
      .site-header strong{font-size:.86rem;letter-spacing:.16em;text-transform:uppercase;font-weight:600}
      .site-logo{width:46px;height:46px;object-fit:contain}
      .site-monogram{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;border:1px solid #927450;outline:1px solid #927450;outline-offset:-5px;font:500 1rem Georgia,serif}
      .site-photo{display:block;object-fit:cover;object-position:50% 46%;width:100%;height:clamp(145px,34vw,285px)}
      .site-main{text-align:center;padding:22px 18px max(5rem,14vh)}
      .site-main h1{font-size:clamp(1.65rem,5vw,2.65rem);line-height:1.04;font-weight:500;margin:0 0 10px;text-wrap:balance}
      .site-main p{margin:0 auto 16px;max-width:39ch;font-size:.88rem;line-height:1.45}
      body[data-editorial="true"] .site-main h1{font-family:Georgia,serif}
      .site-cta{display:inline-block;padding:.7rem 1rem;border-radius:999px;background:${brand.color};color:${resolveQuotationPopup(defaultQuotationPopup, brand.color).ink};font-weight:640;text-decoration:none}
    </style>
    <body data-editorial="${brand.editorial}"><header class="site-header">${logo}<strong>${html(brand.business)}</strong></header>
    ${image}<main class="site-main"><h1>${html(brand.editorial ? eleanorLucas.headline : brand.title)}</h1>
      ${brand.description ? `<p>${html(brand.editorial && brand.description === eleanorLucas.tagline ? eleanorLucas.introduction : brand.description)}</p>` : ""}
      <a class="site-cta" href="${origin}${html(hosted)}">Get an instant quote</a>
      <div data-instantquote-widget="preview" data-instantquote-title="${html(brand.title)}" data-instantquote-options="${choices}">
        <a href="${origin}${html(hosted)}" hidden>Open quotation</a>
      </div></main><script src="${origin}/widgets/quotation.js" defer></script></body></html>`;
}

export function QuotationPopupCustomizer({ origin, hosted, brand, installation, busy, onSave }: {
  origin: string; hosted: string; brand: QuotationPopupPreview; installation: WebsiteInstallation | null; busy: boolean;
  onSave: (mode: WidgetMode, settings: QuotationPopupSettings) => Promise<void>;
}) {
  const [mode, setMode] = useState<WidgetMode>(installation?.widget_mode ?? "inline");
  const [options, setOptions] = useState(installation?.popup_settings ?? defaultQuotationPopup);
  const [device, setDevice] = useState<"mobile" | "desktop">("desktop");
  const [feedback, setFeedback] = useState("");
  const preview = useRef<HTMLIFrameElement>(null);
  const content = useMemo(() => origin ? previewDocument(origin, hosted, brand) : "", [brand, hosted, origin]);
  function set<K extends keyof QuotationPopupSettings>(key: K, value: QuotationPopupSettings[K]) {
    setFeedback("");
    setOptions((current) => ({ ...current, [key]: value }));
  }
  function updatePreview() {
    const root = preview.current?.contentDocument?.querySelector<HTMLElement>('[data-instantquote-widget="preview"]');
    if (root) root.dataset.instantquoteOptions = JSON.stringify(resolveQuotationPopup({
      ...options, label: options.label.trim() || defaultQuotationPopup.label,
    }, brand.color));
  }
  useEffect(updatePreview, [options, brand.color, mode]);
  const saved = installation?.popup_settings ?? defaultQuotationPopup;
  const optionKeys = Object.keys(defaultQuotationPopup) as (keyof typeof defaultQuotationPopup)[];
  const changed = installation?.widget_mode !== mode || optionKeys.some((key) => saved[key] !== options[key]);

  return <div className="integration-popup-settings">
    <fieldset className="popup-segments"><legend>Display mode</legend>
      {(["inline", "popup"] as const).map((entry) => <label key={entry}>
        <input type="radio" name="display-mode" checked={mode === entry} disabled={busy} onChange={() => { setMode(entry); setFeedback(""); }} />
        <span>{entry === "inline" ? "Inline" : "Popup"}</span></label>)}
    </fieldset>
    {mode === "popup" && <>
      <p className="muted">The quotation opens when a visitor clicks. You can also link an existing website button to your hosted quotation.</p>
      <details className="integration-advanced quotation-popup-customize">
        <summary>Customize your quotation button</summary>
        <div className="popup-options">
          <label className="input-field"><span>Button text</span>
            <input value={options.label} onChange={(event) => set("label", event.target.value)} maxLength={40} required /></label>
          <fieldset className="popup-colours"><legend>Button colour</legend>
            <label title="Use brand colour"><input type="radio" name="popup-colour" checked={options.color === null} onChange={() => set("color", null)} />
              <span style={{ background: brand.color }} aria-hidden="true" /><small>Brand</small></label>
            {quotationPopupColors.map(([name, color]) => <label key={color} title={name}>
              <input type="radio" name="popup-colour" checked={options.color === color} onChange={() => set("color", color)} />
              <span style={{ background: color }} aria-hidden="true" /><span className="sr-only">{name}</span></label>)}
          </fieldset>
          <fieldset className="popup-segments"><legend>Button style</legend>
            {([["text", "Text"], ["icon", "Icon"], ["both", "Icon + text"]] as const).map(([value, label]) => <label key={value}>
              <input type="radio" name="popup-style" checked={options.style === value} onChange={() => set("style", value)} /><span>{label}</span>
            </label>)}
          </fieldset>
          <label className="check-field"><input type="checkbox" checked={options.floating} onChange={(event) => set("floating", event.target.checked)} />
            <span>Show a floating quotation button</span></label>
          {options.floating && <fieldset className="popup-segments"><legend>Button position</legend>
            {([["right", "Bottom right"], ["left", "Bottom left"]] as const).map(([value, label]) => <label key={value}>
              <input type="radio" name="popup-position" checked={options.position === value} onChange={() => set("position", value)} /><span>{label}</span>
            </label>)}
          </fieldset>}
        </div>
      </details>
      <div className="popup-device-preview">
        <div className="popup-preview-controls"><h3>Live preview</h3><div className="integration-actions" aria-label="Preview size">
          <button type="button" className="button button-outline" aria-pressed={device === "mobile"} onClick={() => setDevice("mobile")}><Smartphone size={16} /> Mobile</button>
          <button type="button" className="button button-outline" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}><Monitor size={16} /> Desktop</button>
        </div></div>
        {content && <iframe title="Live quotation popup preview" ref={preview} srcDoc={content} data-device={device} loading="lazy" onLoad={updatePreview} />}
      </div>
    </>}
    <div className="integration-actions"><button type="button" className="button button-outline" disabled={busy || !options.label.trim() || !changed}
      onClick={() => void onSave(mode, options).then(() => setFeedback("Display saved.")).catch(() => undefined)}>Save display</button>
      <span className="muted" role="status">{feedback}</span></div>
  </div>;
}
