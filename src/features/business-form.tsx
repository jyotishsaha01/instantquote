"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ArrowRight, Save } from "lucide-react";
import { businessDefaults, businessDetailDefaults, businessInfoDefaults, currencies, type BusinessDetails, type BusinessInfo, type BusinessProfile, type BusinessValues } from "../domain/business-profile";
import { launchCountry, launchMarkets, regionalSettings, suggestedLocale } from "../domain/markets";
import { defaultBrandTheme, type BrandTheme } from "../domain/branding";
import { countryForTimeZone, timeZoneCountries, timeZoneLabel, timeZonesForCountry } from "../domain/country-time-zones";
import type { Quote } from "../domain/quote";
import { templateFor, templates } from "../domain/templates";
import { BrandEditor } from "./brand-editor";
import { BrandAppearance, BrandPreview } from "./brand-appearance";
import { useProductCatalogue } from "./product-catalogue";
import { useWorkspaceContext } from "./workspace";

type Props = {
  profile: BusinessProfile | null; initialQuote: Quote; next?: ReactNode; workspaceSetup?: boolean; sampleSetup?: { name: string };
  onSaved: (profile: BusinessProfile) => void | Promise<void>;
};

function regionDefaults(country: string, locale: string) {
  return { locale: suggestedLocale(country, locale), currency: regionalSettings(country).currency };
}

async function saveProfile(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "Couldn’t save the business profile.");
  return data as BusinessProfile;
}

