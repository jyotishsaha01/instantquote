"use client";

import Link from "next/link";
import { Copy, Mail } from "lucide-react";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import type { BusinessProfile } from "../domain/business-profile";
import { brandPresentation, resolveBrandTheme, type BrandTheme } from "../domain/branding";
import type { FormalQuotation } from "../domain/formal-quotation";
import {
  defaultQuotationEmailTemplate, issuedQuotationEmailValues, quotationEmailPlaceholders, quotationEmailTemplate,
  renderQuotationEmail, sampleQuotationEmailValues, type QuotationEmailSettings, type QuotationEmailTemplate,
} from "../domain/quotation-email-template";

const templateUrl = (workspaceId: string) => `/api/workspaces/${workspaceId}/quotation-email-template`;

async function emailRequest(url: string, options?: { method: "PUT" | "POST"; value: object }, signal?: AbortSignal) {
  const response = await fetch(url, {
    cache: "no-store", signal,
    ...(options && { method: options.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.value) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The quotation email could not be loaded. Try again.");
  return result;
}

function EmailPreview({ message, theme }: { message: QuotationEmailTemplate; theme: BrandTheme }) {
  return <div className="branded-quotation grid gap-3 rounded-lg p-4"
    style={{ ...brandPresentation(theme), borderBlockStart: "4px solid " + theme.primary } as CSSProperties}>
    <label className="input-field"><span>Preview subject</span><input value={message.subject} readOnly
      onFocus={(event) => event.target.select()} /></label>
    <label className="input-field"><span>Preview message</span><textarea aria-label="Preview message" rows={8} value={message.body} readOnly
      onFocus={(event) => event.target.select()} /></label>
  </div>;
}

export function QuotationEmailEditor({ profile, allowLocalPreview = false }: { profile: BusinessProfile; allowLocalPreview?: boolean }) {
  const url = templateUrl(profile.id);
  const [saved, setSaved] = useState<QuotationEmailSettings>();
  const [fields, setFields] = useState<QuotationEmailTemplate>(defaultQuotationEmailTemplate);
  const [busy, setBusy] = useState<"save" | "send">();
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState<string>();
  const template = quotationEmailTemplate(fields);
  const unsaved = saved?.subject !== fields.subject || saved?.body !== fields.body;
  const preview = template && renderQuotationEmail(template, sampleQuotationEmailValues(
    profile.name, profile.currency, profile.locale,
  ));

  useEffect(() => {
    const abort = new AbortController();
    void emailRequest(url, undefined, abort.signal).then((settings: QuotationEmailSettings) => {
      if (abort.signal.aborted) return;
      setSaved(settings);
      setFields({ subject: settings.subject, body: settings.body });
    }).catch(() => { if (!abort.signal.aborted) setError("The template could not be loaded. Try again."); });
    return () => abort.abort();
  }, [url, reload]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !saved) return;
    setNotice("");
    setError("");
    if (!template) {
      setError("Enter a subject and message, and include the quotation link placeholder.");
      return;
    }
    setBusy("save");
    try {
      const settings: QuotationEmailSettings = await emailRequest(url, { method: "PUT", value: { ...template, version: saved.version } });
      setSaved(settings);
      setFields({ subject: settings.subject, body: settings.body });
      setRequestId(undefined);
      setNotice("Template saved.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The template could not be saved.");
    } finally {
      setBusy(undefined);
    }
  }

  async function sendPreview() {
    if (busy || !saved?.version || unsaved) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setBusy("send");
    setNotice("");
    setError("");
    try {
      await emailRequest(url, { method: "POST", value: { requestId: id, version: saved.version } });
      setNotice("Test email delivered to local Mailpit.");
      setRequestId(undefined);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The test email could not be confirmed.");
    } finally {
      setBusy(undefined);
    }
  }

  return <div className="view-stack">
    <div className="view-heading">
      <div><h1>Quotation emails</h1><p>Prepare a customer email when you share an issued quotation.</p></div>
      <Link href="/app/quotations" className="text-link">Back to quotations</Link>
    </div>
    {error && <div className="notice error-notice" role="alert">{error} <button type="button" className="text-link"
      disabled={Boolean(busy)} onClick={() => {
        setError(""); setNotice(""); setRequestId(undefined); setSaved(undefined); setReload((value) => value + 1);
      }}>Reload saved template</button></div>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {!saved && !error && <p role="status">Loading template…</p>}
    {saved && <div className="grid gap-4 xl:grid-cols-2">
      <form className="panel space-y-4" onSubmit={save}>
        <h2>Customer email template</h2>
        <fieldset disabled={Boolean(busy)} className="space-y-4">
          <label className="input-field"><span>Email subject</span><input required maxLength={200} value={fields.subject}
            onChange={(event) => { setFields({ ...fields, subject: event.target.value }); setNotice(""); }} /></label>
          <label className="input-field"><span>Email message</span><textarea aria-label="Email message" required rows={10} maxLength={4000} value={fields.body}
            onChange={(event) => { setFields({ ...fields, body: event.target.value }); setNotice(""); }} /></label>
          <div className="space-y-2">
            <p>Insert a placeholder by copying it into your message. Include <code>{"{{quotation_link}}"}</code> in the message.</p>
            <ul className="flex flex-wrap gap-2" aria-label="Available email placeholders">{quotationEmailPlaceholders.map((field) =>
              <li key={field} className="status-pill"><code>{`{{${field}}}`}</code></li>)}</ul>
          </div>
          <div className="inline-actions flex-wrap">
            <button type="submit" className="button button-primary">{busy === "save" ? "Saving…" : "Save template"}</button>
            <button type="button" className="button button-quiet" onClick={() => { setFields(defaultQuotationEmailTemplate); setNotice(""); }}>Use default text</button>
          </div>
        </fieldset>
      </form>
      <section className="panel space-y-4" aria-label="Email preview">
        <h2>Preview</h2>
        {preview ? <EmailPreview message={preview} theme={profile.branding} /> : <p>Use the available placeholders to see an example.</p>}
        {allowLocalPreview && <><p className="muted break-words">Local tests go to Mailpit for your verified sign-in address, {saved.email}.</p>
        <div className="inline-actions flex-wrap">
          <button type="button" className="button button-outline" disabled={Boolean(busy) || unsaved || !saved.version || !saved.email}
            onClick={() => void sendPreview()}><Mail size={16} /> {busy === "send" ? "Sending…" : "Send test email"}</button>
          {requestId && !busy && <button type="button" className="button button-quiet" onClick={() => setRequestId(undefined)}>Start a new test</button>}
        </div></>}
      </section>
    </div>}
  </div>;
}

export function QuotationEmailComposer({ workspaceId, quotation, link }: {
  workspaceId: string; quotation: FormalQuotation; link: string;
}) {
  const [message, setMessage] = useState<QuotationEmailTemplate>();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function prepare() {
    setLoading(true);
    setNotice("");
    setError("");
    try {
      const settings: QuotationEmailSettings = await emailRequest(templateUrl(workspaceId));
      const template = quotationEmailTemplate({ subject: settings.subject, body: settings.body });
      if (!template) throw new Error();
      const prepared = renderQuotationEmail(template, issuedQuotationEmailValues(quotation, link));
      if (!prepared) throw new Error();
      setMessage(prepared);
    } catch {
      setError("The quotation email could not be prepared. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message.subject + "\n\n" + message.body);
      setNotice("Quotation email copied.");
    } catch {
      setNotice("Select the subject and message above to copy them.");
    }
  }

  return <div className="space-y-3">
    {!message && <button type="button" className="button button-outline" disabled={loading} onClick={() => void prepare()}>
      <Mail size={15} /> {loading ? "Preparing…" : "Prepare quotation email"}
    </button>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {message && <>
      <EmailPreview message={message} theme={resolveBrandTheme(quotation.brandColor, quotation.branding)} />
      <button type="button" className="button button-outline" onClick={() => void copy()}><Copy size={15} /> Copy email</button>
    </>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}
