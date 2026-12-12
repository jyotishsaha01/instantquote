import Link from "next/link";
import { use } from "react";
import { ArrowRight, CodeXml, FileText, Globe, Inbox, Layers3, Share2 } from "lucide-react";
import type { BusinessProfile } from "../domain/business-profile";
import { estimateLabel } from "../domain/quote";
import { enquiryStatusLabels } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import type { QuoteFormSummary } from "../domain/quote-publication";
import type { WorkspaceDashboardData } from "../server/workspace-dashboard";
import { CopyPublicLink } from "./copy-public-link";
import { SetupPrompt, type SetupProgress } from "./guided-setup";

export function WorkspaceDashboard({ profile, data: dashboard, canManageForms, forms = [], setup, preferenceKey }: {
  profile: BusinessProfile; data: Promise<WorkspaceDashboardData>; canManageForms: boolean; forms?: QuoteFormSummary[]; setup: SetupProgress | null; preferenceKey: string;
}) {
  const data = use(dashboard);
  const publicForms = forms.filter(({ publishedVersion }) => publishedVersion !== null).slice(0, 4);
  const metrics = [
    { label: "Published quote pages", value: data.publishedCount, caption: "Live quotation forms", icon: Globe },
    { label: "Draft forms", value: data.draftCount, caption: "Forms with no live version", icon: FileText },
    { label: "Customer enquiries", value: data.enquiryCount, caption: "Received from published quotations", icon: Inbox },
  ];
  const quickActions = [
    { href: "/app/builder", label: canManageForms ? "Create or edit forms" : "View quote forms", icon: FileText },
    ...(canManageForms ? [{ href: "/app/templates", label: "Browse templates", icon: Layers3 },
      { href: "/app/private-templates", label: "Private templates", icon: Layers3 }] : []),
    { href: "/app/leads", label: "View enquiries", icon: Inbox },
    { href: "/app/integration", label: "Website integration", icon: CodeXml },
  ];
  return <>
    <div className="view-heading"><div><h1>Business overview</h1><p>{`Manage ${profile.name}.`}</p></div></div>
    <div className="metrics-grid">{metrics.map(({ label, value, caption, icon: Icon }) => <article className="panel metric" key={label}>
      <div><span>{label}</span><span className="metric-icon"><Icon size={19} aria-hidden="true" /></span></div>
      <strong>{value ?? "—"}</strong><small>{value === null ? "Count unavailable" : caption}</small>
    </article>)}</div>
    {metrics.some(({ value }) => value === null) && <p className="notice error-notice" role="alert">Some statistics couldn’t be loaded. <a href="/app" className="text-link">Refresh dashboard</a>.</p>}
    {canManageForms && <SetupPrompt preferenceKey={preferenceKey} progress={setup} />}
    <nav className="dashboard-actions" aria-label="Quick actions">{quickActions.map(({ href, label, icon: Icon }) =>
      <Link key={href} href={href} className="button button-outline"><Icon size={16} aria-hidden="true" />{label}</Link>)}</nav>
    {publicForms.length > 0 && <section className="panel" aria-label="Live quote form links">
      <header className="panel-heading"><h2>Live quote forms</h2><Link href="/app/builder" className="text-link">Manage forms</Link></header>
      <ul className="team-list">
        {publicForms.map(({ id, title, slug }) => <li className="team-row" key={id}>
          <Link href={`/quote/${slug}`} target="_blank" rel="noopener" className="text-link">{title}<ArrowRight size={15} aria-hidden="true" /></Link>
          <div className="integration-actions dashboard-share-actions">
            <CopyPublicLink path={`/quote/${slug}?via=shared`} title={title} />
            <Link href={`/app/integration?form=${id}&share=1`} className="text-link" aria-label={`Share ${title}`}><Share2 size={15} aria-hidden="true" />Share</Link>
          </div>
        </li>)}
      </ul>
    </section>}
    <div className="dashboard-feed">
      <section className="panel">
        <header className="panel-heading"><div><h2>Recent enquiries</h2></div><Link href="/app/leads" className="text-link">All enquiries <ArrowRight size={15} /></Link></header>
        {!data.enquiries ? <div className="table-empty" role="alert">Recent enquiries couldn’t be loaded. <a className="text-link" href="/app">Try again</a></div>
          : data.enquiries.length === 0 ? <div className="table-empty"><Inbox size={25} aria-hidden="true" /><strong>No customer enquiries yet</strong>
            <span>Submissions from your hosted or embedded forms will appear here.</span></div>
            : <ul className="dashboard-list">{data.enquiries.map((item) => <li key={item.id}>
              <div><strong>{item.name}</strong><small>{item.title}</small>
                <small><time dateTime={item.occurredAt}>{formatWorkspaceTimestamp(item.occurredAt, profile)}</time></small></div>
              <div><strong>{estimateLabel(item.total, item.currency, item.estimate ?? undefined, profile.locale)}</strong><small>{enquiryStatusLabels[item.status]}</small></div>
            </li>)}</ul>}
      </section>
      <section className="panel">
        <header className="panel-heading"><div><h2>Recent business activity</h2><p>Publication history for this workspace.</p></div></header>
        {!data.publications ? <div className="table-empty" role="alert">Publication activity couldn’t be loaded. <a className="text-link" href="/app">Try again</a></div>
          : data.publications.length === 0 ? <div className="table-empty"><Globe size={25} aria-hidden="true" /><strong>No publications yet</strong>
            <span>{canManageForms ? "Publish a form to get a shareable link." : "Published forms will appear here."}</span></div>
            : <ul className="dashboard-list">{data.publications.map((item) => <li key={`${item.formId}:${item.version}`}>
              <div><Link className="text-link" href={`/app/builder?form=${item.formId}`}>{item.title}</Link>
                <small>{`Published version ${item.version}`}</small>
                <small><time dateTime={item.occurredAt}>{formatWorkspaceTimestamp(item.occurredAt, profile)}</time></small></div>
            </li>)}</ul>}
      </section>
    </div>
  </>;
}
