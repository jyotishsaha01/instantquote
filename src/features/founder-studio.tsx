"use client";

import { useState } from "react";
import { defaultBrandTheme, resolveBrandTheme } from "../domain/branding";
import { currencies } from "../domain/currency";
import { regionalSettings } from "../domain/markets";
import { approvedLimits, officialId, productKey, productKinds, productPlans, productPayload,
  type ProductAudit, type ProductCapability, type ProductDiscount, type ProductEntitlement, type ProductEnvironment,
  type ProductHelp, type ProductIndustry, type ProductKind, type ProductMarket, type ProductRecord, type ProductSettings,
  type ProductTemplate, type ProductTheme, type ProductVersion, type PlanLimits, type PackageCapacity } from "../domain/product-configuration";
import { pricingCapabilities } from "../domain/pricing-capabilities";
import { type StudioResult } from "../domain/pricing-studio";
import { quoteDraft } from "../domain/quote-draft";
import { fromTemplateWithConditions, officialTemplates } from "../domain/templates";
import { standardPricing } from "../domain/pricing-model";
import { defaultQuotationEmailTemplate, renderQuotationEmail, sampleQuotationEmailValues, type QuotationEmailTemplate } from "../domain/quotation-email-template";
import { BrandAppearance } from "./brand-appearance";
import { FounderTemplateEditor } from "./founder-template-editor";
import { Field, NumberField, Select, Tags } from "./founder-inputs";

const labels: Record<ProductKind,string> = {
  industry:"Industries", template:"Official templates", theme:"Themes", capability:"Pricing capabilities", market:"Markets",
  limits:"Plan allowances", entitlement:"Pricing entitlements", feature:"Configurable features", help:"Help articles", notification:"Quotation email",
};
type Editor = { key: string; data: ProductSettings[ProductKind] };
type Operation = "save" | "test" | "activate" | "retire" | "restore";
type Tests = { results: (StudioResult & {name:string;plan:string;country?:string;eligibility?:string})[]; issue: string | null };
const builtinIndustries = [...new Map(officialTemplates.map(({industryId,name,description,category}) =>
  [industryId,{name,description,category,essentials:[],recommendations:[],defaults:industryId} satisfies ProductIndustry]))];

function starterTemplate(key: string): ProductTemplate {
  const card = officialTemplates.find(({id}) => id === key);
  const quote = card ? fromTemplateWithConditions(card.id) : {
    industry:key,title:"",pricing:{base:0,minimum:0,surcharge:0,discount:0},pricingModel:standardPricing(),fields:[],
    design:{templateId:key,revision:1,artwork:"studio" as const,frame:"panel" as const,layout:"single" as const,accent:"#225642"},
  };
  return { name:card?.title ?? "", business:card?.example ?? "", description:card?.description ?? "",
    industry:card?.industryId ?? "",tier:card?.plannedTier ?? "Free",aliases:[...(card?.search.aliases ?? [])],
    services:[...(card?.search.services ?? [])],related:[...(card?.search.related ?? [])],theme:"",
    configuration:quoteDraft({...quote,industry:key}, "currency" in quote ? quote.currency : "USD"),fixtures:[],visualReview:false };
}

