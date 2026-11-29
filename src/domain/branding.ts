export const brandFonts = { sans: "Sans serif", serif: "Serif", mono: "Monospace" } as const;
export const brandButtons = { rounded: "Rounded", square: "Square", pill: "Pill" } as const;
export const brandFontStacks = {
  sans: '"Geist Variable", Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", monospace',
} as const;

export type BrandTheme = {
  primary: string; secondary: string; background: string; text: string;
  font: keyof typeof brandFonts; button: keyof typeof brandButtons; cta: string;
};
export type BrandOverrides = Partial<BrandTheme>;

export const defaultBrandTheme: BrandTheme = {
  primary: "#225642", secondary: "#edf5ee", background: "#ffffff", text: "#172521",
  font: "sans", button: "rounded", cta: "Send enquiry",
};

const colours = ["primary", "secondary", "background", "text"] as const;
const hexColour = /^#[0-9a-f]{6}$/i;
const controls = /[\p{Cc}\p{Zl}\p{Zp}]/u;

export function brandOverrides(input: unknown): BrandOverrides | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const data = input as Record<string, unknown>;
  if (Object.keys(data).some((key) => !Object.hasOwn(defaultBrandTheme, key))) return null;
  const values: BrandOverrides = {};
  for (const key of colours) {
    const value = data[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !hexColour.test(value)) return null;
    values[key] = value.toLowerCase();
  }
  if (data.font !== undefined) {
    if (typeof data.font !== "string" || !Object.hasOwn(brandFonts, data.font)) return null;
    values.font = data.font as BrandTheme["font"];
  }
  if (data.button !== undefined) {
    if (typeof data.button !== "string" || !Object.hasOwn(brandButtons, data.button)) return null;
    values.button = data.button as BrandTheme["button"];
  }
  if (data.cta !== undefined) {
    if (typeof data.cta !== "string" || !data.cta.trim() || data.cta.length > 40 || !data.cta.isWellFormed() || controls.test(data.cta)) return null;
    values.cta = data.cta.trim();
  }
  return values;
}

export function resolveBrandTheme(primary: string, workspace?: unknown, overrides?: unknown): BrandTheme {
  return { ...defaultBrandTheme, primary: hexColour.test(primary) ? primary : defaultBrandTheme.primary,
    ...brandOverrides(workspace), ...brandOverrides(overrides) };
}

function luminance(hex: string) {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function readableBrandText(background: string, preferred?: string) {
  const surface = luminance(background);
  if (preferred) {
    const ink = luminance(preferred);
    if ((Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05) >= 4.5) return preferred;
  }
  return (surface + 0.05) / 0.05 >= 4.5 ? "#000000" : "#ffffff";
}

export function brandPresentation(theme: BrandTheme) {
  return {
    "--brand-color": theme.primary, "--brand-ink": readableBrandText(theme.primary),
    "--brand-secondary": theme.secondary, "--brand-secondary-ink": readableBrandText(theme.secondary, theme.text),
    "--brand-background": theme.background, "--brand-text": readableBrandText(theme.background, theme.text),
    "--brand-font": brandFontStacks[theme.font], "--brand-radius": { rounded: "9px", square: "3px", pill: "999px" }[theme.button],
  };
}

export const brandImageFormats = ["image/png", "image/jpeg", "image/webp"] as const;
export const brandImages = {
  logo: { inputBytes: 256_000, displayLimit: "250 KB", width: 512, height: 512 },
  cover: { inputBytes: 1_000_000, displayLimit: "1 MB", width: 1600, height: 900 },
} as const;
