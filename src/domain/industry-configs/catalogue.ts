import { regionalSettings } from "../markets.ts";
import type { Conditions } from "../condition-rules.ts";
import type { PricingCapabilityId } from "../pricing-capabilities.ts";
import { standardPricing, type PricingModel, type PricingUnit } from "../pricing-model.ts";
import type { Field, Quote } from "../quote.ts";
import { homeCleaning, homeCleaningTemplate } from "./home-cleaning.ts";
import { templateVariants } from "./template-variants.ts";
import { portfolioDesigns } from "./portfolio-designs.ts";
import { eleanorLucas, eleanorLucasDesign, eleanorLucasTheme, weddingPhotography, weddingPhotographyDesign } from "./wedding-photography.ts";
import { fieldDefault, fieldPreset } from "../field-library.ts";
import { isTemplatePhoto, type TemplateDesign } from "../template-design.ts";
import { templateSearchMetadata } from "./template-search-metadata.ts";
import { tradeIndustries, tradeTemplate } from "./trades.ts";

export const industryCategories = ["Cleaning", "Automotive", "Property services", "Events and media", "Professional services", "Rental and logistics", "Pet services"] as const;
type Category = typeof industryCategories[number];
type Tier = "Free" | "Starter";
type Outcome = PricingModel["outcome"];
type Measurement = [unit: PricingUnit, rate: number, defaultValue: string];
type MarketField = { metric: Field; imperial: Field };
type FieldDefault = Field | MarketField;

type IndustryDefaults = {
  base: number;
  minimum?: number;
  outcome?: Outcome;
  allowance?: number;
  fields: FieldDefault[];
  extras: Field[];
  suggestions: PricingCapabilityId[];
  conditions?: Conditions;
};

function quantity(id: string, label: string, rate: number, value: string, unit: PricingUnit = "items", step = 1000): Field {
  return { id, label, kind: "quantity", required: true, rate, options: [],
    measure: { unit, step }, settings: { preset: "quantity", defaultValue: value } };
}

function regionalQuantity(id: string, label: string, metric: Measurement, imperial: Measurement): MarketField {
  const make = ([unit, rate, value]: Measurement) => quantity(id, label, rate, value, unit, 100);
  return { metric: make(metric), imperial: make(imperial) };
}

function choice(id: string, label: string, options: [id: string, label: string, price?: number][]): Field {
  return { id, label, kind: "select", required: true, rate: 0,
    options: options.map(([id, label, cents = 0]) => ({ id, label, cents })) };
}

function note(id: string, label: string): Field {
  return { id, label, kind: "text", required: false, rate: 0, options: [], settings: { preset: "shortText", informationOnly: true } };
}

function date(id: string, label: string): Field {
  return { id, label, kind: "date", required: false, rate: 0, options: [] };
}

function extras(id: string, label: string, price: number, details: string): Field[] {
  return [
    { id, label, kind: "checkbox", required: false, rate: price, options: [] },
    { ...note(id + "-details", details), when: { field: id, equals: true } },
  ];
}

const frequency = () => choice("frequency", "Service frequency", [["once", "One-time"], ["weekly", "Weekly"], ["monthly", "Monthly"]]);

function industry(stem: string, name: string, category: Category, title: string, plannedTier: Tier, color: string, defaults: IndustryDefaults) {
  return { id: `TPL-${stem}-001`, secondaryId: `TPL-${stem}-002`, revision: 1, name, category, title,
    plannedTier, color, description: defaults.fields.slice(0, 2).map((field) =>
      ("metric" in field ? field.metric : field).label).join(" · "), defaults };
}

