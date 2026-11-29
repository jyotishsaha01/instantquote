"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Check, Download } from "lucide-react";
import { quotationShareToken, type CustomerQuotation, type QuotationCustomerOptions } from "../domain/quotation-share";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { IssuedQuotationDetails } from "./issued-quotation-details";
import { saveQuotationPdf } from "./quotation-file";

type SharedDocument = { quotation: CustomerQuotation; expiresAt: string; acceptedAt: string | null; options: QuotationCustomerOptions };
type ViewState = { status: "loading" | "unavailable" | "error" } |
  { status: "ready"; document: SharedDocument; token: string; assets?: Partial<Record<"logo" | "cover", string>> };

function fetchQuotation(token: string, action: "view" | "logo" | "cover" | "pdf" | "accept", signal?: AbortSignal) {
  return fetch("/api/public-quotations/access", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, action }), credentials: "omit", cache: "no-store", signal,
  });
}

export function CustomerQuotationPage() {
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState<"pdf" | "accept" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let request: AbortController | undefined;
    const assets: Partial<Record<"logo" | "cover", string>> = {};
    let timer: number | undefined;

    function reset() {
      request?.abort();
      for (const asset of ["logo", "cover"] as const) {
        if (assets[asset]) URL.revokeObjectURL(assets[asset]);
        delete assets[asset];
      }
      if (timer !== undefined) window.clearTimeout(timer);
    }

    async function load() {
      reset();
      setError("");
      setView({ status: "loading" });
      const token = window.location.hash.slice(1);
      if (!quotationShareToken.test(token)) {
        setView({ status: "unavailable" });
        return;
      }
      const controller = new AbortController();
      request = controller;

      try {
        const response = await fetchQuotation(token, "view", controller.signal);
        if (!response.ok) {
          if (!controller.signal.aborted) setView({ status: response.status === 404 ? "unavailable" : "error" });
          return;
        }
        const document: SharedDocument = await response.json();
        if (controller.signal.aborted) return;
        setView({ status: "ready", document, token });
        function expire() {
          const delay = Date.parse(document.expiresAt) - Date.now();
          if (delay <= 0) {
            reset();
            setView({ status: "unavailable" });
          } else timer = window.setTimeout(expire, Math.min(delay, 2_147_000_000));
        }
        expire();
        await Promise.allSettled((["logo", "cover"] as const).map(async (asset) => {
          if (!(asset === "logo" ? document.quotation.hasLogo : document.quotation.hasCover) || controller.signal.aborted) return;
          const response = await fetchQuotation(token, asset, controller.signal);
          if (!response.ok || response.headers.get("content-type") !== "image/webp") return;
          const image = await response.blob();
          if (!controller.signal.aborted) assets[asset] = URL.createObjectURL(image);
        }));
        if (!controller.signal.aborted) setView((current) => current.status === "ready" && current.token === token
          ? { ...current, assets: { ...assets } } : current);
      } catch {
        if (!controller.signal.aborted) setView({ status: "error" });
      }
    }

    void load();
    window.addEventListener("hashchange", load);
    return () => {
      window.removeEventListener("hashchange", load);
      reset();
    };
  }, [retry]);

  async function act(action: "pdf" | "accept") {
    if (view.status !== "ready" || busy) return;
    if (action === "accept" && !window.confirm("Accept this quotation and its stated terms?")) return;
    const { token, document: { quotation } } = view;
    setBusy(action);
    setError("");
    try {
      const response = await fetchQuotation(token, action);
      if (response.status === 404) {
        setView((current) => current.status === "ready" && current.token === token ? { status: "unavailable" } : current);
        return;
      }
      if (action === "pdf") {
        await saveQuotationPdf(response, `quotation-${quotation.id}-r${quotation.revision}.pdf`);
      } else {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "The quotation could not be accepted. Try again.");
        setView((current) => current.status === "ready" && current.token === token
          ? { ...current, document: { ...current.document, acceptedAt: result.acceptedAt } } : current);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The request could not be completed. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const branding = view.status === "ready" && view.document.quotation.branding
    ? brandPresentation(resolveBrandTheme(view.document.quotation.brandColor, view.document.quotation.branding)) : undefined;
  return <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-7 sm:py-14">
    <section className={`panel space-y-4 p-5 [overflow-wrap:anywhere] sm:p-8 ${branding ? "branded-quotation" : ""}`}
      style={branding as CSSProperties} aria-labelledby="customer-quotation-title">
      <h1 id="customer-quotation-title" className="text-2xl font-semibold">Quotation</h1>
      {view.status === "loading" && <p role="status">Loading quotation…</p>}
      {view.status === "unavailable" && <p role="status">This quotation link is unavailable. Ask the business for a new link.</p>}
      {view.status === "error" && <>
        <p role="alert">The quotation could not be loaded. Try again.</p>
        <button type="button" className="button button-outline" onClick={() => setRetry((count) => count + 1)}>Try again</button>
      </>}
      {view.status === "ready" && <>
        <IssuedQuotationDetails quotation={view.document.quotation} logoSrc={view.assets?.logo} coverSrc={view.assets?.cover} />
        <p className="muted">Booking requires confirmation from the business.</p>
        <p className="muted">Link expires <time dateTime={view.document.expiresAt}>
          {formatWorkspaceTimestamp(view.document.expiresAt, view.document.quotation)}</time>.</p>
        <div className="flex flex-wrap gap-2">
          {view.document.options.acceptanceEnabled && !view.document.acceptedAt &&
            <button type="button" className={branding ? "button brand-button" : "button button-primary"} disabled={busy !== null} onClick={() => void act("accept")}>
              <Check size={15} /> {busy === "accept" ? "Recording acceptance…" : "Accept quotation"}
            </button>}
          <button type="button" className="button button-outline" disabled={busy !== null} onClick={() => void act("pdf")}>
            <Download size={15} /> {busy === "pdf" ? "Preparing PDF…" : "Download PDF"}
          </button>
        </div>
        {view.document.acceptedAt && <p role="status"><strong>Quotation accepted</strong> · <time dateTime={view.document.acceptedAt}>
          {formatWorkspaceTimestamp(view.document.acceptedAt, view.document.quotation)}</time></p>}
        {(view.document.options.whatsapp || view.document.options.email || view.document.options.phone) &&
          <div className="space-y-2">
            <p className="font-semibold">Contact the business</p>
            <div className="flex flex-wrap gap-2">
              {view.document.options.whatsapp && <a className="button button-outline" target="_blank" rel="noreferrer"
                href={`https://wa.me/${view.document.options.whatsapp.slice(1)}`}>WhatsApp</a>}
              {view.document.options.email && <a className="button button-outline"
                href={`mailto:${view.document.options.email.split("@").map(encodeURIComponent).join("@")}`}>Email</a>}
              {view.document.options.phone && <a className="button button-outline"
                href={`tel:${view.document.options.phone}`}>Call</a>}
            </div>
          </div>}
        {error && <p role="alert" className="notice error-notice">{error}</p>}
      </>}
    </section>
  </main>;
}
