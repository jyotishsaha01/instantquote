"use client";

import { useEffect, useState } from "react";
import { ChartNoAxesCombined, Eye, FileCheck, Globe, Link2, MousePointer2, PanelTop, PanelsTopLeft, Percent, QrCode, Users } from "lucide-react";
import { enquiryRate, reportPeriod, reportPeriods, sourceLabels, type ConversionReport, type ReportPeriod } from "../domain/conversion-report";
import type { BusinessProfile } from "../domain/business-profile";

const sourceIcons = {
  shared: Link2, inline: PanelsTopLeft, popup: PanelTop, qr: QrCode, button: MousePointer2, unknown: Globe,
};

export function WorkspaceConversionReport({ profile }: { profile: BusinessProfile }) {
  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [form, setForm] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<ConversionReport>();
  const [generators, setGenerators] = useState<ConversionReport["generators"]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ days: String(period) });
    if (form) query.set("form", form);
    void fetch(`/api/workspaces/${profile.id}/conversion?${query}`, {
      cache: "no-store", signal: abort.signal,
    }).then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then((data: ConversionReport) => {
      if (abort.signal.aborted) return;
      setReport(data);
      setGenerators(data.generators);
    }).catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => abort.abort();
  }, [period, form, profile.id, refresh]);

  const numbers = new Intl.NumberFormat(profile.locale);
  const percent = new Intl.NumberFormat(profile.locale, { style: "percent", maximumFractionDigits: 1 });
  const dates = new Intl.DateTimeFormat(profile.locale, { dateStyle: "medium", timeZone: "UTC" });
  const leading = report?.sources.filter(({ enquiries }) => enquiries > 0 && enquiries === report.sources[0].enquiries)
    .map(({ source }) => sourceLabels[source]) ?? [];
  const rateLabel = (enquiries: number, views: number) => {
    const rate = enquiryRate(enquiries, views);
    return rate === null ? "N/A" : percent.format(rate);
  };

  function changeFilters(nextPeriod: ReportPeriod, nextForm: string) {
    setReport(undefined);
    setError(false);
    setPeriod(nextPeriod);
    setForm(nextForm);
  }

  return <div className="business-performance">
    <div className="view-heading">
      <div className="performance-heading">
        <span className="performance-heading-icon"><ChartNoAxesCombined size={25} aria-hidden="true" /></span>
        <div><h1>Business performance</h1><p>{profile.name}</p></div>
      </div>
      <div className="performance-filters">
        <label className="input-field"><span>Date range</span>
          <select value={period} onChange={(event) => {
            const selected = reportPeriod(event.target.value);
            if (selected && selected !== period) changeFilters(selected, form);
          }}>{reportPeriods.map((days) => <option key={days} value={days}>Last {days} days</option>)}</select>
        </label>
        <label className="input-field"><span>Quotation generator</span>
          <select value={form} onChange={(event) => changeFilters(period, event.target.value)}>
            <option value="">All quotations</option>
            {generators.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
      </div>
    </div>
    {!report && !error && <p className="notice" role="status">Loading business performance…</p>}
    {error && <p className="notice error-notice" role="alert">Business performance couldn’t be loaded. <button type="button" className="text-link"
      onClick={() => { setError(false); setRefresh((value) => value + 1); }}>Try again</button></p>}
    {report && <>
      <div className="metrics-grid performance-metrics" aria-label="Performance summary">
        {[
          { label: "Quotation views", value: numbers.format(report.views), icon: Eye, help: "Recorded views of your public generators." },
          { label: "Customer enquiries", value: numbers.format(report.enquiries), icon: Users, help: "Enquiries customers submitted and we saved." },
          { label: "Enquiries per view", value: rateLabel(report.enquiries, report.views), icon: Percent, help: "Enquiries divided by views for this period." },
          { label: "Quotations accepted", value: numbers.format(report.accepted), icon: FileCheck, help: "Formal quotations customers accepted." },
        ].map(({ label, value, icon: Icon, help }) => <article className="panel metric" key={label}>
          <div><span>{label}</span><span className="metric-icon"><Icon size={18} aria-hidden="true" /></span></div>
          <strong>{value}</strong><small>{help}</small>
        </article>)}
      </div>
      <section className="performance-section" aria-labelledby="performance-sources">
        <h2 id="performance-sources">Where your enquiries come from</h2>
        <p>{dates.format(new Date(report.firstDate))} – {dates.format(new Date(report.lastDate))}
          <span className="performance-zone"> · {report.timeZone}</span> · Share of total enquiries</p>
        {!report.enquiries && <p className="panel performance-empty">No enquiries for these filters. Enquiries will appear here after customers submit them.</p>}
        {report.enquiries > 0 && <ul className="performance-bars" aria-label="Enquiries by source">
          {report.sources.map(({ source, enquiries }) => {
            const Icon = sourceIcons[source];
            return <li key={source}>
              <div><span><Icon size={17} aria-hidden="true" />{sourceLabels[source]}</span>
                <span><strong>{numbers.format(enquiries)}</strong> <small>{percent.format(enquiries / report.enquiries)}</small></span></div>
              <div className="performance-track" aria-hidden="true">
                <span style={{ width: (100 * enquiries / report.sources[0].enquiries) + "%" }} />
              </div>
            </li>;
          })}
        </ul>}
      </section>
      <section className="performance-section" aria-labelledby="performance-table">
        <h2 id="performance-table">Source performance</h2>
        <div className="panel performance-table">
          <table aria-labelledby="performance-table">
            <thead><tr><th scope="col">Source</th><th scope="col">Views</th><th scope="col">Enquiries</th><th scope="col">Rate</th></tr></thead>
            <tbody>{report.sources.map(({ source, views, enquiries }) => <tr key={source}>
              <th scope="row">{sourceLabels[source]}</th><td>{numbers.format(views)}</td><td>{numbers.format(enquiries)}</td>
              <td>{rateLabel(enquiries, views)}</td>
            </tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td>{numbers.format(report.views)}</td><td>{numbers.format(report.enquiries)}</td>
              <td>{rateLabel(report.enquiries, report.views)}</td></tr></tfoot>
          </table>
        </div>
        {report.enquiries > 0 && <aside className="performance-insight">
          <ChartNoAxesCombined size={20} aria-hidden="true" />
          <div><h3>Your best enquiry source</h3><p>
            {leading.length === 1
              ? `${leading[0]} generated the most enquiries during the selected period.`
              : `${new Intl.ListFormat(profile.locale).format(leading)} tied for the most enquiries during the selected period.`}
          </p></div>
        </aside>}
      </section>
    </>}
  </div>;
}