function initial(kind: ProductKind,key: string): ProductSettings[ProductKind] {
  switch (kind) {
    case "industry": return builtinIndustries.find(([id]) => id === key)?.[1] ??
      {name:"",description:"",category:"Services",defaults:"",essentials:[],recommendations:[]};
    case "template": return starterTemplate(key);
    case "theme": return {name:"",appearance:defaultBrandTheme};
    case "limits": return approvedLimits[key as keyof typeof approvedLimits];
    case "market": {
      const region = regionalSettings(key);
      let name: string;
      try { name = new Intl.DisplayNames(["en"],{type:"region"}).of(key) ?? key; } catch { name = key; }
      return {name,currency:region.currency ?? "USD",terminology:region.address,unit:region.measurement,postal:region.postal,
        phone:region.phone,timeZone:region.zones[0] ?? "UTC",taxLabel:region.tax ?? "Tax",taxBasisPoints:0};
    }
    case "capability": {
      const item = pricingCapabilities.find(({id}) => id === key)!;
      return {label:item.label,description:item.help,recommended:[]};
    }
    case "feature": return key === "package-capacity" ? {enabled:true,blockSize:10,monthlyPrice:200} :
      {name:"",enabled:true,threshold:10,percentage:1000,plans:[],industries:[],expectedBelow:0,expectedAt:0,expectedAbove:0};
    case "help": return {title:"",body:"",context:"builder"};
    case "notification": return defaultQuotationEmailTemplate;
    case "entitlement": {
      const index = key.lastIndexOf("-");
      const plan = key.slice(index + 1) as ProductEntitlement["plan"];
      return {industryKey:key.slice(0,index),plan,premium:false,allowCompositions:false,allowed:[],templates:[],decision:""};
    }
  }
}

