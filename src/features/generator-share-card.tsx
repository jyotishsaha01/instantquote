"use client";

import { ArrowUpRight, Camera, Download, Ellipsis, Link2, Mail, MessageCircle, Phone, QrCode, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { defaultShareMessage, generatorShareContent, generatorSourceUrl, shareMessageLimit, type GeneratorSharing } from "../domain/generator-sharing";
import { CopyPublicLink, CopyShareText } from "./copy-public-link";
import type { generateQuotationQr } from "./generator-qr-assets";

const tabs = ["Share link", "QR code"] as const;
const tabIcons = [Link2, QrCode];

export function GeneratorShareCard({ detail, onCopied }: { detail: GeneratorSharing; onCopied: () => void }) {
  const [tab, setTab] = useState(0);
  const [personalize, setPersonalize] = useState(false);
  const [message, setMessage] = useState(defaultShareMessage);
  const [fallback, setFallback] = useState<"instagram" | "system" | "email" | null>(null);
  const [opening, setOpening] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const shareUrl = generatorSourceUrl(detail.url, "shared");
  const content = generatorShareContent(shareUrl, detail.title, personalize ? message : "");

  async function openShare(target: "instagram" | "system") {
    if (opening) return;
    setFallback(null);
    if (typeof navigator.share !== "function") { setFallback(target); return; }
    try {
      if (navigator.canShare && !navigator.canShare(content.native)) { setFallback(target); return; }
      setOpening(true);
      await navigator.share(content.native);
    } catch {
      setFallback(target);
    } finally {
      setOpening(false);
    }
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
      : ["ArrowRight", "ArrowLeft"].includes(event.key) ? (tab + 1) % tabs.length : null;
    if (next === null) return;
    event.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  const copyMessage = <CopyShareText key={content.body} label="Copy message and link" value={() => content.body}
    copiedMessage="Message and link copied." manualLabel="Copy this message and link" multiline />;

  return <div className="generator-share">
    <div className="generator-share-tabs" role="tablist" aria-label="Quotation sharing">
      {tabs.map((label, index) => {
        const Icon = tabIcons[index];
        return <button key={label} ref={(node) => { tabRefs.current[index] = node; }} type="button" role="tab"
          id={id + "-tab-" + index} aria-controls={id + "-panel-" + index} aria-selected={tab === index}
          tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)} onKeyDown={onTabKey}>
          <Icon size={17} aria-hidden="true" />{label}</button>;
      })}
    </div>
    <section role="tabpanel" id={id + "-panel-0"} aria-labelledby={id + "-tab-0"} hidden={tab !== 0}>
      <div>
        <h2>Your quotation link</h2>
        <div className="integration-url"><span>{shareUrl}</span>
          <CopyPublicLink path={shareUrl} label="Copy link" prominent onCopied={onCopied} /></div>
        <a className="text-link generator-open-link" href={shareUrl} target="_blank" rel="noopener noreferrer">Open quotation <ArrowUpRight size={15} aria-hidden="true" /></a>
      </div>
      <div>
        <h2>Share with your customers</h2>
        <div className="generator-share-apps">
          <a href={content.whatsapp} target="_blank" rel="noopener noreferrer">
            <span className="generator-share-app-icon" data-app="whatsapp"><MessageCircle size={23} aria-hidden="true" /><Phone size={11} aria-hidden="true" /></span>WhatsApp
          </a>
          <button type="button" onClick={() => void openShare("instagram")} disabled={opening} aria-describedby={id + "-instagram-hint"}>
            <span className="generator-share-app-icon" data-app="instagram"><Camera size={21} aria-hidden="true" /></span>Instagram
          </button>
          <a href={content.facebook} target="_blank" rel="noopener noreferrer">
            <span className="generator-share-app-icon" data-app="facebook" aria-hidden="true">f</span>Facebook
          </a>
          <a href={content.email} aria-label="Email" onClick={() => setFallback("email")}><span className="generator-share-app-icon"><Mail size={21} aria-hidden="true" /></span>Email</a>
        </div>
        <span id={id + "-instagram-hint"} className="sr-only">Choose Instagram from your device’s share menu when available.</span>
        <button type="button" className="button button-outline generator-more-apps" onClick={() => void openShare("system")} disabled={opening}>
          <Ellipsis size={20} aria-hidden="true" /> More apps</button>
        {fallback && <div className="generator-share-preview">
          <p role="status">{fallback === "instagram" ? "If Instagram isn’t available in your share menu, copy your message and paste it in Instagram."
            : fallback === "email" ? "If your email app didn’t open, copy your message and link."
              : "You can copy your message and link to share in another app."}</p>
          {copyMessage}
          {fallback === "instagram" && <a className="text-link" href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer">Open Instagram <ArrowUpRight size={15} aria-hidden="true" /></a>}
        </div>}
      </div>
      <div className="generator-share-personal">
        <label className="check-field"><input type="checkbox" checked={personalize} onChange={(event) => setPersonalize(event.target.checked)} />Personalize sharing message</label>
        {personalize && <><label className="input-field"><span>Sharing message</span>
          <textarea rows={3} maxLength={shareMessageLimit} value={message} onChange={(event) => setMessage(event.target.value)} /></label>
          <div className="generator-share-preview"><h3>Message preview</h3><p className="generator-share-message">{content.native.text}</p>
            <p>{shareUrl}</p>{!fallback && copyMessage}</div></>}
      </div>
    </section>
    <section role="tabpanel" id={id + "-panel-1"} aria-labelledby={id + "-tab-1"} hidden={tab !== 1}>
      {tab === 1 && <GeneratorQr detail={detail} />}
    </section>
  </div>;
}

function GeneratorQr({ detail }: { detail: GeneratorSharing }) {
  const { url } = detail;
  const [asset, setAsset] = useState<ReturnType<typeof generateQuotationQr>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void import("./generator-qr-assets").then(({ generateQuotationQr }) => {
      if (current) setAsset(generateQuotationQr(generatorSourceUrl(url, "qr")));
    }).catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [url, attempt]);
  return <>
    <div className="generator-qr-preview">
      <h2>Scan to get a quote</h2>
      {asset ? <img src={asset.svg} alt={`QR code for ${detail.title}`} width="240" height="240" />
        : error ? <div role="status"><p>The QR code couldn’t load.</p><button type="button" className="button button-outline"
          onClick={() => { setError(false); setAttempt((value) => value + 1); }}>Try again</button></div>
          : <p className="generator-qr-loading" role="status">Preparing your QR code…</p>}
      <strong>{detail.business}</strong>
      <p>{detail.segment ?? detail.title}</p>
    </div>
    {asset && <div className="generator-qr-downloads">
      <a className="button button-primary" href={asset.png} download="quotation-qr.png"><Download size={17} aria-hidden="true" />
        <span>Download PNG<small>For digital use</small></span></a>
      <a className="button button-outline" href={asset.svg} download="quotation-qr.svg"><Download size={17} aria-hidden="true" />
        <span>Download SVG<small>For print</small></span></a>
    </div>}
    {error && <a className="text-link" href={url} target="_blank" rel="noopener noreferrer">Open quotation <ArrowUpRight size={15} aria-hidden="true" /></a>}
    <p className="generator-qr-note"><RefreshCw size={17} aria-hidden="true" />Your link and QR code stay the same when you publish updates.</p>
  </>;
}
