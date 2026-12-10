"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function FounderMfa() {
  const router = useRouter();
  const [factors,setFactors] = useState<{id:string;label:string}[]>([]);
  const [factor,setFactor] = useState("");
  const [setup,setSetup] = useState("");
  const [code,setCode] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/founder/mfa",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(factor ? {action:"verify",factor,code} : {action:"prepare"})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Founder verification is unavailable.");
      if (result.verified) { setSetup(""); setCode(""); router.refresh(); }
      else { setFactors(result.factors); setFactor(result.factors[0].id); setSetup(result.setup ?? ""); }
    } catch (issue) { setError((issue as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="panel space-y-4" onSubmit={submit}>
    <h2>Verify your identity</h2>
    {setup && <p>Add this setup key to your authenticator app, then enter the six-digit code. <code>{setup}</code></p>}
    {factors.length > 1 && <label className="input-field">Authenticator<select value={factor} onChange={(event) => setFactor(event.target.value)}>
      {factors.map(({id,label}) => <option key={id} value={id}>{label}</option>)}</select></label>}
    {factor && <label className="input-field">Authenticator code<input value={code} onChange={(event) => setCode(event.target.value)}
      maxLength={6} inputMode="numeric" autoComplete="one-time-code" required /></label>}
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    <button disabled={busy} className="button button-primary">{factor ? "Verify code" : "Continue to verification"}</button>
  </form>;
}
