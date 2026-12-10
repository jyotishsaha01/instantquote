"use client";

import { useState } from "react";
import { AmountInput } from "./pricing-amount";
import { BrandAppearance } from "./brand-appearance";
import { NamedServiceEditor } from "./named-service-editor";
import { PricingOptions } from "./pricing-options";
import { QuoteConditionsEditor } from "./quote-conditions-editor";
import { QuoteCustomerSettings } from "./quote-customer-settings";
import { QuoteFieldInput } from "./quote-field-input";
import { QuoteFieldsEditor } from "./quote-fields-editor";
import { QuoteForm } from "./quote-form";
import { WorkspaceProvider } from "./workspace";
import { resolveBrandTheme } from "../domain/branding";
import { launchMarkets } from "../domain/markets";
import { currencies,currencyDigits } from "../domain/currency";
import { customerQuote } from "../domain/customer-quote";
import { activeField } from "../domain/field-library";
import { applyProductDiscount, fixtureQuote, productPlans, productQuote, type ProductDiscount, type ProductEnvironment, type ProductFixture, type ProductIndustry, type ProductRecord, type ProductTemplate, type ProductTheme } from "../domain/product-configuration";
import { pricingCapabilities } from "../domain/pricing-capabilities";
import { outcomeLabel, studioDefaults, type StudioExpected } from "../domain/pricing-studio";
import { quoteDraft } from "../domain/quote-draft";
import { quoteLayouts } from "../domain/quote-experience";
import { quoteCurrencyChange, type Quote } from "../domain/quote";
import { officialTemplates, fromTemplateWithConditions } from "../domain/templates";
import { FounderArtwork } from "./founder-artwork";
import { templateFrames } from "../domain/template-design";
import { Field, NumberField, Select, Tags } from "./founder-inputs";

const founderPricing = { allowed:pricingCapabilities.map(({id}) => id),templates:[],compositions:true,premium:true,authorConditions:true,plan:"agency" as const };
const panels = ["Details","Fields","Pricing","Conditions","Appearance","Customer journey","Scenarios"] as const;
const emptyExpected = {outcome:"exact" as const,total:0};
type Edit = (value: ProductTemplate) => void;

