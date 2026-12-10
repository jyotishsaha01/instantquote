"use client";

import Link from "next/link";
import { FlaskConical, Play } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { currencyDigits, minorDecimal, parseDecimal } from "../domain/currency";
import { activeField, activeOptions, fieldPreset, multipleChoices } from "../domain/field-library";
import { groupPrefix } from "../domain/pricing-library";
import { activeTip, tipAnswer } from "../domain/pricing-model";
import { outcomeLabel, studioBatchLimit, studioDefaults, studioMoneyStep, studioTextOptions,
  type SavedStudioCase, type StudioExpected, type StudioInput, type StudioPreset, type StudioResult, type StudioSource } from "../domain/pricing-studio";
import { money, type Answers, type Field } from "../domain/quote";
import { RepeatableMeasurements } from "./repeatable-measurements";

type SourceOption = StudioSource & { title: string };
type View = { input: StudioInput; revision: number; presets: StudioPreset[]; scenarios: SavedStudioCase[] };
type Expectation = { outcome: StudioExpected["outcome"]; total: string; upper: string; deposit: string };
const blank: Expectation = { outcome: "exact", total: "", upper: "", deposit: "" };
const sources = { form: "Saved form drafts", official: "Official templates", private: "Private templates", reusable: "Services and packages" } as const;

async function studioRequest(endpoint: string, init?: RequestInit) {
  const response = await fetch(endpoint, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "The pricing Studio is unavailable. Try again.");
  return data;
}

export function PricingStudio({ workspace, initialForm }: { workspace: string; initialForm?: string }) {
  const endpoint = `/api/workspaces/${workspace}/pricing-studio`;
  const [options, setOptions] = useState<SourceOption[]>();
  const [choice, setChoice] = useState(initialForm ? "form:" + initialForm : "");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    studioRequest(endpoint, { signal: controller.signal }).then(({ sources }: { sources: SourceOption[] }) => {
      setOptions(sources);
      setChoice((current) => sources.some(({ kind, id }) => current === kind + ":" + id) ? current : sources.length ? sources[0].kind + ":" + sources[0].id : "");
    }).catch((issue: Error) => { if (!controller.signal.aborted) setError(issue.message); });
    return () => controller.abort();
  }, [endpoint]);

  const source = options?.find(({ kind, id }) => kind + ":" + id === choice);
  return <div className="space-y-5">
    <header className="view-heading"><div>
      <h1>Pricing Testing Studio</h1>
      <p>Run sample quotations against prices you calculate independently. Scenarios and results stay inside this workspace.</p>
    </div></header>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {!options && !error && <p role="status">Loading pricing sources…</p>}
    {options && <section className="panel flex flex-wrap items-end justify-between gap-4 p-5">
      <label className="input-field min-w-0 grow"><span>Pricing source</span>
        <select value={choice} onChange={(event) => setChoice(event.target.value)}>
          {Object.entries(sources).map(([kind, label]) => <optgroup key={kind} label={label}>
            {options.filter((entry) => entry.kind === kind).map(({ kind, id, title }) =>
              <option key={id} value={kind + ":" + id}>{title}</option>)}
          </optgroup>)}
        </select>
      </label>
      {source?.kind === "form" && <Link className="button button-outline" href={`/app/builder?form=${source.id}&tab=pricing`}>Back to builder</Link>}
    </section>}
    {source && <SourceScenarios key={choice} endpoint={endpoint} source={source} />}
  </div>;
}

function SourceScenarios({ endpoint, source }: { endpoint: string; source: StudioSource }) {
  const [data, setData] = useState<View>();
  const [error, setError] = useState("");
  const url = endpoint + "?" + new URLSearchParams({ kind: source.kind, source: source.id });
  useEffect(() => {
    const controller = new AbortController();
    studioRequest(url, { signal: controller.signal }).then(setData)
      .catch((issue: Error) => { if (!controller.signal.aborted) setError(issue.message); });
    return () => controller.abort();
  }, [url]);
  if (!data) return error ? <p className="notice error-notice" role="alert">{error}</p> : <p role="status">Loading scenarios…</p>;
  return <ScenarioEditor endpoint={endpoint} source={source} data={data} update={setData} />;
}

