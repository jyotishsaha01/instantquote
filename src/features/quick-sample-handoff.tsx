"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Wordmark } from "../components/ui";
import type { Quote } from "../domain/quote";
import { BusinessForm } from "./business-form";

export function QuickSampleHandoff({ quote, suggestedName, activeWorkspace, workspaceChoices, hasWorkspace }: {
  quote: Quote; suggestedName: string; activeWorkspace?: string; workspaceChoices: { id: string; name: string }[]; hasWorkspace: boolean;
}) {
  const [workspaceId, setWorkspace] = useState(workspaceChoices.find(({ id }) => id === activeWorkspace)?.id ?? workspaceChoices[0]?.id ?? "");
  const [justCreated, setJustCreated] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function importSample(id: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${id}/sample`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      window.location.assign(`/app/builder?form=${data.id}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The sample couldn’t be imported. Try again.");
      setBusy(false);
    }
  }

  return <main className="sample-shell">
    <header className="sample-nav"><Wordmark /><Link className="text-link" href="/app">Open workspace</Link></header>
    <section className="sample-panel panel">
      <h1>Keep your sample quote</h1>
      <p>{quote.title} · {quote.currency}. Start editing with the prices and appearance you tried.</p>
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {justCreated || workspaceChoices.length ? <>
        {!justCreated && <label className="input-field"><span>Destination workspace</span><select value={workspaceId} onChange={(event) => setWorkspace(event.target.value)}>
          {workspaceChoices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>}
        <button className="button button-primary" type="button" disabled={busy} onClick={() => void importSample(justCreated ?? workspaceId)}>
          {busy ? "Saving sample…" : "Save as a draft"} <ArrowRight size={17} />
        </button>
      </> : hasWorkspace ? <p>An Owner or Manager can save forms in a workspace. <Link href="/app/workspaces">Manage workspaces</Link></p>
        : <BusinessForm profile={null} initialQuote={quote} workspaceSetup sampleSetup={{ name: suggestedName }}
          onSaved={(business) => { setJustCreated(business.id); return importSample(business.id); }} />}
    </section>
  </main>;
}
