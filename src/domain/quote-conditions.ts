import {
  conditionPredicates, conditionRules, conditionTargets, conditionValue, industryConditionSources, industryFollowUpFields, predicateProblem,
  type ConditionalRule, type Conditions, type Effect, type Match, type Predicate,
} from "./condition-rules.ts";
import { activeField, activeOptions, choiceField, multipleChoices, type FieldRegion } from "./field-library.ts";
import { quoteFieldRegion } from "./markets.ts";
import { bundleExtras, groupPrefix, type PricingLibrary } from "./pricing-library.ts";
import type { PricingModel } from "./pricing-model.ts";
import type { Answers, Field } from "./quote.ts";

export type ConditionContext = {
  fields: Field[]; industry?: string; conditions?: Conditions; pricingModel?: PricingModel;
  countryCode?: string; timeZone?: string; fieldRegion?: FieldRegion;
};
type AnswerValue = ReturnType<typeof conditionValue>;
type MatchValue = { value: AnswerValue; field: Field } | null;
type Outcome = Extract<Effect, { action: "outcome" }>;
export type ConditionResolution = {
  fields: Field[];
  conflict: boolean;
  outcomes?: Outcome;
  messages: string[];
  allowsRule: (id: string) => boolean;
};

function matches(predicate: Predicate, source: MatchValue, region: FieldRegion) {
  if (!source || source.value === undefined) return false;
  const { value, field } = source;
  if (predicate.operator === "empty") return value === null;
  if (predicate.operator === "notEmpty") return value !== null;
  if (value === null) return false;
  if (predicate.operator === "selected") return value === true;
  if (predicate.operator === "notSelected") return value === false;
  if (predicate.operator === "contains" || predicate.operator === "notContains") {
    if (typeof predicate.value !== "string") return false;
    const selected = multipleChoices(typeof value === "string" ? value : undefined);
    return Boolean(selected && selected.includes(predicate.value) === (predicate.operator === "contains"));
  }
  const other = conditionValue(field, predicate.value, region);
  if (other === null || other === undefined) return false;
  switch (predicate.operator) {
    case "eq": return value === other;
    case "ne": return value !== other;
    case "gt":
    case "after": return value > other;
    case "gte": return value >= other;
    case "lt":
    case "before": return value < other;
    case "lte": return value <= other;
    case "between":
    case "dateRange": {
      const end = conditionValue(field, predicate.end, region);
      return end !== null && end !== undefined && value >= other && value <= end;
    }
  }
}

function effectsFor(context: ConditionContext, rules: ConditionalRule[]) {
  const indexed = new Map<string, ConditionalRule[]>();
  for (const rule of rules) for (const target of conditionTargets(context.fields, rule.then)) {
    const set = indexed.get(target) ?? [];
    set.push(rule);
    indexed.set(target, set);
  }
  return indexed;
}

function bundleLinks(context: ConditionContext) {
  const bundles = new Map<string, string[]>();
  for (const rule of context.pricingModel?.library?.rules ?? []) {
    if (!rule.enabled || rule.capability !== "PC24") continue;
    for (const id of rule.components) bundles.set(id, [...bundles.get(id) ?? [], rule.field]);
  }
  return bundles;
}

function legacyVisibleFields(fields: Field[], answers: Answers, library?: PricingLibrary) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const memo = new Map<string, boolean>();
  function visible(field: Field): boolean {
    if (memo.has(field.id)) return memo.get(field.id)!;
    memo.set(field.id, false);
    const condition = field.when;
    const source = condition ? byId.get(condition.field) : undefined;
    const service = field.settings?.serviceAddressFor;
    const parent = service ? byId.get(service) : undefined;
    const result = activeField(field) && (!service || Boolean(parent && visible(parent) && answers[service] === true))
      && (!condition || Boolean(source && visible(source) && Object.hasOwn(answers, condition.field)
      && answers[condition.field] === condition.equals
      && (source.kind !== "select" || activeOptions(source).some(({ id }) => id === condition.equals))));
    memo.set(field.id, result);
    return result;
  }
  const initiallyVisible = fields.filter(visible);
  const included = bundleExtras(library, answers, initiallyVisible);
  if (!included.size) return initiallyVisible;
  const adjusted = Object.fromEntries(Object.entries(answers).filter(([id]) => !included.has(id)));
  return legacyVisibleFields(fields.filter(({ id }) => !included.has(id)), adjusted);
}

