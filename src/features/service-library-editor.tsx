"use client";

import { useState, type FormEvent } from "react";
import { currencies, currencyDigits, formatMoney, minorDecimal, parseDecimal, type Currency } from "../domain/currency";
import { regionalSettings } from "../domain/markets";
import { projectedSellingRate } from "../domain/pricing-library";
import { pricingLimit, quantityLimit, type PricingUnit } from "../domain/pricing-model";
import { fromTemplateWithConditions, templateFor, templates } from "../domain/templates";
import { packageComponentLimit, packageTotal, reusableDefinition, serviceChargingMethods, serviceRateFromField,
  type PackageComponent, type PackageDiscount, type PackagePrice, type ReusableDefinition, type ReusableKind,
  type ReusableService, type ServiceChargingMethod, type ServiceRate } from "../domain/reusable-service";
import { useWorkspaceContext } from "./workspace";

type RateInput = Omit<ServiceRate, "amount"> & { amount: string };
type ComponentInput = Omit<PackageComponent, "rate" | "included"> & { rate: RateInput; included: string };
type PackageMode = PackagePrice["mode"];

const makeRate = (): RateInput => ({ method: "fixed", amount: "", taxable: true });
const showRate = (rate: ServiceRate, currency: Currency): RateInput =>
  ({ ...rate, amount: minorDecimal(rate.amount, currencyDigits[currency]) });

function defaultUnit(method: ServiceChargingMethod, country: string): PricingUnit | undefined {
  const imperial = regionalSettings(country).measurement === "imperial";
  if (method === "area") return imperial ? "sq ft" : "m²";
  if (method === "distance") return imperial ? "miles" : "km";
  return serviceChargingMethods[method].units[0];
}

function readRate(input: RateInput, currency: Currency): ServiceRate | null {
  const amount = parseDecimal(input.amount.trim(), currencyDigits[currency], pricingLimit);
  return amount === null ? null : { ...input, amount };
}

