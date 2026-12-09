import { conditionPredicates, conditionRules } from "./condition-rules.ts";
import { currencyDigits, minorDecimal, type Currency } from "./currency.ts";
import { activeField, activeOptions, fieldAnswerRequired, fieldPreset, multipleChoices, quantityBounds } from "./field-library.ts";
import { quoteFieldRegion, regionalSettings } from "./markets.ts";
import { resolveQuoteConditions } from "./quote-conditions.ts";
import { groupPrefix, repeatRows } from "./pricing-library.ts";
import { activeQuantityTiers, activeTip, tipAnswer } from "./pricing-model.ts";
import { enquiryEstimate } from "./quote-enquiry.ts";
import { defaultAnswers, money, type Answers, type Field, type Quote } from "./quote.ts";
import { pricingIntegrityProblem, type PricingCheck } from "./pricing-readiness.ts";
import { officialPricingFixtures, tradeFixtures } from "./template-pricing-fixtures.ts";

export const studioBatchLimit = 10;
export const studioScenarioLimit = 100;
export type StudioSourceKind = "form" | "official" | "private" | "reusable";
export type StudioSource = { kind: StudioSourceKind; id: string };
export type StudioExpected =
  | { outcome: "exact"; total: number; deposit?: number }
  | { outcome: "range"; total: number; upper: number; deposit?: number }
  | { outcome: "manual" | "invalid" };
export type StudioResult = { currency: Currency; expected: StudioExpected; passed: boolean; actual: PricingCheck; differences: string[] };
export type StudioCase = { name: string; answers: Answers; expected: StudioExpected; required: boolean };
export type SavedStudioCase = StudioCase & {
  id: string; revision: number; result: StudioResult | null; stale: boolean; runAt: string | null; testedRevision: number | null;
};
export type StudioInput = Pick<Quote, "fields" | "pricingModel" | "currency" | "locale" | "countryCode" | "timeZone" | "fieldRegion" | "conditions">;
export type StudioPreset = { name: string; answers: Answers; expected?: StudioExpected };

export function studioExpectation(value: unknown): value is StudioExpected {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { outcome, total, upper, deposit } = value as Record<string, unknown>;
  const integer = (amount: unknown): amount is number => typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0;
  if (outcome === "manual" || outcome === "invalid") return Object.keys(value).length === 1;
  return Object.keys(value).every((key) => ["outcome", "total", "upper", "deposit"].includes(key))
    && integer(total) && (deposit === undefined || integer(deposit) && deposit <= total)
    && (outcome === "exact" && upper === undefined || outcome === "range" && integer(upper) && upper >= total);
}

function automaticSample(field: Field, quote: StudioInput): string | undefined {
  if (field.kind !== "text") return undefined;
  switch (fieldPreset(field)) {
    case "dateTime": case "time": return undefined;
    case "email": return "sample@example.test";
    case "phone": return "+12025550123";
    case "postal": return regionalSettings(quoteFieldRegion(quote).countryCode).postalExample ?? "Sample";
    default: return "Sample";
  }
}

function configuredTextMatches(quote: StudioInput, field: Field) {
  return [...new Set(conditionRules(quote).flatMap(({ when }) => conditionPredicates(when)
    .flatMap((predicate) => predicate.field === field.id && "value" in predicate && typeof predicate.value === "string" ? [predicate.value] : [])))];
}

export function studioTextOptions(quote: StudioInput, field: Field) {
  if (automaticSample(field, quote) === undefined) return [];
  return [{ id: "sample", label: "Fictional value" }, { id: "blank", label: "Blank" },
    ...configuredTextMatches(quote, field).map((_, index) => ({ id: "match-" + index, label: "Configured match " + (index + 1) }))];
}

