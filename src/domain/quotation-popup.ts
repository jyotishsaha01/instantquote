import { readableBrandText } from "./branding.ts";

export type WidgetMode = "inline" | "popup";
export type QuotationPopupSettings = {
  label: string; color: string | null; position: "left" | "right"; style: "text" | "icon" | "both"; floating: boolean;
};

export const defaultQuotationPopup: QuotationPopupSettings = {
  label: "Get a Quote", color: null, position: "right", style: "both", floating: false,
};

export const quotationPopupColors = [
  ["Teal", "#0d9488"], ["Blue", "#2563eb"], ["Navy", "#172554"], ["Gold", "#806344"], ["Violet", "#7c3aed"], ["Charcoal", "#202020"],
] as const;

export function quotationPopupSettings(input: unknown): QuotationPopupSettings | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const data = input as Record<string, unknown>;
  if (Object.keys(data).length !== Object.keys(defaultQuotationPopup).length) return null;
  const { label, color, position, style, floating } = data;
  if (typeof label !== "string" || !label.isWellFormed() || label.length > 40 || !label.trim()
      || /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u.test(label)
      || (color !== null && (typeof color !== "string" || !/^#[a-f0-9]{6}$/i.test(color)))
      || (position !== "left" && position !== "right")
      || (style !== "text" && style !== "icon" && style !== "both") || typeof floating !== "boolean") return null;
  return { label: label.trim(), color: color?.toLowerCase() ?? null, position, style, floating };
}

export function resolveQuotationPopup(settings: QuotationPopupSettings, brandColor: string) {
  const color = settings.color ?? brandColor;
  const safe = /^#[a-f0-9]{6}$/i.test(color) ? color : "#225642";
  return { ...settings, color: safe, ink: readableBrandText(safe) };
}

export const popupChannel = {
  ready: "instantquote:popup-ready:v1",
  close: "instantquote:popup-close:v1",
  unavailable: "instantquote:popup-unavailable:v1",
} as const;

export type QuotationPopupPreview = {
  business: string; title: string; color: string; background: string; ink: string; description?: string;
  logo?: string; image?: string; smallImage?: string; editorial: boolean;
};

export function quotationMonogram(business: string) {
  const parts = business.trim().split(/\s+(?:&|and)\s+/i);
  const initial = (value: string) => Array.from(value.trim())[0]?.toLocaleUpperCase() ?? "";
  if (parts.length === 2) return initial(parts[0]) + "&" + initial(parts[1]);
  return business.trim().split(/\s+/).slice(0, 2).map(initial).join("") || "Q";
}
