"use client";

import { ArrowLeft, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { currencies } from "../domain/business-profile";
import { currencyDigits, minorDecimal } from "../domain/currency";
import { parseManualPrice } from "../domain/manual-quotation";
import { money, type Currency } from "../domain/quote";
import type { CatalogueService, ServiceCataloguePage } from "../domain/service-catalogue";

function CatalogueBrowser({ url, currency, status = "active", action, actionLabel }: {
  url: string; currency?: Currency; status?: "active" | "archived";
  action: (service: CatalogueService) => void; actionLabel: string;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ServiceCataloguePage>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ status, page: String(page), q: query });
      if (currency) params.set("currency", currency);
      void fetch(url + "?" + params, { signal: abort.signal, cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error();
          return response.json();
        }).then((result: ServiceCataloguePage) => { if (!abort.signal.aborted) setList(result); })
        .catch(() => { if (!abort.signal.aborted) setError(true); });
    }, query ? 180 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [url, page, query, currency, status, retry]);

  function navigate(newPage: number) {
    setList(undefined);
    setError(false);
    setPage(newPage);
  }

  return <div className="space-y-3">
    <label className="input-field"><span>Search services</span><input type="search" value={query} maxLength={120}
      onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
      onChange={(event) => { setQuery(event.target.value); navigate(1); }} /></label>
    {!list && !error && <p role="status">Loading services…</p>}
    {error && <p className="notice error-notice" role="alert">Services could not be loaded. <button type="button" className="text-link"
      onClick={() => { setError(false); setRetry((value) => value + 1); }}>Try again</button></p>}
    {list?.services.length === 0 && <p>{currency ? `No active services match in ${currency}.` : "No matching services."}</p>}
    <ul className="divide-y">{list?.services.map((service) => <li key={service.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0 break-words"><strong>{service.name}</strong>
        <p>{money(service.unitCents, service.currency)} {service.currency}</p></div>
      <button type="button" aria-label={`${actionLabel} ${service.name}`} className="button button-outline"
        onClick={() => action(service)}>{actionLabel}</button>
    </li>)}</ul>
    <div className="inline-actions">
      {page > 1 && <button type="button" className="button button-quiet" onClick={() => navigate(page - 1)}>Previous</button>}
      {list?.hasMore && <button type="button" className="button button-quiet" onClick={() => navigate(page + 1)}>Next</button>}
    </div>
  </div>;
}

export function CatalogueItemPicker({ url, currency, onPick }: { url: string; currency: Currency; onPick: (service: CatalogueService) => void }) {
  const [open, setOpen] = useState(false);
  return <div className="space-y-3">
    <button type="button" className="button button-outline" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Close saved services" : "Add saved service"}
    </button>
    {open && <CatalogueBrowser key={currency} url={url} currency={currency} actionLabel="Add" action={(service) => {
      onPick(service);
      setOpen(false);
    }} />}
  </div>;
}

function CatalogueServiceEditor({ url, service, onClose }: { url: string; service: CatalogueService; onClose: () => void }) {
  const [name, setName] = useState(service.name);
  const [currency, setCurrency] = useState(service.currency);
  const [price, setPrice] = useState(service.version ? minorDecimal(service.unitCents, currencyDigits[service.currency]) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const intent = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ?? "save";
    const amount = parseManualPrice(price, currency);
    if (intent === "save" && (!name.trim() || price === "" || amount === null)) {
      setError("Enter a service name and unit price. Use 0 for a service without a charge.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + "/" + service.id, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: intent, version: service.version,
          ...(intent === "save" && { name, currency, unitCents: amount }) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The service could not be updated.");
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The service could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="space-y-3" onSubmit={submit}>
    <fieldset disabled={busy} className="space-y-3">
      <legend className="font-semibold">{service.version ? "Edit saved service" : "New service"}</legend>
      {service.archived ? <p>Restore {service.name} to use it in new quotations.</p> : <>
        <label className="input-field"><span>Service name</span><input maxLength={120} value={name}
          onChange={(event) => setName(event.target.value)} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="input-field"><span>Currency</span><select value={currency}
            onChange={(event) => setCurrency(event.target.value as Currency)}>{currencies.map((item) =>
              <option key={item}>{item}</option>)}</select></label>
          <label className="input-field"><span>Unit price</span><input inputMode="decimal" value={price}
            onChange={(event) => setPrice(event.target.value)} /></label>
        </div>
      </>}
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      <div className="inline-actions flex-wrap">
        {service.archived ? <button className="button button-primary" value="restore">Restore service</button> : <>
          <button className="button button-primary" value="save">Save service</button>
          {service.version > 0 && <button className="button button-outline" value="archive">Archive service</button>}
        </>}
        <button type="button" className="button button-quiet" onClick={onClose}>Done</button>
      </div>
    </fieldset>
  </form>;
}

export function ServiceCatalogue({ url, currency, onClose }: { url: string; currency: Currency; onClose: () => void }) {
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [service, setService] = useState<CatalogueService>();
  return <section className="panel space-y-4" aria-label="Saved services">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2>Saved services</h2><p>Reuse descriptions and prices across quotations.</p></div>
      <button type="button" className="text-link" onClick={onClose}><ArrowLeft size={16} /> All manual quotations</button>
    </div>
    {service ? <CatalogueServiceEditor url={url} service={service} onClose={() => setService(undefined)} /> : <>
      <div className="inline-actions flex-wrap">
        <button type="button" className="button button-primary" onClick={() => setService({
          id: crypto.randomUUID(), name: "", currency, unitCents: 0, version: 0, archived: false,
        })}><Plus size={16} /> New service</button>
        <button type="button" className="button button-outline" onClick={() => setStatus(status === "active" ? "archived" : "active")}>
          {status === "active" ? "Show archived services" : "Show active services"}
        </button>
      </div>
      <CatalogueBrowser key={status} url={url} status={status} action={setService} actionLabel={status === "active" ? "Edit" : "Open"} />
    </>}
  </section>;
}
