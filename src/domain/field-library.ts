import { minorDecimal, parseDecimal } from "./currency.ts";
import { pricingDate, quantityValue } from "./pricing-model.ts";
import { regionalSettings } from "./markets.ts";
import type { Field, FieldKind, Option } from "./quote.ts";

export const fieldPresets = {
  shortText: { label: "Short text", kind: "text" },
  longText: { label: "Long text", kind: "text" },
  number: { label: "Number", kind: "quantity" },
  email: { label: "Email", kind: "text" },
  phone: { label: "Phone", kind: "text" },
  dropdown: { label: "Dropdown", kind: "select" },
  single: { label: "Single selection", kind: "select" },
  multiple: { label: "Multiple selection", kind: "multi" },
  checkbox: { label: "Checkbox", kind: "checkbox" },
  yesNo: { label: "Yes/no toggle", kind: "checkbox" },
  quantity: { label: "Quantity", kind: "quantity" },
  measurement: { label: "Measurement", kind: "quantity" },
  slider: { label: "Range slider", kind: "quantity" },
  duration: { label: "Duration", kind: "quantity" },
  package: { label: "Package selection", kind: "select" },
  services: { label: "Additional services", kind: "multi" },
  date: { label: "Date", kind: "date" },
  time: { label: "Time", kind: "text" },
  dateTime: { label: "Date and time", kind: "text" },
  address: { label: "Address or location", kind: "text" },
  postal: { label: "Postal or ZIP code", kind: "text" },
  heading: { label: "Section heading", kind: "content" },
  instructions: { label: "Instructions", kind: "content" },
  cards: { label: "Image or option cards", kind: "select" },
  divider: { label: "Divider", kind: "content" },
  repeat: { label: "Repeatable measurement group", kind: "group" },
} as const satisfies Record<string, { label: string; kind: FieldKind | "group" }>;

export type FieldPreset = keyof typeof fieldPresets;
export type Presentation = "dropdown" | "radio" | "cards" | "checkbox" | "input" | "stepper" | "slider";
export type FieldSettings = {
  preset: Exclude<FieldPreset, "repeat">;
  description?: string;
  placeholder?: string;
  help?: string;
  defaultValue?: string | boolean;
  minimum?: number;
  maximum?: number;
  minimumDate?: string;
  maximumDate?: string;
  textLimit?: number;
  minimumChoices?: number;
  maximumChoices?: number;
  presentation?: Presentation;
  width?: "full" | "half";
  spacing?: "standard" | "compact";
  disabled?: boolean;
  informationOnly?: boolean;
  serviceAddressFor?: string;
  pricingInputFor?: string;
};

export const fieldLimit = 12;
export const optionLimit = 12;
export const fieldAnswerLimit = 800;
const legacyPresets = { quantity: "quantity", select: "dropdown", checkbox: "checkbox", text: "shortText", date: "date", multi: "multiple", content: "instructions" } as const;

export function fieldPreset(field: Field) {
  return field.settings?.preset ?? legacyPresets[field.kind];
}
export const choiceField = (kind: FieldKind) => kind === "select" || kind === "multi";
export const activeOptions = (field: Field) => field.options.filter((option) => !option.disabled);
export const activeField = (field: Field) => !field.settings?.disabled;
export const sellingField = (field: Field) => activeField(field) && !field.settings?.informationOnly
  && (choiceField(field.kind) || field.kind === "checkbox" || field.kind === "quantity");

export function fieldPresentation(field: Field): Presentation {
  if (field.settings?.presentation) return field.settings.presentation;
  const preset = fieldPreset(field);
  if (preset === "cards" || preset === "package") return "cards";
  if (preset === "single" || preset === "yesNo") return "radio";
  if (preset === "slider") return "slider";
  if (field.kind === "select") return "dropdown";
  if (field.kind === "multi" || field.kind === "checkbox") return "checkbox";
  return "input";
}

export function presentations(field: Field): Presentation[] {
  if (field.kind === "select") return ["dropdown", "radio", "cards"];
  if (field.kind === "multi") return ["checkbox", "cards"];
  if (field.kind === "quantity") return ["input", "stepper", "slider"];
  if (field.kind === "checkbox") return ["checkbox", "radio"];
  return [];
}

export function safeFieldText(value: unknown, maximum: number, lineBreaks = false): value is string {
  return typeof value === "string" && value.length <= maximum && value.isWellFormed()
    && !(lineBreaks ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u : /[\u0000-\u001f\u007f]/u).test(value);
}

