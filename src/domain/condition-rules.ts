import { activeField, activeOptions, fieldId, fieldPreset, safeFieldText, validateFieldAnswer, type FieldRegion } from "./field-library.ts";
import { fieldSections } from "./field-sections.ts";
import type { ConditionContext } from "./quote-conditions.ts";
import type { Field } from "./quote.ts";

export const conditionOperators = {
  eq: "Is", ne: "Is not", gt: "Greater than", gte: "At least", lt: "Less than", lte: "At most",
  between: "Between (inclusive)", contains: "Includes option", notContains: "Does not include option",
  selected: "Selected", notSelected: "Not selected", empty: "Empty", notEmpty: "Not empty",
  before: "Before", after: "After", dateRange: "Within dates (inclusive)",
} as const;
export type ConditionOperator = keyof typeof conditionOperators;
export type Predicate = { field: string; operator: ConditionOperator; value?: string | boolean; end?: string };
export type Match = Predicate | { match: "all" | "any"; terms: Match[] };
export type Effect =
  | { action: "show" | "hide" | "require" | "optional"; target: string }
  | { action: "filter"; target: string; options: string[] }
  | { action: "enable" | "disable"; target: string }
  | { action: "outcome"; outcome: "exact" | "range" | "manual"; allowance?: number }
  | { action: "message"; text: string };
export type ConditionalRule = { id: string; name: string; when: Match; then: Effect };
export const conditionalRuleLimit = 16;
export const conditionalTermLimit = 6;
export const industryConditionIds = ["cleaning", "detailing", "washing"] as const;
export type IndustryConditionId = typeof industryConditionIds[number];
export type IndustryConditionSettings = { id: IndustryConditionId; followUps: boolean; reviewAbove?: number };
export type Conditions = { version: 1; template?: IndustryConditionSettings; rules: ConditionalRule[] };
export const conditionalActionLabels = {
  show: "Show a field or section", hide: "Hide a field or section", require: "Make a field required",
  optional: "Make a field optional", filter: "Limit the available options", enable: "Apply a pricing rule",
  disable: "Skip a pricing rule", outcome: "Change the quotation outcome", message: "Show a customer message",
} as const;

function object(value: unknown, keys: string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key)));
}
const integer = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const unique = (values: string[]) => new Set(values).size === values.length;
const unary = new Set<ConditionOperator>(["empty","notEmpty","selected","notSelected"]);
export const operatorNeedsValue = (operator: ConditionOperator) => !unary.has(operator);
export const operatorNeedsEnd = (operator: ConditionOperator) => operator === "between" || operator === "dateRange";

function expression(value: unknown, depth = 0): value is Match {
  if (object(value, ["match","terms"]) && (value.match === "all" || value.match === "any")) {
    return depth < 2 && Array.isArray(value.terms) && value.terms.length >= 1 && value.terms.length <= conditionalTermLimit
      && value.terms.every((term) => expression(term, depth + 1));
  }
  if (!object(value, ["field","operator","value","end"]) || !fieldId(value.field) || typeof value.operator !== "string"
    || !Object.hasOwn(conditionOperators, value.operator)) return false;
  const operator = value.operator as ConditionOperator;
  return (operatorNeedsValue(operator) ? typeof value.value === "boolean" || safeFieldText(value.value, 160) : value.value === undefined)
    && (operatorNeedsEnd(operator) ? safeFieldText(value.end, 40) : value.end === undefined);
}
export function conditionPredicates(match: Match): Predicate[] {
  return "terms" in match ? match.terms.flatMap(conditionPredicates) : [match];
}
function effect(value: unknown): value is Effect {
  if (!object(value, ["action","target","options","text","outcome","allowance"])) return false;
  switch (value.action) {
    case "show":
    case "hide":
    case "require":
    case "optional":
    case "enable":
    case "disable":
      return object(value, ["action","target"]) && fieldId(value.target);
    case "filter":
      return object(value, ["action","target","options"]) && fieldId(value.target) && Array.isArray(value.options)
        && value.options.length >= 1 && value.options.length <= 12 && value.options.every(fieldId) && unique(value.options);
    case "message":
      return object(value, ["action","text"]) && safeFieldText(value.text, 250, true) && Boolean(value.text.trim());
    case "outcome":
      return object(value, ["action","outcome","allowance"])
        && (value.outcome === "range" ? integer(value.allowance, 1, 100_000_000)
          : (value.outcome === "exact" || value.outcome === "manual") && value.allowance === undefined);
    default: return false;
  }
}
export function conditionsConfiguration(value: unknown): value is Conditions {
  if (!object(value, ["version","template","rules"]) || value.version !== 1 || !Array.isArray(value.rules)
    || value.rules.length > conditionalRuleLimit) return false;
  const valid = value.rules.every((rule) => object(rule, ["id","name","when","then"]) && fieldId(rule.id)
    && !rule.id.startsWith("preset-") && safeFieldText(rule.name, 70) && Boolean(rule.name.trim()) && expression(rule.when)
    && conditionPredicates(rule.when).length <= conditionalTermLimit && effect(rule.then));
  const template = value.template;
  return valid && unique(value.rules.map(({ id }) => id)) && (template === undefined ||
    (object(template, ["id","followUps","reviewAbove"]) && industryConditionIds.some((id) => id === template.id)
      && typeof template.followUps === "boolean" && (template.reviewAbove === undefined || integer(template.reviewAbove, 1, 999_000))));
}