export function studioAnswers(value: unknown, quote: StudioInput): value is Answers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 20) return false;
  const fields = new Map(quote.fields.filter(activeField).map((field) => [field.id, field]));
  const groups = quote.pricingModel?.library?.rules.filter(({ capability, enabled }) => enabled && capability === "PC28") ?? [];
  return entries.every(([key, answer]) => {
    if (key === tipAnswer) return Boolean(activeTip(quote.pricingModel)) && typeof answer === "string"
      && /^(?:(?:fixed|percent):\d{1,9}|custom:\d{0,9}(?:\.\d{0,3})?)$/.test(answer);
    const group = groups.find(({ id }) => groupPrefix + id === key);
    if (group) return typeof answer === "string" && repeatRows(answer, 8) !== null;
    const field = fields.get(key);
    if (!field || field.kind === "content") return false;
    if (automaticSample(field, quote) !== undefined) return studioTextOptions(quote, field).some(({ id }) => id === answer);
    if (answer === "") return true;
    if (field.kind === "checkbox") return typeof answer === "boolean";
    if (typeof answer !== "string" || answer.length > 850) return false;
    if (field.kind === "select") return field.options.some(({ id }) => id === answer);
    if (field.kind === "multi") return multipleChoices(answer)?.every((id) => field.options.some((option) => option.id === id)) === true;
    if (field.kind === "quantity") return /^-?\d{1,9}(?:\.\d{0,3})?$/.test(answer);
    return /^(?:\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?|\d{2}:\d{2})$/.test(answer);
  });
}

export function studioDefaults(quote: StudioInput): Answers {
  return Object.fromEntries(Object.entries(defaultAnswers(quote.fields))
    .filter(([key, value]) => {
      const field = quote.fields.find(({ id }) => id === key);
      return field && automaticSample(field, quote) === undefined && studioAnswers({ [key]: value }, quote);
    }));
}

function officialPresets(id: string): StudioPreset[] {
  const trade = tradeFixtures.find((fixture) => fixture.id === id);
  if (trade) {
    const price = (total: number | null): StudioExpected => total === null ? { outcome: "manual" } : { outcome: "exact", total };
    return [{ name: "Official standard price", answers: {}, expected: trade.standardUpper !== undefined
      ? { outcome: "range", total: trade.standard!, upper: trade.standardUpper } : price(trade.standard) },
      { name: "Official service options", answers: trade.answer, expected: price(trade.expected) }];
  }
  const [stem, variant] = id.split("-").slice(1);
  const fixture = officialPricingFixtures[stem];
  if (!fixture) return [];
  const [total, upper] = fixture[variant === "002" ? 1 : 0];
  const expected: StudioExpected = total === null ? { outcome: "manual" } : upper === undefined
    ? { outcome: "exact", total, ...(id === "TPL-EVT-002" && { deposit: 37475 }) } : { outcome: "range", total, upper };
  const presets: StudioPreset[] = [{ name: "Official standard price", answers: {}, expected }];
  if (variant === "002" && fixture[2] && (expected.outcome === "exact" || expected.outcome === "range")) {
    const increment = fixture[2];
    presets.push({ name: "Official extended scope", answers: { "template-scope": "extended" },
      expected: expected.outcome === "range" ? { ...expected, total: expected.total + increment, upper: expected.upper + increment }
        : { ...expected, total: expected.total + increment } });
  }
  return presets;
}

