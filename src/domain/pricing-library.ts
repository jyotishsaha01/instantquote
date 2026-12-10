import { capabilityRevision, type LibraryCapability } from "./pricing-capabilities.ts";
import { minorDecimal, parseDecimal } from "./currency.ts";
import { activeOptions, sellingField } from "./field-library.ts";
import { activePriceValue, activeQuantityTiers, quantityValue, type PriceRule, type PricingModel } from "./pricing-model.ts";
import type { Answers, Field, Quote } from "./quote.ts";

type LibraryRuleBase = { id: string; capability: LibraryCapability; revision: 1; enabled: boolean; name: string; taxable: boolean };
type Dimensions = { inputUnit: "ft" | "m"; rateUnit: "ft" | "m"; rate: number };
type RateLine = { id: string; name: string; field: string; rate: number };
export type LibraryRule = LibraryRuleBase & (
  | { capability: "PC21"; field: string; bands: { from: number; rate: number }[] }
  | { capability: "PC22"; cap: number }
  | { capability: "PC23"; field: string; choices: { option: string; mode: "discount" | "fixed"; value: number }[] }
  | { capability: "PC24"; field: string; components: string[]; price: number }
  | { capability: "PC25" | "PC26"; sellingRate: number }
  | { capability: "PC27"; row: string; column: string; cells: { row: string; column: string; price: number }[] }
  | { capability: "PC28"; min: number; max: number } & Dimensions
  | { capability: "PC29"; lines: RateLine[] }
  | { capability: "PC30"; minimum: number; categories: RateLine[] }
  | { capability: "PC31"; length: string; width: string } & Dimensions
  | { capability: "PC32"; field: string; price: number }
);
export type PricingLibrary = { version: 1; rules: LibraryRule[]; composition?: { name: string } };
export const groupPrefix = "__group-";
const maximum = 100_000_000;
const unitLimit = 999_000;
const whole = 1_000n;
const percent = 10_000n;
const sharedKeys = ["id", "capability", "revision", "enabled", "name", "taxable"];
const extraKeys: Record<LibraryCapability, string[]> = {
  PC21: ["field","bands"], PC22: ["cap"], PC23: ["field","choices"], PC24: ["field","components","price"],
  PC25: ["sellingRate"], PC26: ["sellingRate"], PC27: ["row","column","cells"],
  PC28: ["min","max","inputUnit","rateUnit","rate"], PC29: ["lines"], PC30: ["minimum","categories"],
  PC31: ["length","width","inputUnit","rateUnit","rate"], PC32: ["field","price"],
};
const shape = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key)));
const natural = (value: unknown, max = maximum, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const identifier = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
const ref = (value: unknown) => value === "" || identifier(value);
const name = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim())
  && value.length <= 70 && value.isWellFormed() && !/[\u0000-\u001f\u007f]/.test(value);
const unique = (values: unknown[]) => new Set(values).size === values.length;
const boundedList = <T>(value: unknown, limit: number, item: (row: unknown) => row is T): value is T[] =>
  Array.isArray(value) && value.length <= limit && value.every(item);

