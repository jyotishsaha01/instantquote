import type { Currency } from "./currency.ts";
import { safeFieldText } from "./field-library.ts";
import type { DraftConfiguration } from "./quote-draft.ts";

export type PrivateTemplateDetails = { name: string; description: string; category: string };
export type PrivateTemplateCard = PrivateTemplateDetails & {
  id: string; revision: number; archived: boolean; favourite: boolean; updatedAt: string; industry: string;
};
export type PrivateTemplateAllowance = { plan: "free" | "starter" | "growth" | "agency"; used: number; limit: number };
export type PrivateTemplateList = { templates: PrivateTemplateCard[]; allowance: PrivateTemplateAllowance };

export function privateTemplateDetails(value: unknown): PrivateTemplateDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).some((key) => !["name", "description", "category"].includes(key))) return null;
  const { name, description = "", category = "" } = value as Record<string, unknown>;
  if (!safeFieldText(name, 80) || !name.trim() || !safeFieldText(description, 250, true) || !safeFieldText(category, 55)) return null;
  return { name: name.trim(), description: description.trim(), category: category.trim() };
}

export function reusableConfiguration(draft: DraftConfiguration, currency: Currency, fieldRegion: NonNullable<DraftConfiguration["fieldRegion"]>) {
  const { automaticIssuance, ...configuration } = structuredClone(draft);
  if (automaticIssuance) {
    configuration.experience = {
      formalTerms: automaticIssuance.terms,
      validityDays: automaticIssuance.validityDays,
      ...configuration.experience,
    };
  }
  configuration.currencyOverride ??= currency;
  configuration.fieldRegion ??= fieldRegion;
  for (const field of configuration.fields) {
    // Keep form choices and quantity defaults. A saved response, contact, or visit date is not a template default.
    if (field.settings && (field.kind === "text" || field.kind === "date")) delete field.settings.defaultValue;
  }
  return configuration;
}
