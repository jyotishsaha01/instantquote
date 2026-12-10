"use client";

import { useState } from "react";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { namedService, serviceMethods, type ServiceMethod } from "../domain/pricing-lifecycle";
import type { Quote } from "../domain/quote";
import { useWorkspaceContext } from "./workspace";

export function NamedServiceEditor({ quote, change }: { quote: Quote; change: (patch: Partial<Quote>) => void }) {
  const { pricingAccess } = useWorkspaceContext();
  const allowed = (Object.keys(serviceMethods) as ServiceMethod[]).filter((method) =>
    pricingAccess.allowed.includes(serviceMethods[method].capability));
  const [method, select] = useState<ServiceMethod>(allowed[0] ?? "optional");
  const [name, rename] = useState("");
  const [rate, setRate] = useState("");
  const [address, recordAddress] = useState(false);
  const [error, report] = useState("");
  const [message, setMessage] = useState("");
  if (!allowed.length) return null;
  const selected = allowed.includes(method) ? method : allowed[0];
  return <details className="panel space-y-3 p-3">
    <summary>Create a custom service</summary>
    <div className="input-grid">
      <label className="input-field"><span>Service name</span><input value={name} maxLength={60}
        placeholder="For example, local delivery" onChange={(event) => rename(event.target.value)} /></label>
      <label className="input-field"><span>How do you charge?</span><select value={selected}
        onChange={(event) => select(event.target.value as ServiceMethod)}>
        {allowed.map((key) => <option key={key} value={key}>{serviceMethods[key].label}</option>)}
      </select></label>
      <label className="input-field"><span>Service rate ({quote.currency})</span><input value={rate}
        inputMode="decimal" maxLength={14} onChange={(event) => setRate(event.target.value)} /></label>
    </div>
    {selected === "optional" && <label className="check-field"><input type="checkbox" checked={address}
      onChange={(event) => recordAddress(event.target.checked)} /> Ask for an address when the customer selects this service</label>}
    <button type="button" className="button button-primary" onClick={() => {
      setMessage("");
      const amount = parseDecimal(rate.trim(), currencyDigits[quote.currency], 100000000);
      if (amount === null) { report("Enter a valid service rate."); return; }
      const result = namedService(quote, { name, rate: amount, method: selected, collectAddress: address,
        country: quote.fieldRegion?.countryCode ?? quote.countryCode ?? "US" }, () => crypto.randomUUID());
      if (typeof result === "string") { report(result); return; }
      change(result);
      setMessage(name.trim() + " added to the draft.");
      rename(""); setRate(""); recordAddress(false); report("");
    }}>Add service</button>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </details>;
}
