import { conditionPredicates, type ConditionalRule, type Match } from "./condition-rules.ts";
import { activeOptions, fieldPreset } from "./field-library.ts";
import type { Field } from "./quote.ts";

export function conditionFieldIds(rule: ConditionalRule) {
  const target = "target" in rule.then && rule.then.action !== "enable" && rule.then.action !== "disable" ? [rule.then.target] : [];
  return [...new Set([...conditionPredicates(rule.when).map(({ field }) => field), ...target])];
}

export function compatibleConditionField(source: Field, target: Field) {
  if (source.kind !== target.kind) return false;
  if (source.kind === "quantity") return (source.measure?.unit ?? "items") === (target.measure?.unit ?? "items");
  if (source.kind === "text") return ["dateTime","time","phone","email"].some((preset) =>
    (preset === fieldPreset(source)) !== (preset === fieldPreset(target))) === false;
  return true;
}

export function copyConditionRule(rule: ConditionalRule, sourceFields: Field[], targetFields: Field[],
  mapping: Record<string, string>, id: string, priceTarget?: string): ConditionalRule | null {
  const source = new Map(sourceFields.map((field) => [field.id, field]));
  const target = new Map(targetFields.map((field) => [field.id, field]));
  for (const fieldId of conditionFieldIds(rule)) {
    const from = source.get(fieldId);
    const to = target.get(mapping[fieldId]);
    if (!from || !to || !compatibleConditionField(from, to)) return null;
  }
  const option = (field: string, selected: string) => {
    const original = source.get(field)?.options.find(({ id }) => id === selected);
    const options = activeOptions(target.get(mapping[field])!);
    const labelMatches = options.filter(({ label }) => label === original?.label);
    return options.find(({ id }) => id === selected)?.id ?? (labelMatches.length === 1 ? labelMatches[0].id : undefined);
  };
  function remap(match: Match): Match {
    if ("terms" in match) return { ...match, terms: match.terms.map(remap) };
    const field = source.get(match.field)!;
    const value = (field.kind === "select" || field.kind === "multi") && typeof match.value === "string"
      ? option(match.field, match.value) : match.value;
    return { ...match, field: mapping[match.field], ...(match.value !== undefined && { value: value ?? "" }) };
  }
  let then = rule.then;
  if ("target" in then) {
    if (then.action === "enable" || then.action === "disable") {
      if (!priceTarget) return null;
      then = { ...then, target: priceTarget };
    } else if (then.action === "filter") {
      const key = then.target;
      const options = then.options.flatMap((id) => option(key, id) ?? []);
      if (options.length !== then.options.length || new Set(options).size !== options.length) return null;
      then = { ...then, target: mapping[key], options };
    } else {
      then = { ...then, target: mapping[then.target] };
    }
  }
  return { id, name: (rule.name + " copy").slice(0, 70), when: remap(rule.when), then };
}