function ScenarioEditor({ endpoint, source, data, update }: { endpoint: string; source: StudioSource; data: View; update: (view: View) => void }) {
  const { input, revision, presets, scenarios } = data;
  const { currency, locale } = input;
  const [name, setName] = useState("");
  const [answers, setAnswers] = useState<Answers>(() => studioDefaults(input));
  const [expectation, setExpectation] = useState<Expectation>(blank);
  const [required, setRequired] = useState(false);
  const [editing, setEditing] = useState<Pick<SavedStudioCase, "id" | "revision">>();
  const [editorVersion, setEditorVersion] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<StudioResult>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const amount = (value: number | undefined) => value === undefined ? "" : minorDecimal(value, currencyDigits[currency]);
  const expectedPrice = (value?: StudioExpected): Expectation => value && "total" in value
    ? { outcome: value.outcome, total: amount(value.total), upper: amount("upper" in value ? value.upper : undefined), deposit: amount(value.deposit) }
    : { ...blank, outcome: value?.outcome ?? "exact" };

  function start(from?: StudioPreset | SavedStudioCase, edit = false) {
    setEditing(from && "id" in from && edit ? { id: from.id, revision: from.revision } : undefined);
    setName(from ? from.name.slice(0, edit || !("id" in from) ? 80 : 75) + (!edit && "id" in from ? " copy" : "") : "");
    const next = from?.answers ?? studioDefaults(input);
    setAnswers(next);
    setExpectation(expectedPrice(from?.expected));
    setRequired(Boolean(edit && from && "required" in from && from.required));
    setResult(undefined);
    setError("");
    setMessage("");
    setEditorVersion((value) => value + 1);
    if (from && "id" in from) nameInput.current?.focus();
  }

  function answer(key: string, value: string | boolean | undefined) {
    setResult(undefined);
    setAnswers((current) => Object.fromEntries([...Object.entries(current).filter(([id]) => id !== key),
      ...(value === undefined ? [] : [[key, value]])]));
  }

  async function act(payload: Record<string, unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await studioRequest(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, kind: source.kind, source: source.id, sourceRevision: revision }) });
      if (payload.action === "simulate") setResult(data.result);
      else {
        update(data);
        if (payload.action === "save" || payload.action === "delete" && payload.id === editing?.id) start();
        if (payload.action === "delete") setSelected((ids) => ids.filter((id) => id !== payload.id));
      }
      setMessage(success);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The pricing request failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ?? "simulate";
    const { outcome } = expectation;
    let expected: StudioExpected;
    if (outcome === "invalid" || outcome === "manual") expected = { outcome };
    else {
      const parse = (value: string) => parseDecimal(value.trim(), currencyDigits[currency], Number.MAX_SAFE_INTEGER);
      const total = parse(expectation.total);
      const upper = parse(expectation.upper);
      const deposit = expectation.deposit.trim() ? parse(expectation.deposit) : undefined;
      if (total === null || outcome === "range" && (upper === null || upper < total) || deposit === null
        || deposit !== undefined && deposit > total) {
        setError("Enter a valid expected amount in " + currency + ". Any upper estimate must be at least the lower estimate.");
        return;
      }
      expected = outcome === "range" ? { outcome, total, upper: upper!, deposit } : { outcome, total, deposit };
    }
    const details = { answers, expected };
    if (action === "save" && !name.trim()) {
      setError("Give this scenario a name before saving.");
      return;
    }
    setResult(undefined);
    void act(action === "simulate" ? { action, ...details } : { action, ...details, name, required,
      ...(editing && { id: editing.id, scenarioRevision: editing.revision }) }, action === "save" ? "Scenario saved." : "Sample calculation complete.");
  }

  function run(entries: SavedStudioCase[]) {
    void act({ action: "run", cases: entries.map(({ id, revision }) => ({ id, revision })) },
      entries.length === 1 ? "Saved scenario run complete." : `${entries.length} saved scenarios run.`);
  }

  const groups = input.pricingModel?.library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" ? [rule] : []) ?? [];
  const tip = activeTip(input.pricingModel);
  const expectedFields: (keyof Omit<Expectation, "outcome">)[] = expectation.outcome === "range"
    ? ["total", "upper", "deposit"] : ["total", "deposit"];
  return <>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    <div role="status" aria-live="polite">{message}</div>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section className="panel min-w-0 space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{editing ? "Edit scenario" : "Sample scenario"}</h2>
          <span className="text-sm">Revision {revision} · {currency}</span>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="input-field"><span>Start from an example</span>
            <select value="" disabled={busy} onChange={(event) => { if (event.target.value) start(presets[Number(event.target.value)]); }}>
              <option value="">Choose an example</option>
              {presets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
            </select>
          </label>
          <label className="input-field"><span>Scenario name</span>
            <input ref={nameInput} value={name} maxLength={80} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="For example, minimum charge" />
          </label>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={busy} className="space-y-4">
            <legend className="font-semibold">Sample inputs</legend>
            <p className="text-sm">Use fictional selections. Contact and text fields accept fictional values, blank answers or configured matches.</p>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              {input.fields.filter(activeField).map((field) => <TestInput key={field.id} field={field} input={input} value={answers[field.id]} change={(value) => answer(field.id, value)} />)}
            </div>
            {groups.map((rule) => <RepeatableMeasurements key={editorVersion + ":" + rule.id} disabled={busy}
              rule={rule} initial={answers[groupPrefix + rule.id]} onChange={(value) => answer(groupPrefix + rule.id, value)} />)}
            {tip && <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="input-field"><span>Voluntary tip</span>
                <select value={String(answers[tipAnswer] ?? "").replace(/^custom:.*/, "custom:")} onChange={(event) => answer(tipAnswer, event.target.value || undefined)}>
                  <option value="">No tip</option>
                  {tip.fixed.map((value) => <option key={value} value={`fixed:${value}`}>{money(value, currency, locale)}</option>)}
                  {tip.percentages.map((value) => <option key={value} value={`percent:${value}`}>{value / 100}%</option>)}
                  {tip.customMaximum > 0 && <option value="custom:">Custom tip</option>}
                </select>
              </label>
              {String(answers[tipAnswer]).startsWith("custom:") && <label className="input-field"><span>Custom tip in {currency}</span>
                <input type="number" step={studioMoneyStep(currency)} min="0" value={String(answers[tipAnswer]).slice(7)}
                  onChange={(event) => answer(tipAnswer, "custom:" + event.target.value)} />
              </label>}
            </div>}
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="input-field"><span>Expected outcome</span>
                <select value={expectation.outcome} onChange={(event) => { setResult(undefined);
                  setExpectation({ ...blank, outcome: event.target.value as Expectation["outcome"] }); }}>
                  {Object.entries(outcomeLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              {(expectation.outcome === "exact" || expectation.outcome === "range") && expectedFields
                .map((key) => <label className="input-field" key={key}><span>
                  {key === "upper" ? "Expected upper estimate" : key === "deposit" ? "Expected deposit (optional)" : expectation.outcome === "range" ? "Expected lower estimate" : "Expected total"} · {currency}
                </span><input type="number" step={studioMoneyStep(currency)} min="0" value={expectation[key]}
                  onChange={(event) => { setResult(undefined); setExpectation({ ...expectation, [key]: event.target.value }); }} /></label>)}
            </div>
            {source.kind === "form" && <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={required} onChange={(event) => setRequired(event.target.checked)} />
              Require this scenario to pass before publishing this form
            </label>}
            <div className="inline-actions flex-wrap gap-2">
              <button className="button button-primary" type="submit" value="simulate"><Play size={16} /> Run sample</button>
              <button className="button button-outline" type="submit" value="save">Save scenario</button>
              <button className="text-link" type="button" onClick={() => start()}>{editing ? "Cancel edit" : "Reset inputs"}</button>
            </div>
          </fieldset>
        </form>
        {result && <Result result={result} input={input} />}
      </section>
      <section className="panel min-w-0 self-start space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Saved scenarios</h2>
          {scenarios.length > 0 && <button className="button button-outline" type="button" disabled={busy || selected.length === 0}
            onClick={() => run(scenarios.filter(({ id }) => selected.includes(id)))}>Run selected ({selected.length}/{studioBatchLimit})</button>}
        </div>
        {!scenarios.length && <p>Save an example or your own inputs to rerun the same pricing check later.</p>}
        {scenarios.map((scenario) => <article className="rounded-xl border border-[var(--line)] p-4 space-y-2" key={scenario.id}>
          <label className="flex items-start gap-2 font-semibold">
            <input type="checkbox" className="mt-1" checked={selected.includes(scenario.id)}
              disabled={busy || !selected.includes(scenario.id) && selected.length >= studioBatchLimit}
              onChange={(event) => setSelected((ids) => event.target.checked ? [...ids, scenario.id] : ids.filter((id) => id !== scenario.id))} />
            <span className="min-w-0 wrap-anywhere">{scenario.name}</span>
          </label>
          <p className="text-sm">{scenario.required && "Required for publication · "}
            {scenario.stale ? "Prices changed. Run again." : scenario.result ? scenario.result.passed ? "Passed" : "Failed" : "Ready to run"}
            {scenario.testedRevision !== null && ` · Tested revision ${scenario.testedRevision}`}
          </p>
          <div className="inline-actions flex-wrap gap-3">
            <button className="text-link" type="button" disabled={busy} onClick={() => run([scenario])}>Run</button>
            <button className="text-link" type="button" disabled={busy} onClick={() => start(scenario, true)}>Edit</button>
            <button className="text-link" type="button" disabled={busy} onClick={() => start(scenario)}>Duplicate</button>
            <button className="text-link" type="button" disabled={busy} onClick={() => {
              if (window.confirm("Delete this saved pricing scenario?")) void act({ action: "delete", id: scenario.id, scenarioRevision: scenario.revision }, "Scenario deleted.");
            }}>Delete</button>
          </div>
          {scenario.result && <details>
            <summary>{scenario.stale ? "View previous result" : "View result"}</summary>
            <Result result={scenario.result} input={input} />
          </details>}
        </article>)}
      </section>
    </div>
  </>;
}

function TestInput({ field, input, value, change }: { field: Field; input: StudioInput; value?: string | boolean; change: (value: string | boolean | undefined) => void }) {
  const label = field.label;
  const textOptions = studioTextOptions(input, field);
  if (textOptions.length) return <label className="input-field"><span>{label}</span>
    <select value={String(value ?? "")} onChange={(event) => change(event.target.value || undefined)}>
      <option value="">Use sample default</option>
      {textOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select>
  </label>;
  if (field.kind === "checkbox") return <label className="input-field"><span>{label}</span>
    <select value={value === true ? "yes" : value === false ? "no" : ""} onChange={(event) =>
      change(event.target.value === "" ? undefined : event.target.value === "yes")}>
      <option value="">No answer</option><option value="yes">Yes</option><option value="no">No</option>
    </select>
  </label>;
  if (field.kind === "select") return <label className="input-field"><span>{label}</span>
    <select value={String(value ?? "")} onChange={(event) => change(event.target.value)}>
      <option value="">No selection</option>
      {activeOptions(field).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select>
  </label>;
  if (field.kind === "multi") {
    const chosen = multipleChoices(value) ?? [];
    return <fieldset className="space-y-1"><legend>{label}</legend>
      {activeOptions(field).map(({ id, label }) => <label className="flex items-start gap-2" key={id}>
        <input type="checkbox" className="mt-1" checked={chosen.includes(id)} onChange={(event) =>
          change(JSON.stringify(event.target.checked ? [...chosen, id] : chosen.filter((entry) => entry !== id)))} /> {label}
      </label>)}
    </fieldset>;
  }
  const preset = fieldPreset(field);
  const type = field.kind === "quantity" ? "number" : field.kind === "date" ? "date"
    : preset === "dateTime" ? "datetime-local" : preset === "time" ? "time" : null;
  if (!type) return null;
  return <label className="input-field"><span>{label}{field.measure ? ` (${field.measure.unit})` : ""}</span>
    <input type={type} step={type === "number" ? "any" : undefined} value={String(value ?? "")} onChange={(event) => change(event.target.value)} />
  </label>;
}

function Result({ result, input }: { result: StudioResult; input: StudioInput }) {
  const { actual, expected } = result;
  const amount = (minor: number) => money(minor, result.currency, input.locale);
  return <div className="space-y-2 rounded-xl border border-[var(--line)] p-3">
    <p className="flex items-center gap-2 font-semibold"><FlaskConical size={17} />{result.passed ? "Sample passed" : "Sample failed"}</p>
    <dl className="space-y-1 text-sm">
      <div className="flex flex-wrap justify-between gap-x-4"><dt>Expected</dt><dd>{outcomeLabel[expected.outcome]}
        {"total" in expected && ` · ${amount(expected.total)}`}{"upper" in expected && ` – ${amount(expected.upper)}`}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-4"><dt>Actual</dt><dd>{outcomeLabel[actual.outcome]}
        {actual.total !== null && ` · ${amount(actual.total)}`}{actual.upper !== undefined && ` – ${amount(actual.upper)}`}</dd></div>
    </dl>
    {result.differences.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{result.differences.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    {actual.lines.length > 0 && <dl className="space-y-1 text-sm">{actual.lines.map((line, index) => <div className="flex items-start justify-between gap-3" key={index}>
      <dt>{line.label}</dt><dd className="shrink-0 tabular-nums">{amount(line.cents)}</dd></div>)}</dl>}
    {actual.deposit !== undefined && <p className="text-sm">Indicative deposit {amount(actual.deposit)} · Included in the total</p>}
  </div>;
}
