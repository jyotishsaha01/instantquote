import type { FieldSettings } from "../field-library.ts";
import type { TemplateDesign } from "../template-design.ts";
import { projectPortfolioDesigns } from "./portfolio-projects.ts";
import { servicePortfolioDesigns } from "./portfolio-services.ts";
import { tradePortfolioDesigns } from "./trade-designs.ts";

type PortfolioJourney = {
  composition?: "split" | "photo-first" | "framed";
  presentation?: "materials" | "work-order" | "screening" | "menu" | "agenda" | "design-brief" | "campaign"
    | "retainer" | "consultation" | "equipment" | "furniture-hire" | "moving-plan" | "dispatch" | "print-spec" | "grooming"
    | "clearance" | "mechanical" | "waterworks" | "electrical" | "roofing";
  estimateHeading?: string;
  estimateAction: string;
  estimateNote: string;
  sections: Readonly<Record<string, { title: string; detail: string }>>;
  optionDescriptions?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

export type PortfolioDesign = {
  design: Pick<TemplateDesign, "revision" | "artwork" | "accent">;
  business: string;
  title: string;
  description: string;
  summary?: string;
  fields?: Record<string, Pick<FieldSettings, "description" | "presentation" | "width">>;
  journey?: PortfolioJourney;
};

export const templateDesignBatches: readonly (readonly string[])[] = [
  ["TPL-CLN-001", "TPL-CLN-002", "TPL-AUT-001", "TPL-AUT-002", "TPL-PW-002", "TPL-EVT-002"],
  ["TPL-PW-001", "TPL-EVT-001", "TPL-COM-001", "TPL-COM-002", "TPL-WEB-001", "TPL-WEB-002"],
  ["TPL-CRP-001", "TPL-CRP-002", "TPL-WIN-001", "TPL-WIN-002", "TPL-MOVC-001", "TPL-MOVC-002"],
  ["TPL-WASH-001", "TPL-WASH-002", "TPL-CER-001", "TPL-CER-002", "TPL-LAND-001", "TPL-LAND-002"],
  ["TPL-LAWN-001", "TPL-LAWN-002", "TPL-PEST-001", "TPL-PEST-002", "TPL-PAINT-001", "TPL-PAINT-002"],
  ["TPL-FLOOR-001", "TPL-FLOOR-002", "TPL-FENCE-001", "TPL-FENCE-002", "TPL-HAND-001", "TPL-HAND-002"],
  ["TPL-VID-001", "TPL-VID-002", "TPL-CAT-001", "TPL-CAT-002", "TPL-EVENT-001", "TPL-EVENT-002"],
  ["TPL-GRAPH-001", "TPL-GRAPH-002", "TPL-MKT-001", "TPL-MKT-002", "TPL-CONS-001", "TPL-CONS-002"],
  ["TPL-EQ-001", "TPL-EQ-002", "TPL-FURN-001", "TPL-FURN-002", "TPL-MOVE-001", "TPL-MOVE-002"],
  ["TPL-DEL-001", "TPL-DEL-002", "TPL-PRINT-001", "TPL-PRINT-002", "TPL-PET-001", "TPL-PET-002"],
];

export const tradeDesignBatches: readonly (readonly string[])[] = [
  ["TPL-JUNK-001", "TPL-JUNK-002", "TPL-HVAC-001", "TPL-HVAC-002", "TPL-PLUMB-001", "TPL-PLUMB-002"],
  ["TPL-ELEC-001", "TPL-ELEC-002", "TPL-ROOF-001", "TPL-ROOF-002"],
];

export const portfolioDesigns: Partial<Record<string, PortfolioDesign>> = {
  ...projectPortfolioDesigns,
  ...servicePortfolioDesigns,
  ...tradePortfolioDesigns,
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
  "TPL-WASH-001": {
    design: { revision: 2, artwork: "mobile-car-wash", accent: "#155f86" },
    business: "Bluehour Mobile Wash",
    title: "Mobile car wash",
    summary: "Price a driveway wash by vehicle count, coverage and visit frequency, with optional protective wax.",
    description: "Plan a wash at your home or workplace. Choose exterior-only or inside-and-out care, then see the price for all the vehicles in your visit.",
    fields: {
      vehicles: { presentation: "stepper", description: "How many vehicles should we wash at this stop?" },
      wash: { presentation: "cards" },
      frequency: { presentation: "cards" },
      "wax-details": { description: "Mention any paint finishes or wraps that need special care." },
    },
    journey: {
      composition: "split",
      estimateAction: "Price my mobile wash",
      estimateNote: "The estimate covers the vehicles listed for one visit. Choose a schedule preference to help the business plan future visits.",
      sections: {
        vehicles: { title: "Vehicles at this stop", detail: "Start with the number of cars, then choose the coverage for the visit." },
        frequency: { title: "How often do you need a wash?", detail: "Pick a one-off visit or tell the business how often you’d like the team to return." },
        wax: { title: "An optional finishing touch", detail: "Add a protective wax finish if you’d like it applied during the visit." },
      },
      optionDescriptions: {
        wash: { exterior: "Clean the exterior bodywork and finish.", complete: "Clean the exterior and include the cabin." },
      },
    },
  },
  "TPL-WASH-002": {
    design: { revision: 2, artwork: "fleet-depot-wash", accent: "#235779" },
    business: "Motorpool Fleet Care",
    title: "Fleet wash estimate",
    summary: "Scope a company fleet wash by vehicle count, depot coverage, visit frequency and optional cab care.",
    description: "Plan a wash for company vehicles at one depot or across several sites. Set the fleet size, wash coverage and schedule you need.",
    fields: {
      vehicles: { presentation: "stepper", description: "Count the vehicles to be handled across all sites in one service round." },
      wash: { presentation: "cards" },
      frequency: { width: "half", description: "Choose your intended service interval for this fleet." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List cab types, key collection instructions or access times for the depots." },
    },
    journey: {
      composition: "photo-first",
      estimateAction: "Build my fleet estimate",
      estimateNote: "The estimate covers one fleet service round. The business confirms depot access and any recurring schedule separately.",
      sections: {
        vehicles: { title: "Fleet size and wash coverage", detail: "Include active vehicles and spares only if they’ll be washed on the same round." },
        "template-services": { title: "Depot coverage and cab care", detail: "Choose your sites, then add a cab wipe-down if that is part of your fleet checklist." },
      },
      optionDescriptions: {
        wash: { exterior: "Exterior wash for the fleet round.", complete: "Exterior and interior coverage for the fleet round." },
        "template-scope": { standard: "Vehicles are staged at a single depot.", extended: "Vehicles are split across more than one site." },
      },
    },
  },
  "TPL-CER-001": {
    design: { revision: 2, artwork: "ceramic-coating-studio", accent: "#2c6055" },
    business: "Glint Ceramic Studio",
    title: "Ceramic coating for your car",
    summary: "Compare single- and multi-layer coating by vehicle size, with paint correction as an option.",
    description: "Choose the vehicle size and coating coverage you want. If the paint already has swirls or marks, include paint correction for a more realistic estimate.",
    fields: {
      vehicle: { presentation: "cards" },
      coating: { presentation: "cards" },
      "prep-details": { description: "Mention visible swirls, scratches or previous repairs for the studio to review." },
    },
    journey: {
      composition: "framed",
      estimateAction: "Compare coating options",
      estimateNote: "The studio confirms paint condition and preparation at inspection before agreeing the final price.",
      sections: {
        vehicle: { title: "Your vehicle", detail: "Choose the size that reflects the amount of bodywork to be coated." },
        coating: { title: "Coating packages", detail: "Compare a single ceramic layer with the multi-layer option." },
        prep: { title: "Paint correction before coating", detail: "Include correction if the existing finish needs attention before protection is applied." },
      },
      optionDescriptions: {
        coating: { basic: "One layer of ceramic protection for the paintwork.", extended: "Multi-layer ceramic protection for the paintwork." },
      },
    },
  },
  "TPL-CER-002": {
    design: { revision: 2, artwork: "multi-stage-coating", accent: "#884b30" },
    business: "Aurum Surface Atelier",
    title: "Multi-stage coating & protection",
    summary: "Build a coating estimate for paintwork, glass, wheels and trim, with optional paint correction.",
    description: "Specify the vehicle, ceramic coating layers and paint preparation, then choose which surfaces you’d like protected.",
    fields: {
      vehicle: { presentation: "cards" },
      coating: { presentation: "cards" },
      "prep-details": { description: "Describe swirl marks, oxidation or recently repainted panels you’d like assessed." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List the trim surfaces, such as exterior plastics or mirror surrounds." },
    },
    journey: {
      composition: "photo-first",
      estimateAction: "Specify my protection package",
      estimateNote: "Your range reflects the surfaces and preparation selected. The studio checks compatibility and paint condition before confirming a quotation.",
      sections: {
        vehicle: { title: "Vehicle and ceramic layers", detail: "Choose the vehicle size, then select the coating package and any paint correction." },
        "template-services": { title: "Surfaces to protect", detail: "Extend protection beyond paintwork and specify exterior trim separately." },
      },
      optionDescriptions: {
        coating: { basic: "Single ceramic layer.", extended: "Multiple ceramic layers." },
        "template-scope": { standard: "Coat exterior painted body panels.", extended: "Include exterior glass and wheel faces as well as paintwork." },
      },
    },
  },
  "TPL-LAND-001": {
    design: { revision: 2, artwork: "garden-maintenance", accent: "#3f6546" },
    business: "Morrow Garden Care",
    title: "Garden maintenance",
    summary: "Estimate a garden visit by area, labour and materials, with optional green-waste removal.",
    description: "Tell us which parts of your garden need attention and how much time the visit may take. Choose who supplies the materials and whether to remove green waste.",
    fields: {
      area: { width: "half", description: "Enter the total area you’d like maintained." },
      labour: { width: "half", description: "Use your best estimate of the time required for this visit." },
      materials: { presentation: "cards" },
      "waste-details": { description: "Describe the types of plant waste and any restrictions on access." },
    },
    journey: {
      composition: "framed",
      estimateAction: "Estimate my garden visit",
      estimateNote: "The business confirms the expected visit length and removal scope based on the garden’s condition.",
      sections: {
        area: { title: "Garden size and time on site", detail: "Include only the garden areas you want the team to maintain on this visit." },
        materials: { title: "Materials and green waste", detail: "Choose how supplies will be handled and whether to have plant waste removed." },
      },
      optionDescriptions: {
        materials: { supplied: "You’ll have the required materials ready on site.", standard: "Include a standard material allowance in the estimate." },
      },
    },
  },
  "TPL-LAND-002": {
    design: { revision: 2, artwork: "landscape-project", accent: "#8d5238" },
    business: "Contour & Grove Landscapes",
    title: "Landscape project estimate",
    summary: "Plan a garden refresh or planting-bed project with labour, materials, waste and optional mulch.",
    description: "Set a starting budget for a garden refresh. Describe the area, labour and materials, then choose whether to include planting beds and mulch installation.",
    fields: {
      area: { width: "half", description: "Include only the area affected by the proposed landscape work." },
      labour: { width: "half", description: "Estimate hours on site for the scope you have in mind." },
      materials: { presentation: "cards" },
      "waste-details": { description: "Explain what must be removed and whether access is limited by gates or steps." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Describe the beds, mulch type or depth you’d like the team to allow for." },
    },
    journey: {
      composition: "photo-first",
      estimateAction: "Set my project budget",
      estimateNote: "Use the range to plan your project. Site access, planting choices and labour are confirmed before a formal quotation.",
      sections: {
        area: { title: "Measure the project area", detail: "Start with the area and time on site you expect for this refresh." },
        materials: { title: "Supplies and site clearance", detail: "Tell us who will supply the materials and if green waste needs to leave the site." },
        "template-services": { title: "Choose the planting scope", detail: "Compare a garden refresh with a project that also includes planting beds." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Refresh the existing garden area.", extended: "Refresh the garden and include work on the planting beds." },
      },
    },
  },
  "TPL-LAWN-001": {
    design: { revision: 2, artwork: "lawn-mowing", accent: "#406327" },
    business: "Finecut Lawn Service",
    title: "Lawn mowing & edging",
    summary: "Price mowing by lawn area and grass condition. Choose a visit frequency and add edging if needed.",
    description: "Measure the grass you want cut, tell us when it was last maintained, and add edging for paths and lawn borders.",
    fields: {
      area: { description: "Add up the grassed areas, excluding patios, paths and planting beds." },
      frequency: { width: "half", description: "Choose a one-off visit or your preferred repeat schedule." },
      height: { presentation: "cards" },
      "edging-details": { description: "Mention paths, paving or bed edges you’d like trimmed." },
    },
    journey: {
      composition: "split",
      estimateAction: "Price my lawn cut",
      estimateNote: "The estimate is for one visit and accounts for the lawn area, grass condition and edging selected.",
      sections: {
        area: { title: "Measure the lawn", detail: "Include the front and back lawns if you want them cut on the same visit." },
        height: { title: "Grass condition", detail: "A lawn that needs extra passes takes longer than one that’s regularly maintained." },
        edging: { title: "Edges and paths", detail: "Add edging where the lawn meets paving, paths or planting beds." },
      },
      optionDescriptions: {
        height: { maintained: "The lawn has been cut regularly.", overgrown: "The grass is long or dense and will need extra passes." },
      },
    },
  },
  "TPL-LAWN-002": {
    design: { revision: 2, artwork: "seasonal-lawn-care", accent: "#5d612c" },
    business: "Fieldwell Grounds Care",
    title: "Seasonal lawn care plan",
    summary: "Choose mowing and seasonal care by lawn size and visit frequency, with edging and leaf collection.",
    description: "Plan mowing and seasonal tidy-ups around your lawn’s condition. Add edging and leaf collection for the areas that need it.",
    fields: {
      area: { width: "half", description: "Enter the combined grass area included in the plan." },
      frequency: { width: "half", description: "Choose how often you’d like the team to visit in season." },
      height: { presentation: "cards" },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List the lawn, paths or other areas where leaves collect." },
    },
    journey: {
      composition: "framed",
      estimateAction: "Plan my seasonal care",
      estimateNote: "This is a per-visit estimate. The business confirms the seasonal timetable and any changes between visits.",
      sections: {
        area: { title: "Lawn size and visit schedule", detail: "Set the area and frequency, then account for growth and any edging." },
        "template-services": { title: "Seasonal care and leaf collection", detail: "Choose the right scope for the time of year, then add leaf collection if needed." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Mow the lawn and tidy up cuttings.", extended: "Include seasonal lawn care with mowing." },
      },
    },
  },
  "TPL-PEST-001": {
    design: { revision: 2, artwork: "pest-inspection", accent: "#715338" },
    business: "Threshold Pest Inspection",
    title: "Pest inspection enquiry",
    summary: "Describe a pest concern, property size and access needs for a manually reviewed inspection enquiry.",
    description: "Tell us what you’ve noticed and how much of the property may be affected. If you’re not sure what’s causing the issue, the inspection can establish the next step.",
    fields: {
      pest: { presentation: "cards" },
      area: { width: "half", description: "An approximate area helps the inspector allow enough time." },
      frequency: { width: "half", description: "A one-time inspection is a sensible starting point for a new concern." },
      "urgent-details": { description: "Share preferred access times or anything the inspector should know before visiting." },
    },
    journey: {
      composition: "framed",
      estimateAction: "Describe my pest concern",
      estimateNote: "An inspector reviews the property details and confirms the price with you. Priority is a request and depends on availability.",
      sections: {
        pest: { title: "What have you noticed?", detail: "Choose the closest match, or select Unsure if you haven’t identified the cause." },
        area: { title: "Property and visit requirements", detail: "Tell us the approximate size of the property and whether you expect a single visit or ongoing support." },
        urgent: { title: "Availability and access", detail: "Request priority if the issue needs prompt attention, and add any practical access details." },
      },
    },
  },
  "TPL-PEST-002": {
    design: { revision: 2, artwork: "recurring-pest-treatment", accent: "#745066" },
    business: "Boundaryline Pest Services",
    title: "Recurring pest treatment estimate",
    summary: "Plan repeat pest visits with indoor or perimeter coverage and optional follow-up monitoring.",
    description: "Scope regular inspections for your premises. Choose the concern, visit frequency and indoor or perimeter coverage, then add monitoring if needed.",
    fields: {
      pest: { presentation: "cards" },
      area: { width: "half", description: "Estimate the floor area of the premises to help plan coverage." },
      frequency: { width: "half" },
      "urgent-details": { description: "List any time-sensitive access arrangements for the first visit." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Include access windows and locations where follow-up checks are needed." },
    },
    journey: {
      composition: "photo-first",
      estimateAction: "Scope my prevention plan",
      estimateNote: "Use the range for budgeting. The technician confirms site coverage, visit frequency and any treatment after assessing the premises.",
      sections: {
        pest: { title: "Site concerns and visit frequency", detail: "Start with the main concern and size of the premises, then choose the expected visit schedule." },
        "template-services": { title: "Coverage and follow-up monitoring", detail: "Choose where technicians should inspect and whether a follow-up monitoring visit is needed." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Inspect interior areas covered by the plan.", extended: "Include the building perimeter with the interior inspection." },
      },
    },
  },
  "TPL-PAINT-001": {
    design: { revision: 2, artwork: "room-painting", accent: "#9a4d36" },
    business: "Sienna Room Painting",
    title: "Room painting estimate",
    summary: "Estimate an interior room repaint from wall area, coat count, paint grade and surface preparation.",
    description: "Measure the walls you’d like painted, select your paint grade and coat count, and allow for extra preparation if the walls need it.",
    fields: {
      area: { description: "Enter the wall surface to be painted. Exclude any walls you plan to leave as they are." },
      coats: { presentation: "cards", width: "half" },
      finish: { presentation: "cards", width: "half" },
      "prep-details": { description: "Mention flaking paint, small holes or rough areas that may need extra work." },
    },
    journey: {
      composition: "framed",
      estimateAction: "Estimate my room repaint",
      estimateNote: "The painter confirms the measured area and preparation needed before giving a final quotation.",
      sections: {
        area: { title: "Walls to paint", detail: "Estimate the wall surface for the room. Use the unit shown beside the field." },
        coats: { title: "Coats and paint grade", detail: "Select the build and finish suited to the wall condition and colour change." },
        prep: { title: "Extra preparation", detail: "Flag walls that need patching, sanding or more attention before paint goes on." },
      },
      optionDescriptions: {
        coats: { two: "For a typical repaint on well-prepared walls.", three: "An extra coat for a strong colour change or more coverage." },
      },
    },
  },
  "TPL-PAINT-002": {
    design: { revision: 2, artwork: "whole-home-painting", accent: "#3b527d" },
    business: "Grain & Hue Interiors",
    title: "Whole-home paint estimate",
    summary: "Build a budget for repainting several rooms, with ceilings, trim and a colour consultation available.",
    description: "Build a budget for repainting several rooms. Match coats and paint grade to the project, then decide whether ceilings and trim are included.",
    fields: {
      area: { description: "Add the wall area across all rooms in scope. Choose ceilings and trim separately below." },
      coats: { width: "half" },
      finish: { width: "half" },
      "prep-details": { description: "List the rooms or surfaces that need extra preparation." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List the rooms, colours or finishes you’d like to discuss." },
    },
    journey: {
      composition: "photo-first",
      estimateAction: "Plan my interior repaint",
      estimateNote: "This is a project budget range. The painter confirms room measurements, preparation and finish choices before quoting.",
      sections: {
        area: { title: "Room-by-room measurements", detail: "Combine the wall area for all rooms, then set the coat count, paint grade and preparation requirements." },
        "template-services": { title: "Painted surfaces and colour advice", detail: "Choose which surfaces to include and optionally plan a colour consultation." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Paint the wall surfaces you measured.", extended: "Include ceilings and trim as well as the wall surfaces." },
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
