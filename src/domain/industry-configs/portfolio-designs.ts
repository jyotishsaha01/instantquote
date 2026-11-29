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
  ["TPL-PW-001", "TPL-EVT-001", "TPL-COM-001", "TPL-COM-002", "TPL-WEB-001", "TPL-WEB-002"],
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
  "TPL-PW-001": {
    design: { revision: 2, artwork: "driveway-wash", accent: "#116192" },
    business: "Rillstone Exterior Care",
    title: "Driveway washing",
    description: "Measure the area you want cleaned, choose the surface, and add stain treatment for spots that need extra attention.",
    fields: {
      area: { description: "Enter the total driveway area. If it has several sections, add them together." },
      surface: { presentation: "cards", description: "Choose the main material on your driveway." },
    },
  },
  "TPL-EVT-001": {
    design: { revision: 2, artwork: "portrait-studio", accent: "#885023" },
    business: "Sable & Frame Studio",
    title: "Photography sessions",
    description: "Choose a portrait session or event package, then add any extra coverage or printed photographs you’d like.",
    fields: {
      package: { presentation: "cards", description: "Choose the package that best suits your session or event." },
      hours: { width: "half", description: "Enter only the extra hours you need beyond the package." },
      "wedding-hours": { width: "half" },
      date: { width: "half" },
    },
  },
  "TPL-COM-001": {
    design: { revision: 2, artwork: "office-cleaning", accent: "#176452" },
    business: "Daymark Office Care",
    title: "Office cleaning",
    description: "Estimate cleaning for your office and meeting rooms. Choose a visit schedule and add extra sanitising where it’s needed.",
    fields: {
      area: { description: "Include the work areas and shared spaces you want cleaned." },
      frequency: { presentation: "cards", description: "Choose how often you want the team to visit." },
    },
  },
  "TPL-COM-002": {
    design: { revision: 2, artwork: "contract-cleaning", accent: "#146965" },
    business: "Meridian Facility Care",
    title: "Commercial cleaning plans",
    description: "Build a cleaning plan around your premises, visit frequency and shared facilities. Add periodic floor care if needed.",
    fields: {
      area: { description: "Enter the total floor area covered by this cleaning plan." },
      frequency: { presentation: "cards" },
      "template-scope": { presentation: "cards", description: "Choose which parts of the premises the plan should cover." },
    },
  },
  "TPL-WEB-001": {
    design: { revision: 2, artwork: "website-studio", accent: "#275697" },
    business: "Pixel & Plane Studio",
    title: "A website for your business",
    description: "Choose the number of pages, how you’d like the site to look, and any extra steps such as connecting your booking tool.",
    fields: {
      pages: { description: "Count the main pages you need, such as Home, Services, About and Contact." },
      design: { presentation: "cards" },
      revisions: { description: "Add any revision rounds beyond the standard project scope." },
    },
  },
  "TPL-WEB-002": {
    design: { revision: 2, artwork: "commerce-studio", accent: "#604294" },
    business: "Forma Commerce Studio",
    title: "Build your online store",
    description: "Estimate a storefront around your pages and design. Include catalogue import or launch training based on what your team needs.",
    fields: {
      pages: { description: "Count the main storefront pages, such as Home, Shop, About and Contact." },
      design: { presentation: "cards" },
      "template-scope": { presentation: "cards", description: "Choose whether your existing product catalogue should be imported." },
    },
  },
};