const blank: ConditionOperator[] = ["empty","notEmpty"];
const equality: ConditionOperator[] = ["eq","ne"];
export function conditionFieldOperators(field: Field): ConditionOperator[] {
  if (field.kind === "content") return [];
  if (field.kind === "checkbox") return ["selected","notSelected", ...equality, ...blank];
  if (field.kind === "multi") return ["contains","notContains", ...blank];
  if (field.kind === "quantity") return [...equality,"gt","gte","lt","lte","between", ...blank];
  if (field.kind === "date" || ["dateTime","time"].includes(fieldPreset(field))) {
    return [...equality,"before","after","dateRange", ...blank];
  }
  return [...equality, ...blank];
}

export function conditionValue(field: Field, answer: string | boolean | undefined, region: FieldRegion) {
  // An optional value can be a valid operand even if the customer has to fill the field.
  const result = validateFieldAnswer(field.required ? { ...field, required: false } : field, answer, region);
  if (typeof result === "string") return undefined;
  if (!result) return null;
  return field.kind === "quantity" ? Number(result.value) : result.value;
}

function operand(field: Field, raw: Predicate["value"], region: FieldRegion) {
  if (field.kind === "multi") return activeOptions(field).some(({ id }) => id === raw) ? raw : undefined;
  return conditionValue(field, raw, region);
}

export function predicateProblem(test: Predicate, field: Field, region: FieldRegion) {
  if (!conditionFieldOperators(field).includes(test.operator)) return `Choose a comparison that works with ${field.label}.`;
  if (!operatorNeedsValue(test.operator)) return null;
  const value = operand(field, test.value, region);
  if (value === null || value === undefined) return `Choose a valid value for ${field.label}.`;
  if (!operatorNeedsEnd(test.operator)) return null;
  const end = operand(field, test.end, region);
  return end === null || end === undefined || value > end ? `Check the upper limit for ${field.label}.` : null;
}

export function conditionTargets(fields: Field[], effect: Effect): string[] {
  if (!("target" in effect) || ["enable","disable"].includes(effect.action)) return [];
  if (effect.action !== "show" && effect.action !== "hide") return [effect.target];
  const section = fieldSections(fields).find((group) => group[0].id === effect.target && fieldPreset(group[0]) === "heading");
  return section ? section.map(({ id }) => id) : [effect.target];
}

export const industryFollowUpFields = { cleaning: "oven-details", detailing: "finish-option", washing: "paver-details" } as const;

export const industryConditionSources = { cleaning: "rooms", detailing: "vehicles", washing: "area" } as const;

export function predefinedConditions(template: IndustryConditionSettings | undefined): ConditionalRule[] {
  if (!template) return [];
  const rules: ConditionalRule[] = [];
  if (template.followUps) {
    if (template.id === "cleaning") rules.push({
      id: "preset-oven", name: "Oven details", when: { field: "oven", operator: "selected" },
      then: { action: "show", target: "oven-details" },
    });
    if (template.id === "detailing") {
      for (const [size, option] of [["car","compact"],["large","large-fit"]] as const) rules.push({
        id: "preset-fit-" + size, name: "Vehicle fit", when: { field: "vehicle", operator: "eq", value: size },
        then: { action: "filter", target: "finish-option", options: ["no-preference", option] },
      });
    }
    if (template.id === "washing") rules.push({
      id: "preset-pavers", name: "Paver details", when: { field: "surface", operator: "eq", value: "paver" },
      then: { action: "show", target: "paver-details" },
    });
  }
  if (template.reviewAbove !== undefined) rules.push({
    id: "preset-review", name: "Large job review",
    when: { field: industryConditionSources[template.id], operator: "gt", value: String(template.reviewAbove / 1000) },
    then: { action: "outcome", outcome: "manual" },
  });
  return rules;
}

export function conditionRules(context: Pick<ConditionContext, "conditions">) {
  return [...predefinedConditions(context.conditions?.template), ...context.conditions?.rules ?? []];
}
