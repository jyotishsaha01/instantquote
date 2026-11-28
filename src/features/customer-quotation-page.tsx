"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { quotationShareToken, type CustomerQuotation } from "../domain/quotation-share";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { IssuedQuotationDetails } from "./issued-quotation-details";
import { saveQuotationPdf } from "./quotation-file";

type SharedDocument = { quotation: CustomerQuotation; expiresAt: string };
type ViewState = { status: "loading" | "unavailable" | "error" } |
  { status: "ready"; document: SharedDocument; token: string; logoSrc?: string };

function fetchQuotation(token: string, action: "view" | "logo" | "pdf", signal?: AbortSignal) {
  return fetch("/api/public-quotations/access", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, action }), credentials: "omit", cache: "no-store", signal,
  });
}

export function CustomerQuotationPage() {
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let request: AbortController | undefined;
    let logoSrc: string | undefined;
    let timer: number | undefined;

    function reset() {
      request?.abort();
      if (logoSrc) URL.revokeObjectURL(logoSrc);
      if (timer !== undefined) window.clearTimeout(timer);
      logoSrc = undefined;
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
        if (document.quotation.hasLogo) {
          const logo = await fetchQuotation(token, "logo", controller.signal).catch(() => null);
          if (logo?.ok && logo.headers.get("content-type") === "image/webp") {
            const image = await logo.blob().catch(() => null);
            if (!image || controller.signal.aborted) return;
            logoSrc = URL.createObjectURL(image);
            setView({ status: "ready", document, token, logoSrc });
          }
        }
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

  async function download() {
    if (view.status !== "ready" || busy) return;
    const { token, document: { quotation } } = view;
    setBusy(true);
    setError("");
    try {
      const response = await fetchQuotation(token, "pdf");
      if (response.status === 404) {
        setView({ status: "unavailable" });
        return;
      }
      await saveQuotationPdf(response, `quotation-${quotation.id}-r${quotation.revision}.pdf`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The PDF could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-7 sm:py-14">
    <section className="panel space-y-4 p-5 [overflow-wrap:anywhere] sm:p-8" aria-labelledby="customer-quotation-title">
      <h1 id="customer-quotation-title" className="text-2xl font-semibold">Quotation</h1>
      {view.status === "loading" && <p role="status">Loading quotation…</p>}
      {view.status === "unavailable" && <p role="status">This quotation link is unavailable. Ask the business for a new link.</p>}
      {view.status === "error" && <>
        <p role="alert">The quotation could not be loaded. Try again.</p>
        <button type="button" className="button button-outline" onClick={() => setRetry((count) => count + 1)}>Try again</button>
      </>}
      {view.status === "ready" && <>
        <IssuedQuotationDetails quotation={view.document.quotation} logoSrc={view.logoSrc} />
        <p className="muted">Booking requires confirmation from the business.</p>
        <p className="muted">Link expires <time dateTime={view.document.expiresAt}>
          {formatWorkspaceTimestamp(view.document.expiresAt, view.document.quotation)}</time>.</p>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void download()}>
          <Download size={15} /> {busy ? "Preparing PDF…" : "Download PDF"}
        </button>
        {error && <p role="alert" className="notice error-notice">{error}</p>}
      </>}
    </section>
  </main>;
}
