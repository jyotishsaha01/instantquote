"use client";

import { ChevronLeft, ChevronRight, Download, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormalQuotation } from "../domain/formal-quotation";
import { defaultQuotationPdf, quotationPdfAppearance, quotationPdfColors, type QuotationPdfSettings } from "../domain/quotation-pdf-settings";
import { saveQuotationPdf } from "./quotation-file";

type DraftSettings = {
  review: string;
  settings: QuotationPdfSettings;
  change: (settings: QuotationPdfSettings) => void;
  save: () => void;
  changed: boolean;
  busy: boolean;
};

export function QuotationPdfPanel({ url, quotation, draft }: { url: string; quotation: FormalQuotation; draft?: DraftSettings }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<{ blob: Blob; count: number; page: number }>();
  const [image, setImage] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const settings = draft?.settings ?? quotation.pdf ?? defaultQuotationPdf;
  const appearance = quotationPdfAppearance(quotation, settings);
  const issuedUrl = `${url}?revision=${quotation.revision}`;
  const previewBody = draft ? JSON.stringify({ review: draft.review, settings, page }) : undefined;
  const canPreview = Boolean(draft || quotation.pdf);

  useEffect(() => {
    if (!open || !canPreview) return;
    const controller = new AbortController();
    setLoading(true);
    setPreviewError("");
    const timer = window.setTimeout(async () => {
      try {
        const target = previewBody ? url : issuedUrl + "&page=" + page;
        const response = await fetch(target, { cache: "no-store", signal: controller.signal, ...(previewBody && {
          method: "POST", headers: { "Content-Type": "application/json" }, body: previewBody,
        }) });
        if (!response.ok) {
          const details = await response.json().catch(() => null);
          throw new Error(details?.error ?? "The PDF preview could not be loaded.");
        }
        const blob = await response.blob();
        if (!controller.signal.aborted) setPreview({
          blob, count: Number(response.headers.get("X-Quotation-Pages")) || 1, page: Number(response.headers.get("X-Quotation-Page")) || 1,
        });
      } catch (error) {
        if (!controller.signal.aborted) setPreviewError(error instanceof Error ? error.message : "The PDF preview could not be loaded.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, previewBody ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, canPreview, url, issuedUrl, page, previewBody, retry]);

  useEffect(() => {
    if (!preview) return;
    const objectUrl = URL.createObjectURL(preview.blob);
    setImage(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [preview]);

  async function download() {
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetch(draft ? url : issuedUrl, {
        cache: "no-store", ...(draft && {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ review: draft.review, settings }),
        }),
      });
      await saveQuotationPdf(response, `${draft ? "draft-" : ""}quotation-${quotation.id}-r${quotation.revision}.pdf`);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "The PDF could not be downloaded.");
    } finally {
      setDownloading(false);
    }
  }

  function change(patch: Partial<QuotationPdfSettings>) {
    setPage(1);
    draft?.change({ ...settings, ...patch });
  }

  return <section className="panel quotation-pdf-panel" aria-label={draft ? "Customize quotation PDF" : "Quotation PDF"}>
    <div className="quotation-pdf-heading">
      <span className="enquiry-mark"><FileText size={20} aria-hidden="true" /></span>
      <div><h2>{draft ? "Customize quotation PDF" : "Quotation PDF"}</h2>
        <p>Version {quotation.revision} · {quotation.id}</p></div>
      <div className="inline-actions flex-wrap">
        {canPreview ? <button type="button" className="button button-outline" aria-expanded={open}
          onClick={() => setOpen(!open)}>{open ? "Hide PDF preview" : draft ? "Preview and customize" : "Preview PDF"}</button>
          : <a className="button button-outline" href={issuedUrl + "&inline=1"} target="_blank" rel="noopener noreferrer">Open PDF</a>}
        <button type="button" className="button button-primary" onClick={() => void download()} disabled={downloading || draft?.busy}>
          <Download size={16} aria-hidden="true" /> {downloading ? "Preparing PDF…" : draft ? "Download draft PDF" : "Download PDF"}
        </button>
      </div>
    </div>
    {downloadError && <p className="notice error-notice" role="alert">{downloadError}</p>}
    {draft?.changed && <p className="muted">Save the PDF appearance to include it in the issued version.</p>}
    {open && <div className={draft ? "quotation-pdf-layout" : "quotation-pdf-layout is-issued"}>
      {draft && <div className="quotation-pdf-controls">
        <fieldset disabled={draft.busy}><legend>Document style</legend>
          <div className="quotation-pdf-styles">{(["elegant", "modern"] as const).map((style) => <label key={style}>
            <input type="radio" name="quotation-pdf-style" value={style} checked={appearance.style === style} onChange={() => change({ style })} />
            {style === "elegant" ? "Elegant" : "Modern"}
          </label>)}</div>
        </fieldset>
        <fieldset disabled={draft.busy}><legend>Brand colour</legend>
          <div className="quotation-pdf-swatches">
            {quotationPdfColors.map((color) => <button key={color} type="button" aria-label={`Use ${color}`}
              className="quotation-pdf-color" aria-pressed={appearance.color === color} onClick={() => change({ color })}
              style={{ backgroundColor: color }} />)}
            <label className="quotation-pdf-custom"><input type="color" aria-label="Custom brand colour" value={appearance.color}
              onChange={(event) => change({ color: event.target.value })} /></label>
          </div>
          {settings.color && <button type="button" className="text-link" onClick={() => change({ color: undefined })}>Use business colour</button>}
        </fieldset>
        <fieldset disabled={draft.busy} className="quotation-pdf-options">
          <legend>Include in the document</legend>
          {([
            ["showLogo", "Business logo"], ["showIntroduction", "Introduction"], ["showThankYou", "Thank-you message"],
          ] as const).map(([key, label]) => <label className="check-field" key={key}>
            <input type="checkbox" checked={settings[key] !== false} onChange={(event) => change({ [key]: event.target.checked })} />{label}
          </label>)}
          {(settings.showIntroduction !== false || settings.showThankYou !== false) && <details className="quotation-pdf-wording">
            <summary>Edit optional wording</summary>
            {settings.showIntroduction !== false && <label className="input-field"><span>Introduction text</span>
              <textarea maxLength={500} rows={3} value={settings.introduction ?? ""} placeholder={appearance.introduction}
                onChange={(event) => change({ introduction: event.target.value })} /></label>}
            {settings.showThankYou !== false && <label className="input-field"><span>Thank-you text</span>
              <textarea maxLength={240} rows={2} value={settings.thankYou ?? ""} placeholder={appearance.thankYou}
                onChange={(event) => change({ thankYou: event.target.value })} /></label>}
          </details>}
        </fieldset>
        <button type="button" className="button button-outline" disabled={!draft.changed || draft.busy}
          onClick={draft.save}>Save PDF appearance</button>
      </div>}
      <div className="quotation-pdf-page-view" aria-busy={loading}>
        <div className="quotation-pdf-page-toolbar">
          <strong>A4 · Page {preview?.page ?? 1}{preview?.count && preview.count > 1 ? " of " + preview.count : ""}</strong>
          {preview && preview.count > 1 && <div className="inline-actions">
            <button className="button button-outline" type="button" aria-label="Previous PDF page" disabled={loading || preview.page <= 1}
              onClick={() => setPage(preview.page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
            <button className="button button-outline" type="button" aria-label="Next PDF page" disabled={loading || preview.page >= preview.count}
              onClick={() => setPage(preview.page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
          </div>}
        </div>
        {previewError ? <p className="notice error-notice" role="alert">{previewError} <button type="button" className="text-link"
          onClick={() => setRetry(retry + 1)}>Retry preview</button></p> :
          image ? <img src={image} width={840} height={1188} alt={`PDF preview, page ${preview?.page ?? 1}. Download the PDF for selectable text.`} />
            : <p className="muted" role="status">Preparing PDF preview…</p>}
      </div>
    </div>}
  </section>;
}
