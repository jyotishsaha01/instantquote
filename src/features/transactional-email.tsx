"use client";

import Link from "next/link";
import { Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation } from "../domain/formal-quotation";
import { formatMoney } from "../domain/currency";
import { emailKinds, emailStates, renderTransactionalEmail, type EmailKind, type EmailPreferences, type EmailState } from "../domain/transactional-email";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { QuotationEmailEditor } from "./quotation-email";

type Preferences = EmailPreferences & { sender?: string };
type EmailJob = { kind: EmailKind; state: EmailState; updated_at: string };
type QuoteDelivery = { canSend: boolean; jobs: EmailJob[] };
const resource = (workspaceId: string) => `/api/workspaces/${workspaceId}/transactional-email`;

async function emailData<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url,{ ...init,cache:"no-store" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Email settings are unavailable. Try again.");
  return body;
}

const previewEvents = {
  enquiry: ["enquiry-customer","enquiry-business"],
  quotation: ["quotation-issued"],
  acceptance: ["acceptance-customer","acceptance-business"],
  booking: ["booking-customer","booking-business"],
  confirmed: ["booking-confirmed"], unavailable: ["booking-unavailable"], cancelled: ["booking-cancelled"],
} as const satisfies Record<string, readonly EmailKind[]>;

export function TransactionalEmailSettings({ profile, paid }: { profile: BusinessProfile; paid: boolean }) {
  const url = resource(profile.id);
  const [prefs,setPrefs] = useState<Preferences>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [reload,setReload] = useState(0);
  const [event,setEvent] = useState<keyof typeof previewEvents>("enquiry");
  const [audience,setAudience] = useState<"customer" | "business">("customer");
  useEffect(() => {
    if (!paid) return;
    const controller = new AbortController();
    void emailData<Preferences>(url,{signal:controller.signal}).then((result)=>{
      if (!controller.signal.aborted) { setPrefs(result); setError(""); }
    }).catch((problem:Error)=>{ if (!controller.signal.aborted) setError(problem.message); });
    return ()=>controller.abort();
  },[url,paid,reload]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!prefs || busy) return;
    setBusy(true); setError(""); setNotice("");
    const { email,enquiries,acceptances,bookings,version } = prefs;
    try {
      const result = await emailData<Pick<Preferences,"version"|"email"|"verified">>(url,{
        method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,enquiries,acceptances,bookings,version}),
      });
      setPrefs({...prefs,...result}); setNotice("Notification preferences saved.");
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  if (!paid) return <QuotationEmailEditor profile={profile} allowLocalPreview={false} />;
  const kinds = previewEvents[event];
  const kind = (audience === "business" && kinds[1]) || kinds[0];
  const wedding = profile.branding.font === "serif" && profile.branding.background === "#faf6ef";
  const mail = renderTransactionalEmail({
    kind,business:profile.name,customer:"Alex Morgan",service:wedding?"Wedding photography":"Example service",
    reference:"Sample reference",total:formatMoney(234900,profile.currency,profile.locale,"code"),theme:profile.branding,wedding,
    industry:wedding?"Wedding & event photography":profile.industry,
    replyTo:prefs?.verified ? prefs.email : undefined,
    date:kind.startsWith("booking")?"February 14, 2027":undefined,
    version:kind === "quotation-issued" || kind.startsWith("acceptance") ? 1 : undefined,
    url:kind === "enquiry-customer" ? undefined : "https://example.test/preview",
  });

  return <div className="view-stack quotation-management">
    <header className="view-heading"><div><h1>Email notifications</h1><p>{profile.name}</p></div>
      <Link href="/app/quotations" className="text-link">Back to quotations</Link></header>
    {error && <p className="notice error-notice" role="alert">{error} <button type="button" disabled={busy} className="text-link"
      onClick={()=>setReload((count)=>count+1)}>Reload</button></p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="transactional-email-grid">
      {prefs ? <form className="panel transactional-email-section" onSubmit={save}>
        <h2>Notification preferences</h2>
        <fieldset className="space-y-4" disabled={busy}>
          <label className="input-field"><span>Notification email</span><input type="email" maxLength={160} required value={prefs.email}
            onChange={(e)=>setPrefs({...prefs,email:e.target.value,verified:false})}/></label>
          <p>{prefs.verified ? "Verified address. Customers can reply directly to this email." : "Use your verified sign-in email as the Reply-To address."}</p>
          {prefs.email !== prefs.verifiedAccountEmail && <button className="text-link" type="button"
            onClick={()=>setPrefs({...prefs,email:prefs.verifiedAccountEmail,verified:false})}>Use my verified address</button>}
          <label className="check-field"><input type="checkbox" checked={prefs.enquiries}
            onChange={(e)=>setPrefs({...prefs,enquiries:e.target.checked})}/> New customer enquiries</label>
          <label className="check-field"><input type="checkbox" checked={prefs.acceptances}
            onChange={(e)=>setPrefs({...prefs,acceptances:e.target.checked})}/> Quotation acceptance</label>
          {prefs.bookingRelevant && <label className="check-field"><input type="checkbox" checked={prefs.bookings}
            onChange={(e)=>setPrefs({...prefs,bookings:e.target.checked})}/> New booking requests</label>}
          <button type="submit" className="button button-primary">{busy ? "Saving…" : "Save preferences"}</button>
        </fieldset>
      </form> : !error && <p role="status">Loading preferences…</p>}
      <section className="panel transactional-email-section" aria-labelledby="email-preview-title">
        <h2 id="email-preview-title"><Mail size={18} aria-hidden="true" /> Email preview</h2>
        <label className="input-field"><span>Email type</span><select value={event}
          onChange={(e)=>{setEvent(e.target.value as typeof event);setAudience("customer");}}>
          {Object.entries(previewEvents).map(([value,types])=><option key={value} value={value}>{emailKinds[types[0]]}</option>)}
        </select></label>
        {kinds.length > 1 && <label className="input-field"><span>Preview for</span><select value={audience}
          onChange={(e)=>setAudience(e.target.value as typeof audience)}>
          <option value="customer">Customer</option><option value="business">Business</option>
        </select></label>}
        <dl className="transactional-email-metadata">
          <div><dt>Subject</dt><dd>{mail.subject}</dd></div>
          <div><dt>From</dt><dd>{profile.name}{prefs?.sender ? " · " + prefs.sender : ""}</dd></div>
          <div><dt>To</dt><dd>{audience === "business" ? prefs?.email || "Your notification email" : "alex@example.test"}</dd></div>
        </dl>
        <iframe sandbox="" referrerPolicy="no-referrer" title={emailKinds[kind] + " preview"} srcDoc={mail.html} />
      </section>
    </div>
    <details className="panel transactional-email-section">
      <summary>Manual quotation email template</summary><QuotationEmailEditor profile={profile} allowLocalPreview />
    </details>
  </div>;
}