export function FounderStudio({initial: seed,activity}: {initial:ProductRecord[];activity:[string,number][]}) {
  const [environment,setEnvironment] = useState<ProductEnvironment>("sandbox");
  const [kind,setKind] = useState<ProductKind>("industry");
  const [records,setRecords] = useState(seed);
  const [key,setKey] = useState("");
  const [editor,setEditor] = useState<Editor>();
  const [busy,setBusy] = useState(false);
  const [dirty,setDirty] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const [tests,setTests] = useState<Tests>();
  const [history,setHistory] = useState<{history:ProductVersion[];audit:ProductAudit[]}>();
  const [generation,setGeneration] = useState(0);
  const record = editor && records.find((row) => row.kind === kind && row.key === editor.key);
  const options: [string,string][] = kind === "industry" ? builtinIndustries.map(([id,item]) => [id,item.name])
    : kind === "template" ? officialTemplates.map(({id,title}) => [id,title])
    : kind === "capability" ? pricingCapabilities.map(({id,label}) => [id,`${id} · ${label}`])
    : kind === "limits" ? productPlans.map((plan) => [plan,plan[0].toUpperCase() + plan.slice(1)])
    : kind === "feature" ? [["package-capacity","Additional package capacity"]]
    : kind === "notification" ? [["quotation-email","Quotation email default"]]
    : kind === "market" ? ["US","GB","AU","IN","AE"].map((code) => [code,code]) : [];
  const saved = records.filter((row) => row.kind === kind);
  const officialLabels = new Map(options);
  const configured = new Map([...options,...saved.map((item):[string,string] => [
    item.key, officialLabels.get(item.key) ?? ("name" in item.draft ? item.draft.name : item.key),
  ])]);
  const allowsNew = !["limits","notification","capability"].includes(kind);

  function leave() { return !dirty || window.confirm("Discard the unsaved changes in this Studio editor?"); }
  function clear() { setEditor(undefined);setDirty(false);setError("");setMessage("");setTests(undefined);setHistory(undefined);setKey(""); }
  async function request(path: string, payload?: object) {
    const response = await fetch("/api/founder/product" + path, payload && {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const responseData = await response.json();
    if (!response.ok) throw new Error(responseData.error ?? "Studio couldn’t complete this request.");
    return responseData;
  }
  async function scope(next: ProductEnvironment) {
    if (next === environment || !leave()) return;
    setBusy(true);setError("");
    try { const data = await request("?environment=" + next);clear();setRecords(data);setEnvironment(next); }
    catch (issue) { setError((issue as Error).message); }
    finally { setBusy(false); }
  }
  function open(id: string) {
    if (!leave()) return;
    if (!productKey.test(id) || (kind === "template" && !officialId.test(id)) ||
      (kind === "market" && !/^[A-Z]{2}$/.test(id)) || (kind === "entitlement" && !/^[a-z0-9][a-z0-9-]*-(free|starter|growth|agency)$/.test(id))) {
      setError(kind === "template" ? "Use TPL-SERVICE-001 format for the template ID." : "Enter a supported ID for this configuration.");
      return;
    }
    const existing = saved.find((item) => item.key === id);
    setEditor({key:id,data:existing?.draft ?? initial(kind,id)});setDirty(false);setMessage("");setError("");setTests(undefined);setHistory(undefined);setKey("");
  }
  function update(data: Editor["data"]) {
    if (!editor) return;
    setEditor({...editor,data});setDirty(true);setTests(undefined);
  }
  function duplicate() {
    if (!editor || kind !== "template") return;
    const id = key.trim();
    if (!officialId.test(id) || configured.has(id)) { setError("Choose a new template ID in TPL-SERVICE-001 format."); return; }
    const item = structuredClone(editor.data as ProductTemplate);
    if (item.configuration.design) item.configuration.design = {...item.configuration.design,templateId:id,revision:1};
    if (item.configuration.conditions?.template) delete item.configuration.conditions.template;
    item.configuration.industry = id;
    setEditor({key:id,data:{...item,name:(item.name + " copy").slice(0,80),visualReview:false}});
    setKey("");setTests(undefined);setHistory(undefined);setDirty(true);setError("");setMessage("");
  }
  async function log() {
    if (!editor) return;
    setHistory(await request(`?environment=${environment}&kind=${kind}&key=${editor.key}`));
  }
  async function run(action: Operation,version?: number) {
    if (!editor) return;
    if (action === "save" && !productPayload(kind,editor.key,editor.data)) { setError("Complete the required fields and resolve invalid values before saving."); return; }
    if (action === "restore" && !window.confirm("Copy this version into the draft? Any unpublished Studio edits for this entry will be replaced.")) return;
    if (action === "activate" && !window.confirm(environment === "live" ? "Activate this configuration for the live product?" : "Activate this configuration in the sandbox?")) return;
    if (action === "retire" && !window.confirm("Retire this release? Existing customer forms and quotations keep their saved configurations.")) return;
    setBusy(true);setError("");setMessage("");
    try {
      const data = await request("",{environment,kind,key:editor.key,revision:record?.revision ?? 0,action,
        ...(action === "save" && {configuration:editor.data}),...(action === "restore" && {version})});
      if (action === "test") { setTests(data);return; }
      const refreshed:ProductRecord[] = await request("?environment=" + environment);
      setRecords(refreshed);
      const latest = refreshed.find((item) => item.kind === kind && item.key === editor.key);
      if (latest) setEditor({key:latest.key,data:latest.draft});
      setDirty(false);
      if (action === "restore") { setTests(undefined);setGeneration((n) => n+1); }
      setMessage(action === "save" ? "Draft saved." : action === "activate" ? "Configuration activated." : action === "retire" ? "Release retired." : "Version copied to draft. Review it before activating.");
      if (history) await log();
    } catch (issue) { setError((issue as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="founder-workspace">
    <aside className="panel founder-sidebar space-y-4">
      <Select label="Environment" value={environment} change={(value) => void scope(value as ProductEnvironment)} options={[["sandbox","Sandbox"],["live","Live product"]]} />
      <p className="muted">{environment === "sandbox" ? "Sandbox releases stay inside Founder Studio." : "Live releases apply to the public catalogue and supported settings."}</p>
      <nav className="founder-nav" aria-label="Product configuration">
        {productKinds.map((item) => <button key={item} disabled={busy} type="button" aria-pressed={kind === item}
          onClick={() => { if (item !== kind && leave()) { clear();setKind(item); } }}>{labels[item]}</button>)}
      </nav>
      <details><summary>Product activity</summary><p className="muted">Last 30 days, aggregate totals</p>
        {activity.length ? <dl>{activity.map(([event,total]) => <div className="founder-metric" key={event}><dt>{event.replaceAll("-"," ")}</dt><dd>{total}</dd></div>)}</dl>
          : <p>No product events recorded yet.</p>}</details>
    </aside>
    <section className="panel founder-editor space-y-5" aria-label={labels[kind]}>
      <div className="founder-toolbar">
        <div><h2>{labels[kind]}</h2>{editor && <p className="muted">{editor.key} · {record?.active ? "Active release " + record.version : record?.active === false ? "Retired" : "Private draft"}{dirty && " · Unsaved changes"}</p>}</div>
        <Select label="Open configuration" value={editor?.key ?? ""} change={(id) => id ? open(id) : leave() && clear()}
          options={[["","Choose an entry"],...[...configured].sort((a,b) => a[1].localeCompare(b[1]))]} />
      </div>
      {allowsNew && <div className="founder-toolbar">
        <Field label={kind === "template" ? "New template ID" : kind === "entitlement" ? "Industry and plan key" : "New configuration ID"} value={key} change={setKey} />
        <button type="button" className="button button-outline" disabled={busy || !key.trim()} onClick={() => open(key.trim())}>Open or create draft</button>
        {kind === "template" && editor && <button type="button" className="button button-outline" disabled={busy || !key.trim()} onClick={duplicate}>Duplicate into new ID</button>}
      </div>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {!editor ? <p>Open a configuration or enter an ID to create a draft.</p> : <>
        {kind === "template" ? <FounderTemplateEditor key={editor.key + generation} template={editor.data as ProductTemplate} records={records} environment={environment} update={update} />
          : <ConfigurationEditor key={editor.key + generation} kind={kind} id={editor.key} data={editor.data} update={update} records={records} />}
        <div className="founder-toolbar">
          <button className="button button-primary" type="button" disabled={busy || Boolean(record && !dirty)} onClick={() => void run("save")}>Save draft</button>
          {!!record && kind === "template" && <button className="button button-outline" type="button" disabled={dirty || busy} onClick={() => void run("test")}>Check saved scenarios</button>}
          {!!record && <button className="button button-outline" type="button" disabled={dirty || busy} onClick={() => void run("activate")}>Activate saved draft</button>}
          {record?.active && !["limits","entitlement"].includes(kind) && editor.key !== "package-capacity" && <button className="button button-quiet" type="button"
            disabled={busy} onClick={() => void run("retire")}>Retire release</button>}
          {!!record && <button className="button button-quiet" type="button" disabled={busy} onClick={() => void log().catch((issue) => setError(issue.message))}>History and audit</button>}
        </div>
        {message && <p className="notice" role="status">{message}</p>}
        {tests && <div className="panel space-y-2" aria-label="Pricing scenario results">
          <h3>Pricing scenario results</h3>
          {tests.results.map(({name,plan,country,passed,differences,eligibility},index) =>
            <div key={index}><p>{name} · {plan}{country && ` · ${country}`} · {passed ? "Passed" : differences.join(". ")}</p>
              {eligibility && <small>{eligibility}</small>}</div>)}
          {tests.issue && <p>{tests.issue}</p>}
        </div>}
        {history && <div className="space-y-3">
          <h3>Version history</h3>
          {history.history.length ? <ul className="team-list">{history.history.map((item) => <li className="team-row" key={item.version}>
            <span>Version {item.version} · {item.action} · {new Date(item.recorded_at).toLocaleString()}</span>
            <button className="button button-outline" type="button" disabled={busy} onClick={() => void run("restore",item.version)}>Restore to draft</button>
          </li>)}</ul> : <p>No releases yet.</p>}
          <details><summary>Change audit</summary>
            <ul>{history.audit.map((item,index) => <li key={index}>{item.action} · Revision {item.revision} · {new Date(item.recorded_at).toLocaleString()} · {item.actor}</li>)}</ul>
          </details>
        </div>}
      </>}
    </section>
  </div>;
}

function ConfigurationEditor({ kind,id,data,update,records }: {kind:ProductKind;id:string;data:Editor["data"];update:(data:Editor["data"]) => void;records:ProductRecord[]}) {
  function set(values: object) { update({...data,...values}); }
  const industryDefaults = [...officialTemplates.map(({id,title}):[string,string] => [id,title]),
    ...records.filter((item) => item.kind === "template" && item.active).map((item):[string,string] => [item.key,(item.snapshot as ProductTemplate).name])];
  switch (kind) {
    case "industry": {
      const value = data as ProductIndustry;
      return <div className="input-grid">
        <Field label="Industry name" value={value.name} change={(name) => set({name})} />
        <Field label="Category" value={value.category} change={(category) => set({category})} />
        <Field label="Industry description" value={value.description} change={(description) => set({description})} />
        <Select label="Default quotation template" value={value.defaults} change={(defaults) => set({defaults})}
          options={[["","Choose after releasing a template"],...[...new Map(industryDefaults)]]} />
        <CapabilityChecks label="Essential capabilities" selected={value.essentials} change={(essentials) => set({essentials})} />
        <CapabilityChecks label="Recommended capabilities" selected={value.recommendations} change={(recommendations) => set({recommendations})} />
      </div>;
    }
    case "theme": {
      const value = data as ProductTheme;
      return <div className="space-y-3">
        <Field label="Theme name" value={value.name} change={(name) => set({name})} />
        <BrandAppearance value={resolveBrandTheme(defaultBrandTheme.primary,value.appearance)} change={(key,next) => set({appearance:{...value.appearance,[key]:next}})}
          reset={() => set({appearance:defaultBrandTheme})} resetLabel="Reset theme" />
      </div>;
    }
    case "capability": {
      const value = data as ProductCapability;
      return <div className="input-grid">
        <Field label="Capability name" value={value.label} change={(label) => set({label})} />
        <Field label="Capability description" value={value.description} change={(description) => set({description})} />
        <Tags label="Recommended industry IDs" values={value.recommended} change={(recommended) => set({recommended})} />
      </div>;
    }
    case "market": {
      const value = data as ProductMarket;
      return <div className="input-grid">
        <Field label="Market name" value={value.name} change={(name) => set({name})} />
        <Select label="Default currency" value={value.currency} change={(currency) => set({currency})} options={currencies} />
        <Field label="Address terminology" value={value.terminology} change={(terminology) => set({terminology})} />
        <Field label="Postal field label" value={value.postal} change={(postal) => set({postal})} />
        <Field label="Phone calling code" value={value.phone} change={(phone) => set({phone})} />
        <Select label="Measurement units" value={value.unit} options={["metric","imperial","mixed"]} change={(unit) => set({unit})} />
        <Select label="Suggested time zone" value={value.timeZone} options={regionalSettings(id).zones} change={(timeZone) => set({timeZone})} />
        <Field label="Tax label" value={value.taxLabel} change={(taxLabel) => set({taxLabel})} />
        <NumberField label="Suggested tax (basis points)" value={value.taxBasisPoints} change={(taxBasisPoints) => set({taxBasisPoints})} />
      </div>;
    }
    case "limits": {
      const value = data as PlanLimits;
      return <div className="input-grid">
        <NumberField label="Private templates" value={value.privateTemplates} change={(privateTemplates) => set({privateTemplates})} />
        <NumberField label="Saved services" value={value.services} change={(services) => set({services})} />
        <NumberField label="Saved packages" value={value.packages} change={(packages) => set({packages})} />
        <NumberField label="Restorable previous versions" value={value.versions} change={(versions) => set({versions})} />
      </div>;
    }
    case "entitlement": {
      const value = data as ProductEntitlement;
      return <div className="space-y-3">
        <p>{value.industryKey} · {value.plan}</p>
        <Field label="Approved commercial decision reference" value={value.decision} change={(decision) => set({decision})} />
        <label className="check-field"><input type="checkbox" checked={value.premium} onChange={(event) => set({premium:event.target.checked,...(!event.target.checked && {allowCompositions:false})})} /> Enable approved premium access</label>
        <label className="check-field"><input type="checkbox" checked={value.allowCompositions} disabled={!value.premium} onChange={(event) => set({allowCompositions:event.target.checked})} /> Allow named pricing compositions</label>
        <CapabilityChecks label="Allowed capabilities" selected={value.allowed} change={(allowed) => set({allowed})} />
        <Tags label="Allowed template IDs" values={value.templates} change={(templates) => set({templates})} />
      </div>;
    }
    case "feature": {
      if (id === "package-capacity") {
        const value = data as PackageCapacity;
        return <div className="input-grid">
          <label className="check-field"><input type="checkbox" checked={value.enabled} onChange={(event) => set({enabled:event.target.checked})} /> Available to Growth and Agency</label>
          <NumberField label="Packages per block" value={value.blockSize} change={(blockSize) => set({blockSize})} />
          <NumberField label="Monthly price per block (USD cents)" value={value.monthlyPrice} change={(monthlyPrice) => set({monthlyPrice})} />
        </div>;
      }
      const value = data as ProductDiscount;
      return <div className="space-y-3">
        <h3>Quantity threshold discount</h3>
        <label className="check-field"><input type="checkbox" checked={value.enabled} onChange={(event) => set({enabled:event.target.checked})} /> Offer on new template releases</label>
        <div className="input-grid">
          <Field label="Feature name" value={value.name} change={(name) => set({name})} />
          <NumberField label="Minimum quantity" value={value.threshold} change={(threshold) => set({threshold})} />
          <NumberField label="Discount (basis points)" value={value.percentage} change={(percentage) => set({percentage})} />
          <Tags label="Recommended industry IDs" values={value.industries} change={(industries) => set({industries})} />
        </div>
        <fieldset className="founder-toolbar"><legend>Eligible plans</legend>{productPlans.map((plan) => <label key={plan} className="check-field">
          <input type="checkbox" checked={value.plans.includes(plan)}
            onChange={(event) => set({plans:event.target.checked ? [...value.plans,plan] : value.plans.filter((item) => item !== plan)})} />{plan}</label>)}</fieldset>
        <p>Use a synthetic rate of $1 per item. Enter independently calculated totals in cents for the three threshold checks.</p>
        <div className="input-grid">
          <NumberField label="Total one item below threshold" value={value.expectedBelow} change={(expectedBelow) => set({expectedBelow})} />
          <NumberField label="Total at threshold" value={value.expectedAt} change={(expectedAt) => set({expectedAt})} />
          <NumberField label="Total one item above threshold" value={value.expectedAbove} change={(expectedAbove) => set({expectedAbove})} />
        </div>
      </div>;
    }
    case "help": {
      const value = data as ProductHelp;
      return <div className="space-y-3">
        <Field label="Help title" value={value.title} change={(title) => set({title})} />
        <Select label="Show in" value={value.context} options={[["builder","Quote builder"],["templates","Template gallery"],["onboarding","Guided setup"]]} change={(context) => set({context})} />
        <Field label="Help content" multiline value={value.body} change={(body) => set({body})} />
      </div>;
    }
    case "notification": {
      const value = data as QuotationEmailTemplate;
      const preview = renderQuotationEmail(value,sampleQuotationEmailValues("Example business","USD","en-US"));
      return <div className="space-y-3">
        <Field label="Email subject" value={value.subject} change={(subject) => set({subject})} />
        <Field label="Email body" multiline value={value.body} change={(body) => set({body})} />
        <details><summary>Preview with fictional data</summary>{preview ? <div className="founder-email"><strong>{preview.subject}</strong><p>{preview.body}</p></div>
          : <p>Include the quotation link placeholder and use supported variables.</p>}</details>
      </div>;
    }
  }
  return null;
}

function CapabilityChecks({label,selected,change}: {label:string;selected:readonly string[];change:(values: string[]) => void}) {
  return <details className="panel space-y-2">
    <summary>{label} · {selected.length} selected</summary>
    <div className="founder-checkbox-grid">{pricingCapabilities.map(({id,label}) => <label key={id} className="check-field">
      <input type="checkbox" checked={selected.includes(id)}
        onChange={(event) => change(event.target.checked ? [...selected,id] : selected.filter((value) => value !== id))} />{id} · {label}</label>)}</div>
  </details>;
}
