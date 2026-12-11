"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, CodeXml, Copy, Download, ExternalLink, Globe, Inbox, Link2, Plus, Search, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { BrandIcon } from "../components/ui";
import { IndustryMark } from "../components/industry-mark";
import { money } from "../domain/quote";
import type { Quote } from "../domain/quote";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { quoteDraft } from "../domain/quote-draft";
import { quoteCurrencyChange } from "../domain/quote";
import { fromTemplate, templateFor } from "../domain/templates";
import { BrandEditor } from "./brand-editor";
import { quotePath, statuses, useWorkspace, useWorkspaceContext } from "./workspace";
import { saveSetupCheck } from "./guided-setup";
import { BusinessForm } from "./business-form";
import { WorkspaceEnquiryInbox } from "./workspace-enquiry-inbox";
import { writeDraft } from "./quote-draft-editor";
import type { GeneratorSharing } from "../domain/generator-sharing";
import type { QuotationPopupPreview } from "../domain/quotation-popup";
import { IntegrationStudio } from "./integration-studio";
import { IndustryPicker } from "./industry-picker";
import { ProductHelp, useProductCatalogue } from "./product-catalogue";
import { TemplateGallery } from "./template-gallery";
import type { Lead, Status } from "./workspace";

export function Onboarding({ industry, formId }: { industry?: string; formId?: string }) {
  const router = useRouter();
  const { root, profile, canEditProfile, store } = useWorkspaceContext();
  const { saved } = useWorkspace();
  const { cards, samples } = useProductCatalogue();
  const [selected, setSelected] = useState(industry ?? "");
  const [quote, setQuote] = useState<Quote>();
  const previousIndustry = saved?.configuration?.industry;
  const official = cards.find(({id}) => id === selected);
  const usingOfficialTemplate = Boolean(official);
  const previousWasOfficial = Boolean(previousIndustry && (templateFor(previousIndustry)?.id === previousIndustry || cards.some(({id}) => id === previousIndustry)));
  const useIndependentForm = usingOfficialTemplate || (previousWasOfficial && previousIndustry !== selected);
  const step = quote ? 2 : 1;

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / SETUP</p><h1>Set up your first quote</h1><p>Start with sample prices and change them to match your business.</p></div></div>
    <div className="setup-steps" aria-label={`Step ${step} of 3`}>
      {["Choose a template", "Brand your quote", "Set your prices"].map((name, index) => <div key={name} data-active={step === index + 1} data-done={step > index + 1}>
        <span>{step > index + 1 ? <Check size={14} /> : index + 1}</span><strong>{name}</strong>
      </div>)}
    </div>
    <section className="panel setup-card">
      {quote ? <>
        <h2>Make it yours</h2><p>These details appear at the top of the customer quote.</p>
        {root === "/app" ? <BusinessForm profile={profile} initialQuote={quote}
          next={<button type="button" className="button button-quiet" onClick={() => setQuote(undefined)}><ArrowLeft size={16} /> Back</button>}
          onSaved={async (business) => {
            if (useIndependentForm || (!formId && !saved?.revision)) {
              const response = await fetch(`/api/workspaces/${business.id}/forms`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "create", template: quote.industry }),
              });
              const created = await response.json();
              if (!response.ok || !created.id) throw new Error(created.error ?? "The template draft couldn’t be saved.");
              window.location.assign(`/app/builder?tab=pricing&form=${created.id}`);
              return;
            }
            const starter = quote.pricingModel ? fromTemplate(quote.industry, business.countryCode) : quote;
            const prepared = quote.pricingModel ? { ...starter, ...quoteCurrencyChange(starter, business.currency),
              fieldRegion: { countryCode: business.countryCode, timeZone: business.timeZone } } : quote;
            await writeDraft(business.id, { revision: saved?.revision ?? 0, configuration: quoteDraft(prepared,
              prepared.pricingModel ? prepared.currency : null) }, formId);
            window.location.assign(`/app/builder?tab=pricing${formId ? `&form=${formId}` : ""}`);
          }} /> :
          <BrandEditor quote={quote} onChange={(patch) => setQuote((current) => current ? { ...current, ...patch } : current)} />}
      </> : <>
        <h2>What kind of business do you run?</h2><p>Each template includes editable questions and prices.</p>
        <IndustryPicker selected={selected} onSelect={setSelected} />
        {usingOfficialTemplate && <Link className="text-link" target="_blank" rel="noopener"
          href={`/templates/${official?.slug}${root === "/app" ? "?workspace=1" : ""}`}>Preview selected template</Link>}
      </>}
      {(!quote || root === "/demo") && <div className="setup-actions">
        {quote ? <button type="button" className="button button-quiet" onClick={() => setQuote(undefined)}><ArrowLeft size={16} /> Back</button> : <Link href={root} className="button button-quiet"><ArrowLeft size={16} /> Overview</Link>}
        <button type="button" className="button button-primary" disabled={quote ? !quote.business.trim() : !selected || saved?.status === "unavailable"} onClick={() => {
          if (!quote) {
            if (usingOfficialTemplate && root === "/app" && !window.confirm("Create a new draft from this template?")) return;
            if (!useIndependentForm && canEditProfile && saved?.revision && !window.confirm("Replace your saved draft with this template?")) return;
            setQuote(samples[selected] ?? fromTemplate(selected, profile?.countryCode));
          }
          else { store.saveDraft(quote); router.push(`${root}/builder?tab=pricing`); }
        }}>{quote ? "Continue to pricing" : "Continue to branding"} <ArrowRight size={17} /></button>
      </div>}
      {!quote && saved?.status === "unavailable" && <p className="notice error-notice" role="alert">
        The saved draft couldn’t be loaded. <Link href="/app/builder">Open the quote builder to retry</Link>.
      </p>}
    </section>
    <ProductHelp context="onboarding" />
  </>;
}

