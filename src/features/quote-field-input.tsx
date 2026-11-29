"use client";

import { useId, useState } from "react";
import { activeOptions, fieldPresentation, fieldPreset, fieldTextLimit, multipleChoices, quantityBounds, validateFieldAnswer } from "../domain/field-library";
import { regionalSettings, workspaceCountry } from "../domain/markets";
import { money, type Field, type Option, type Quote } from "../domain/quote";

type FieldContext = Pick<Quote, "currency" | "countryCode" | "locale" | "timeZone" | "fieldRegion" | "logo" | "cover">;

export function QuoteFieldInput({ field, value, change, quote, disabled = false, unit, editor = false }: {
  field: Field; value: string | boolean; change: (value: string | boolean) => void; quote: FieldContext;
  disabled?: boolean; unit?: string; editor?: boolean;
}) {
  const id = useId();
  const [touched, setTouched] = useState(false);
  const preset = fieldPreset(field);
  const settings = field.settings;
  const presentation = fieldPresentation(field);
  const title = field.label || "Untitled field";
  const layout = "quote-field" + (settings?.width === "half" ? " quote-field-half" : "") + (settings?.spacing === "compact" ? " quote-field-compact" : "");
  const timeZone = quote.fieldRegion?.timeZone ?? quote.timeZone ?? "UTC";
  const region = regionalSettings(workspaceCountry(quote.fieldRegion?.countryCode ?? quote.countryCode, timeZone));
  const note = preset === "phone" && region.phone ? `Local calling code ${region.phone}. International numbers are welcome.`
    : preset === "dateTime" || preset === "time" || field.kind === "date" ? `Business time zone · ${timeZone}. This is a request.`
      : preset === "postal" && region.postalExample ? `Local example · ${region.postalExample}. International postal codes are welcome.` : undefined;
  const invalid = touched ? validateFieldAnswer(field, value, timeZone) : null;
  const error = typeof invalid === "string" ? invalid : undefined;
  const descriptions = <><div id={id + "-help"} className="quote-field-help">
    {settings?.description && <p>{settings.description}</p>}
    {settings?.help && <p>{settings.help}</p>}
    {note && <p>{note}</p>}
  </div>{error && <p id={id + "-error"} className="quote-field-error" role="status">{error}</p>}</>;
  const aria = { "aria-describedby": id + "-help" + (error ? " " + id + "-error" : ""), "aria-invalid": Boolean(error) };
  const mark = () => setTouched(true);
  const options = activeOptions(field);
  const rate = (cents: number) => cents && !settings?.informationOnly && !editor ? money(cents, quote.currency, quote.locale) : "";
  const text = String(value ?? "");
  const measuredUnit = unit ?? field.measure?.unit;
  const finalTitle = title + (field.kind === "quantity" && measuredUnit && measuredUnit !== "items" ? ` (${measuredUnit})` : "");

  if (field.kind === "content") {
    if (preset === "divider") return <hr className={layout} />;
    return <div className={layout}>{preset === "heading" ? <h3>{title}</h3> : <p>{title}</p>}{descriptions}</div>;
  }
  if (field.kind === "checkbox" && presentation !== "radio") {
    return <div className={layout}><label className="check-field">
      <input type="checkbox" checked={value === true} required={field.required} disabled={disabled} {...aria}
        onBlur={mark} onChange={(event) => change(event.target.checked)} />
      <span>{title}</span>{rate(field.rate) && <span>{rate(field.rate)}</span>}
    </label>{descriptions}</div>;
  }
  if (field.kind === "checkbox" || field.kind === "multi" || (field.kind === "select" && presentation !== "dropdown")) {
    const multiple = field.kind === "multi";
    const boolean = field.kind === "checkbox";
    const selected = multiple ? multipleChoices(value) ?? [] : [];
    const items: Option[] = boolean ? [{ id: "yes", label: "Yes", cents: field.rate }, { id: "no", label: "No", cents: 0 }] : options;
    return <fieldset className={layout} disabled={disabled} {...aria}>
      <legend>{title}</legend>{descriptions}
      <div className={presentation === "cards" ? "quote-option-cards" : "quote-choice-list"}>
        {items.map((option) => {
          const isChecked = boolean ? value === (option.id === "yes") : multiple ? selected.includes(option.id) : value === option.id;
          const image = option.image === "cover" ? quote.cover : option.image === "logo" ? quote.logo : "";
          return <label key={option.id} className={presentation === "cards" ? "quote-option-card" : "quote-option-row"}>
            <input type={multiple ? "checkbox" : "radio"} name={id} checked={isChecked} required={!multiple && field.required}
              onBlur={mark} onChange={(event) => {
                if (boolean) change(option.id === "yes");
                else if (multiple) change(JSON.stringify(event.target.checked ? [...selected, option.id] : selected.filter((entry) => entry !== option.id)));
                else change(option.id);
              }} />
            {presentation === "cards" && image && /* eslint-disable-next-line @next/next/no-img-element */
              <img src={image} alt="" loading="lazy" />}
            <span><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}{rate(option.cents) && <small>{rate(option.cents)}</small>}</span>
          </label>;
        })}
      </div>
      {multiple && <small>Choose {Math.max(field.required ? 1 : 0, settings?.minimumChoices ?? 0)} to {settings?.maximumChoices ?? options.length}.</small>}
      {!multiple && !field.required && value !== "" && <button type="button" className="text-link" onClick={() => change("")}>Clear {title.toLowerCase()}</button>}
    </fieldset>;
  }

  const quantity = field.kind === "quantity";
  const multiline = preset === "longText" || preset === "address";
  const type = quantity ? "number" : field.kind === "date" ? "date" : preset === "time" ? "time" : preset === "dateTime" ? "datetime-local" : "text";
  const { min, max, step } = quantityBounds(field);
  const input = { id, value: text, required: field.required, disabled, onBlur: mark, ...aria,
    placeholder: settings?.placeholder || (preset === "phone" ? region.phone : undefined) };
  return <div className={layout}>
    <div className="input-field">
      <label htmlFor={id}>{finalTitle}</label>
      {field.kind === "select" ? <>
        <select {...input} onChange={(event) => change(event.target.value)}>
          <option value="">{settings?.placeholder || (options.length ? "Select an option" : "No options available")}</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.label}{rate(option.cents) ? " · " + rate(option.cents) : ""}</option>)}
        </select>
        {options.find((option) => option.id === value)?.description && <small>{options.find((option) => option.id === value)?.description}</small>}
      </> : multiline ? <textarea {...input} rows={preset === "address" ? 2 : 4} maxLength={fieldTextLimit(field)}
        onChange={(event) => change(event.target.value)} />
      : quantity && presentation === "slider" ? <div className="quote-numeric-control">
        <input {...input} type="range" min={min / 1000} max={max / 1000} step={step / 1000} value={text || min / 1000}
          onChange={(event) => change(event.target.value)} />
        {text === "" ? <button type="button" className="text-link" disabled={disabled} onClick={() => change(String(min / 1000))}>Use {min / 1000}</button>
          : <output htmlFor={id}>{text}</output>}
      </div> : <div className={quantity && presentation === "stepper" ? "quote-numeric-control" : undefined}>
        {quantity && presentation === "stepper" && <button type="button" className="button button-outline"
          aria-label={`Decrease ${title}`} disabled={disabled || (text !== "" && Number(text) <= min / 1000)}
          onClick={() => change(String(text === "" ? min / 1000 : Math.max(min, Math.round(Number(text) * 1000) - step) / 1000))}>−</button>}
        <input {...input} type={type} min={quantity ? min / 1000 : settings?.minimumDate} max={quantity ? max / 1000 : settings?.maximumDate}
          step={quantity ? step / 1000 : undefined} maxLength={type === "text" ? fieldTextLimit(field) : undefined}
          inputMode={preset === "phone" ? "tel" : preset === "email" ? "email" : quantity ? "decimal" : undefined}
          autoComplete={!editor && preset === "phone" ? "tel" : !editor && preset === "postal" ? "postal-code" : undefined}
          onChange={(event) => change(event.target.value)} />
        {quantity && presentation === "stepper" && <button type="button" className="button button-outline"
          aria-label={`Increase ${title}`} disabled={disabled || (text !== "" && Number(text) >= max / 1000)}
          onClick={() => change(String(text === "" ? min / 1000 : Math.min(max, Math.round(Number(text) * 1000) + step) / 1000))}>+</button>}
      </div>}
    </div>{descriptions}
  </div>;
}