export function resolveQuoteConditions(context: ConditionContext, answers: Answers): ConditionResolution {
  const library = context.pricingModel?.library;
  const activePricing = new Set(library?.rules.filter(({ enabled }) => enabled).map(({ id }) => id));
  const fieldsWithActivePrices = context.fields.filter(({ settings }) => !settings?.pricingInputFor || activePricing.has(settings.pricingInputFor));
  if (!context.conditions) return {
    fields: legacyVisibleFields(fieldsWithActivePrices, answers, library),
    conflict: false, messages: [], allowsRule: () => true,
  };
  const region = quoteFieldRegion(context);
  const rules = conditionRules(context);
  const indexed = effectsFor(context, rules);
  const template = context.conditions.template;
  const turnedOff = template && !template.followUps ? industryFollowUpFields[template.id] : undefined;
  const byId = new Map(fieldsWithActivePrices.map((field) => [field.id, field]));
  const bundles = bundleLinks(context);
  const memo = new Map<string, Field | null>();
  const compared = new Map<string, MatchValue>();
  const visiting = new Set<string>();
  const matchingRules = new Map<string, boolean>();
  let conflict = false;

  function read(id: string): MatchValue {
    if (compared.has(id)) return compared.get(id)!;
    const field = resolve(id);
    if (!field || field.kind === "content") return null;
    const result = { field, value: conditionValue(field, Object.hasOwn(answers, id) ? answers[id] : undefined, region) };
    compared.set(id, result);
    return result;
  }
  function meets(match: Match): boolean {
    if ("terms" in match) return match.match === "all" ? match.terms.every(meets) : match.terms.some(meets);
    return matches(match, read(match.field), region);
  }
  function fires(rule: ConditionalRule) {
    if (matchingRules.has(rule.id)) return matchingRules.get(rule.id)!;
    const applicable = meets(rule.when);
    matchingRules.set(rule.id, applicable);
    return applicable;
  }
  function enabled(id: string) {
    const gates = rules.filter(({ then }) => (then.action === "enable" || then.action === "disable") && then.target === id);
    const activate = gates.filter(({ then }) => then.action === "enable");
    const active = activate.some(fires);
    const inactive = gates.some((gate) => gate.then.action === "disable" && fires(gate));
    if (active && inactive) conflict = true;
    return (!activate.length || active) && !inactive;
  }
  function resolve(id: string): Field | null {
    if (visiting.has(id)) { conflict = true; return null; }
    if (memo.has(id)) return memo.get(id)!;
    const field = byId.get(id);
    if (!field || !activeField(field) || id === turnedOff) return null;
    visiting.add(id);
    let result: Field | null = field;
    const parent = field.settings?.serviceAddressFor;
    const owner = field.settings?.pricingInputFor;
    const applicable = indexed.get(id) ?? [];
    const visibility = new Map<string, boolean>();
    for (const condition of applicable) {
      if (condition.then.action !== "show") continue;
      const { target } = condition.then;
      visibility.set(target, visibility.get(target) === true || fires(condition));
    }
    const effects = applicable.filter(fires).map(({ then }) => then);
    const required = effects.some(({ action }) => action === "require");
    const optional = effects.some(({ action }) => action === "optional");
    const hide = effects.some(({ action }) => action === "hide");
    if (required && optional || hide && [...visibility.values()].some(Boolean)) conflict = true;
    const hiddenByBundle = bundles.get(id)?.some((parent) => {
      const bundle = context.pricingModel?.library?.rules.find((rule) => rule.capability === "PC24"
        && rule.enabled && rule.field === parent && rule.components.includes(id));
      return read(parent)?.value === true && Boolean(bundle && enabled(bundle.id));
    });
    if (hide || [...visibility.values()].includes(false) || hiddenByBundle ||
      (parent && read(parent)?.value !== true) || (owner && !enabled(owner)) ||
      (field.when && read(field.when.field)?.value !== field.when.equals)) {
      result = null;
    } else if (effects.length) {
      const filters = effects.filter((entry): entry is Extract<Effect, { action: "filter" }> => entry.action === "filter");
      result = { ...field, required: required || (!optional && field.required),
        ...(filters.length && { options: field.options.filter(({ id: option }) => filters.every(({ options }) => options.includes(option))) }) };
    }
    visiting.delete(id);
    memo.set(id, result);
    return result;
  }

  const fields = context.fields.flatMap(({ id }) => {
    const field = resolve(id);
    return field ? [field] : [];
  });
  const outcomes = rules.flatMap((rule) => rule.then.action === "outcome" && fires(rule) ? [rule.then] : []);
  if (new Set(outcomes.map(({ outcome, allowance }) => `${outcome}:${allowance ?? ""}`)).size > 1) conflict = true;
  const allowed = new Map([...pricingTargets(context).keys()].map((id) => [id, enabled(id)]));
  const messages = [...new Set(rules.flatMap((rule) => rule.then.action === "message" && fires(rule) ? [rule.then.text] : []))];
  return { fields, conflict, outcomes: outcomes[0], messages, allowsRule: (id) => allowed.get(id) ?? true };
}