function DateLabel({ date }: { date: string }) {
  return <time dateTime={date}>{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date))}</time>;
}

function StatusPill({ status }: { status: Status }) {
  return <span className={`status-pill status-${status.toLowerCase()}`}><i />{status}</span>;
}

function LeadTable({ leads, onOpen }: { leads: Lead[]; onOpen?: (lead: Lead) => void }) {
  if (leads.length === 0) return <div className="table-empty"><Inbox size={25} /><strong>No matching enquiries</strong><span>Try a different search or status.</span></div>;
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Enquiry table"><table className="lead-table">
    <thead><tr><th>Customer</th><th>Quotation</th><th>Estimate</th><th>Status</th><th>Received</th>{onOpen && <th scope="col" aria-label="View details" />}</tr></thead>
    <tbody>{leads.map((lead) => <tr key={lead.id}>
      <td><div className="lead-person"><span className="initials">{lead.name.slice(0, 1).toUpperCase()}</span><div><strong>{lead.name}</strong><small>{lead.sample ? "Sample lead" : lead.email}</small></div></div></td>
      <td>{lead.service}</td><td className="table-money">{money(lead.total, lead.currency)}</td><td><StatusPill status={lead.status} /></td><td><DateLabel date={lead.date} /></td>
      {onOpen && <td><button type="button" className="icon-button" onClick={() => onOpen(lead)} aria-label={`Open enquiry from ${lead.name}`}><ArrowUpRight size={16} /></button></td>}
    </tr>)}</tbody>
  </table></div>;
}

export function DemoOverview() {
  const { draft, activeSlug, leads } = useWorkspace();
  const { root } = useWorkspaceContext();
  const industry = templateFor(draft.industry);
  const demoPublication = root === "/demo" && Boolean(activeSlug);
  const metrics = [
    { label: "Published quote pages", value: demoPublication ? 1 : 0, icon: Globe,
      caption: demoPublication ? "Available in this browser" : "Publish from the quote builder" },
    { label: "Sample enquiries", value: leads.length, icon: UsersRound, caption: "For the local demonstration" },
    { label: "New sample enquiries", value: leads.filter((lead) => lead.status === "New").length, icon: Inbox, caption: "For the local demonstration" },
  ];
  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / OVERVIEW</p><h1>Business overview</h1><p>Everything you need to set up quotes and keep track of enquiries.</p></div><Link href={`${root}/onboarding`} className="button button-primary"><Plus size={17} /> Start guided setup</Link></div>
    <div className="metrics-grid">{metrics.map(({ label, value, icon: Icon, caption }) => <article className="panel metric" key={label}>
      <div><span>{label}</span><span className="metric-icon"><Icon size={19} /></span></div><strong>{value}</strong><small>{caption}</small>
    </article>)}</div>
    <section className="draft-banner"><IndustryMark industryId={industry?.industryId ?? "custom"} /><div>
      <span>{industry?.name ?? "Quote template"}</span><h2>{draft.title || "Untitled quote"}</h2><p>Customize your draft and test your prices before sharing.</p>
    </div><Link href={`${root}/builder`} className="button button-lime">Open quote builder <ArrowRight size={17} /></Link></section>
    <section className="panel"><header className="panel-heading"><div><h2>Recent sample enquiries</h2><p>Sample activity from the browser demonstration.</p></div><Link href={`${root}/leads`} className="text-link">All enquiries <ArrowRight size={15} /></Link></header><LeadTable leads={leads.slice(0, 4)} /></section>
  </>;
}