// The catalogue stores fictional example amounts. Market units have their own explicit example rates.
const industryDefaults = [
  industry("AUT", "Car detailing", "Automotive", "Car detailing estimate", "Free", "#335264", {
    base: 5900, minimum: 5900, fields: [
      quantity("vehicles", "Vehicles", 3000, "1"), choice("vehicle", "Vehicle size", [["car","Sedan or hatchback"],["large","SUV or truck",2500]]),
      choice("package", "Detailing package", [["standard","Standard detail"],["full","Full detail",6500]]),
    ], extras: extras("interior","Interior shampoo",3500,"Upholstery details"), suggestions: ["PC27","PC24","PC32"],
  }),
  industry("PW", "Pressure washing", "Property services", "Driveway washing estimate", "Free", "#255480", {
    base: 6500, minimum: 8500, fields: [
      regionalQuantity("area","Surface area",["m²",350,"32"],["sq ft",35,"350"]),
      choice("surface","Surface type",[["concrete","Concrete"],["paver","Pavers",1800],["stone","Natural stone",2800]]),
    ], extras: extras("treatment","Stain pre-treatment",2500,"Stain or surface details"), suggestions: ["PC31","PC24","PC22"],
  }),
  industry("COM", "Commercial cleaning", "Cleaning", "Office cleaning estimate", "Free", "#2c5574", {
    base: 7500, outcome: "range", allowance: 5000, fields: [
      regionalQuantity("area","Floor area",["m²",120,"100"],["sq ft",12,"900"]),
      frequency(), quantity("meeting-rooms","Meeting rooms",1200,"0"),
    ], extras: extras("sanitising","Extra sanitising",4500,"High-touch or restricted areas"), suggestions: ["PC23","PC26","PC29"],
  }),
  industry("CRP", "Carpet cleaning", "Cleaning", "Carpet cleaning estimate", "Free", "#66543f", {
    base: 4500, fields: [
      quantity("rooms","Carpeted rooms",3000,"2"),
      choice("material","Carpet material",[["synthetic","Synthetic"],["wool","Wool or delicate fibre",2800]]),
      quantity("stairs","Stair flights",1800,"0"),
    ], extras: extras("stains","Stain treatment",2200,"Stain type or location"), suggestions: ["PC24","PC27","PC21"],
  }),
  industry("WIN", "Window cleaning", "Cleaning", "Residential window cleaning estimate", "Free", "#2e6281", {
    base: 4000, fields: [
      quantity("windows","Windows",700,"10"),
      choice("access","Highest storey",[["ground","Ground floor"],["second","Second storey",2500],["third","Third storey",5000]]),
      choice("panes","Pane type",[["standard","Standard"],["divided","Multi-pane",1700]]),
    ], extras: extras("screens","Screen cleaning",1800,"Screen details"), suggestions: ["PC27","PC21","PC32"],
  }),
  industry("MOVC", "Move-in/out cleaning", "Cleaning", "Move-out cleaning estimate", "Starter", "#345f4f", {
    base: 11000, outcome: "range", allowance: 8000, fields: [
      quantity("rooms","Rooms",4000,"3"),
      choice("condition","Property condition",[["empty","Empty and maintained"],["heavy","Heavy cleaning needed",6000]]),
      regionalQuantity("area","Approximate floor area",["m²",0,"90"],["sq ft",0,"950"]),
    ], extras: extras("appliances","Inside appliances",5000,"Appliances to clean"), suggestions: ["PC24","PC28","PC29"],
  }),
  industry("WASH", "Car washing", "Automotive", "Mobile car wash estimate", "Free", "#28587a", {
    base: 2500, fields: [
      quantity("vehicles","Vehicles",2500,"1"),
      choice("wash","Wash package",[["exterior","Exterior wash"],["complete","Exterior and interior",1800]]), frequency(),
    ], extras: extras("wax","Protective wax",1400,"Paint or finish details"), suggestions: ["PC23","PC21","PC24"],
  }),
  industry("CER", "Ceramic coating", "Automotive", "Ceramic coating estimate", "Starter", "#354254", {
    base: 16000, outcome: "range", allowance: 12000, fields: [
      choice("vehicle","Vehicle size",[["compact","Compact car"],["large","Large SUV or van",7000]]),
      choice("coating","Coating package",[["basic","Single layer"],["extended","Multi-layer protection",12000]]),
    ], extras: extras("prep","Paint correction",8500,"Existing paint defects"), suggestions: ["PC27","PC24","PC26"],
  }),
  industry("LAND", "Landscaping", "Property services", "Garden maintenance estimate", "Free", "#38634c", {
    base: 9500, outcome: "range", allowance: 9000, fields: [
      regionalQuantity("area","Garden area",["m²",85,"100"],["sq ft",8,"900"]),
      quantity("labour","Labour hours",5000,"2","hours",500),
      choice("materials","Materials",[["supplied","Customer supplies materials"],["standard","Include standard materials",4500]]),
    ], extras: extras("waste","Green waste removal",3500,"Waste or access details"), suggestions: ["PC29","PC26","PC23"],
  }),
  industry("LAWN", "Lawn care", "Property services", "Lawn mowing estimate", "Free", "#406439", {
    base: 2500, fields: [
      regionalQuantity("area","Lawn area",["m²",32,"100"],["sq ft",3,"900"]), frequency(),
      choice("height","Grass condition",[["maintained","Regularly maintained"],["overgrown","Overgrown",2500]]),
    ], extras: extras("edging","Edge paths and borders",1400,"Borders to edge"), suggestions: ["PC23","PC17","PC31"],
  }),
  industry("PEST", "Pest control", "Property services", "Pest inspection enquiry", "Starter", "#65533c", {
    base: 0, outcome: "manual", fields: [
      choice("pest","Type of concern",[["insects","Insects"],["rodents","Rodents"],["unknown","Unsure"]]),
      regionalQuantity("area","Approximate property area",["m²",0,"100"],["sq ft",0,"900"]), frequency(),
    ], extras: extras("urgent","Request priority inspection",0,"Availability or access details"), suggestions: ["PC23","PC17","PC14"],
  }),
  industry("PAINT", "Painting", "Property services", "Room painting estimate", "Free", "#765140", {
    base: 8000, outcome: "range", allowance: 8500, fields: [
      regionalQuantity("area","Wall area",["m²",915,"25"],["sq ft",85,"250"]),
      choice("coats","Coats",[["two","Two coats"],["three","Three coats",6500]]),
      choice("finish","Paint grade",[["standard","Standard"],["premium","Premium",4800]]),
    ], extras: extras("prep","Extra surface preparation",5500,"Condition of walls"), suggestions: ["PC31","PC28","PC29"],
  }),
  industry("FLOOR", "Flooring", "Property services", "Flooring area estimate", "Free", "#665448", {
    base: 12000, outcome: "range", allowance: 20000, fields: [
      regionalQuantity("area","Floor area",["m²",5900,"20"],["sq ft",550,"200"]),
      choice("material","Flooring material",[["laminate","Laminate"],["engineered","Engineered wood",25000]]),
      choice("waste","Material allowance",[["standard","Standard layout"],["pattern","Extra allowance for patterned layout",8000]]),
    ], extras: extras("removal","Remove existing flooring",9500,"Existing flooring material"), suggestions: ["PC31","PC25","PC29"],
  }),
  industry("FENCE", "Fencing", "Property services", "Fence installation estimate", "Starter", "#635741", {
    base: 15000, outcome: "range", allowance: 16000, fields: [
      regionalQuantity("length","Fence length",["m",7900,"9"],["ft",2400,"30"]),
      choice("material","Fence material",[["timber","Timber"],["composite","Composite",18000]]),
      quantity("gates","Gates",10000,"0"),
    ], extras: extras("removal","Remove existing fence",8500,"Fence and access details"), suggestions: ["PC29","PC26","PC31"],
  }),
  industry("HAND", "Handyman", "Property services", "Hourly handyman estimate", "Free", "#455761", {
    base: 4000, fields: [
      quantity("hours","Estimated labour hours",6500,"2","hours",500),
      choice("task","Task type",[["general","General repair"],["assembly","Assembly"],["install","Installation",2200]]),
      choice("materials","Materials",[["supplied","Customer supplies materials"],["standard","Include small materials",2000]]),
    ], extras: extras("removal","Remove old fittings",2200,"Fittings to remove"), suggestions: ["PC32","PC22","PC29"],
  }),
  industry("EVT", "Photography", "Events and media", "Photography package estimate", "Free", "#6b5845", {
    base: 25000, fields: [
      choice("package","Photography package",[["portraits","Portrait session"],["event","Event coverage",18000],["wedding","Wedding Signature",124900]]),
      quantity("hours","Extra coverage hours",7000,"0","hours",500),
      { ...quantity("wedding-hours","Extra wedding coverage hours",15000,"0","hours",500), when: { field: "package", equals: "wedding" } },
      date("date","Event date"),
    ], extras: [
      ...extras("album","Printed album",8500,"Album or cover preference"),
      { id: "wedding-album", label: "Wedding album", kind: "checkbox", required: false, rate: 20000, options: [],
        when: { field: "package", equals: "wedding" } },
    ], suggestions: ["PC17","PC18","PC24"],
    conditions: { version: 1, rules: ["hours", "album"].map((target) => ({
      id: "wedding-hide-" + target, name: "Show wedding options", when: { field: "package", operator: "eq", value: "wedding" },
      then: { action: "hide", target },
    })) },
  }),
  industry("VID", "Videography", "Events and media", "Event filming estimate", "Starter", "#435272", {
    base: 22000, outcome: "range", allowance: 12000, fields: [
      quantity("hours","Filming hours",10000,"3","hours",500),
      quantity("crew","Additional crew members",13000,"0"),
      choice("deliverable","Video deliverable",[["highlight","Highlight film"],["edited","Extended edit",17000]]), date("date","Event date"),
    ], extras: extras("subtitles","Subtitles",7500,"Subtitle language"), suggestions: ["PC29","PC26","PC32"],
  }),
  industry("CAT", "Catering", "Events and media", "Per-guest catering estimate", "Free", "#815241", {
    base: 11000, minimum: 30000, fields: [
      quantity("guests","Guests",2400,"20","people"),
      choice("menu","Menu package",[["buffet","Buffet menu"],["plated","Plated menu",12500]]),
      quantity("staff","Additional service staff",4500,"0"),
    ], extras: extras("rentals","Tableware rental",7000,"Dietary or tableware requirements"), suggestions: ["PC30","PC21","PC24"],
  }),
  industry("EVENT", "Event planning", "Events and media", "Event coordination estimate", "Starter", "#654768", {
    base: 25000, outcome: "range", allowance: 20000, fields: [
      quantity("guests","Guests",500,"40","people"),
      choice("package","Planning package",[["coordination","Day-of coordination"],["complete","Full planning",30000]]),
      quantity("hours","Extra coordination hours",4500,"0","hours",500), date("date","Event date"),
    ], extras: extras("vendors","Vendor coordination",9500,"Vendors or venues to coordinate"), suggestions: ["PC26","PC24","PC29"],
  }),
  industry("WEB", "Web design", "Professional services", "Small website estimate", "Free", "#385879", {
    base: 20000, outcome: "range", allowance: 18000, fields: [
      quantity("pages","Website pages",10000,"4"),
      choice("design","Starting design",[["existing","Based on your branding"],["bespoke","Custom art direction",24000]]),
      quantity("revisions","Extra revision rounds",6500,"0"),
    ], extras: extras("integrations","Booking integration",14500,"Booking tool already in use"), suggestions: ["PC24","PC26","PC32"],
  }),
  industry("GRAPH", "Graphic design", "Professional services", "Logo design estimate", "Free", "#714774", {
    base: 24000, fields: [
      choice("deliverables","Logo package",[["standard","Core logo files"],["identity","Logo and identity set",14000]]),
      quantity("concepts","Extra concepts",6000,"0"),
      quantity("revisions","Extra revision rounds",4000,"0"),
    ], extras: extras("rush","Express delivery",7000,"Required delivery date"), suggestions: ["PC08","PC24","PC32"],
  }),
  industry("MKT", "Digital marketing", "Professional services", "Campaign setup estimate", "Starter", "#345d68", {
    base: 28000, outcome: "range", allowance: 12000, fields: [
      choice("channel","Primary channel",[["search","Search"],["social","Social"],["multiple","Search and social",8500]]),
      quantity("months","Campaign service months",16000,"1"),
      choice("package","Campaign package",[["setup","Setup and reporting"],["creative","Include creative production",13000]]),
    ], extras: extras("tracking","Conversion tracking setup",6800,"Analytics or tracking tools"), suggestions: ["PC23","PC25","PC29"],
  }),
  industry("CONS", "Consulting", "Professional services", "Consultation estimate", "Free", "#374e68", {
    base: 3500, fields: [
      quantity("hours","Hours per initial session",12000,"1","hours",500),
      choice("service","Consultation package",[["call","Discovery consultation"],["review","Document review",8500]]),
      quantity("follow-ups","Additional sessions",9000,"0"),
    ], extras: extras("report","Written recommendation summary",5000,"Scope of the written summary"), suggestions: ["PC22","PC24","PC19"],
  }),
  industry("EQ", "Equipment rental", "Rental and logistics", "Daily equipment rental estimate", "Free", "#465b66", {
    base: 3000, fields: [
      choice("equipment","Equipment type",[["standard","Standard equipment"],["heavy","Heavy-duty equipment",5500]]),
      quantity("days","Rental days",6000,"2","days"), date("collection","Collection date"),
    ], extras: extras("delivery","Deliver equipment",4500,"Delivery location or access"), suggestions: ["PC18","PC32","PC24"],
  }),
  industry("FURN", "Furniture/party rental", "Rental and logistics", "Furniture rental estimate", "Starter", "#68594c", {
    base: 4500, fields: [
      quantity("items","Furniture items",1500,"4"), quantity("days","Rental days",2000,"1","days"),
      choice("furniture","Furniture type",[["seating","Standard seating"],["lounge","Lounge furniture",8500]]),
    ], extras: extras("setup","On-site setup",4800,"Layout or access details"), suggestions: ["PC24","PC32","PC18"],
  }),
  industry("MOVE", "Moving services", "Rental and logistics", "Local moving estimate", "Free", "#355d7a", {
    base: 11000, outcome: "range", allowance: 10000, fields: [
      quantity("hours","Moving crew hours",7500,"3","hours",500),
      regionalQuantity("distance","Entered travel distance",["km",125,"24"],["miles",200,"15"]),
      quantity("rooms","Rooms to move",0,"3"),
    ], extras: extras("packing","Packing assistance",9500,"Packing or access requirements"), suggestions: ["PC28","PC29","PC08"],
  }),
  industry("DEL", "Delivery/courier", "Rental and logistics", "Local delivery estimate", "Starter", "#345b73", {
    base: 2200, fields: [
      regionalQuantity("distance","Entered delivery distance",["km",110,"16"],["miles",170,"10"]),
      regionalQuantity("weight","Parcel weight",["kg",260,"2.5"],["lb",120,"5"]),
      quantity("stops","Additional stops",750,"0"),
    ], extras: extras("priority","Priority handling",1200,"Time window or handling instructions"), suggestions: ["PC21","PC32","PC27"],
  }),
  industry("PRINT", "Printing", "Professional services", "Standard print estimate", "Starter", "#53566e", {
    base: 2400, fields: [
      quantity("copies","Copies",45,"100"),
      choice("paper","Paper stock",[["standard","Standard paper"],["heavy","Heavyweight paper",1400]]),
      choice("colour","Print colour",[["mono","Black and white"],["full","Full colour",2400]]),
    ], extras: extras("finishing","Cutting and finishing",1500,"Finishing requirements"), suggestions: ["PC21","PC27","PC32"],
  }),
  industry("PET", "Pet grooming", "Pet services", "Pet grooming estimate", "Free", "#3d685f", {
    base: 3800, fields: [
      quantity("pets","Pets",2000,"1"),
      choice("size","Pet size",[["small","Small"],["medium","Medium",1200],["large","Large",2400]]),
      choice("coat","Coat condition",[["maintained","Maintained"],["matting","Matting",1800]]),
    ], extras: extras("nails","Nail trim",900,"Handling preferences"), suggestions: ["PC24","PC27","PC32"],
  }),
];

