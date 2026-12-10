"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Maximize2, X } from "lucide-react";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { customerQuote } from "../domain/customer-quote";
import type { DraftConfiguration } from "../domain/quote-draft";
import { previewContact, type QuotePreviewResult } from "../domain/quote-preview";
import type { PublicQuote, QuoteFormSummary } from "../domain/quote-publication";
import type { Quote } from "../domain/quote";
import { QuoteForm } from "./quote-form";
import { previewViewports, QuotePreviewFrame, type PreviewDevice } from "./quote-preview-frame";

type PreviewVersion = { workspace: string; form?: QuoteFormSummary; configuration: DraftConfiguration; canGenerate: boolean };
type EmailPreview = { subject: string; body: string };
const endpoint = (workspace: string) => `/api/workspaces/${workspace}/quote-preview`;

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : "This preview couldn’t be loaded. Try again.";
}

export function BrandPreview({ quote, versions, issue, initialDevice = "desktop" }: {
  quote: Quote; versions?: PreviewVersion; issue?: string | null; initialDevice?: PreviewDevice;
}) {
  const draftKey = JSON.stringify(customerQuote(quote), (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
  const draftQuote = useMemo(() => JSON.parse(draftKey) as Quote, [draftKey]);
  const [device, setDevice] = useState<PreviewDevice>(initialDevice);
  const [mode, setMode] = useState<"inspect" | "test">("inspect");
  const [source, setSource] = useState<"draft" | "published">("draft");
  const [published, setPublished] = useState<(PublicQuote & { form: string })>();
  const [sourceError, setSourceError] = useState("");
  const [reset, setReset] = useState(0);
  const [completed, setCompleted] = useState<{ quote: Quote; result: QuotePreviewResult }>();
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const formId = versions?.form?.id;
  const publishedVersion = versions?.form?.publishedVersion;
  const workspace = versions?.workspace;
  const current = source === "published" && published && published.form === formId && published.version === publishedVersion ? published : undefined;
  const awaitingPublished = source === "published" && !current;
  const activeQuote = current?.quote ?? draftQuote;
  const result = completed?.quote === activeQuote && !(source === "draft" && issue) ? completed.result : undefined;
  const finish = useCallback((scenario: QuotePreviewResult | null) => {
    setCompleted(scenario ? { quote: activeQuote, result: scenario } : undefined);
  }, [activeQuote]);

  useEffect(() => {
    if (source !== "published" || !workspace || !formId || !publishedVersion || current) return;
    setSourceError("");
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`${endpoint(workspace)}?form=${encodeURIComponent(formId)}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(await responseError(response));
        const preview: PublicQuote = await response.json();
        if (preview.version !== publishedVersion) throw new Error("A newer version was published. Refresh the builder to preview it.");
        setPublished({ ...preview, form: formId });
      } catch (error) {
        if (!controller.signal.aborted) setSourceError(error instanceof Error ? error.message : "The published preview is unavailable.");
      }
    })();
    return () => controller.abort();
  }, [source, workspace, formId, publishedVersion, current]);

  useEffect(() => {
    if (source === "published" && !publishedVersion) setSource("draft");
  }, [source, publishedVersion]);

  function openFullScreen() {
    dialog.current?.showModal();
    setExpanded(true);
  }
  function resetTest() {
    setReset((value) => value + 1);
    setCompleted(undefined);
  }

  return <dialog ref={dialog} className="brand-preview live-quote-preview" aria-label="Customer preview"
    role={expanded ? undefined : "region"} onClose={() => {
      setExpanded(false);
      expand.current?.focus();
    }}>
    <div className="live-preview-toolbar">
      <div className="live-preview-heading">
        <div><strong>Customer preview</strong>
          <p className="muted" role="status">{source === "published" ? `Published version ${publishedVersion ?? ""} · Test only` : "Draft preview · Current edits"}</p>
        </div>
        <button ref={expand} type="button" className="button button-outline"
          onClick={() => expanded ? dialog.current?.close() : openFullScreen()}>
          {expanded ? <><X size={17} /> Close full screen</> : <><Maximize2 size={17} /> Full screen</>}
        </button>
      </div>
      <div className="live-preview-controls">
        <div className="inline-actions flex-wrap" role="group" aria-label="Preview interaction">
          <button type="button" className="button button-outline" aria-pressed={mode === "inspect"} onClick={() => setMode("inspect")}>Preview layout</button>
          <button type="button" className="button button-outline" aria-pressed={mode === "test"} onClick={() => setMode("test")}>Test as customer</button>
        </div>
        <label className="input-field"><span>Device</span><select value={device} onChange={(event) => setDevice(event.target.value as PreviewDevice)}>
          {Object.entries(previewViewports).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
        </select></label>
        {publishedVersion && <label className="input-field"><span>Version</span><select value={source} onChange={(event) => {
          setSource(event.target.value === "published" ? "published" : "draft");
        }}><option value="draft">Draft</option><option value="published">Published v{publishedVersion}</option></select></label>}
        {mode === "test" && <button type="button" className="text-link" onClick={resetTest}>Reset test selections</button>}
      </div>
      {mode === "test" && <p className="muted">Use fictional details. Test interactions stay in preview.</p>}
      {awaitingPublished && <p className={sourceError ? "notice error-notice" : "notice"} role={sourceError ? "alert" : "status"}>
        {sourceError || "Loading the published preview…"}
      </p>}
    </div>
    <QuotePreviewFrame device={device} unavailable={awaitingPublished}>
      <QuoteForm key={reset} quote={activeQuote} customerTest={{ mode, issue: source === "draft" ? issue : undefined, finish }} />
    </QuotePreviewFrame>
    {mode === "test" && !awaitingPublished && result && versions?.canGenerate && <PreviewDocuments
      key={`${source}:${formId ?? ""}:${current?.version ?? ""}:${reset}`} workspace={versions.workspace} result={result} quote={activeQuote}
      input={current ? { form: current.form, version: current.version } : { configuration: versions.configuration }} />}
  </dialog>;
}

function PreviewDocuments({ workspace, result, input, quote }: {
  workspace: string; result: QuotePreviewResult; quote: Quote; input: { form: string; version: number } | { configuration: DraftConfiguration };
}) {
  const [busy, setBusy] = useState<"pdf" | "email">();
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState("");
  const [email, setEmail] = useState<EmailPreview>();
  const request = useRef<AbortController>(null);
  const exact = result.totalCents !== null && (result.estimate?.outcome ?? "exact") === "exact";

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);

  async function prepare(kind: "pdf" | "email") {
    const controller = new AbortController();
    request.current = controller;
    setBusy(kind);
    setError("");
    try {
      const response = await fetch(endpoint(workspace), {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, answers: result.answers, ...input }), signal: controller.signal,
      });
      if (!response.ok) throw new Error(await responseError(response));
      if (kind === "pdf") {
        const document = await response.blob();
        if (!controller.signal.aborted) setPdf(URL.createObjectURL(document));
      } else setEmail(await response.json());
    } catch (issue) {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : "The sample couldn’t be generated.");
    } finally {
      if (!controller.signal.aborted) setBusy(undefined);
    }
  }

  return <section className="panel live-preview-documents space-y-3" aria-label="Sample documents">
    <h2>Sample documents</h2>
    <div className="inline-actions flex-wrap">
      <button type="button" className="button button-outline" disabled={Boolean(busy)} onClick={() => void prepare("pdf")}>
        {busy === "pdf" ? "Preparing PDF…" : "Preview sample PDF"}</button>
      {exact && <button type="button" className="button button-outline" disabled={Boolean(busy)} onClick={() => void prepare("email")}>
        {busy === "email" ? "Preparing email…" : "Preview sample email"}</button>}
    </div>
    {!exact && <p className="muted">The formal quotation email is available for an exact result.</p>}
    {pdf && <div className="inline-actions flex-wrap"><a className="text-link" href={pdf} target="_blank" rel="noopener noreferrer">Open sample PDF</a>
      <a className="text-link" href={pdf} download="sample-quotation.pdf">Download sample PDF</a></div>}
    {email && <div className="live-preview-email space-y-2" style={brandPresentation(resolveBrandTheme(quote.color, quote.branding)) as CSSProperties} role="status">
      <p>Sample recipient · {previewContact.email}</p><h3>{email.subject}</h3><p>{email.body}</p>
    </div>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
  </section>;
}