export function Leads({ canManageEnquiries, canIssue, canExport }: {
  canManageEnquiries?: boolean; canIssue: boolean; canExport: boolean;
}) {
  const { leads } = useWorkspace();
  const { root, profile, store: { updateLead } } = useWorkspaceContext();
  const workspaceId = canManageEnquiries ? profile?.id : undefined;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status | "All">("All");
  const [selected, setSelected] = useState<Lead>();
  const visible = leads.filter((lead) => (status === "All" || lead.status === status)
    && [lead.name, lead.email, lead.service].some((value) => value.toLowerCase().includes(search.trim().toLowerCase())));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const data = new FormData(event.currentTarget);
    updateLead(selected.id, { status: data.get("status") as Status, notes: String(data.get("notes") ?? "").trim() });
    setSelected(undefined);
  }

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / ENQUIRIES</p><h1>Enquiries</h1><p>{workspaceId
      ? "Review requests submitted from your published quotations."
      : "Find a sample enquiry, record a follow-up, or change its status."}</p></div>
      {workspaceId && canExport && <a href={`/api/workspaces/${workspaceId}/export?kind=enquiries`} className="button button-outline" download>
        <Download size={17} /> Export enquiries
      </a>}
    </div>
    {workspaceId && profile && <WorkspaceEnquiryInbox key={workspaceId} workspaceId={workspaceId} timeSettings={profile} canIssue={canIssue} />}
    {root === "/demo" && <section className="panel"><header className="panel-heading"><div><h2>Sample enquiries</h2><p>Browser demonstration data.</p></div></header><div className="lead-filters">
      <label className="search-field"><Search size={17} /><input aria-label="Search enquiries" placeholder="Search enquiries…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value as Status | "All")}><option value="All">All statuses</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select>
    </div><LeadTable leads={visible} onOpen={setSelected} /></section>}
    {selected && <section className="panel lead-detail" aria-label="Enquiry detail">
      <header className="panel-heading"><div><h2>{selected.name}</h2><p>{selected.email} · {selected.service}</p></div><StatusPill status={selected.status} /></header>
      {selected.answers && selected.answers.length > 0 && <dl className="lead-answers">
        {selected.answers.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      <form onSubmit={save}><label className="input-field"><span>Enquiry status</span><select name="status" defaultValue={selected.status} key={selected.id}>{statuses.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="input-field"><span>Notes</span><textarea name="notes" rows={3} maxLength={500} defaultValue={selected.notes} key={`${selected.id}-notes`} /></label>
        <div className="inline-actions"><button type="button" className="button button-quiet" onClick={() => setSelected(undefined)}>Cancel</button><button className="button button-primary" type="submit">Save enquiry</button></div>
      </form>
    </section>}
  </>;
}

export function Integration({ forms = [], selectedForm, preview, share }: { forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary; preview?: QuotationPopupPreview; share?: GeneratorSharing }) {
  const { root, profile, canEditProfile } = useWorkspaceContext();
  if (root === "/demo") return <DemoIntegration />;
  if (profile && selectedForm && selectedForm.lastVersion > 0) return <IntegrationStudio key={selectedForm.id} workspace={profile.id} business={profile.name}
    website={profile.website} preview={preview} share={share} form={selectedForm} forms={forms.filter(({ lastVersion }) => lastVersion > 0)} canManage={canEditProfile} />;
  return <section className="panel integration-empty">
    <h1>Publish a quotation</h1><p>Connect a website or share your link once your quotation is live.</p>
    <Link className="button button-primary" href="/app/builder">Open quote builder <ArrowRight size={17} /></Link>
  </section>;
}

function DemoIntegration({ forms = [], selectedForm }: { forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary }) {
  const router = useRouter();
  const { activeSlug, publications } = useWorkspace();
  const { root, profile, canEditProfile } = useWorkspaceContext();
  const [feedback, setFeedback] = useState("");
  const [mode, setMode] = useState<"link" | "inline">("inline");
  const demonstration = activeSlug ? publications[activeSlug] : undefined;
  const live = selectedForm?.publishedVersion ? selectedForm : undefined;
  const publication = live || demonstration;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const hostedPath = live ? `/quote/${live.slug}` : quotePath(root, activeSlug);
  const embedPath = live ? `/embed/${live.slug}` : quotePath(root, activeSlug, true);
  const code = mode === "inline"
    ? `<iframe src="${origin}${embedPath}"\n  title="Service quotation" width="100%" height="760"\n  loading="lazy" style="border:0"></iframe>`
    : `${origin}${hostedPath}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback(mode === "inline" ? "Embed code copied." : "Quote link copied.");
    } catch {
      setFeedback("Select the example and copy it manually.");
      return;
    }
    if (profile && canEditProfile && live?.publishedVersion) {
      try {
        await saveSetupCheck(profile.id, live.id, "share", live.publishedVersion);
        router.refresh();
      } catch {
        setFeedback("Copied. Setup progress couldn’t be saved. Reload this page and try again.");
      }
    }
  }

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / WEBSITE</p><h1>Website integration</h1><p>Try a hosted page or preview the quote inside an inline iframe.</p></div>
      {publication && <Link className="button button-primary" href={hostedPath} target="_blank">Open quote page <ArrowUpRight size={17} /></Link>}
    </div>
    {!publication ? <section className="panel integration-empty">
      <span className="template-icon"><CodeXml size={25} /></span><h2>Publish a quote to get your embed code</h2><p>Open the builder to publish a quotation and share it on your website.</p>
      <Link className="button button-primary" href={`${root}/builder`}>Open quote builder <ArrowRight size={17} /></Link>
    </section> : <>
      <div className="integration-grid">
        <section className="panel integration-panel">
          {live ? <label className="input-field"><span>Published quotation</span>
            <select value={live.id} onChange={(event) => window.location.assign(`/app/integration?form=${event.target.value}`)}>
              {forms.filter((form) => form.publishedVersion !== null).map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
            </select>
          </label> : demonstration && <div className="published-name"><BrandIcon {...demonstration.quote} />
            <div><h2>{demonstration.quote.title}</h2><p>Published local demo</p></div></div>}
          <div className="builder-tabs" aria-label="Integration method">
            <button type="button" aria-pressed={mode === "inline"} onClick={() => { setMode("inline"); setFeedback(""); }}><CodeXml size={17} /> Inline embed</button>
            <button type="button" aria-pressed={mode === "link"} onClick={() => { setMode("link"); setFeedback(""); }}><Link2 size={17} /> Hosted link</button>
          </div>
          <label className="input-field"><span>{mode === "inline" ? "Example iframe markup" : "Local quote URL"}</span>
            <textarea aria-label={mode === "inline" ? "Example iframe markup" : "Local quote URL"} readOnly value={code} rows={mode === "inline" ? 4 : 2} onFocus={(event) => event.target.select()} />
          </label>
          <div className="inline-actions"><button className="button button-primary" type="button" onClick={copy}><Copy size={17} /> {mode === "inline" ? "Copy embed code" : "Copy quote link"}</button><span role="status">{feedback}</span></div>
          <div className="embed-instructions"><h3>Try it on your site</h3><ol><li>Copy the iframe example.</li><li>Paste it into an HTML block where the quote should appear.</li><li>Preview the page and include a direct link as a fallback.</li></ol></div>
          <p className="muted">{live ? "The embed and hosted link show the same published version." : "This simulated preview uses a loopback URL and browser-local sample data."}</p>
        </section>
        <section className="panel embed-panel"><header className="panel-heading"><div><h2>Inline preview</h2><p>Try it inside the same iframe used by the example.</p></div><Link aria-label="Open iframe separately" className="icon-button" href={embedPath} target="_blank"><ExternalLink size={17} /></Link></header>
          <iframe title="Inline quote demo" src={embedPath} />
        </section>
      </div>
    </>}
  </>;
}

export function Templates() {
  const { root, canEditProfile } = useWorkspaceContext();
  const readOnly = root === "/app" && !canEditProfile;
  return <><div className="view-heading"><div><p className="view-kicker">WORKSPACE / TEMPLATES</p><h1>Industry templates</h1><p>{readOnly ? "Workspace owners and managers can set up forms from these templates." : "Pick a starting point for guided setup."}</p></div>{root === "/app" && !readOnly && <Link className="button button-outline" href="/app/private-templates">Private templates</Link>}</div><TemplateGallery workspace={!readOnly && root === "/app"} canStartCustom={!readOnly} /></>;
}

export function Settings() {
  const { profile } = useWorkspaceContext();
  const { draft } = useWorkspace();
  const router = useRouter();
  if (!profile) return null;
  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / SETTINGS</p><h1>Business settings</h1>
      <p>Manage your business details, default currency and time zone for quotations.</p></div></div>
    <section className="panel setup-card settings-card">
      <BusinessForm profile={profile} initialQuote={draft} onSaved={() => router.refresh()} />
    </section>
  </>;
}