const byId = new Map(industryDefaults.map((entry) => [entry.id, entry]));
export const industryCatalogue = [
  { ...homeCleaningTemplate, title: "Standard home cleaning", color: homeCleaning.color,
    category: "Cleaning" as const, secondaryId: "TPL-CLN-002", plannedTier: "Free" as const,
    recommendedOutcome: "exact" as const },
  ...industryDefaults.map(({ defaults, ...metadata }) => ({
    ...metadata, recommendedOutcome: defaults.outcome ?? "exact", example: "Sample " + metadata.name.toLowerCase(),
  })),
  ...Object.entries(tradeIndustries).map(([stem, trade]) => ({
    id: `TPL-${stem}-001`, secondaryId: `TPL-${stem}-002`, revision: 1, name: trade.name,
    category: "Property services" as const, title: trade.templates[0].title, plannedTier: "Free" as const,
    color: trade.color, description: trade.templates[0].services.join(" · "),
    recommendedOutcome: trade.templates[0].outcome, example: "Sample " + trade.name.toLowerCase(),
  })),
];

const artwork: Record<Category, TemplateDesign["artwork"]> = {
  Cleaning: "cleaning", Automotive: "auto", "Property services": "property",
  "Events and media": "events", "Professional services": "studio", "Rental and logistics": "logistics", "Pet services": "pets",
};
const frames: Record<Category, [TemplateDesign["frame"], TemplateDesign["frame"]]> = {
  Cleaning: ["panel", "split"], Automotive: ["bold", "split"], "Property services": ["ledger", "bold"],
  "Events and media": ["editorial", "editorial"], "Professional services": ["ledger", "split"],
  "Rental and logistics": ["split", "ledger"], "Pet services": ["panel", "split"],
};
const layouts: Record<Category, TemplateDesign["layout"]> = {
  Cleaning: "single", Automotive: "packages", "Property services": "calculator", "Events and media": "packages",
  "Professional services": "single", "Rental and logistics": "calculator", "Pet services": "packages",
};

