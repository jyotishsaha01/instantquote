"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Wordmark } from "../components/ui";
import { launchMarkets, regionalSettings } from "../domain/markets";
import { tradeTemplate } from "../domain/industry-configs/trades";
import { currencyDigits } from "../domain/currency";
import { sampleQuote, type QuickSample } from "../domain/quick-sample";
import { AmountInput } from "./pricing-amount";
import { QuoteForm } from "./quote-form";
import { IndustryPicker } from "./industry-picker";

export function QuickSampleBuilder({ initialTemplate, immediate = false, workspacePreview = false }: {
  initialTemplate: string; immediate?: boolean; workspacePreview?: boolean;
}) {
  const [sample, setSample] = useState<QuickSample>({ template: initialTemplate, country: "US", timeZone: "America/New_York", business: "" });
  const [shown, setShown] = useState(immediate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const result = useRef<HTMLElement>(null);
  const tracked = useRef(false);
  const quote = sampleQuote(sample);
  const region = regionalSettings(sample.country);

  useEffect(() => {
    if (!shown) return;
    if (!immediate) result.current?.focus();
    if (tracked.current || workspacePreview || tradeTemplate(sample.template)) return;
    tracked.current = true;
    void fetch("/api/sample", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "sample" }), keepalive: true }).catch(() => undefined);
  }, [shown, immediate, workspacePreview, sample.template]);

  async function continueToAccount() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sample", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sample) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The sample couldn’t be saved.");
      window.location.assign(data.next);
    } catch {
      setError("The sample couldn’t be saved right now. Your changes are still available on this page.");
      setBusy(false);
    }
  }

  const frame = shown ? quote.design?.frame : undefined;
  const photoLed = frame === "portfolio" || frame === "showcase";
  const sampleAction = workspacePreview ? <Link className="button button-primary" href={`/app/onboarding?industry=${sample.template}`}>
    Use this template <ArrowRight size={17} />
  </Link> : <button type="button" className="button button-primary" disabled={busy} onClick={() => void continueToAccount()}>
    {busy ? "Saving sample…" : "Keep this sample"} <ArrowRight size={17} />
  </button>;

  const quoteForm = <QuoteForm key={sample.template + ":" + sample.country} quote={quote} sample />;
  return <main className="sample-shell" data-portfolio={photoLed} data-sample-frame={frame}>
    <header className="sample-nav"><Wordmark /><Link className="text-link" href={workspacePreview ? "/app/templates" : "/templates"}>Browse templates</Link>
      {photoLed && sampleAction}
    </header>
    {photoLed ? error && <p className="notice error-notice" role="alert">{error}</p>
      : <div className="sample-intro"><h1>Try a sample quote</h1><p>Pick your industry and see what your customers would see. No account or payment details needed.</p></div>}
    {shown ? <section ref={result} tabIndex={-1} aria-label="Prepared sample" className="sample-result">
      {photoLed && quoteForm}
      <div className="sample-controls panel">
        {!photoLed && <><div><h2>Your sample is ready</h2><p>Try different answers to see the estimated price change.</p></div>
          {sampleAction}</>}
        <button type="button" className="text-link" onClick={() => setShown(false)}>Change industry</button>
        {!photoLed && error && <p className="notice error-notice" role="alert">{error}</p>}
        <details className="space-y-3">
          <summary>Customize your sample</summary>
          <label className="input-field"><span>Business name (optional)</span>
            <input maxLength={70} value={sample.business} onChange={(event) => setSample({ ...sample, business: event.target.value })} />
          </label>
          <AmountInput label={photoLed ? "Additional base charge" : "Sample base price"} value={quote.pricing.base} digits={currencyDigits[quote.currency]} change={(base) => setSample({ ...sample, base })} />
          <label className="input-field"><span>Brand colour</span><input type="color" value={quote.color}
            onChange={(event) => setSample({ ...sample, colour: event.target.value })} /></label>
          <label className="input-field"><span>Business market</span><select value={sample.country} onChange={(event) => {
            const country = event.target.value;
            const selected = regionalSettings(country);
            if (!selected.zones.length) return;
            setSample({ ...sample, country, timeZone: selected.zones[0], base: undefined });
          }}>
            {launchMarkets.map(({ id, label, countries }) => <option key={id} value={countries[0] ?? id} disabled={!countries.length}>
              {label}{!countries.length && " — countries pending"}
            </option>)}
          </select></label>
          <label className="input-field"><span>Business time zone</span><select value={sample.timeZone}
            onChange={(event) => setSample({ ...sample, timeZone: event.target.value })}>
            {region.zones.map((zone) => <option key={zone}>{zone}</option>)}
          </select></label>
        </details>
      </div>
      {!photoLed && quoteForm}
    </section> : <section className="sample-panel panel" aria-label="Choose your industry">
      <IndustryPicker selected={sample.template} onSelect={(template) => setSample({ ...sample, template, base: undefined })} />
      <button type="button" className="button button-primary button-large" onClick={() => setShown(true)}>Show my sample <ArrowRight size={17} /></button>
    </section>}
  </main>;
}
