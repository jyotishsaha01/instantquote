"use client";

import { useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { BrandIcon } from "../components/ui";
import { calculate, defaultAnswers, money } from "../domain/quote";
import type { Answers, Quote } from "../domain/quote";

export type Enquiry = { name: string; email: string; total: number; answers: { label: string; value: string }[] };

function readableInk(hex: string) {
  const rgb = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const rgbLinear = rgb.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = rgbLinear[0] * 0.2126 + rgbLinear[1] * 0.7152 + rgbLinear[2] * 0.0722;
  return luminance > 0.179 ? "#111111" : "#ffffff";
}

export function QuoteForm({ quote, onEnquiry, published = false }: { quote: Quote; onEnquiry?: (enquiry: Enquiry) => void; published?: boolean }) {
  const [changed, setChanged] = useState<Answers>({});
  const [submitted, setSubmitted] = useState(false);
  const defaults = defaultAnswers(quote.fields);
  const answers = Object.fromEntries(quote.fields.map((field) => {
    const answer = changed[field.id];
    const valid = field.kind === "checkbox" ? typeof answer === "boolean"
      : typeof answer === "string" && (field.kind !== "select" || field.options.some((option) => option.id === answer));
    return [field.id, valid ? answer : defaults[field.id]];
  }));
  const { total, lines } = calculate(quote, answers);
  const set = (id: string, value: string | boolean) => setChanged((current) => ({ ...current, [id]: value }));
  const Title = onEnquiry || published ? "h1" : "h2";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onEnquiry || submitted) return;
    const customer = new FormData(event.currentTarget);
    const name = String(customer.get("name") ?? "").trim();
    const email = String(customer.get("email") ?? "").trim();
    if (!name || !email) return;
    const details = quote.fields.map((field) => {
      const answer = answers[field.id];
      const value = field.kind === "select" ? field.options.find((option) => option.id === answer)?.label ?? ""
        : typeof answer === "boolean" ? (answer ? "Yes" : "No") : String(answer ?? "").trim();
      return { label: field.label, value };
    }).filter(({ value }) => value !== "");
    onEnquiry({ name, email, total, answers: details });
    setSubmitted(true);
  }

  return <section className="customer-card" style={{ "--brand-color": quote.color, "--brand-ink": readableInk(quote.color) } as CSSProperties}>
    <div className="customer-brand"><BrandIcon logo={quote.logo} color={quote.color} business={quote.business} /><strong>{quote.business.trim() || "Your business"}</strong></div>
    {submitted ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>Enquiry saved</h1><p>Your sample enquiry is now in the local workspace.</p>
      <button className="button button-outline" type="button" onClick={() => { setSubmitted(false); setChanged({}); }}>Start another quote</button>
    </div> : <>
      <Title>{quote.title.trim() || "Your service estimate"}</Title>
      <p className="customer-description">Choose what you need to see your estimate.</p>
      <form onSubmit={submit} className="customer-form">
        {quote.fields.map((field) => <label key={field.id} className={field.kind === "checkbox" ? "check-field" : "input-field"}>
          {field.kind === "checkbox" ? <>
            <input type="checkbox" checked={answers[field.id] === true} required={field.required} onChange={(event) => set(field.id, event.target.checked)} />
            <span>{field.label || "Optional extra"}</span><span>{money(field.rate, quote.currency)}</span>
          </> : <>
            <span>{field.label || "Untitled field"}</span>
            {field.kind === "select"
              ? <select value={String(answers[field.id] ?? "")} required={field.required} onChange={(event) => set(field.id, event.target.value)}>
                {field.options.length === 0 && <option value="">No options yet</option>}
                {field.options.map((option) => <option key={option.id} value={option.id}>{option.label || "Untitled option"}</option>)}
              </select>
              : <input type={field.kind === "quantity" ? "number" : "text"} min={field.kind === "quantity" ? 0 : undefined} max={field.kind === "quantity" ? 999 : undefined} step={field.kind === "quantity" ? 1 : undefined} maxLength={field.kind === "text" ? 160 : undefined} required={field.required}
                value={String(answers[field.id] ?? "")} onChange={(event) => set(field.id, event.target.value)} />}
          </>}
        </label>)}
        <div className="estimate" aria-live="polite"><div><span>Estimated total</span><strong>{money(total, quote.currency)}</strong></div>
          <details><summary>View breakdown</summary>
            {lines.map((line, index) => <div className="estimate-line" key={index}><span>{line.label}</span><span>{money(line.cents, quote.currency)}</span></div>)}
          </details>
        </div>
        {onEnquiry && <div className="enquiry-fields">
          <label className="input-field"><span>Sample name</span><input name="name" placeholder="Taylor Morgan" autoComplete="off" maxLength={100} required /></label>
          <label className="input-field"><span>Sample email</span><input name="email" type="email" placeholder="taylor@example.com" autoComplete="off" maxLength={160} required /></label>
          <button className="button brand-button" type="submit">Send sample enquiry <ArrowRight size={17} /></button>
        </div>}
      </form>
      <p className="estimate-note"><ShieldCheck size={14} /> {published
        ? "This is an estimate. The business confirms the final price and any booking."
        : "This estimate is for demonstration."}</p>
    </>}
  </section>;
}
