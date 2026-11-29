"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Globe, Inbox, Sparkles, Target } from "lucide-react";
import { acceptanceRate, formatEstimatedRevenue, reportPeriod, reportPeriods, type ConversionReport, type ReportPeriod } from "../domain/conversion-report";
import type { BusinessProfile } from "../domain/business-profile";

const metrics = [
  { key: "views", label: "Form views", icon: Globe, help: "One per browser tab and form each day." },
  { key: "estimates", label: "Estimates", icon: Sparkles, help: "Visits with a valid personalized estimate or saved enquiry." },
  { key: "enquiries", label: "Enquiries received", icon: Inbox, help: "Successfully saved customer enquiries." },
  { key: "quotations", label: "Quotations issued", icon: FileText, help: "Counts each quotation once, including manual quotations." },
  { key: "accepted", label: "Customer acceptances", icon: CheckCircle2, help: "Issued quotations accepted online, including historical revisions." },
  { key: "won", label: "Quotations marked won", icon: Target, help: "Issued quotations the business recorded as won." },
] as const;

export function WorkspaceConversionReport({ profile }: { profile: BusinessProfile }) {
  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<ConversionReport>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void fetch(`/api/workspaces/${profile.id}/conversion?days=${period}`, {
      cache: "no-store", signal: abort.signal,
    }).then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then((data: ConversionReport) => {
      if (!abort.signal.aborted) setReport(data);
    }).catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => abort.abort();
  }, [period, profile.id, refresh]);

  const numbers = new Intl.NumberFormat(profile.locale);
  const percent = new Intl.NumberFormat(profile.locale, { style: "percent", maximumFractionDigits: 1 });
  const dates = new Intl.DateTimeFormat(profile.locale, { dateStyle: "medium", timeZone: "UTC" });
  const rate = report ? acceptanceRate(report.accepted, report.quotations) : null;

  return <div className="view-stack">
    <div className="view-heading"><div><h1>Conversion</h1><p>See how customers move from your quotation forms to enquiries and accepted quotations.</p></div>
      <label className="input-field"><span>Reporting period</span><select value={period} onChange={(event) => {
        const selected = reportPeriod(event.target.value);
        if (selected && selected !== period) { setReport(undefined); setError(false); setPeriod(selected); }
      }}>{reportPeriods.map((days) => <option key={days} value={days}>Last {days} days</option>)}</select></label>
    </div>
    {!report && !error && <p role="status">Loading conversion report…</p>}
    {error && <p className="notice error-notice" role="alert">The conversion report is unavailable. <button type="button" className="text-link"
      onClick={() => { setError(false); setRefresh((value) => value + 1); }}>Try again</button></p>}
    {report && <>
      <p>{dates.format(new Date(report.firstDate))} – {dates.format(new Date(report.lastDate))} · {report.timeZone}</p>
      <div className="metrics-grid">{metrics.map(({ key, label, icon: Icon, help }) => <article className="panel metric" key={key}>
        <div><span>{label}</span><span className="metric-icon"><Icon size={19} /></span></div>
        <strong>{numbers.format(report[key])}</strong><small>{help}</small>
      </article>)}</div>
      <section className="panel space-y-3" aria-label="Quotation outcomes">
        <h2>Quotation outcomes</h2>
        <p><strong>Online acceptance rate</strong> · {rate === null ? "No quotations issued in this period" : percent.format(rate)}</p>
        <p><strong>Enquiries marked won</strong> · {numbers.format(report.enquiriesWon)}</p>
        <p><strong>Estimated revenue from quotations marked won</strong></p>
        {report.estimatedRevenue.length ? <ul>{report.estimatedRevenue.map(({ currency, cents }) =>
          <li key={currency}>{formatEstimatedRevenue(cents, currency, profile.locale)} {currency}</li>)}</ul>
          : <p>No quotations marked won in this period.</p>}
        <p className="muted">Estimates reflect the quotation amount when your team marked it won. Payments and profit are outside this estimate.</p>
      </section>
    </>}
  </div>;
}