export function FormalQuotationDelivery({ quotation, workspaceId, hasLink }: {
  quotation: FormalQuotation; workspaceId:string; hasLink:boolean;
}) {
  const endpoint = resource(workspaceId);
  const query = endpoint + `?quote=${quotation.id}&revision=${quotation.revision}`;
  const [state,setState] = useState<QuoteDelivery>();
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [error,setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  useEffect(()=>{
    const abort = new AbortController();
    let checking = false;
    async function refresh() {
      if (checking) return;
      checking = true;
      try {
        const result = await emailData<QuoteDelivery>(query,{signal:abort.signal});
        if (!abort.signal.aborted) setState(result);
      } catch { /* Keep a previous state until a successful read. */ }
      finally { checking = false; }
    }
    void refresh();
    const timer = window.setInterval(()=>{ if (!document.hidden) void refresh(); },12000);
    return ()=>{abort.abort();window.clearInterval(timer);};
  },[query,hasLink]);
  useEffect(()=>()=>controller.current?.abort(),[]);

  async function send() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);setError("");
    try {
      await emailData(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({quote:quotation.id,revision:quotation.revision}),signal:abort.signal});
      const result = await emailData<QuoteDelivery>(query,{signal:abort.signal});
      if (!abort.signal.aborted) { setState(result);setConfirm(false); }
    } catch (problem) {
      if (!abort.signal.aborted) setError((problem as Error).message);
    } finally { controller.current=null;if (!abort.signal.aborted) setBusy(false); }
  }

  if (!state) return null;
  const existing = state.jobs.some(({kind})=>kind==="quotation-issued");
  return <section className="space-y-2 transactional-quotation-delivery" aria-label="Quotation email delivery">
    {state.jobs.map((job)=><p key={job.kind} role="status"><strong>{emailKinds[job.kind]}</strong> · {emailStates[job.state]}
      {" · "}{formatWorkspaceTimestamp(job.updated_at,quotation)}</p>)}
    {state.canSend && !existing && (confirm ? <>
      <p>Email version {quotation.revision} to {quotation.customerEmail}?</p>
      <div className="inline-actions flex-wrap"><button type="button" className="button button-primary" disabled={busy}
        onClick={()=>void send()}>{busy ? "Queuing…" : "Queue quotation email"}</button>
      <button type="button" className="text-link" disabled={busy} onClick={()=>setConfirm(false)}>Go back</button></div>
    </> : <button type="button" className="button button-outline" onClick={()=>setConfirm(true)}><Mail size={16}/> Email issued quotation</button>)}
    {error && <p role="alert" className="notice error-notice">{error}</p>}
  </section>;
}