function RateFields({ value, set, currency, country, name }: {
  value: RateInput; set: (value: RateInput) => void; currency: Currency; country: string; name: string;
}) {
  const { pricingAccess } = useWorkspaceContext();
  const methods = Object.entries(serviceChargingMethods).filter(([key, method]) =>
    key === value.method || pricingAccess.allowed.includes(method.capability));
  const fields = serviceChargingMethods[value.method];
  return <div className="input-grid">
    <label className="input-field"><span>{name} charging method</span><select value={value.method} onChange={(event) => {
      const method = event.target.value as ServiceChargingMethod;
      const unit = defaultUnit(method, country);
      set({ ...makeRate(), method, taxable: value.taxable, ...(unit && { measure: { unit, step: method === "hourly" ? 250 : 1000 } }) });
    }}>{methods.map(([key, method]) =>
      <option value={key} key={key} disabled={!pricingAccess.allowed.includes(method.capability)}>{method.label}</option>)}</select></label>
    {fields.units.length > 0 && <label className="input-field"><span>{name} measurement unit</span>
      <select value={value.measure?.unit} onChange={(event) => set({ ...value, amount: "",
        measure: { unit: event.target.value as PricingUnit, step: value.measure?.step ?? 1000 } })}>
        {fields.units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select>
    </label>}
    <label className="input-field"><span>{name} rate ({currency})</span>
      <input inputMode="decimal" value={value.amount} required maxLength={14}
        onChange={(event) => set({ ...value, amount: event.target.value })} /></label>
    <label className="check-field"><input type="checkbox" checked={value.taxable}
      onChange={(event) => set({ ...value, taxable: event.target.checked })} /> Taxable</label>
  </div>;
}

export function ReusableItemEditor({ initial, kind, services, currency: fallback, country, industry, cancel, save }: {
  initial?: ReusableDefinition; kind: ReusableKind; services: { id: string; definition: ReusableService }[];
  currency: Currency; country: string; industry: string; cancel: () => void; save: (value: ReusableDefinition) => Promise<void>;
}) {
  const { pricingAccess } = useWorkspaceContext();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [currency, setCurrency] = useState(initial?.currency ?? fallback);
  const [rate, setRate] = useState<RateInput>(initial?.kind === "service" ? showRate(initial.rate, currency) : makeRate());
  const [packageMode, setPackageMode] = useState<PackageMode>(initial?.kind === "package" ? initial.price.mode : "calculated");
  const [packagePrice, setPackagePrice] = useState(initial?.kind === "package" ? minorDecimal(initial.price.amount, currencyDigits[currency]) : "");
  const [optional, setOptional] = useState(initial?.kind === "package" && initial.price.optional === true);
  const [taxable, setTaxable] = useState(initial?.kind === "package" ? initial.price.taxable : true);
  const [discountMode, setDiscountMode] = useState<PackageDiscount["mode"] | "">(initial?.kind === "package" ? initial.discount?.mode ?? "" : "");
  const [discount, setDiscount] = useState(initial?.kind === "package" && initial.discount ?
    minorDecimal(initial.discount.amount, initial.discount.mode === "percent" ? 2 : currencyDigits[currency]) : "");
  const [components, setComponents] = useState<ComponentInput[]>(initial?.kind === "package" ? initial.components.map((entry) =>
    ({ ...entry, rate: showRate(entry.rate, currency), included: minorDecimal(entry.included, 3) })) : []);
  const [grossCost, setGrossCost] = useState("");
  const [factor, setFactor] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const known = templateFor(industry) ?? templates.find(({ name }) => name.toLowerCase() === industry.toLowerCase());
  const suggestions = !initial && kind === "service" && known ? fromTemplateWithConditions(known.id, currency, country).fields
    .flatMap((field) => {
      const input = serviceRateFromField(field);
      return input && pricingAccess.allowed.includes(serviceChargingMethods[input.method].capability)
        ? [{ name: field.label, definition: input, id: field.id }] : [];
    }).slice(0, 3) : [];
  const advanced = packageMode === "markup" || packageMode === "margin";

  function changeCurrency(next: Currency) {
    if (next === currency) return;
    if (initial && !window.confirm("Change the pricing currency? Enter new selling rates and fixed discounts in the selected currency.")) return;
    const clear = (value: RateInput) => ({ ...value, amount: "",
      ...(value.measure && { measure: { unit: value.measure.unit, step: value.measure.step } }) });
    setCurrency(next);
    setRate(clear(rate));
    setPackagePrice("");
    setGrossCost("");
    if (discountMode === "fixed") setDiscount("");
    setComponents((items) => items.map(({ serviceId: _link, ...item }) => ({ ...item, rate: clear(item.rate) })));
    setNotice("Enter rates in the new currency. Links and price bands from the old currency were cleared.");
  }

  function component(id: string, patch: Partial<ComponentInput>) {
    setComponents((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function configuredPackage(): ReusableDefinition | null {
    const amount = packageMode === "calculated" ? 0 : parseDecimal(packagePrice, currencyDigits[currency], pricingLimit);
    const savings = discountMode ? parseDecimal(discount, discountMode === "percent" ? 2 : currencyDigits[currency],
      discountMode === "percent" ? 10000 : pricingLimit) : 0;
    if (amount === null || savings === null) return null;
    const parsed: PackageComponent[] = [];
    for (const item of components) {
      const rate = readRate(item.rate, currency);
      const included = parseDecimal(item.included.trim(), 3, quantityLimit);
      if (!rate || included === null) return null;
      parsed.push({ ...item, name: item.name.trim(), rate, included });
    }
    return { kind: "package", name, category, description, currency, price: { mode: packageMode, amount, taxable, ...(optional && { optional }) },
      discount: discountMode ? { mode: discountMode, amount: savings } : null, components: parsed };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const service = kind === "service" ? readRate(rate, currency) : null;
    const definition = kind === "service" ? (service ? { kind, name, description, category, currency, rate: service } : null) : configuredPackage();
    if (!reusableDefinition(definition)) {
      setError("Check the rates, units and quantities. Packages need at least one included service and each service can appear once.");
      return;
    }
    setBusy(true);
    try { await save(definition); }
    catch (issue) { setError(issue instanceof Error ? issue.message : "This item couldn’t be saved."); }
    finally { setBusy(false); }
  }

  const packageConfiguration = kind === "package" ? configuredPackage() : null;
  const total = packageConfiguration?.kind === "package" && reusableDefinition(packageConfiguration) ? packageTotal(packageConfiguration) : null;

  return <form className="panel reusable-editor space-y-4" onSubmit={submit}>
    <h2>{initial ? "Edit" : "New"} {kind}</h2>
    {!!suggestions.length && <div className="space-y-2">
      <p>Suggested for {known?.name}</p>
      <div className="inline-actions flex-wrap">{suggestions.map((item) => <button className="button button-outline" type="button"
        key={item.id} onClick={() => { setName(item.name); setRate(showRate(item.definition, currency)); }}>{item.name}</button>)}</div>
    </div>}
    <div className="input-grid">
      <label className="input-field"><span>Name</span><input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="input-field"><span>Category (optional)</span><input maxLength={55} value={category} onChange={(event) => setCategory(event.target.value)} /></label>
      <label className="input-field"><span>Currency</span><select value={currency} onChange={(event) => changeCurrency(event.target.value as Currency)}>
        {currencies.map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    <label className="input-field"><span>Description (optional)</span><textarea rows={2} maxLength={250} value={description}
      onChange={(event) => setDescription(event.target.value)} /></label>
    {notice && <p className="notice" role="status">{notice}</p>}
    {kind === "service" ? <RateFields value={rate} set={setRate} name="Service" currency={currency} country={country} /> : <>
      <div className="input-grid">
        <label className="input-field"><span>Package pricing</span><select value={packageMode}
          onChange={(event) => { setPackageMode(event.target.value as PackageMode); setPackagePrice(""); }}>
          <option value="calculated">Add up included services</option><option value="fixed">Set a fixed price</option>
          {(packageMode === "markup" || pricingAccess.allowed.includes("PC25")) && <option value="markup">Cost-plus selling price</option>}
          {(packageMode === "margin" || pricingAccess.allowed.includes("PC26")) && <option value="margin">Margin-based selling price</option>}
        </select></label>
        {packageMode !== "calculated" && <label className="input-field"><span>Package selling price ({currency})</span>
          <input inputMode="decimal" required maxLength={14} value={packagePrice} onChange={(event) => setPackagePrice(event.target.value)} /></label>}
        <label className="check-field"><input type="checkbox" checked={taxable} onChange={(event) => setTaxable(event.target.checked)} /> Package is taxable</label>
        <label className="check-field"><input type="checkbox" checked={optional} onChange={(event) => setOptional(event.target.checked)} /> Customers can skip this package</label>
        <label className="input-field"><span>Package discount</span><select value={discountMode} onChange={(event) => {
          setDiscountMode(event.target.value as typeof discountMode); setDiscount("");
        }}><option value="">None</option>
          {(discountMode === "fixed" || pricingAccess.allowed.includes("PC09")) && <option value="fixed">Fixed amount</option>}
          {(discountMode === "percent" || pricingAccess.allowed.includes("PC10")) && <option value="percent">Percentage</option>}
        </select></label>
        {discountMode && <label className="input-field"><span>Discount ({discountMode === "percent" ? "%" : currency})</span>
          <input inputMode="decimal" required maxLength={14} value={discount} onChange={(event) => setDiscount(event.target.value)} /></label>}
      </div>
      {advanced && <details className="panel pricing-projection space-y-3">
        <summary>Calculate selling price privately</summary>
        <div className="input-grid">
          <label className="input-field"><span>Cost ({currency})</span><input inputMode="decimal" autoComplete="off" maxLength={14} value={grossCost} onChange={(event) => setGrossCost(event.target.value)} /></label>
          <label className="input-field"><span>{packageMode === "markup" ? "Markup" : "Margin"} (%)</span>
            <input inputMode="decimal" autoComplete="off" maxLength={8} value={factor} onChange={(event) => setFactor(event.target.value)} /></label>
        </div>
        <button type="button" className="button button-outline" onClick={() => {
          const projected = projectedSellingRate(packageMode === "markup" ? "PC25" : "PC26",
            parseDecimal(grossCost, currencyDigits[currency], pricingLimit), parseDecimal(factor, 2, 50000));
          if (projected === null) { setError("Enter a valid cost and percentage."); return; }
          setPackagePrice(minorDecimal(projected, currencyDigits[currency]));
          setGrossCost(""); setFactor(""); setError("");
        }}>Use selling price</button>
        <p className="muted">Only the selling price is saved.</p>
      </details>}
      <h3>Included services and extras</h3>
      <p>Set the included quantity and allow customers to add more where relevant. Extras are charged separately.</p>
      {components.map((item, index) => <fieldset className="reusable-component space-y-3" key={item.id}>
        <legend>Service {index + 1}</legend>
        <label className="input-field"><span>Start from a saved service</span><select value={item.serviceId ?? ""} onChange={(event) => {
          const selected = services.find(({ id }) => id === event.target.value)?.definition;
          component(item.id, selected ? { serviceId: event.target.value, name: selected.name, rate: showRate(selected.rate, currency) }
            : { serviceId: undefined });
        }}><option value="">Custom service</option>
          {item.serviceId && !services.some(({ id }) => id === item.serviceId) && <option value={item.serviceId}>Existing linked service</option>}
          {services.filter(({ definition }) => definition.currency === currency).map(({ id, definition }) => <option key={id} value={id}
            disabled={components.some((component) => component.id !== item.id && component.serviceId === id)}>{definition.name}</option>)}
        </select></label>
        <div className="input-grid">
          <label className="input-field"><span>Service name</span><input required maxLength={60} value={item.name}
            onChange={(event) => component(item.id, { name: event.target.value })} /></label>
          <label className="input-field"><span>Included quantity</span><input inputMode="decimal" required maxLength={8} value={item.included}
            onChange={(event) => component(item.id, { included: event.target.value })} /></label>
        </div>
        <RateFields value={item.rate} set={(next) => component(item.id, { rate: next })} name="Component" currency={currency} country={country} />
        <div className="inline-actions flex-wrap">
          <label className="check-field"><input type="checkbox" checked={item.extra}
            onChange={(event) => component(item.id, { extra: event.target.checked })} /> Allow as an extra</label>
          <button className="text-link" type="button" onClick={() => setComponents((items) => items.filter(({ id }) => id !== item.id))}>Remove service</button>
        </div>
      </fieldset>)}
      <button type="button" className="button button-outline" disabled={components.length >= packageComponentLimit} onClick={() =>
        setComponents((items) => [...items, { id: crypto.randomUUID(), name: "", rate: makeRate(), included: "1", extra: false }])}>Add a service</button>
      {total !== null && <p role="status"><strong>Package price {formatMoney(total, currency)}</strong> before extras and taxes</p>}
    </>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    <div className="inline-actions flex-wrap">
      <button className="button button-primary" disabled={busy}>{busy ? "Saving…" : `Save ${kind}`}</button>
      <button className="text-link" type="button" onClick={cancel}>Cancel</button>
    </div>
  </form>;
}