export function FounderTemplateEditor({ template, records, update, environment }: { template: ProductTemplate; records: ProductRecord[]; update: Edit; environment: ProductEnvironment }) {
  const [panel,setPanel] = useState<typeof panels[number]>("Details");
  const [preview,setPreview] = useState<"desktop" | "mobile">("desktop");
  const [seed,setSeed] = useState("");
  const [discount,setDiscount] = useState("");
  const [quantity,setQuantity] = useState("");
  const theme = records.find(({kind,key,active}) => kind === "theme" && key === template.theme && active)?.snapshot as ProductTheme | undefined;
  const quote = productQuote(template,theme);
  const design = template.configuration.design!;
  const industries = new Map(officialTemplates.map(({industryId,name}) => [industryId,name]));
  for (const {kind,key,active,snapshot} of records) if (kind === "industry" && active) industries.set(key,(snapshot as ProductIndustry).name);
  const offers = records.filter(({kind,key,active,snapshot}) => kind === "feature" && key !== "package-capacity" && active
    && (snapshot as ProductDiscount).enabled && (snapshot as ProductDiscount).plans.includes(template.tier.toLowerCase() as ProductDiscount["plans"][number])
    && (!(snapshot as ProductDiscount).industries.length || (snapshot as ProductDiscount).industries.includes(template.industry)));
  function fields(patch: Partial<Quote>) {
    const next = { ...quote,...patch };
    update({ ...template, visualReview:false, configuration:quoteDraft(next,next.currency) });
  }
  function appearance(patch: NonNullable<ProductTemplate["configuration"]["appearance"]>) {
    update({ ...template,visualReview:false,configuration:{...template.configuration,appearance:patch} });
  }
  function display(patch: Partial<typeof design>) {
    update({ ...template,visualReview:false,configuration:{...template.configuration,design:{...design,...patch}} });
  }
  function fixture(index: number,item: ProductFixture) {
    update({ ...template,fixtures:template.fixtures.map((previous,i) => i === index ? item : previous) });
  }
  return <WorkspaceProvider profile={null} root="/demo" pricingAccess={founderPricing}>
    <div className="founder-toolbar" role="group" aria-label="Template editing sections">
      {panels.map((item) => <button key={item} type="button" aria-pressed={panel === item}
        className={`button ${panel === item ? "button-primary" : "button-outline"}`} onClick={() => setPanel(item)}>{item}</button>)}
    </div>
    {panel === "Details" && <div className="space-y-4">
      <div className="input-grid">
        <Field label="Catalogue name" value={template.name} change={(name) => update({...template,name})} />
        <Field label="Quotation title" value={quote.title} change={(title) => fields({title})} />
        <Field label="Sample business name" value={template.business} change={(business) => update({...template,business,visualReview:false})} />
        <Select label="Industry" value={template.industry} change={(industry) => update({...template,industry})}
          options={[["","Choose an industry"],...[...industries].sort((a,b) => a[1].localeCompare(b[1]))]} />
        <Select label="Minimum publishing plan" value={template.tier} change={(tier) => update({...template,tier:tier as ProductTemplate["tier"]})}
          options={["Free","Starter","Growth","Agency"]} />
        <Field label="Catalogue description" value={template.description} change={(description) => update({...template,description})} />
        <Tags label="Search keywords and synonyms" values={template.aliases} change={(aliases) => update({...template,aliases})} />
        <Tags label="Relevant services" values={template.services} change={(services) => update({...template,services})} />
        <Tags label="Related template IDs" values={template.related} change={(related) => update({...template,related})} />
      </div>
      <details>
        <summary>Start from an existing official configuration</summary>
        <div className="inline-actions flex-wrap">
          <Select label="Starting configuration" value={seed} change={setSeed} options={[["","Choose a template"],...officialTemplates.map(({id,title}):[string,string] => [id,title])]} />
          <button type="button" className="button button-outline" disabled={!seed} onClick={() => {
            if (!window.confirm("Replace this template draft’s services, questions and prices?")) return;
            const source = fromTemplateWithConditions(seed);
            const { template:_legacy, ...conditions } = source.conditions ?? {version:1 as const,rules:[]};
            update({...template,fixtures:[],visualReview:false,configuration:quoteDraft({...source,industry:quote.industry,
              conditions,design:{...source.design!,templateId:quote.industry,revision:1}},source.currency)});
          }}>Use starting configuration</button>
        </div>
      </details>
    </div>}
    {panel === "Fields" && <QuoteFieldsEditor quote={quote} editDraft={fields} />}
    {panel === "Pricing" && <div className="space-y-4">
      <div className="input-grid">
        <Select label="Sample currency" value={quote.currency} options={currencies} change={(currency) => {
          if (currency !== quote.currency) fields({ ...quoteCurrencyChange(quote,currency as Quote["currency"]),currency:currency as Quote["currency"] });
        }} />
        <AmountInput label="Base price" value={quote.pricing.base} digits={currencyDigits[quote.currency]} change={(base) => fields({pricing:{...quote.pricing,base}})} />
        <AmountInput label="Minimum price" value={quote.pricing.minimum} digits={currencyDigits[quote.currency]} change={(minimum) => fields({pricing:{...quote.pricing,minimum}})} />
      </div>
      <NamedServiceEditor quote={quote} change={fields} />
      <PricingOptions quote={quote} taxName="Tax" change={fields} />
      {!!offers.length && <div className="panel space-y-3">
        <h3>Configured discount features</h3>
        <div className="input-grid">
          <Select label="Available discount" value={discount} change={setDiscount}
            options={[["","Choose a discount"],...offers.map(({key,snapshot}):[string,string] => [key,(snapshot as ProductDiscount).name])]} />
          <Select label="Quantity question" value={quantity} change={setQuantity}
            options={[["","Choose a question"],...quote.fields.filter((f) => f.kind === "quantity" && activeField(f)).map(({id,label}):[string,string] => [id,label])]} />
        </div>
        <button className="button button-outline" type="button" disabled={!discount || !quantity}
          onClick={() => { const offer = offers.find(({key}) => key === discount); if (offer) fields(applyProductDiscount(quote,discount,offer.snapshot as ProductDiscount,quantity)); }}>Apply discount to template</button>
      </div>}
    </div>}
    {panel === "Conditions" && <QuoteConditionsEditor quote={quote} forms={[]} workspaceId="" change={fields} />}
    {panel === "Appearance" && <div className="space-y-4">
      <div className="input-grid">
        <Select label="Reusable theme" value={template.theme} change={(theme) => update({...template,theme,visualReview:false})}
          options={[["","Template appearance"],...records.filter(({kind,active}) => kind === "theme" && active).map(({key,snapshot}):[string,string] => [key,(snapshot as ProductTheme).name])]} />
        <FounderArtwork environment={environment} value={design.artwork} change={(artwork) => display({artwork})} />
        <Select label="Header style" value={design.frame} options={templateFrames} change={(frame) => display({frame:frame as typeof design.frame})} />
        <Select label="Quotation layout" value={design.layout} change={(layout) => display({layout:layout as typeof design.layout})} options={Object.entries(quoteLayouts)} />
      </div>
      <BrandAppearance value={quote.branding!} change={(key,value) => appearance({...template.configuration.appearance,[key]:value})}
        reset={() => appearance({})} resetLabel="Reset appearance overrides" />
    </div>}
    {panel === "Customer journey" && <QuoteCustomerSettings quote={quote} change={fields} />}
    {panel === "Scenarios" && <div className="space-y-4">
      <p>Enter the expected amounts from an independent calculation. Scenarios use fictional data.</p>
      {template.fixtures.map((item,index) => <details className="panel space-y-3" key={index} open>
        <summary>{item.name || "Pricing scenario"}</summary>
        <div className="input-grid">
          <Field label="Scenario name" value={item.name} change={(name) => fixture(index,{...item,name})} />
          <Select label="Synthetic plan" value={item.plan} options={productPlans} change={(plan) => fixture(index,{...item,plan:plan as ProductFixture["plan"]})} />
          <Select label="Synthetic market" value={item.country ?? ""} options={[["","Template default"],
            ...launchMarkets.flatMap(({countries,label}) => countries.map((country):[string,string] => [country,label])),
            ...records.filter(({kind,active}) => kind === "market" && active).map(({key}):[string,string] => [key,key])]}
            change={(country) => { const {country:_old,...rest} = item; fixture(index,country ? {...rest,country} : rest); }} />
          <Select label="Expected outcome" value={item.expected.outcome} options={Object.entries(outcomeLabel)} change={(outcome) => {
            const expected:StudioExpected = outcome === "range" ? {outcome,total:0,upper:0} : outcome === "exact" ? emptyExpected : {outcome:outcome as "manual" | "invalid"};
            fixture(index,{...item,expected});
          }} />
          {"total" in item.expected && <AmountInput label="Expected total" value={item.expected.total} digits={currencyDigits[quote.currency]}
            change={(total) => fixture(index,{...item,expected:{...(item.expected as Extract<StudioExpected,{total:number}>),total}})} />}
          {item.expected.outcome === "range" && <AmountInput label="Expected upper total" value={item.expected.upper} digits={currencyDigits[quote.currency]}
            change={(upper) => fixture(index,{...item,expected:{...(item.expected as Extract<StudioExpected,{outcome:"range"}>),upper}})} />}
          {"total" in item.expected && <NumberField label="Expected deposit (minor units)" value={item.expected.deposit ?? 0}
            change={(deposit) => fixture(index,{...item,expected:{...(item.expected as Extract<StudioExpected,{total:number}>),deposit}})} />}
        </div>
        {quote.fields.filter((field) => activeField(field) && field.kind !== "content").map((field) => <QuoteFieldInput key={field.id} field={field} quote={fixtureQuote(quote,item.country)}
          value={item.answers[field.id] ?? ""} change={(answer) => fixture(index,{...item,answers:{...item.answers,[field.id]:answer}})} />)}
        <button className="button button-quiet" type="button" onClick={() => update({...template,fixtures:template.fixtures.filter((_,i) => i !== index)})}>Remove scenario</button>
      </details>)}
      <button className="button button-outline" type="button" disabled={template.fixtures.length >= 10} onClick={() => update({...template,
        fixtures:[...template.fixtures,{name:"",plan:template.tier.toLowerCase() as ProductFixture["plan"],answers:studioDefaults(quote),expected:emptyExpected}]})}>Add pricing scenario</button>
    </div>}
    <details className="founder-preview panel space-y-3">
      <summary>Preview quotation journey</summary>
      <div className="founder-toolbar" role="group" aria-label="Preview width">
        {(["desktop","mobile"] as const).map((mode) => <button key={mode} type="button" aria-pressed={preview === mode}
          className="button button-outline" onClick={() => setPreview(mode)}>{mode === "mobile" ? "Mobile" : "Desktop"}</button>)}
      </div>
      <div className="founder-viewport" data-preview={preview}><QuoteForm quote={customerQuote(quote)} sample /></div>
      <label className="check-field"><input type="checkbox" checked={template.visualReview}
        onChange={(event) => update({...template,visualReview:event.target.checked})} /> I reviewed the mobile and desktop preview, keyboard access and text readability</label>
    </details>
  </WorkspaceProvider>;
}
