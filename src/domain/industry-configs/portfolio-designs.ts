import type { FieldSettings } from "../field-library.ts";
import type { TemplateDesign } from "../template-design.ts";

type PortfolioJourney = {
  estimateAction: string;
  estimateNote: string;
  sections: Readonly<Record<string, { title: string; detail: string }>>;
  optionDescriptions?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

type PortfolioDesign = {
  design: Pick<TemplateDesign, "revision" | "artwork" | "accent">;
  business: string;
  title: string;
  description: string;
  fields?: Record<string, Pick<FieldSettings, "description" | "presentation" | "width">>;
  journey?: PortfolioJourney;
};

export const templateDesignBatches: readonly (readonly string[])[] = [
  ["TPL-CLN-001", "TPL-CLN-002", "TPL-AUT-001", "TPL-AUT-002", "TPL-PW-002", "TPL-EVT-002"],
  ["TPL-PW-001", "TPL-EVT-001", "TPL-COM-001", "TPL-COM-002", "TPL-WEB-001", "TPL-WEB-002"],
  ["TPL-CRP-001", "TPL-CRP-002", "TPL-WIN-001", "TPL-WIN-002", "TPL-MOVC-001", "TPL-MOVC-002"],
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
  "TPL-CRP-001": {
    design: { revision: 2, artwork: "carpet-refresh", accent: "#8c482f" },
    business: "Oak & Pile Carpet Care",
    title: "Carpet cleaning, room by room",
    description: "Estimate your clean by room count, carpet material and stairs. Add separate stain treatment for spots that need more attention.",
    fields: {
      rooms: { description: "Count each carpeted room separately, even when the rooms connect." },
      material: { presentation: "cards" },
      stairs: { description: "Count each carpeted flight between floors." },
      "stains-details": { description: "Tell us which room it’s in and what caused the mark, if known." },
    },
    journey: {
      estimateAction: "Build my carpet estimate",
      estimateNote: "This estimate covers the carpet material, rooms, stairs and treatments you selected.",
      sections: {
        rooms: { title: "Rooms, carpets and stairs", detail: "Tell us what needs cleaning so we can price the visit." },
        stains: { title: "Spot treatment", detail: "Add pre-treatment for stains that need individual attention." },
      },
      optionDescriptions: {
        material: {
          synthetic: "Nylon, polyester or another synthetic carpet.",
          wool: "Wool blends and delicate fibres that need extra care.",
        },
      },
    },
  },
  "TPL-CRP-002": {
    design: { revision: 2, artwork: "carpet-upholstery", accent: "#465c84" },
    business: "Merle Fabric Studio",
    title: "Carpet & sofa cleaning",
    description: "Start with the carpeted areas, then decide whether to include a three-seat sofa and fabric protection in the same visit.",
    fields: {
      rooms: { description: "Enter the carpeted rooms only. Sofa cleaning is selected separately." },
      material: { presentation: "cards" },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Share the fabric or fibre type if you know it." },
    },
    journey: {
      estimateAction: "Price my carpet & sofa clean",
      estimateNote: "The sofa package covers one three-seat sofa. Fabric protection is selected separately.",
      sections: {
        rooms: { title: "Carpeted areas", detail: "Count rooms and stair flights, then tell us which fibres we’ll be working with." },
        "template-services": { title: "Carpet and upholstery packages", detail: "Compare the carpet-only visit with the combined sofa package." },
      },
      optionDescriptions: {
        "template-scope": {
          standard: "Cleaning for the carpeted rooms and stairs listed above.",
          extended: "Carpet cleaning plus one three-seat sofa in the same visit.",
        },
      },
    },
  },
  "TPL-WIN-001": {
    design: { revision: 2, artwork: "residential-glass", accent: "#176489" },
    business: "Tideglass Window Care",
    title: "Window cleaning for your home",
    description: "Count the windows you want cleaned, choose the highest storey and pane style, and include screens if needed.",
    fields: {
      windows: { description: "Count each window opening once. Choose the pane style below." },
      access: { width: "half" },
      panes: { width: "half" },
      "screens-details": { description: "Mention the windows with screens and whether the screens can be removed." },
    },
    journey: {
      estimateAction: "Estimate my window clean",
      estimateNote: "The estimate reflects the number of windows, the highest storey, pane style and screens.",
      sections: {
        windows: { title: "Window count", detail: "Start with the windows you want included on this visit." },
        access: { title: "Height and pane style", detail: "Choose the highest level to be cleaned and the predominant pane style." },
        screens: { title: "Window screens", detail: "Include screens if you want them cleaned during the same visit." },
      },
    },
  },
  "TPL-WIN-002": {
    design: { revision: 2, artwork: "high-access-glass", accent: "#2453a5" },
    business: "Asterline Glass Care",
    title: "Multi-storey window cleaning",
    description: "Price upper-floor windows by count, storey and pane style. Compare exterior-only and interior glass, then add skylights if needed.",
    fields: {
      windows: { description: "Include the ground-floor and upper-floor windows you want cleaned." },
      access: { presentation: "cards" },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Describe the skylight locations and any known access restrictions." },
    },
    journey: {
      estimateAction: "Scope my window cleaning",
      estimateNote: "The business will confirm access to upper-floor windows and skylights before booking.",
      sections: {
        windows: { title: "Window count and access", detail: "Tell us how many windows are involved and which storey is highest." },
        "template-services": { title: "Exterior glass, interiors and skylights", detail: "Choose which glass surfaces to include in this visit." },
      },
      optionDescriptions: {
        access: {
          ground: "Every window in scope is on the ground floor.",
          second: "At least one window in scope is on the second storey.",
          third: "At least one window in scope is on the third storey.",
        },
        "template-scope": {
          standard: "Include accessible exterior faces of the selected windows.",
          extended: "Include the interior glass as well as the exterior faces.",
        },
      },
    },
  },
  "TPL-MOVC-001": {
    design: { revision: 2, artwork: "moveout-reset", accent: "#8a5039" },
    business: "Threshold Move Cleaning",
    title: "Move-out cleaning estimate",
    description: "Plan the clean after your belongings are moved out. Use room count, property condition and optional appliance cleaning to build an estimate.",
    fields: {
      rooms: { description: "Count the rooms that will be empty and ready for cleaning." },
      condition: { presentation: "cards" },
      area: { description: "Use the approximate floor area if you have it. It helps the team plan the visit." },
      "appliances-details": { description: "List the appliance interiors you want cleaned, such as an oven or refrigerator." },
    },
    journey: {
      estimateAction: "Price my move-out clean",
      estimateNote: "The range reflects the details you entered. The business confirms the final scope before scheduling.",
      sections: {
        rooms: { title: "Size and condition of the property", detail: "Describe the property as it will be on cleaning day." },
        appliances: { title: "Appliance interiors", detail: "Include appliance interiors if they’re part of your move-out checklist." },
      },
      optionDescriptions: {
        condition: {
          empty: "A cleared property that has been regularly maintained.",
          heavy: "A property with noticeable buildup or neglected surfaces.",
        },
      },
    },
  },
  "TPL-MOVC-002": {
    design: { revision: 2, artwork: "tenancy-handover", accent: "#59683a" },
    business: "Hearth & Key Property Care",
    title: "End-of-tenancy deep clean",
    description: "Set the scope for a vacant rental before handover. Choose the cleaning package, appliance interiors and any final inspection requirements.",
    fields: {
      rooms: { description: "Count the rooms listed in your handover checklist." },
      condition: { presentation: "cards" },
      area: { description: "An approximate floor area helps the team plan when the rental is larger or spread across levels." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Include the handover time and any checklist items from the property manager." },
    },
    journey: {
      estimateAction: "Build my handover estimate",
      estimateNote: "The business confirms the cleaning scope and handover timing before scheduling the work.",
      sections: {
        rooms: { title: "Details for the vacant rental", detail: "Start with the property size, condition and any appliances in scope." },
        "template-services": { title: "Choose the handover package", detail: "Compare standard handover cleaning and the package with intensive degreasing." },
        "template-extra": { title: "Final walk-through", detail: "Include an inventory-ready final check if you need one before handing over the keys." },
      },
      optionDescriptions: {
        "template-scope": {
          standard: "A move-out clean for the rooms and services you listed.",
          extended: "The standard handover clean with extra degreasing.",
        },
      },
    },
  },
};

export function portfolioJourney(industry: string, design?: TemplateDesign): PortfolioJourney | undefined {
  const portfolio = portfolioDesigns[industry];
  if (!portfolio || !design || design.templateId !== industry || design.frame !== "portfolio"
    || design.artwork !== portfolio.design.artwork || design.revision !== portfolio.design.revision) return undefined;
  return portfolio.journey;
}