export const officialTemplates = industryCatalogue.flatMap((industry) => {
  const stem = industry.id.split("-")[1];
  const variant = templateVariants[stem];
  const build = (growth: boolean) => {
    const id = growth ? industry.secondaryId : industry.id;
    const wedding = id === weddingPhotographyDesign.templateId;
    const eleanor = id === eleanorLucasDesign.templateId;
    const trade = tradeTemplate(id);
    const title = eleanor ? "Eleanor & Lucas Photography" : trade?.title ?? (wedding ? "Wedding photography" : growth ? variant.title : industry.title);
    const portrait = portfolioDesigns[id];
    const design: TemplateDesign = eleanor ? eleanorLucasDesign : wedding ? weddingPhotographyDesign : { templateId: id, revision: 1, artwork: artwork[industry.category],
      frame: frames[industry.category][growth ? 1 : 0], layout: trade?.layout ?? (growth ? variant.layout : layouts[industry.category]), accent: industry.color,
      ...(portrait && { ...portrait.design, frame: "portfolio" }) };
    const photo = isTemplatePhoto(design.artwork);
    return { ...industry, id, industryId: industry.id, title, revision: design.revision,
      plannedTier: growth ? "Growth" as const : industry.plannedTier,
      recommendedOutcome: trade?.outcome ?? (growth ? variant?.outcome ?? industry.recommendedOutcome : industry.recommendedOutcome),
      description: eleanor ? "Wedding and event photography with editorial styling, coverage packages and a printed album option."
        : portrait?.summary ?? (wedding ? "Explore photography packages, extra coverage, and albums for your wedding."
        : trade?.services.join(" · ") ?? (growth ? variant.summary : industry.description)), state: "released" as const,
      search: trade?.search ?? templateSearchMetadata(id, stem, title, [
        ...industry.description.split(" · "),
        ...(growth && variant ? [variant.scope[1], variant.scope[2], variant.extra[0]] : []),
      ]),
      slug: eleanor ? "photography-package-estimate-evt-001" : title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/u, "") + "-" + id.split("-").slice(1).join("-").toLowerCase(),
      design, artworkSource: photo ? "Original InstantQuote cover generated with OpenAI image generation" : "InstantQuote CSS compositions with Lucide icons", artworkLicense: "/template-artwork-license.txt",
    };
  };
  return [build(false), build(true)];
});
const officialById = new Map(officialTemplates.map((entry) => [entry.id, entry]));