function grade(value: unknown): value is { from: number; rate: number } {
  return shape(value, ["from","rate"]) && natural(value.from, unitLimit) && natural(value.rate);
}
function rateLine(value: unknown): value is RateLine {
  return shape(value, ["id","name","field","rate"]) && identifier(value.id) && name(value.name) && ref(value.field) && natural(value.rate);
}
function frequency(value: unknown): value is { option: string; mode: "discount" | "fixed"; value: number } {
  return shape(value, ["option","mode","value"]) && identifier(value.option) && (value.mode === "discount" || value.mode === "fixed")
    && natural(value.value, value.mode === "discount" ? 10000 : maximum);
}
function matrixCell(value: unknown): value is { row: string; column: string; price: number } {
  return shape(value, ["row","column","price"]) && identifier(value.row) && identifier(value.column) && natural(value.price);
}
function dimension(value: Record<string, unknown>) {
  return (value.inputUnit === "m" || value.inputUnit === "ft") && (value.rateUnit === "m" || value.rateUnit === "ft") && natural(value.rate);
}
function libraryRule(candidate: unknown): candidate is LibraryRule {
  if (!candidate || typeof candidate !== "object") return false;
  const value = candidate as Record<string, unknown>;
  if (typeof value.capability !== "string" || !Object.hasOwn(extraKeys, value.capability)) return false;
  const id = value.capability as LibraryCapability;
  if (!shape(value, [...sharedKeys, ...extraKeys[id]]) || !capabilityRevision(id, value.revision, 2, "read")
    || !identifier(value.id) || typeof value.enabled !== "boolean" || !name(value.name) || typeof value.taxable !== "boolean") return false;
  switch (id) {
    case "PC21": return ref(value.field) && boundedList(value.bands, 8, grade)
      && value.bands.every((band, i, bands) => i === 0 ? band.from === 0 : band.from > bands[i - 1].from);
    case "PC22": return natural(value.cap);
    case "PC23": return ref(value.field) && boundedList(value.choices, 12, frequency) && unique(value.choices.map(({ option }) => option));
    case "PC24": return ref(value.field) && boundedList(value.components, 8, identifier) && unique(value.components) && natural(value.price);
    case "PC25":
    case "PC26": return natural(value.sellingRate);
    case "PC27": return ref(value.row) && ref(value.column) && boundedList(value.cells, 64, matrixCell)
      && unique(value.cells.map((cell) => `${cell.row}:${cell.column}`));
    case "PC28": return natural(value.min, 8) && natural(value.max, 8, 1) && value.min <= value.max && dimension(value);
    case "PC29": return boundedList(value.lines, 8, rateLine) && unique(value.lines.map(({ id }) => id));
    case "PC30": return natural(value.minimum, 999) && boundedList(value.categories, 8, rateLine) && unique(value.categories.map(({ id }) => id));
    case "PC31": return ref(value.length) && ref(value.width) && dimension(value);
    case "PC32": return ref(value.field) && natural(value.price);
  }
}

export function libraryConfiguration(value: unknown): value is PricingLibrary {
  return shape(value, ["version","rules","composition"]) && value.version === 1 && boundedList(value.rules, 12, libraryRule)
    && unique(value.rules.map((rule) => rule.id))
    && (value.composition === undefined || (shape(value.composition, ["name"]) && name(value.composition.name)));
}

export function libraryFieldIds(rule: LibraryRule): string[] {
  switch (rule.capability) {
    case "PC21":
    case "PC23":
    case "PC32": return rule.field ? [rule.field] : [];
    case "PC24": return [rule.field, ...rule.components].filter(Boolean);
    case "PC27": return [rule.row, rule.column].filter(Boolean);
    case "PC29": return rule.lines.map(({ field }) => field).filter(Boolean);
    case "PC30": return rule.categories.map(({ field }) => field).filter(Boolean);
    case "PC31": return [rule.length, rule.width].filter(Boolean);
    default: return [];
  }
}

