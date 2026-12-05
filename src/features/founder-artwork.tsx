"use client";

import { useEffect,useState,type FormEvent } from "react";
import type { ProductEnvironment } from "../domain/product-configuration";
import { studioArtwork,templateArtwork,type TemplateDesign } from "../domain/template-design";
import { Select } from "./founder-inputs";

type Artwork = {key:string;title:string;provenance?:string;released?:boolean};

export function FounderArtwork({environment,value,change}: {environment:ProductEnvironment;value:TemplateDesign["artwork"];
  change:(next:TemplateDesign["artwork"]) => void}) {
  const endpoint = "/api/founder/artwork?environment=" + environment;
  const [library,setLibrary] = useState<Artwork[]>([]);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint,{signal:controller.signal}).then(async (response) => {
      if (!response.ok) throw new Error("Artwork library is unavailable.");
      setLibrary(await response.json());
    }).catch(() => { if (!controller.signal.aborted) setError("Artwork library is unavailable."); });
    return () => controller.abort();
  },[endpoint]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch(endpoint,{method:"POST",body:new FormData(form)});
      const result = await response.json();
      if (!response.ok || !studioArtwork(result.key)) throw new Error(result.error ?? "Artwork could not be uploaded.");
      setLibrary((previous) => [...previous,result]);
      change(result.key);
      form.reset();
      setNotice("Artwork uploaded and selected. Save the draft to keep this choice.");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Artwork could not be uploaded.");
    } finally { setBusy(false); }
  }

  const selected = library.find((item) => item.key === value);
  const entries = [...library.map(({key,title}):[string,string] => [key,title]),...templateArtwork];
  if (studioArtwork(value) && !selected) entries.unshift([value,"Saved Studio artwork"]);

  return <div className="space-y-3">
    <Select label="Original artwork" value={value} options={entries} change={(artwork) => change(artwork as TemplateDesign["artwork"])} />
    {selected?.provenance && <p className="muted">Source record · {selected.provenance}</p>}
    <details className="space-y-3">
      <summary>Upload original artwork</summary>
      <form className="space-y-3" onSubmit={upload}>
        <label className="input-field"><span>Image file</span><input type="file" name="image" accept="image/jpeg,image/png,image/webp" required /></label>
        <label className="input-field"><span>Artwork title</span><input name="title" required maxLength={80} /></label>
        <label className="input-field"><span>Generation source and date</span><input name="provenance" required maxLength={280} /></label>
        <label className="check-field"><input type="checkbox" name="rights" value="confirmed" required />
          I confirm this artwork was generated for InstantQuote and we have the right to publish it</label>
        <button className="button button-outline" disabled={busy}>{busy ? "Optimizing artwork…" : "Upload artwork"}</button>
      </form>
    </details>
    {notice && <p role="status" className="notice">{notice}</p>}
    {error && <p role="alert" className="notice error-notice">{error}</p>}
  </div>;
}