function industryQuote(id: string, country: string): Quote | undefined {
  if (id === homeCleaningTemplate.id) return structuredClone(homeCleaning);
  const entry = byId.get(id);
  if (!entry) return undefined;
  const { defaults } = entry;
  const imperial = regionalSettings(country).measurement === "imperial";
  const fields = [...defaults.fields.map((field) => "metric" in field ? imperial ? field.imperial : field.metric : field), ...defaults.extras];
  return {
    industry: entry.id, title: entry.title, business: "Sample " + entry.name.toLowerCase(),
    color: entry.color, logo: "", currency: "USD", fields: structuredClone(fields),
    pricing: { base: defaults.base, minimum: defaults.minimum ?? 0, surcharge: 0, discount: 0 },
    pricingModel: { ...standardPricing(), outcome: defaults.outcome ?? "exact", rangeAllowance: defaults.allowance ?? 0 },
    conditions: structuredClone(defaults.conditions ?? { version: 1, rules: [] }),
  };
}

export function catalogueQuote(id: string, country: string): Quote | undefined {
  const entry = officialById.get(id);
  if (!entry) return undefined;
  const trade = tradeTemplate(id);
  const configured = trade?.configure(country);
  const quote: Quote | undefined = configured ? {
    industry: id, title: entry.title, business: entry.example, color: entry.color, logo: "",
    currency: regionalSettings(country).currency ?? "USD", fields: configured.fields,
    pricing: { base: 0, minimum: configured.minimum ?? 0, surcharge: 0, discount: 0 },
    pricingModel: configured.pricingModel, conditions: configured.conditions,
  } : industryQuote(entry.industryId, country);
  if (!quote || !quote.pricingModel) return undefined;
  const design = structuredClone(entry.design);
  const experience = { privacyNotice: "Your details are shared with the business so it can respond to your enquiry.",
    confirmation: "The business will respond using the contact details you supplied.",
    disclaimer: "Final scope and availability are confirmed by the business.",
    formalTerms: "Review the confirmed scope, availability and quotation validity with the business before booking.", validityDays: 30 };
  const portrait = portfolioDesigns[id];
  const decorate = (field: Field, value?: string) => {
    const appearance = portrait?.fields?.[field.id];
    if (!appearance && value === undefined) return field;
    return { ...field, settings: { preset: fieldPreset(field), ...field.settings, ...appearance,
      defaultValue: value ?? fieldDefault(field) } };
  };
  const presentation = portrait && {
    business: portrait.business, title: portrait.title, description: portrait.description, color: design.accent,
  };
  if (trade) return { ...quote, ...presentation, design, experience: { ...experience,
    disclaimer: trade.disclaimer, confirmation: trade.confirmation,
    formalTerms: trade.disclaimer + " The business confirms scope, availability and quotation validity before any work is scheduled.",
  }, fields: quote.fields.map((field) => decorate(field)) };
  if (id === eleanorLucasDesign.templateId) {
    return { ...quote, industry: id, title: eleanorLucas.title, design, business: eleanorLucas.business,
      description: eleanorLucas.tagline, color: design.accent, branding: eleanorLucasTheme, fields: structuredClone(eleanorLucas.fields),
      pricing: { ...quote.pricing, base: 0 }, pricingModel: standardPricing(), conditions: { version: 1, rules: [] },
      experience: { ...experience, ...weddingPhotography.experience, askNotes: true } };
  }
  if (id === entry.industryId) return { ...quote, ...presentation, design, experience,
    fields: quote.fields.map((field) => decorate(field)) };
  if (id === weddingPhotographyDesign.templateId) {
    return { ...quote, industry: id, title: entry.title, design, business: weddingPhotography.business,
      description: weddingPhotography.description, color: design.accent, fields: structuredClone(weddingPhotography.fields),
      pricing: { ...quote.pricing, base: 0 }, pricingModel: { ...standardPricing(), deposit: 2500 },
      conditions: { version: 1, rules: [] }, experience: { ...experience, ...weddingPhotography.experience } };
  }

  const variant = templateVariants[id.split("-")[1]];
  const [scope, standard, extended, rate] = variant.scope;
  const [extraLabel, extraRate, followUp] = variant.extra;
  const fields = quote.fields.map((field) => decorate(field, variant.defaults?.[field.id]));
  fields.push({ id: "template-services", label: "Service options", kind: "content", rate: 0,
    required: false, options: [], settings: { preset: "heading" } },
    decorate(choice("template-scope", scope, [["standard",standard],["extended",extended,rate]])),
    ...extras("template-extra", extraLabel, extraRate, followUp).map((field) => decorate(field)));
  return { ...quote, industry: id, title: entry.title, ...presentation, design, experience, fields,
    pricing: { ...quote.pricing, base: variant.base },
    pricingModel: { ...quote.pricingModel, outcome: entry.recommendedOutcome, deposit: variant.deposit ?? quote.pricingModel.deposit,
      rangeAllowance: variant.allowance ?? quote.pricingModel.rangeAllowance },
  };
}

export function industryRecommendations(id: string) {
  const industry = officialById.get(id)?.industryId ?? id;
  const stem = industry.split("-")[1];
  if (Object.hasOwn(tradeIndustries, stem)) return tradeIndustries[stem].suggestions;
  return industry === homeCleaningTemplate.id ? ["PC23", "PC24", "PC20"] as const : byId.get(industry)?.defaults.suggestions ?? [];
}