export function BusinessForm({ profile, initialQuote, next, workspaceSetup = false, sampleSetup, onSaved }: Props) {
  const { canEditProfile } = useWorkspaceContext();
  const canSave = workspaceSetup || canEditProfile;
  const advanced = Boolean(profile && !workspaceSetup && !next);
  const [values, setValues] = useState<BusinessValues & BusinessDetails>(() => {
    if (profile) {
      const { branding: _branding, info: _info, coverUrl: _cover, logoUrl: _logo, id: _id, ...fields } = profile;
      return fields;
    }
    if (sampleSetup) return {
      ...businessDefaults, ...businessDetailDefaults,
      name: sampleSetup.name, industry: templateFor(initialQuote.industry)?.name ?? "",
      countryCode: initialQuote.countryCode ?? "", locale: initialQuote.locale ?? businessDefaults.locale,
      timeZone: initialQuote.timeZone ?? businessDefaults.timeZone, currency: initialQuote.currency, color: initialQuote.color,
    };
    return { ...businessDefaults, ...businessDetailDefaults,
      industry: workspaceSetup ? "" : templateFor(initialQuote.industry)?.name ?? "" };
  });
  const [logo, setLogo] = useState(profile?.logoUrl ?? "");
  const [cover, setCover] = useState(profile?.coverUrl ?? "");
  const [theme, setTheme] = useState<BrandTheme>(profile?.branding ?? defaultBrandTheme);
  const [info, setInfo] = useState<BusinessInfo>(profile?.info ?? businessInfoDefaults);
  const [file, setFile] = useState<File | null>();
  const [coverFile, setCoverFile] = useState<File | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const workspace = useRef(profile?.id);
  const creationRequest = useRef<string>(undefined);
  const choseTimeZone = useRef(false);
  const choseCurrency = useRef(false);
  const choseLocale = useRef(false);
  const {markets} = useProductCatalogue();
  const timeZones = timeZonesForCountry(values.countryCode);
  const legacyCountry = profile?.countryCode && !launchCountry(profile.countryCode) ? profile.countryCode : "";
  const market = markets[values.countryCode];
  const region = market ? { ...regionalSettings(values.countryCode), currency:market.currency,tax:market.taxLabel,
    phone:market.phone,postal:market.postal,address:market.terminology,measurement:market.unit } : regionalSettings(values.countryCode);
  const contactEmailId = useId();
  const countryId = useId();
  const currencyId = useId();
  const timeZoneId = useId();
  const industryOptionsId = useId();

  useEffect(() => {
    if (workspace.current || choseTimeZone.current || sampleSetup) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const browserCountry = countryForTimeZone(browserZone);
    if (!launchCountry(browserCountry)) return;
    const suggested = regionDefaults(browserCountry, navigator.language || businessDefaults.locale);
    setValues((current) => ({ ...current, countryCode: browserCountry, timeZone: timeZonesForCountry(browserCountry).includes(browserZone) ? browserZone : timeZonesForCountry(browserCountry)[0],
      currency: choseCurrency.current ? current.currency : markets[browserCountry]?.currency ?? suggested.currency ?? current.currency,
      locale: choseLocale.current ? current.locale : suggested.locale }));
  }, [sampleSetup,markets]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || busy) return;
    if (profile && (values.countryCode !== profile.countryCode || values.timeZone !== profile.timeZone || values.currency !== profile.currency)
      && !window.confirm("Apply these regional defaults to future configurations? Published quotations keep their saved country, currency and time zone. Review any unpinned draft prices before publishing.")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const path = workspace.current ? `/api/workspaces/${workspace.current}` : "/api/workspaces";
      if (!workspace.current) creationRequest.current ??= crypto.randomUUID();
      const { primary: _primary, ...branding } = theme;
      let saved = await saveProfile(path, {
        method: workspace.current ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, ...(advanced && { branding, info }), requestId: workspace.current ? undefined : creationRequest.current }),
      });
      workspace.current = saved.id;
      if (file !== undefined) {
        const body = new FormData();
        if (file) body.set("logo", file);
        saved = await saveProfile(`/api/workspaces/${saved.id}/logo`, file ? { method: "POST", body } : { method: "DELETE" });
        setFile(undefined);
      }
      if (coverFile !== undefined) {
        const body = new FormData();
        if (coverFile) body.set("cover", coverFile);
        saved = await saveProfile(`/api/workspaces/${saved.id}/cover`, coverFile ? { method: "POST", body } : { method: "DELETE" });
        setCoverFile(undefined);
      }
      setLogo(saved.logoUrl);
      setCover(saved.coverUrl);
      await onSaved(saved);
      setMessage("Business profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save the business profile.");
    } finally {
      setBusy(false);
    }
  }

  function change<K extends keyof (BusinessValues & BusinessDetails)>(key: K, value: (BusinessValues & BusinessDetails)[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function changeCountry(nextCountry: string) {
    choseTimeZone.current = true;
    const nextTimeZones = timeZonesForCountry(nextCountry);
    setValues((current) => ({ ...current, countryCode: nextCountry,
      timeZone: !nextCountry ? "UTC" : nextTimeZones.includes(current.timeZone) ? current.timeZone : markets[nextCountry]?.timeZone ?? (nextTimeZones.length === 1 ? nextTimeZones[0] : "") }));
  }

  const preview = { ...initialQuote, business: values.name, color: values.color, logo, cover,
    branding: { ...theme, primary: values.color }, description: info.description };
  return <><form className="business-form" onSubmit={submit}>
    {!canSave && <p className="notice">Only workspace owners and managers can edit these details.</p>}
    <fieldset disabled={busy || !canSave}>
      {workspaceSetup ? <label className="input-field"><span>Business name</span><input required maxLength={70}
        autoComplete="organization" value={values.name} onChange={(event) => change("name", event.target.value)} /></label> :
      <BrandEditor quote={preview}
        onLogoFile={setFile} onCoverFile={advanced ? setCoverFile : undefined} onChange={(patch) => {
          if (patch.business !== undefined) change("name", patch.business);
          if (patch.color !== undefined) change("color", patch.color);
          if (patch.logo !== undefined) setLogo(patch.logo);
          if (patch.cover !== undefined) setCover(patch.cover);
        }} />}
      {advanced && <BrandAppearance value={theme} includePrimary={false} resetLabel="Reset appearance"
        change={(key, value) => setTheme((current) => ({ ...current, [key]: value }))}
        reset={() => { setTheme(defaultBrandTheme); change("color", defaultBrandTheme.primary); }} />}
      <div className="input-grid">
        <label className="input-field"><span>Industry</span><input list={industryOptionsId} value={values.industry}
          required={!profile} maxLength={80} onChange={(event) => change("industry", event.target.value)} /></label>
        <datalist id={industryOptionsId}>{templates.map(({ id, name }) => <option key={id} value={name} />)}</datalist>
        <label className="input-field"><span>Website <small>(optional)</small></span><input type="url" value={values.website}
          maxLength={500} placeholder="https://example.com" onChange={(event) => change("website", event.target.value)} /></label>
        {!workspaceSetup && <div className="input-field">
          <label htmlFor={contactEmailId}>Contact email</label>
          <input id={contactEmailId} type="email" value={values.contactEmail} maxLength={160}
            aria-describedby={`${contactEmailId}-hint`} onChange={(event) => change("contactEmail", event.target.value)} />
          <small id={`${contactEmailId}-hint`}>Receives new quotation enquiry alerts.</small>
        </div>}
        <div className="input-field"><label htmlFor={currencyId}>Default currency</label><select id={currencyId} value={values.currency} onChange={(event) => {
          choseCurrency.current = true;
          change("currency", event.target.value as BusinessValues["currency"]);
        }}>
          {currencies.map((code) => <option key={code}>{code}</option>)}
        </select>
          {values.countryCode && <small>
            {region.currency
              ? `Suggested currency ${region.currency} · Tax terminology ${region.tax}.`
              : "Use the currency and tax name appropriate for your business."}
            <button className="text-link" type="button" onClick={() => {
              const defaults = regionDefaults(values.countryCode, values.locale || navigator.language);
              choseCurrency.current = true;
              choseLocale.current = true;
              setValues((current) => ({ ...current, locale: defaults.locale, currency: defaults.currency ?? current.currency }));
            }}>Use regional defaults</button>
          </small>}
        </div>
        <div className="input-field">
          <label htmlFor={countryId}>Country or territory</label>
          <select id={countryId} value={values.countryCode} required={!profile} onChange={(event) => changeCountry(event.target.value)}>
            <option value="">Select a country or territory</option>
            {launchMarkets.map(({ id, label, countries }) => <option key={id} value={countries[0] ?? id} disabled={!countries.length}>
              {markets[id]?.name ?? label}{!countries.length && " — country availability pending"}
            </option>)}
            {legacyCountry && <option value={legacyCountry}>{timeZoneCountries.find(({ code }) => code === legacyCountry)?.name ?? legacyCountry} (existing workspace)</option>}
          </select>
        </div>
        <div className="input-field">
          <label htmlFor={timeZoneId}>Time zone</label>
          <select id={timeZoneId} value={values.timeZone} onChange={(event) => {
            choseTimeZone.current = true;
            change("timeZone", event.target.value);
          }} required>
            <option value="" disabled>Select a time zone</option>
            {(!values.countryCode || values.timeZone === "UTC") && <option value="UTC">UTC</option>}
            {values.timeZone && !timeZones.includes(values.timeZone) && values.timeZone !== "UTC" &&
              <option value={values.timeZone}>{timeZoneLabel(values.timeZone)}</option>}
            {timeZones.map((zone) => <option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}
          </select>
        </div>
        {!workspaceSetup && <label className="input-field"><span>Locale</span><input value={values.locale} maxLength={40} onChange={(event) => {
          choseLocale.current = true;
          change("locale", event.target.value);
        }} placeholder="en-US" required /></label>}
      </div>
      {advanced && <div className="input-grid">
        <label className="input-field"><span>Business phone</span><input type="tel" placeholder={region.phone || undefined} maxLength={40} value={info.phone}
          onChange={(event) => setInfo({ ...info, phone: event.target.value })} /></label>
        <label className="input-field"><span>Tax registration</span><input maxLength={100} value={info.taxRegistration}
          onChange={(event) => setInfo({ ...info, taxRegistration: event.target.value })} /></label>
        <label className="input-field"><span>Business address</span><textarea placeholder={region.address} rows={2} maxLength={450} value={info.address}
          onChange={(event) => setInfo({ ...info, address: event.target.value })} /></label>
        <label className="input-field"><span>Customer-facing description</span><textarea rows={2} maxLength={350} value={info.description}
          onChange={(event) => setInfo({ ...info, description: event.target.value })} /></label>
        <label className="input-field"><span>Default quotation validity (days)</span><input type="number" min={1} max={365}
          value={info.validityDays || ""} onChange={(event) => setInfo({ ...info, validityDays: Number(event.target.value) })} /></label>
        <label className="input-field"><span>Default quotation terms</span><textarea rows={3} maxLength={2000} value={info.terms}
          onChange={(event) => setInfo({ ...info, terms: event.target.value })} /></label>
      </div>}
    </fieldset>
    {message && <p className="notice" role="status">{message}</p>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {(canSave || next) && <div className={next ? "setup-actions" : "inline-actions"}>
      {next}
      {canSave ? <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : workspaceSetup ? "Create workspace" : next ? "Continue to pricing" : "Save business profile"}{next || workspaceSetup ? <ArrowRight size={16} /> : <Save size={16} />}</button>
        : next && profile && <button className="button button-primary" type="button" onClick={() => onSaved(profile)}>Continue to pricing <ArrowRight size={16} /></button>}
    </div>}
  </form>{advanced && <BrandPreview quote={preview} />}</>;
}