function pricingTargets(context: ConditionContext) {
  return new Map([
    ...(context.pricingModel?.rules.map((rule) => [rule.id, rule.name] as const) ?? []),
    ...(context.pricingModel?.library?.rules.map((rule) => [rule.id, rule.name] as const) ?? []),
  ]);
}

function disjoint(first: Match, second: Match, fields: Map<string, Field>) {
  const terms = (value: Match): Predicate[] => "terms" in value ? value.match === "all" ? value.terms.flatMap(terms) : [] : [value];
  return terms(first).some((left) => terms(second).some((right) => {
    if (left.field !== right.field || !fields.has(left.field)) return false;
    if (left.operator === "selected" && right.operator === "notSelected" || left.operator === "notSelected" && right.operator === "selected") return true;
    return left.operator === "eq" && right.operator === "eq" && left.value !== right.value
      && ["select","checkbox","date"].includes(fields.get(left.field)!.kind);
  }));
}

function incompatible(left: Effect, right: Effect) {
  switch (left.action) {
    case "show": return right.action === "hide";
    case "hide": return right.action === "show";
    case "require": return right.action === "optional";
    case "optional": return right.action === "require";
    case "enable": return right.action === "disable";
    case "disable": return right.action === "enable";
    case "outcome": return right.action === "outcome" && (left.outcome !== right.outcome || left.allowance !== right.allowance);
    case "filter": return right.action === "filter" && (left.options.length !== right.options.length || left.options.some((id) => !right.options.includes(id)));
    default: return false;
  }
}