export function libraryProblem(library: PricingLibrary, fields: Field[], minimum: number, usage: "read" | "publish" = "read", adjustments: PriceRule[] = []): string | null {
  const map = new Map(fields.filter(sellingField).map((field) => [field.id, field]));
  const used = new Set<string>();
  const singleton = new Set<LibraryCapability>();
  const includedExtras = new Set<string>();
  const active = library.rules.filter((rule) => rule.enabled);
  const quantity = (id: string) => map.get(id)?.kind === "quantity";
  const choice = (id: string) => map.get(id)?.kind === "select";
  const checkbox = (id: string) => map.get(id)?.kind === "checkbox";
  function use(ids: string[]) {
    if (!unique(ids) || ids.some((id) => used.has(id))) return false;
    ids.forEach((id) => used.add(id));
    return true;
  }
  for (const rule of active) {
    if (!capabilityRevision(rule.capability, rule.revision, 2, usage)) return `Update the capability version for ${rule.name}.`;
    if (["PC22","PC23","PC32"].includes(rule.capability)) {
      if (singleton.has(rule.capability)) return `Configure only one ${rule.name} per estimate.`;
      singleton.add(rule.capability);
    }
    switch (rule.capability) {
      case "PC21": {
        const measure = map.get(rule.field)?.measure;
        if (!quantity(rule.field) || rule.bands.length < 2 || activeQuantityTiers(measure)
          || rule.bands.some(({ from }) => from % (measure?.step ?? 1000)) || !use([rule.field])) {
          return `Use a quantity field and at least two ordered graduated bands for ${rule.name}.`;
        }
        break;
      }
      case "PC22":
        if (rule.cap < minimum) return "The maximum cap must be at least the minimum charge.";
        break;
      case "PC23": {
        const source = map.get(rule.field);
        const options = source ? activeOptions(source) : [];
        if (!choice(rule.field) || !source?.options.length || source.options.length !== rule.choices.length
          || !options.length || !rule.choices.every(({ option }) => source.options.some(({ id }) => id === option)) || !use([rule.field])) {
          return `Set a per-visit price or discount for every choice in ${rule.name}.`;
        }
        break;
      }
      case "PC24":
        if (!checkbox(rule.field) || !rule.components.length || rule.components.some((id) => !checkbox(id))
          || !use([rule.field, ...rule.components])) return `Select a distinct bundle checkbox and included extras for ${rule.name}.`;
        rule.components.forEach((id) => includedExtras.add(id));
        break;
      case "PC27": {
        const row = map.get(rule.row);
        const column = map.get(rule.column);
        if (!choice(rule.row) || !choice(rule.column) || !row || !column || row.options.length > 8 || column.options.length > 8 || !rule.cells.length
          || !rule.cells.every((cell) => row.options.some(({ id }) => id === cell.row)
            && column.options.some(({ id }) => id === cell.column))
          || !rule.cells.some((cell) => activeOptions(row).some(({ id }) => id === cell.row)
            && activeOptions(column).some(({ id }) => id === cell.column)) || !use([rule.row,rule.column])) {
          return `Choose two distinct fields and enter at least one valid selling price for ${rule.name}.`;
        }
        break;
      }
      case "PC28":
        if (active.filter((entry) => entry.capability === "PC28").length > 2) return "At most two repeatable groups can be used.";
        break;
      case "PC29":
      case "PC30": {
        const lines = rule.capability === "PC29" ? rule.lines : rule.categories;
        const ids = lines.map(({ field }) => field).filter(Boolean);
        const count = rule.capability === "PC30";
        if (!lines.length || ids.some((id) => !quantity(id)) || (count && ids.length !== lines.length)
          || (count && ids.some((id) => {
            const measure = map.get(id)?.measure;
            return measure && (measure.step !== 1000 || !["items","people"].includes(measure.unit));
          })) || !use(ids)) return `Choose independent ${count ? "whole-number guest" : "rate"} fields for ${rule.name}.`;
        break;
      }
      case "PC31": {
        const ids = rule.width ? [rule.length, rule.width] : [rule.length];
        if (ids.some((id) => {
          const measure = map.get(id)?.measure;
          return !quantity(id) || (measure && !["items", rule.inputUnit].includes(measure.unit));
        }) || !use(ids)) return `Choose distinct numeric length and width fields for ${rule.name}, using its configured units.`;
        break;
      }
      case "PC32":
        if (rule.field && !checkbox(rule.field) && !quantity(rule.field)) return `Choose a checkbox or quantity field for ${rule.name}.`;
        break;
    }
  }
  if (adjustments.some(({ quantityField, enabled }) => enabled !== false && quantityField && used.has(quantityField))) {
    return "A field priced by the library cannot also drive a per-unit adjustment.";
  }
  if (adjustments.some(({ when, enabled }) => enabled !== false && when && includedExtras.has(when.field))) {
    return "Bundle extras cannot trigger separate adjustments. Configure them as part of the bundle price.";
  }
  return null;
}