export function studioPresets(quote: StudioInput, officialId?: string): StudioPreset[] {
  const defaults = studioDefaults(quote);
  const quantity = quote.fields.find((field) => activeField(field) && field.kind === "quantity" && !field.when);
  const optional = quote.fields.find((field) => activeField(field) && !field.required && field.kind === "checkbox" && !field.when);
  const baseline: StudioPreset[] = [{ name: "Standard scope at current rates", answers: defaults }];
  if (quantity) {
    const { min, max, step } = quantityBounds(quantity);
    const sample = Number(defaults[quantity.id]) * 1000 || step;
    const smallest = Math.max(step, Math.ceil(min / step) * step);
    const largest = Math.floor(max / step) * step;
    for (const [name, value] of [["Small scope", Math.max(smallest, sample - step)], ["Large scope", Math.min(largest, sample + 2 * step)],
      ["Maximum allowed quantity", largest]] as const) {
      if (value >= smallest && value <= largest) baseline.push({ name, answers: { ...defaults, [quantity.id]: minorDecimal(value, 3).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") } });
    }
    const tier = activeQuantityTiers(quantity.measure)?.[1]?.from;
    if (tier !== undefined) {
      for (const [name, value] of [["Just below pricing tier", tier - step], ["At pricing tier", tier]] as const) {
        if (value >= smallest && value <= largest) baseline.push({ name, answers: { ...defaults, [quantity.id]: minorDecimal(value, 3).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") } });
      }
    }
    baseline.push({ name: "Invalid quantity", answers: { ...defaults, [quantity.id]: "1000" }, expected: { outcome: "invalid" } });
  } else {
    const choice = quote.fields.find((field) => activeField(field) && field.kind === "select" && !field.when && activeOptions(field).length > 1);
    if (choice) {
      const options = activeOptions(choice);
      baseline.push({ name: options[0].label, answers: { ...defaults, [choice.id]: options[0].id } },
        { name: options[options.length - 1].label, answers: { ...defaults, [choice.id]: options[options.length - 1].id } });
    }
  }
  if (optional) baseline.push({ name: "With " + optional.label, answers: { ...defaults, [optional.id]: true } });
  const season = quote.pricingModel?.rules.find(({ season, enabled }) => enabled !== false && season)?.season;
  if (season) baseline.push({ name: "First day of seasonal pricing", answers: { ...defaults, [season.field]: season.from } },
    { name: "Last day of seasonal pricing", answers: { ...defaults, [season.field]: season.through } });
  return [...(officialId ? officialPresets(officialId).map((preset) => ({ ...preset, answers: { ...defaults, ...preset.answers } })) : []), ...baseline];
}

export function evaluateStudioCase(quote: Quote, answers: Answers, expected: StudioExpected): StudioResult {
  const input: Answers = { ...answers };
  const region = quoteFieldRegion(quote);
  for (const field of quote.fields.filter(activeField)) {
    const fictional = automaticSample(field, quote);
    if (fictional === undefined) continue;
    const choice = answers[field.id];
    delete input[field.id];
    if (choice === "blank") input[field.id] = "";
    else if (typeof choice === "string" && choice.startsWith("match-")) {
      input[field.id] = configuredTextMatches(quote, field)[Number(choice.slice(6))] ?? fictional;
    } else if (choice === "sample" || fieldAnswerRequired(field, region)) input[field.id] = fictional;
  }
  // A conditional requirement can make a text field required for this particular selection.
  for (const field of resolveQuoteConditions(quote, input).fields) {
    const fictional = fieldAnswerRequired(field, region) ? automaticSample(field, quote) : undefined;
    if (fictional !== undefined && !Object.hasOwn(input, field.id)) input[field.id] = fictional;
  }
  const errors: string[] = [];
  const result = enquiryEstimate(quote, input, (id, message) => {
    errors.push((quote.fields.find((field) => field.id === id)?.label ?? "Input") + " · " + message);
  });
  const actual: PricingCheck = result ? {
    outcome: result.estimate?.outcome ?? "exact", total: result.totalCents,
    upper: result.estimate?.upperCents, deposit: result.estimate?.depositCents, lines: result.lineItems,
  } : { outcome: "invalid", total: null, lines: [] };
  const differences: string[] = [];
  const integrity = pricingIntegrityProblem(actual);
  if (integrity) differences.push(integrity);
  if (expected.outcome !== actual.outcome) differences.push(`Expected ${outcomeLabel[expected.outcome]}, got ${outcomeLabel[actual.outcome]}.`, ...errors);
  const compare = (label: string, wanted: number, observed: number | null | undefined) => {
    if (wanted !== observed) differences.push(`${label} · expected ${money(wanted, quote.currency)}, got ${observed == null ? "no amount" : money(observed, quote.currency)}.`);
  };
  if ("total" in expected && actual.total !== null) {
    compare("Total", expected.total, actual.total);
    if ("upper" in expected) compare("Upper estimate", expected.upper, actual.upper);
    if (expected.deposit !== undefined) compare("Indicative deposit", expected.deposit, actual.deposit);
  }
  return { currency: quote.currency, expected, passed: !differences.length, actual, differences };
}

export const outcomeLabel = { exact: "Exact price", range: "Estimated range", manual: "Manual review", invalid: "Invalid inputs" } as const;

export const studioMoneyStep = (currency: Currency) => minorDecimal(1, currencyDigits[currency]);
