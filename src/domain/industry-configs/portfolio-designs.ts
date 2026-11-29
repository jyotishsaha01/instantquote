import type { FieldSettings } from "../field-library.ts";
import type { TemplateDesign } from "../template-design.ts";

type PortfolioDesign = {
  design: Pick<TemplateDesign, "revision" | "artwork" | "accent">;
  business: string;
  title: string;
  description: string;
  fields?: Record<string, Pick<FieldSettings, "description" | "presentation" | "width">>;
};

export const templateDesignBatches: readonly (readonly string[])[] = [
  ["TPL-CLN-001", "TPL-CLN-002", "TPL-AUT-001", "TPL-AUT-002", "TPL-PW-002", "TPL-EVT-002"],
];

export const portfolioDesigns: Partial<Record<string, PortfolioDesign>> = {
  "TPL-CLN-001": {
    design: { revision: 2, artwork: "standard-home", accent: "#087362" },
    business: "Stillroom Housekeeping",
    title: "Home cleaning",
    description: "Tell us a little about your home and choose the cleaning you need. See the estimate update as you go.",
    fields: {
      bedrooms: { width: "half" },
      bathrooms: { width: "half" },
      cleaning_type: { presentation: "cards" },
    },
  },
  "TPL-CLN-002": {
    design: { revision: 2, artwork: "deep-home", accent: "#91394b" },
    business: "Soft Hours Cleaning",
    title: "Deep & recurring cleaning",
    description: "Start with a deeper clean, then choose how often you’d like us back. Add the rooms and extras that matter to you.",
    fields: {
      bedrooms: { width: "half" },
      bathrooms: { width: "half" },
      cleaning_type: { presentation: "cards" },
      frequency: { presentation: "cards" },
    },
  },
  "TPL-AUT-001": {
    design: { revision: 2, artwork: "standard-detail", accent: "#a72e36" },
    business: "Copperline Detail",
    title: "Detail your car",
    description: "Choose your vehicle size and detailing package. Add an upholstery shampoo if the interior needs extra attention.",
    fields: {
      vehicle: { presentation: "cards" },
      package: { presentation: "cards" },
    },
  },
  "TPL-AUT-002": {
    design: { revision: 2, artwork: "premium-detail", accent: "#5c49ab" },
    business: "Obsidian Motor Studio",
    title: "Interior & exterior detailing",
    description: "Build a detail around your vehicle, with options for machine polishing, upholstery and leather care.",
    fields: {
      vehicle: { presentation: "cards" },
      package: { presentation: "cards" },
      "template-scope": { presentation: "cards" },
    },
  },
  "TPL-PW-002": {
    design: { revision: 3, artwork: "clearstone-patio", accent: "#2359d2" },
    business: "Clearstone Exterior Care",
    title: "Exterior & patio washing",
    description: "Refresh your patio, driveway or exterior paths. Choose your surface and scope for an instant estimate.",
    fields: {
      area: { description: "Enter the total area you’d like cleaned." },
      surface: { presentation: "cards", description: "Choose the main material in the area." },
      "template-scope": { presentation: "cards" },
    },
  },
};