function halfUp(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

export function projectedSellingRate(id: "PC25" | "PC26", cost: unknown, rate: unknown) {
  if (!natural(cost) || !natural(rate, id === "PC25" ? 50000 : 9999)) return null;
  const amount = id === "PC25" ? halfUp(BigInt(cost) * (percent + BigInt(rate)), percent)
    : halfUp(BigInt(cost) * percent, percent - BigInt(rate));
  return amount <= BigInt(maximum) ? Number(amount) : null;
}

type GroupRow = { id: string; length: string; width: string };
export function repeatRows(value: string | boolean | undefined, maximumRows: number): GroupRow[] | null {
  if (value === undefined || value === "") return [];
  if (typeof value !== "string" || value.length > 1200) return null;
  try {
    const rows: unknown = JSON.parse(value);
    if (!boundedList(rows, maximumRows, (row): row is GroupRow => shape(row, ["id","length","width"])
      && identifier(row.id) && typeof row.length === "string" && /^[0-9]{1,3}(?:\.[0-9]{1,3})?$/.test(row.length)
      && typeof row.width === "string" && /^[0-9]{1,3}(?:\.[0-9]{1,3})?$/.test(row.width)
      && parseDecimal(row.length, 3, unitLimit) !== null && parseDecimal(row.width, 3, unitLimit) !== null)
      || !unique(rows.map(({ id }) => id))) return null;
    return rows;
  } catch {
    return null;
  }
}

function measurePrice(config: Dimensions, length: bigint, width?: bigint) {
  const ratio = config.inputUnit === config.rateUnit ? [1n, 1n]
    : config.inputUnit === "ft" ? [3048n, 10000n] : [10000n, 3048n];
  const numerator = BigInt(config.rate) * length * ratio[0];
  const denominator = whole * ratio[1];
  return width === undefined ? halfUp(numerator, denominator)
    : halfUp(numerator * width * ratio[0], denominator * denominator);
}

type LibraryPrices = {
  replace: Set<string>;
  charges: { name: string; cents: bigint; taxable: boolean }[];
  rateDiscount: number;
  base?: bigint;
  cap?: bigint;
};

export function bundleExtras(library: PricingLibrary | undefined, answers: Answers, visible: Field[]) {
  const active = new Set(visible.map(({ id }) => id));
  return new Set(library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC24" && active.has(rule.field)
    && answers[rule.field] === true ? rule.components : []));
}

export function evaluateLibrary(quote: Quote, model: PricingModel, answers: Answers, visible: Field[]): LibraryPrices | null {
  const result: LibraryPrices = { replace: new Set(), charges: [], rateDiscount: 0 };
  const library = model.library;
  if (!library) return result;
  if (libraryProblem(library, quote.fields, activePriceValue(quote.pricing, "minimum"), "read", model.rules)) return null;
  const fields = new Map(visible.map((field) => [field.id, field]));
  const amount = (id: string) => {
    const field = fields.get(id);
    if (!field || !Object.hasOwn(answers, id)) return 0n;
    const parsed = quantityValue(answers[id], field);
    return parsed === null ? null : BigInt(parsed);
  };
  function charge(rule: LibraryRule, cents: bigint, label = rule.name) {
    result.charges.push({ name: label, cents, taxable: rule.taxable });
  }
  for (const rule of library.rules) {
    if (!rule.enabled) continue;
    switch (rule.capability) {
      case "PC21": {
        if (!fields.has(rule.field)) break;
        const count = amount(rule.field);
        if (count === null) return null;
        let numerator = 0n;
        for (const [index, band] of rule.bands.entries()) {
          const from = BigInt(band.from);
          const next = BigInt(rule.bands[index + 1]?.from ?? unitLimit);
          const upper = count < next ? count : next;
          if (upper > from) numerator += (upper - from) * BigInt(band.rate);
        }
        result.replace.add(rule.field);
        charge(rule, halfUp(numerator, whole));
        break;
      }
      case "PC22": result.cap = BigInt(rule.cap); break;
      case "PC23": {
        if (!fields.has(rule.field)) break;
        const option = rule.choices.find((entry) => entry.option === answers[rule.field]);
        if (!option) return null;
        result.replace.add(rule.field);
        if (option.mode === "fixed") result.base = BigInt(option.value);
        else result.rateDiscount = option.value;
        break;
      }
      case "PC24":
        result.replace.add(rule.field);
        if (fields.has(rule.field) && answers[rule.field] === true) {
          rule.components.forEach((id) => result.replace.add(id));
          charge(rule, BigInt(rule.price));
        }
        break;
      case "PC25":
      case "PC26": charge(rule, BigInt(rule.sellingRate)); break;
      case "PC27": {
        if (!fields.has(rule.row) || !fields.has(rule.column)) break;
        const match = rule.cells.find((cell) => cell.row === answers[rule.row] && cell.column === answers[rule.column]);
        if (!match) return null;
        result.replace.add(rule.row).add(rule.column);
        charge(rule, BigInt(match.price));
        break;
      }
      case "PC28": {
        const rows = repeatRows(answers[groupPrefix + rule.id], rule.max);
        if (!rows || rows.length < rule.min) return null;
        rows.forEach((row, index) => {
          charge(rule, measurePrice(rule, BigInt(parseDecimal(row.length, 3, unitLimit)!),
            BigInt(parseDecimal(row.width, 3, unitLimit)!)), `${rule.name} ${index + 1}`);
        });
        break;
      }
      case "PC29":
      case "PC30": {
        const lines = rule.capability === "PC29" ? rule.lines : rule.categories;
        let count = 0n;
        let shown = false;
        for (const line of lines) {
          if (line.field && !fields.has(line.field)) continue;
          shown = true;
          const units = line.field ? amount(line.field) : whole;
          if (units === null || (rule.capability === "PC30" && units % whole !== 0n)) return null;
          if (line.field) result.replace.add(line.field);
          charge(rule, halfUp(units * BigInt(line.rate), whole), line.name);
          count += units;
        }
        if (rule.capability === "PC30" && shown && count < BigInt(rule.minimum) * whole) return null;
        break;
      }
      case "PC31": {
        if (!fields.has(rule.length) || (rule.width && !fields.has(rule.width))) break;
        const length = amount(rule.length);
        const width = rule.width ? amount(rule.width) : undefined;
        if (length === null || width === null) return null;
        result.replace.add(rule.length);
        if (rule.width) result.replace.add(rule.width);
        charge(rule, measurePrice(rule, length, width));
        break;
      }
      case "PC32":
        if (!rule.field || (fields.has(rule.field) && (answers[rule.field] === true ||
          (fields.get(rule.field)?.kind === "quantity" && (amount(rule.field) ?? 0n) > 0n)))) {
          charge(rule, BigInt(rule.price));
        }
        break;
    }
  }
  return result;
}

