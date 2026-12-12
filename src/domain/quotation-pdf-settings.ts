import type { FormalQuotation } from "./formal-quotation.ts";
import { resolveBrandTheme } from "./branding.ts";

export type QuotationPdfSettings = {
  version: 1;
  style?: "elegant" | "modern";
  color?: string;
  showLogo?: boolean;
  showIntroduction?: boolean;
  showThankYou?: boolean;
  introduction?: string;
  thankYou?: string;
};

export const quotationPdfColors = ["#927450", "#172554", "#0d9488", "#475569", "#7c3aed", "#252525"] as const;
export const defaultQuotationPdf: QuotationPdfSettings = { version: 1 };

export function quotationPdfSettings(value: unknown): QuotationPdfSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (input.version !== 1 || Object.keys(input).some((key) =>
    !["version", "style", "color", "showLogo", "showIntroduction", "showThankYou", "introduction", "thankYou"].includes(key))) return null;
  const { style, color } = input;
  if (style !== undefined && style !== "elegant" && style !== "modern") return null;
  if (color !== undefined && (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))) return null;
  const output: QuotationPdfSettings = { version: 1, ...(style && { style }), ...(color && { color: color.toLowerCase() }) };
  for (const key of ["showLogo", "showIntroduction", "showThankYou"] as const) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== "boolean") return null;
      output[key] = input[key];
    }
  }
  for (const [key, length] of [["introduction", 500], ["thankYou", 240]] as const) {
    const text = input[key];
    if (text === undefined) continue;
    if (typeof text !== "string" || text.length > length || !text.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return null;
    if (text.trim()) output[key] = text.replaceAll("\r\n", "\n").trim();
  }
  return output;
}

export function quotationPdfAppearance(quotation: Pick<FormalQuotation, "brandColor" | "branding" | "title" | "industry">, settings = defaultQuotationPdf) {
  const theme = resolveBrandTheme(quotation.brandColor, quotation.branding);
  const wedding = theme.font === "serif" && theme.primary === "#806344" && theme.background === "#faf6ef"
    && quotation.title.toLowerCase().includes("wedding");
  const style = settings.style ?? (theme.font === "serif" ? "elegant" : "modern");
  return {
    style, color: settings.color ?? (wedding ? "#927450" : theme.primary),
    initials: settings.showLogo !== false,
    industry: wedding ? "Wedding & event photography" : quotation.industry,
    introductionHeading: wedding ? "Your special day, beautifully captured." : "Your quotation",
    introduction: settings.showIntroduction === false ? "" : settings.introduction ??
      (wedding ? "Thoughtful coverage of the moments, people and details that make your wedding yours. Your selected services and pricing are set out below."
        : "Here are the proposed services, pricing and terms for your review."),
    thankYou: settings.showThankYou === false ? "" : settings.thankYou ?? "Thank you for choosing us.",
    tagline: wedding && settings.showThankYou !== false ? "Every moment, beautifully remembered." : "",
  };
}