const optionalInteger = (value: unknown, min: number, max: number) => value === undefined
  || (typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max);
const optionalText = (value: unknown, limit: number, multiline = false) => value === undefined || safeFieldText(value, limit, multiline);
export const fieldId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);

export function optionConfiguration(value: unknown): value is Option {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const option = value as Record<string, unknown>;
  return Object.keys(option).every((key) => ["id", "label", "cents", "description", "disabled", "image"].includes(key))
    && fieldId(option.id) && safeFieldText(option.label, 60) && typeof option.cents === "number"
    && optionalInteger(option.cents, 0, 100_000_000) && optionalText(option.description, 200, true)
    && (option.disabled === undefined || typeof option.disabled === "boolean")
    && (option.image === undefined || option.image === "cover" || option.image === "logo");
}

export function fieldSettings(field: Field) {
  const settings = field.settings;
  if (settings === undefined) return true;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return false;
  const keys = ["preset", "description", "placeholder", "help", "defaultValue", "minimum", "maximum", "minimumDate", "maximumDate",
    "textLimit", "minimumChoices", "maximumChoices", "presentation", "width", "spacing", "disabled", "informationOnly",
    "serviceAddressFor", "pricingInputFor"];
  if (Object.keys(settings).some((key) => !keys.includes(key)) || !Object.hasOwn(fieldPresets, settings.preset)
    || fieldPresets[settings.preset].kind !== field.kind) return false;
  const number = field.kind === "quantity";
  const schedule = field.kind === "date" || settings.preset === "dateTime" || settings.preset === "time";
  const input = field.kind !== "content";
  return optionalText(settings.description, 250, true) && optionalText(settings.placeholder, 80) && optionalText(settings.help, 250, true)
    && (settings.width === undefined || settings.width === "full" || settings.width === "half")
    && (settings.spacing === undefined || settings.spacing === "standard" || settings.spacing === "compact")
    && (settings.disabled === undefined || typeof settings.disabled === "boolean")
    && (settings.informationOnly === undefined || typeof settings.informationOnly === "boolean")
    && (settings.serviceAddressFor === undefined || (settings.preset === "address" && settings.informationOnly === true
      && fieldId(settings.serviceAddressFor) && settings.pricingInputFor === undefined))
    && (settings.pricingInputFor === undefined || (fieldId(settings.pricingInputFor) && (field.kind === "quantity" || field.kind === "select" || field.kind === "checkbox")))
    && (settings.presentation === undefined || presentations(field).includes(settings.presentation))
    && ((input && (typeof settings.defaultValue === "boolean" || optionalText(settings.defaultValue, fieldAnswerLimit, true)))
      || settings.defaultValue === undefined)
    && (number ? optionalInteger(settings.minimum, settings.preset === "number" ? -999000 : 0, 999000)
      && optionalInteger(settings.maximum, settings.preset === "number" ? -999000 : 0, 999000)
      : settings.minimum === undefined && settings.maximum === undefined)
    && (schedule ? [settings.minimumDate, settings.maximumDate].every((value) => value === undefined || scheduleValue(settings.preset, value))
      : settings.minimumDate === undefined && settings.maximumDate === undefined)
    && (field.kind === "text" ? optionalInteger(settings.textLimit, 1, 600) : settings.textLimit === undefined)
    && (field.kind === "multi" ? optionalInteger(settings.minimumChoices, 0, optionLimit) && optionalInteger(settings.maximumChoices, 1, optionLimit)
      : settings.minimumChoices === undefined && settings.maximumChoices === undefined)
    && (settings.preset !== "number" || settings.informationOnly === true)
    && (input || (!field.required && !field.rate && !field.options.length));
}

export function multipleChoices(answer: string | boolean | undefined): string[] | null {
  if (typeof answer !== "string" || answer.length > fieldAnswerLimit) return null;
  if (answer === "") return [];
  try {
    const ids: unknown = JSON.parse(answer);
    return Array.isArray(ids) && ids.length <= optionLimit && ids.every(fieldId) && new Set(ids).size === ids.length ? ids : null;
  } catch { return null; }
}

export function fieldDefault(field: Field): string | boolean {
  if (field.settings) return field.settings.defaultValue ?? (field.kind === "checkbox" && fieldPreset(field) !== "yesNo" ? false : "");
  if (field.kind === "quantity") return "1";
  if (field.kind === "select") return activeOptions(field)[0]?.id ?? "";
  return field.kind === "checkbox" ? false : "";
}