export function groupSummary(rule: Extract<LibraryRule,{capability:"PC28"}>, value: string | boolean | undefined) {
  const rows = repeatRows(value, rule.max);
  if (!rows || rows.length < rule.min) return null;
  const dimension = (raw: string) => minorDecimal(parseDecimal(raw, 3, unitLimit)!, 3).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
  return rows.map((row, index) => `${index + 1}. ${dimension(row.length)} × ${dimension(row.width)} ${rule.inputUnit}`).join("; ");
}

export function unavailableMatrixChoice(library: PricingLibrary | undefined, answers: Answers) {
  return library?.rules.some((rule) => rule.enabled && rule.capability === "PC27" && answers[rule.row] && answers[rule.column]
    && !rule.cells.some((cell) => cell.row === answers[rule.row] && cell.column === answers[rule.column]));
}

export function publicPricingLibrary(library: PricingLibrary, fields?: Field[]): PricingLibrary {
  const choices = new Map(fields?.map((field) => [field.id, new Set(activeOptions(field).map(({ id }) => id))]));
  return { version: library.version, rules: library.rules.filter((rule) => rule.enabled).map((rule) => {
    if (!fields) return rule;
    if (rule.capability === "PC23") {
      return { ...rule, choices: rule.choices.filter(({ option }) => choices.get(rule.field)?.has(option)) };
    }
    if (rule.capability === "PC27") {
      return { ...rule, cells: rule.cells.filter(({ row, column }) => choices.get(rule.row)?.has(row) && choices.get(rule.column)?.has(column)) };
    }
    return rule;
  }) };
}

export function redenominateLibrary(library: PricingLibrary, convert: (minor: number) => number): PricingLibrary {
  return { ...library, rules: library.rules.map((rule): LibraryRule => {
    switch (rule.capability) {
      case "PC21": return { ...rule, bands: rule.bands.map((band) => ({ ...band, rate: convert(band.rate) })) };
      case "PC22": return { ...rule, cap: convert(rule.cap) };
      case "PC23": return { ...rule, choices: rule.choices.map((choice) => ({ ...choice, value: choice.mode === "fixed" ? convert(choice.value) : choice.value })) };
      case "PC24":
      case "PC32": return { ...rule, price: convert(rule.price) };
      case "PC25":
      case "PC26": return { ...rule, sellingRate: convert(rule.sellingRate) };
      case "PC27": return { ...rule, cells: rule.cells.map((cell) => ({ ...cell, price: convert(cell.price) })) };
      case "PC28":
      case "PC31": return { ...rule, rate: convert(rule.rate) };
      case "PC29": return { ...rule, lines: rule.lines.map((line) => ({ ...line, rate: convert(line.rate) })) };
      case "PC30": return { ...rule, categories: rule.categories.map((line) => ({ ...line, rate: convert(line.rate) })) };
    }
  }) };
}
