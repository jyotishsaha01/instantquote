import { safeFieldText } from "./field-library.ts";

export const quoteLayouts = {
  single: "Single page", steps: "Guided enquiry", packages: "Package cards", calculator: "Live calculator",
} as const;

export type CustomerExperience = {
  layout?: keyof typeof quoteLayouts;
  nameLabel?: string;
  emailLabel?: string;
  privacyNotice?: string;
  contactMethod?: "email" | "email-only" | "phone" | "either";
  askNotes?: boolean;
  disclaimer?: string;
  confirmation?: string;
  marketingOptIn?: boolean;
  validityDays?: number;
  formalTerms?: string;
  summary?: "breakdown" | "total";
  showLogo?: boolean;
  showCover?: boolean;
};

type TextSetting = "nameLabel" | "emailLabel" | "privacyNotice" | "disclaimer" | "confirmation" | "formalTerms";
const textLimits: Record<TextSetting, number> = {
  nameLabel: 45, emailLabel: 45, privacyNotice: 350, disclaimer: 350, confirmation: 250, formalTerms: 2000,
};

export function experienceConfiguration(value: unknown): value is CustomerExperience {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, setting]) => {
    if (Object.hasOwn(textLimits, key)) return safeFieldText(setting, textLimits[key as TextSetting], !key.endsWith("Label"));
    if (key === "layout") return typeof setting === "string" && Object.hasOwn(quoteLayouts, setting);
    if (key === "contactMethod") return ["email", "email-only", "phone", "either"].some((method) => setting === method);
    if (key === "askNotes") return typeof setting === "boolean";
    if (key === "summary") return setting === "breakdown" || setting === "total";
    if (key === "marketingOptIn" || key === "showLogo" || key === "showCover") return typeof setting === "boolean";
    if (key === "validityDays") return typeof setting === "number" && Number.isInteger(setting) && setting >= 1 && setting <= 365;
    return false;
  });
}

export function publicExperience(value: CustomerExperience | undefined) {
  if (!value) return undefined;
  const { formalTerms: _terms, validityDays: _days, ...experience } = value;
  return experience;
}