export function quantityBounds(field: Field) {
  const step = field.measure?.step ?? 1000;
  return { min: field.settings?.minimum ?? 0, max: field.settings?.maximum ?? 999000, step };
}

export function fieldTextLimit(field: Field) {
  return field.settings?.textLimit ?? (fieldPreset(field) === "longText" || fieldPreset(field) === "address" ? 600 : 160);
}

function scheduleValue(preset: FieldPreset, value: unknown): value is string {
  const time = (input: unknown) => typeof input === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input);
  if (preset === "time") return time(value);
  if (preset === "dateTime") return typeof value === "string" && value[10] === "T" && pricingDate(value.slice(0, 10)) && time(value.slice(11));
  return pricingDate(value);
}

// Compare IANA wall times using the offsets on both sides of a possible transition.
export function localInstant(value: string, timeZone: string): { utc: string } | { problem: string } {
  if (!scheduleValue("dateTime", value)) return { problem: "Enter a valid local date and time." };
  try {
    const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const wall = Date.parse(value + ":00Z");
    const local = (ms: number) => formatter.format(ms).replace(" ", "T");
    const offsets = new Set([-36, 0, 36].map((hours) => {
      const nearby = wall + hours * 3600000;
      return Date.parse(local(nearby) + ":00Z") - nearby;
    }));
    const matches = [...offsets].map((offset) => wall - offset).filter((instant) => local(instant) === value);
    if (matches.length === 1) return { utc: new Date(matches[0]).toISOString() };
    return { problem: matches.length > 1 ? "This local time occurs twice. Choose a different time." : "This local time does not occur. Choose a different time." };
  } catch { return { problem: "The business time zone is unavailable." }; }
}

type FieldAnswer = { value: string | boolean; displayValue: string };
export function fieldAnswerRequired(field: Field, region: FieldRegion) {
  return field.required && !(fieldPreset(field) === "postal" && regionalSettings(region.countryCode).postalOptional);
}

