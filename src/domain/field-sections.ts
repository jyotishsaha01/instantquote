import { choiceField, fieldPreset } from "./field-library.ts";
import type { Field } from "./quote.ts";

export function fieldSections(fields: Field[]) {
  const sections: Field[][] = [];
  for (const field of fields) {
    if (!sections.length || fieldPreset(field) === "heading") sections.push([field]);
    else sections.at(-1)!.push(field);
  }
  return sections;
}

export function moveField(fields: Field[], source: string, target: string) {
  const from = fields.findIndex(({ id }) => id === source);
  const to = fields.findIndex(({ id }) => id === target);
  if (from < 0 || to < 0 || from === to) return fields;
  const moved = [...fields];
  const [field] = moved.splice(from, 1);
  moved.splice(to, 0, field);
  return moved;
}

export function dropFieldOrSection(fields: Field[], source: string, target: string) {
  const sections = fieldSections(fields);
  const from = sections.findIndex((section) => section[0].id === source && fieldPreset(section[0]) === "heading");
  if (from < 0) return moveField(fields, source, target);
  const to = sections.findIndex((section) => section.some(({ id }) => id === target));
  const firstSection = fieldPreset(sections[0][0]) === "heading" ? 0 : 1;
  if (to < firstSection || from === to) return fields;
  const [section] = sections.splice(from, 1);
  sections.splice(to, 0, section);
  return sections.flat();
}

export function copyField(field: Field, id: () => string, suffix = ""): Field {
  const { when: _when, ...source } = field;
  const { tiers: _tiers, ...measure } = source.measure ?? {};
  return { ...source, id: id(), label: (field.label + suffix).slice(0, 60), rate: 0,
    options: field.options.map((option) => ({ ...option, id: id(), cents: 0 })),
    ...(source.measure && { measure: measure as Field["measure"] }),
    settings: { preset: fieldPreset(field), ...field.settings, defaultValue: choiceField(field.kind) ? "" : field.settings?.defaultValue },
  };
}