export function conditionProblem(context: ConditionContext) {
  const fields = new Map(context.fields.map((field) => [field.id, field]));
  const template = context.conditions?.template;
  if (template && context.industry !== template.id) return "Choose the matching industry settings or reset them.";
  if (template?.reviewAbove !== undefined && fields.get(industryConditionSources[template.id])?.kind !== "quantity") {
    return "Restore the template quantity field or clear its review threshold.";
  }
  const rules = conditionRules(context);
  const priceTargets = pricingTargets(context);
  const region = quoteFieldRegion(context);
  const dependencies = new Map<string, Set<string>>();
  function link(target: string, ids: string[]) {
    const set = dependencies.get(target) ?? new Set<string>();
    ids.forEach((id) => set.add(id));
    dependencies.set(target, set);
  }
  for (const field of context.fields) {
    if (field.when) link(field.id, [field.when.field]);
    if (field.settings?.serviceAddressFor) link(field.id, [field.settings.serviceAddressFor]);
  }
  const effects = effectsFor(context, rules);
  for (const [target, sources] of bundleLinks(context)) link(target, sources);

  for (const rule of rules) {
    const { then } = rule;
    const predicates = conditionPredicates(rule.when);
    const ids = [...new Set(predicates.map(({ field }) => field))];
    for (const predicate of predicates) {
      const field = fields.get(predicate.field);
      if (!field || !activeField(field)) return `Restore the field used by “${rule.name}” or remove that condition.`;
      const problem = predicateProblem(predicate, field, region);
      if (problem) return `${rule.name}. ${problem}`;
    }
    if (then.action === "enable" || then.action === "disable") {
      if (!priceTargets.has(then.target)) return `Choose an available pricing rule for “${rule.name}”.`;
      for (const field of context.fields) if (field.settings?.pricingInputFor === then.target) link(field.id, ids);
      const bundle = context.pricingModel?.library?.rules.find((entry) => entry.id === then.target && entry.enabled);
      if (bundle?.capability === "PC24") for (const id of bundle.components) link(id, ids);
    } else if ("target" in then) {
      const field = fields.get(then.target);
      if (!field || !activeField(field)) return `Choose an available target for “${rule.name}”.`;
      if ((then.action === "require" || then.action === "optional") && field.kind === "content") return `Choose an input for “${rule.name}”.`;
      if (then.action === "filter" && (!choiceField(field.kind) || !then.options.every((id) => activeOptions(field).some((item) => item.id === id)))) {
        return `Choose enabled options for ${field.label} in “${rule.name}”.`;
      }
      if (then.action === "filter" && then.options.length < (field.settings?.minimumChoices ?? 0)) {
        return `Keep enough options to meet the minimum for ${field.label}.`;
      }
      for (const target of conditionTargets(context.fields, then)) link(target, ids);
    } else if (then.action === "outcome" && then.outcome === "range" && !context.pricingModel) {
      return "Save the pricing settings before offering a conditional range.";
    }
  }
  for (const rule of rules) {
    const then = rule.then;
    const otherRules = "target" in then && !["enable","disable"].includes(then.action)
      ? conditionTargets(context.fields, then).flatMap((id) => effects.get(id) ?? []) : rules.filter((other) =>
        "target" in then ? "target" in other.then && other.then.target === then.target : other.then.action === then.action);
    if (otherRules.some((other) => other !== rule && incompatible(then, other.then) && !disjoint(rule.when, other.when, fields))) {
      return `“${rule.name}” conflicts with another condition. Use mutually exclusive choices or combine the triggers.`;
    }
  }
  const complete = new Set<string>();
  const visiting = new Set<string>();
  function hasCycle(id: string): boolean {
    if (complete.has(id)) return false;
    if (visiting.has(id)) return true;
    visiting.add(id);
    const cyclic = [...dependencies.get(id) ?? []].some(hasCycle);
    visiting.delete(id);
    complete.add(id);
    return cyclic;
  }
  for (const [id, field] of fields) if (hasCycle(id)) return `The conditions for ${field.label} form a loop. Change a trigger or its target.`;
  return null;
}

export function previewConditionAnswers(context: ConditionContext, raw: Answers) {
  const answers: Answers = { ...raw };
  let resolution = resolveQuoteConditions(context, answers);
  if (!context.conditions) return { answers, resolution };
  // Each pass only removes invalid choices. Other validation errors remain visible to the customer.
  for (let pass = 0; pass < context.fields.length; pass++) {
    let changed = false;
    for (const field of resolution.fields) {
      const current = answers[field.id];
      const options = activeOptions(field);
      if (field.kind === "select" && current && !options.some(({ id }) => id === current)) {
        answers[field.id] = "";
        changed = true;
      }
      if (field.kind === "multi") {
        const ids = multipleChoices(current);
        const enabled = ids?.filter((id) => options.some((option) => option.id === id));
        if (ids && enabled && ids.length !== enabled.length) {
          answers[field.id] = JSON.stringify(enabled);
          changed = true;
        }
      }
    }
    if (!changed) break;
    resolution = resolveQuoteConditions(context, answers);
  }
  return { answers, resolution };
}

export function retainConditionAnswers(context: ConditionContext, defaults: Answers, overrides: Answers) {
  const { answers, resolution } = previewConditionAnswers(context, { ...defaults, ...overrides });
  const applicable = new Set(resolution.fields.filter(({ kind }) => kind !== "content").map(({ id }) => id));
  const groups = new Set(context.pricingModel?.library?.rules.filter((rule) => rule.capability === "PC28" && rule.enabled && resolution.allowsRule(rule.id))
    .map(({ id }) => groupPrefix + id));
  let modified = false;
  const retained = Object.entries(overrides).flatMap(([id, value]) => {
    if (groups.has(id)) return [[id, value] as const];
    if (!applicable.has(id)) { modified = true; return []; }
    if (answers[id] !== value) modified = true;
    return [[id, answers[id]] as const];
  });
  return modified ? Object.fromEntries(retained) : overrides;
}