export function validateFieldAnswer(field: Field, answer: string | boolean | undefined, region: FieldRegion = { timeZone: "UTC", countryCode: "" }): FieldAnswer | string | null {
  if (field.kind === "content") return null;
  if (answer === undefined || answer === "") return fieldAnswerRequired(field, region) ? "Enter a value for this field." : null;
  const preset = fieldPreset(field);
  const settings = field.settings;
  if (field.kind === "checkbox") {
    if (typeof answer !== "boolean" || (fieldPresentation(field) !== "radio" && field.required && !answer)) return "Choose an answer for this field.";
    return { value: answer, displayValue: answer ? "Yes" : "No" };
  }
  if (choiceField(field.kind)) {
    const ids = field.kind === "multi" ? multipleChoices(answer) : [answer];
    const available = new Map(activeOptions(field).map((option) => [option.id, option]));
    if (!ids || ids.some((id) => typeof id !== "string" || !available.has(id))) return "Choose from the available options.";
    if (field.kind === "multi" && !ids.length && !field.required) return null;
    if (field.kind === "multi" && (ids.length < Math.max(field.required ? 1 : 0, settings?.minimumChoices ?? 0)
      || ids.length > (settings?.maximumChoices ?? available.size))) return "Choose the requested number of options.";
    if (!ids.length) return null;
    const selected = activeOptions(field).filter(({ id }) => ids.includes(id));
    return { value: field.kind === "multi" ? JSON.stringify(selected.map(({ id }) => id)) : selected[0].id,
      displayValue: selected.map(({ label }) => label).join(", ") };
  }
  if (field.kind === "quantity") {
    if (typeof answer !== "string") return "Enter a valid number.";
    const { min, max, step } = quantityBounds(field);
    const units = preset === "number" && answer.startsWith("-")
      ? -(parseDecimal(answer.slice(1), 3, 999000) ?? Infinity) : quantityValue(answer, field);
    if (units === null || !Number.isFinite(units) || units < min || units > max || units % step) return "Use the supported range and increments.";
    const value = units === 0 ? "0" : minorDecimal(units, 3).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
    return { value, displayValue: field.measure?.unit && field.measure.unit !== "items" ? value + " " + field.measure.unit : field.measure && !settings ? value + " items" : value };
  }
  if (field.kind === "date" || preset === "time" || preset === "dateTime") {
    if (!scheduleValue(preset, answer) || (settings?.minimumDate && answer < settings.minimumDate)
      || (settings?.maximumDate && answer > settings.maximumDate)) return "Choose a valid date or time within the allowed range.";
    if (preset !== "dateTime") return { value: answer, displayValue: answer };
    const instant = localInstant(answer, region.timeZone);
    return "problem" in instant ? instant.problem : { value: instant.utc, displayValue: answer.replace("T", " ") + " " + region.timeZone };
  }
  if (!safeFieldText(answer, fieldTextLimit(field), preset === "longText" || preset === "address")) return "Check the length and characters.";
  const value = answer.trim();
  if (!value) return fieldAnswerRequired(field, region) ? "Enter a value for this field." : null;
  if (preset === "postal") {
    const { postal, postalExample, postalPattern } = regionalSettings(region.countryCode);
    if (postalPattern && !postalPattern.test(value)) return `Check the ${postal} format. Example: ${postalExample}.`;
  }
  if (preset === "email" && !/^[^\s@<>,;:()"]+@[^\s@<>,;:()"]+\.[^\s@<>,;:()"]+$/u.test(value)) return "Enter a valid email address.";
  if (preset === "phone") {
    const normalized = value.replace(/[ ().-]/g, "");
    if (!/^\+?[0-9]{7,15}$/.test(normalized)) return "Enter a telephone number, including its country code if calling internationally.";
    return { value: normalized, displayValue: normalized };
  }
  return { value, displayValue: value };
}

export function fieldConfigurationProblem(field: Field, region: FieldRegion) {
  if (!activeField(field)) return null;
  const settings = field.settings;
  const prefix = field.label.trim() || "Untitled field";
  if (!field.label.trim() && fieldPreset(field) !== "divider") return "Give each field a label.";
  if (choiceField(field.kind)) {
    const options = activeOptions(field);
    if (!options.length || options.some((option) => !option.label.trim())) return prefix + " needs named, enabled options.";
    if (field.kind === "multi" && ((settings?.maximumChoices ?? options.length) > options.length
      || Math.max(field.required ? 1 : 0, settings?.minimumChoices ?? 0) > (settings?.maximumChoices ?? options.length))) return prefix + " has invalid selection limits.";
  }
  if (field.kind === "quantity") {
    const { min, max, step } = quantityBounds(field);
    if (min > max || min % step || max % step && settings?.maximum !== undefined) return prefix + " has incompatible bounds and increments.";
  }
  if (fieldPreset(field) === "duration" && !["minutes", "hours", "days"].includes(field.measure?.unit ?? "")) return prefix + " needs a duration unit.";
  if (settings?.minimumDate && settings.maximumDate && settings.minimumDate > settings.maximumDate) return prefix + " has invalid date or time bounds.";
  if (fieldPreset(field) === "dateTime") {
    for (const bound of [settings?.minimumDate, settings?.maximumDate]) {
      if (bound && "problem" in localInstant(bound, region.timeZone)) return prefix + " has a date or time bound that is invalid in the business time zone.";
    }
  }
  if (settings && settings.defaultValue !== undefined && settings.defaultValue !== "" &&
    typeof validateFieldAnswer(field, settings.defaultValue, region) === "string") return prefix + " has an invalid default.";
  return null;
}

export function newQuoteField(preset: Exclude<FieldPreset, "repeat">, country: string, id: string, optionId: () => string): Field {
  const { kind, label } = fieldPresets[preset];
  const region = regionalSettings(country);
  const informationOnly = ["number", "email", "phone", "address", "postal"].includes(preset);
  return {
    id, label: preset === "address" ? region.address : preset === "postal" ? region.postal : label,
    kind, required: false, rate: 0,
    options: choiceField(kind) ? [{ id: optionId(), label: "New option", cents: 0 }] : [],
    settings: { preset, ...(informationOnly && { informationOnly: true }), ...(preset === "slider" && { minimum: 0, maximum: 100000, defaultValue: "0" }) },
    ...(kind === "quantity" && { measure: { unit: preset === "duration" ? "hours"
      : preset === "measurement" ? region.measurement === "imperial" ? "sq ft" : "m²" : "items", step: preset === "measurement" || preset === "number" ? 100 : 1000 } }),
  };
}

export type FieldRegion = { countryCode: string; timeZone: string };
export function fieldRegion(value: unknown): value is FieldRegion {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const { countryCode, timeZone } = value as FieldRegion;
  if (typeof countryCode !== "string" || !/^(?:[A-Z]{2})?$/.test(countryCode)
    || typeof timeZone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch { return false; }
}
