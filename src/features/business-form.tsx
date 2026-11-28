"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ArrowRight, Save } from "lucide-react";
import { businessDefaults, currencies, type BusinessProfile, type BusinessValues } from "../domain/business-profile";
import { countryForTimeZone, timeZoneCountries, timeZoneLabel, timeZonesForCountry } from "../domain/country-time-zones";
import type { Quote } from "../domain/quote";
import { BrandEditor } from "./brand-editor";
import { useWorkspaceContext } from "./workspace";

type Props = {
  profile: BusinessProfile | null; initialQuote: Quote; next?: ReactNode;
  onSaved: (profile: BusinessProfile) => void | Promise<void>;
};

async function saveProfile(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "Couldn’t save the business profile.");
  return data as BusinessProfile;
}

export function BusinessForm({ profile, initialQuote, next, onSaved }: Props) {
  const { canEditProfile } = useWorkspaceContext();
  const [values, setValues] = useState<BusinessValues>(() => profile ?? { ...businessDefaults, name: initialQuote.business });
  const [country, setCountry] = useState(() => countryForTimeZone(values.timeZone));
  const [logo, setLogo] = useState(profile?.logoUrl ?? "");
  const [file, setFile] = useState<File | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const workspace = useRef(profile?.id);
  const choseTimeZone = useRef(false);
  const timeZones = timeZonesForCountry(country);
  const contactEmailId = useId();
  const countryId = useId();
  const timeZoneId = useId();

  useEffect(() => {
    if (workspace.current || choseTimeZone.current) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const browserCountry = countryForTimeZone(browserZone);
    if (!browserCountry) return;
    setCountry(browserCountry);
    setValues((current) => ({ ...current, timeZone: browserZone }));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEditProfile) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const path = workspace.current ? `/api/workspaces/${workspace.current}` : "/api/workspaces";
      let saved = await saveProfile(path, {
        method: workspace.current ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      workspace.current = saved.id;
      if (file !== undefined) {
        const body = new FormData();
        if (file) body.set("logo", file);
        saved = await saveProfile(`/api/workspaces/${saved.id}/logo`, file ? { method: "POST", body } : { method: "DELETE" });
        setFile(undefined);
      }
      setLogo(saved.logoUrl);
      await onSaved(saved);
      setMessage("Business profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save the business profile.");
    } finally {
      setBusy(false);
    }
  }

  function change<K extends keyof BusinessValues>(key: K, value: BusinessValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function changeCountry(nextCountry: string) {
    choseTimeZone.current = true;
    setCountry(nextCountry);
    const nextTimeZones = timeZonesForCountry(nextCountry);
    change("timeZone", !nextCountry ? "UTC" : nextTimeZones.length === 1 ? nextTimeZones[0] : "");
  }

  return <form className="business-form" onSubmit={submit}>
    {!canEditProfile && <p className="notice">Only workspace owners and admins can edit these details.</p>}
    <fieldset disabled={busy || !canEditProfile}>
      <BrandEditor quote={{ ...initialQuote, business: values.name, color: values.color, logo }}
        onLogoFile={setFile} onChange={(patch) => {
          if (patch.business !== undefined) change("name", patch.business);
          if (patch.color !== undefined) change("color", patch.color);
          if (patch.logo !== undefined) setLogo(patch.logo);
        }} />
      <div className="input-grid">
        <div className="input-field">
          <label htmlFor={contactEmailId}>Contact email</label>
          <input id={contactEmailId} type="email" value={values.contactEmail} maxLength={160}
            aria-describedby={`${contactEmailId}-hint`} onChange={(event) => change("contactEmail", event.target.value)} />
          <small id={`${contactEmailId}-hint`}>Receives new quotation enquiry alerts.</small>
        </div>
        <label className="input-field"><span>Default currency</span><select value={values.currency} onChange={(event) => change("currency", event.target.value as BusinessValues["currency"])}>
          {currencies.map((code) => <option key={code}>{code}</option>)}
        </select></label>
        <div className="input-field">
          <label htmlFor={countryId}>Country or territory</label>
          <select id={countryId} value={country} onChange={(event) => changeCountry(event.target.value)}>
            <option value="">Select a country or territory</option>
            {timeZoneCountries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <div className="input-field">
          <label htmlFor={timeZoneId}>Time zone</label>
          <select id={timeZoneId} value={values.timeZone} onChange={(event) => {
            choseTimeZone.current = true;
            change("timeZone", event.target.value);
          }} required>
            {country ? <option value="" disabled>Select a time zone</option> : <option value="UTC">UTC</option>}
            {values.timeZone && !timeZones.includes(values.timeZone) && values.timeZone !== "UTC" &&
              <option value={values.timeZone}>{timeZoneLabel(values.timeZone)}</option>}
            {timeZones.map((zone) => <option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}
          </select>
        </div>
        <label className="input-field"><span>Locale</span><input value={values.locale} maxLength={40} onChange={(event) => change("locale", event.target.value)} placeholder="en-US" required /></label>
      </div>
    </fieldset>
    {message && <p className="notice" role="status">{message}</p>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {(canEditProfile || next) && <div className={next ? "setup-actions" : "inline-actions"}>
      {next}
      {canEditProfile ? <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : next ? "Continue to pricing" : "Save business profile"}{next ? <ArrowRight size={16} /> : <Save size={16} />}</button>
        : next && profile && <button className="button button-primary" type="button" onClick={() => onSaved(profile)}>Continue to pricing <ArrowRight size={16} /></button>}
    </div>}
  </form>;
}
