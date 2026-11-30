import type { Conditions, Match } from "../condition-rules.ts";
import { regionalSettings } from "../markets.ts";
import type { PricingCapabilityId } from "../pricing-capabilities.ts";
import { standardPricing, type PriceCondition, type PriceRule, type PricingModel, type PricingUnit } from "../pricing-model.ts";
import type { CustomerExperience } from "../quote-experience.ts";
import type { Field } from "../quote.ts";

type MarketRate = [USD: number, GBP: number, AUD: number, INR: number, AED: number, EUR: number];
const rateMarkets: Record<string, number> = { US: 0, GB: 1, AU: 2, IN: 3, AE: 4, DE: 5, FR: 5 };
// Separate fictional local selling amounts in minor units. EUR is for synthetic checks only.
const amount = (country: string, rates: MarketRate) => rates[rateMarkets[country] ?? 0];
type OptionSeed = [id: string, label: string, cents?: number];
type TradeConfig = { fields: Field[]; pricingModel: PricingModel; conditions: Conditions; minimum?: number };
type SearchMetadata = { version: 1; normalizedName: string; aliases: readonly string[]; services: readonly string[]; related: readonly string[] };
type TradeTemplate = {
  title: string; layout: NonNullable<CustomerExperience["layout"]>; outcome: PricingModel["outcome"];
  configure: (country: string) => TradeConfig; services: readonly string[]; disclaimer: string; confirmation: string;
};
type TradeIndustry = {
  name: string; color: string; aliases: readonly string[]; related: readonly string[];
  suggestions: readonly PricingCapabilityId[]; templates: readonly [TradeTemplate, TradeTemplate];
};

function choice(id: string, label: string, entries: OptionSeed[], defaultValue = entries[0][0], when?: PriceCondition): Field {
  return { id, label, kind: "select", rate: 0, required: true,
    options: entries.map(([id, label, cents = 0]) => ({ id, label, cents })),
    settings: { preset: "single", presentation: "cards", defaultValue }, ...(when && { when }) };
}
function quantity(id: string, label: string, rate: number, defaultValue: string, bounds: [min: number, max: number], options: {
  unit?: PricingUnit; step?: number; when?: PriceCondition; optional?: boolean;
} = {}): Field {
  const { unit = "items", step = 1000, when, optional = false } = options;
  return { id, label, kind: "quantity", rate, required: !optional, options: [], measure: { unit, step },
    settings: { preset: "quantity", defaultValue, minimum: bounds[0] * 1000, maximum: bounds[1] * 1000 }, ...(when && { when }) };
}
function extra(id: string, label: string, rate: number, when?: PriceCondition): Field {
  return { id, label, kind: "checkbox", rate, required: false, options: [], ...(when && { when }) };
}
function detail(id: string, label: string, preset: "address" | "longText" = "longText"): Field {
  return { id, label, kind: "text", rate: 0, required: false, options: [], settings: { preset, informationOnly: true } };
}
function preferredDate(): Field {
  return { id: "preferred-date", label: "Preferred visit date", kind: "date", rate: 0, required: false, options: [],
    settings: { preset: "date", informationOnly: true, description: "A preferred date helps the business respond. It does not reserve a visit." } };
}
const access = (label = "Site access") => choice("access", label, [
  ["clear", "Standard access"], ["restricted", "Restricted access or unsure"],
]);
const confirmed = { field: "scope", equals: "known" } as const;
const scope = (known: string, unknown: string) => choice("scope", "How much is known about the job?", [
  ["known", known], ["unknown", unknown],
]);
const equals = (field: string, value: string | boolean): Match => ({ field, operator: "eq", value });
const manual = (when: Match): Conditions["rules"][number] => ({
  id: "review-scope", name: "Review uncertain scope", when, then: { action: "outcome", outcome: "manual" },
});
const hideWhenUnknown = (...targets: string[]): Conditions["rules"] => targets.map((target) => ({
  id: "hide-unknown-" + target, name: "Skip " + target + " for unknown scope",
  when: equals("scope", "unknown"), then: { action: "hide", target },
}));
const charge = (id: string, name: string, value: number, when: PriceCondition, quantityField?: string): PriceRule => ({
  id, name, direction: "charge", mode: quantityField ? "units" : "fixed", value, when, taxable: true,
  ...(quantityField && { quantityField }),
});
function config(fields: Field[], rules: Conditions["rules"] = [], pricing: Partial<PricingModel> = {}, minimum?: number): TradeConfig {
  return { fields, pricingModel: { ...standardPricing(), ...pricing }, conditions: { version: 1, rules },
    ...(minimum && { minimum }) };
}

export const tradeIndustries: Record<string, TradeIndustry> = {
  JUNK: {
    name: "Junk removal", color: "#38624e",
    aliases: ["rubbish removal", "waste clearance", "trash haul", "furniture disposal", "house clearance", "office clearance", "bulky waste", "garage cleanout", "haul away"],
    related: ["TPL-MOVE-001", "TPL-COM-001"], suggestions: ["PC11", "PC07", "PC29"],
    templates: [{
      title: "Household junk removal", layout: "packages", outcome: "exact",
      services: ["Load-size estimates", "Single bulky item", "Permitted furniture pickup"],
      disclaimer: "Standard estimates cover permitted furniture and household items with accessible pickup. Restricted or unknown material needs review.",
      confirmation: "The removal team will review the items and pickup access before arranging collection.",
      configure(country) {
        const load = { field: "method", equals: "load" } as const;
        const permitted = { field: "method", equals: "item" } as const;
        return config([
          choice("method", "How should we price the pickup?", [["load", "By load size"], ["item", "By bulky item"], ["review", "Unknown or restricted items"]]),
          choice("load-size", "Load size", [
            ["quarter", "Quarter load", amount(country, [9500, 7500, 13500, 490000, 31000, 8900])],
            ["half", "Half load", amount(country, [16000, 12500, 22000, 780000, 45000, 14500])],
            ["full", "Full load", amount(country, [29000, 22500, 39500, 1350000, 79000, 25500])],
          ], "half", load),
          quantity("bulky-items", "Permitted bulky items", amount(country, [6500, 5500, 9200, 315000, 19000, 5700]), "1", [1, 8], { when: permitted }),
          choice("item-type", "Type of bulky item", [["furniture", "Furniture"], ["appliance", "Permitted appliance"]], "furniture", permitted),
          extra("additional-item", "One permitted item outside the load", amount(country, [3500, 2800, 4200, 170000, 9500, 3000]), load),
          access("Pickup access"), detail("service-address", "Pickup address or area", "address"),
        ], [manual({ match: "any", terms: [equals("method", "review"), equals("access", "restricted")] })], {},
        amount(country, [6500, 5500, 9200, 315000, 19000, 5700]));
      },
    }, {
      title: "Commercial junk removal", layout: "steps", outcome: "exact",
      services: ["Office clearance", "Desks and cabinets", "Labour and permitted disposal"],
      disclaimer: "An itemized scope assumes permitted items and agreed access. Unknown or restricted waste requires review.",
      confirmation: "The clearance team will confirm the item list, access and disposal arrangements before scheduling.",
      configure(country) {
        return config([
          choice("scope", "Clearance scope", [["itemized", "Fully itemized clearance"], ["estimated", "Estimated item counts"], ["unknown", "Unknown or restricted items"]]),
          quantity("desks", "Permitted desks", amount(country, [3000, 2500, 4200, 155000, 9500, 2900]), "4", [0, 60]),
          quantity("cabinets", "Permitted cabinets", amount(country, [4500, 3700, 6300, 210000, 13500, 4100]), "2", [0, 60]),
          quantity("labour", "Additional clearance labour", amount(country, [5000, 4100, 6900, 230000, 14800, 4700]), "2", [0, 40], { unit: "hours", step: 500 }),
          choice("handling", "Handling and disposal", [["included", "No separate disposal charge"], ["charge", "Disposal fee applies once", amount(country, [4000, 3400, 5800, 190000, 12000, 3800])]]),
          access("Loading and lift access"), detail("service-address", "Site address or area", "address"),
          detail("job-notes", "Loading windows or floor access"),
        ], [
          manual({ match: "any", terms: [equals("scope", "unknown"), equals("scope", "estimated"), equals("access", "restricted"),
            { match: "all", terms: [equals("desks", "0"), equals("cabinets", "0")] }] }),
          ...hideWhenUnknown("desks", "cabinets", "labour", "handling"),
        ]);
      },
    }],
  },
  HVAC: {
    name: "HVAC", color: "#305779",
    aliases: ["aircon", "air conditioning", "AC service", "AC repair", "air conditioner", "heating and cooling", "heat pump", "furnace", "split AC", "ducted AC", "ventilation", "maintenance"],
    related: ["TPL-ELEC-001", "TPL-PLUMB-001", "TPL-HAND-001"], suggestions: ["PC23", "PC24", "PC27"],
    templates: [{
      title: "AC servicing estimate", layout: "packages", outcome: "exact",
      services: ["Routine unit service", "Deep cleaning", "Replacement filters"],
      disclaimer: "Routine service pricing assumes accessible equipment and no fault diagnosis. A preferred date is a request.",
      confirmation: "The service team will confirm the equipment, parts and availability before arranging a visit.",
      configure(country) {
        return config([
          scope("Routine planned service", "Unknown issue or fault"),
          choice("unit-type", "Unit type", [["split", "Wall-mounted split system"], ["ducted", "Ducted system"], ["pump", "Heat pump"]], "split", confirmed),
          quantity("units", "Units to service", amount(country, [8000, 6700, 12800, 170000, 24000, 7600]), "2", [1, 20], { when: confirmed }),
          choice("service", "Service package", [
            ["routine", "Routine service, cleaning and filter check"], ["deep", "Include deep cleaning", amount(country, [5500, 4500, 8200, 130000, 16500, 5000])],
          ], "routine", confirmed),
          extra("filter", "Add one replacement filter per unit", 0, confirmed),
          choice("frequency", "Maintenance preference", [["once", "One visit"], ["periodic", "Discuss periodic maintenance"]], "once", confirmed),
          preferredDate(), detail("service-address", "Service address or area", "address"),
        ], [manual(equals("scope", "unknown"))], {
          rules: [charge("replacement-filter", "Replacement filters", amount(country, [1500, 1300, 2200, 45000, 4300, 1400]), { field: "filter", equals: true }, "units")],
        });
      },
    }, {
      title: "HVAC installation estimate", layout: "steps", outcome: "range",
      services: ["New installation", "System replacement", "Removal and accessories"],
      disclaimer: "Capacity choices are business-defined equipment categories. Site suitability and final scope require confirmation.",
      confirmation: "The installation team will confirm equipment, existing infrastructure and access before issuing a quotation.",
      configure(country) {
        return config([
          choice("scope", "Site details", [["estimate", "Scope known for a budget range"], ["validated", "Standard scope already assessed"], ["unknown", "Site or equipment unknown"]]),
          choice("system", "System type", [["split", "Split system"], ["ducted", "Ducted system"], ["pump", "Heat pump"]]),
          choice("capacity", "Business-defined equipment category", [["standard", "Standard equipment allowance"], ["large", "Larger equipment allowance"]]),
          quantity("units", "Equipment and installation units", amount(country, [90000, 76000, 132000, 3500000, 310000, 86000]), "2", [1, 20]),
          choice("installation", "Installation scope", [["new", "New installation"], ["replacement", "Replace existing equipment"]]),
          choice("complexity", "Installation access", [["standard", "Standard accessible installation"], ["variable", "Access or infrastructure needs review"]]),
          extra("removal", "Remove existing equipment once", amount(country, [10000, 8500, 15000, 430000, 35000, 9800]), { field: "installation", equals: "replacement" }),
          extra("accessories", "Include standard mounting accessories", amount(country, [7500, 6400, 10600, 285000, 22000, 6900])),
          detail("job-notes", "Existing equipment and access"), detail("service-address", "Site address or area", "address"),
        ], [
          manual(equals("scope", "unknown")),
          { ...manual(equals("complexity", "variable")), id: "review-access" },
          { id: "assessed-install", name: "Price assessed standard installation", when: { match: "all", terms: [equals("scope", "validated"), equals("complexity", "standard")] }, then: { action: "outcome", outcome: "exact" } },
          ...hideWhenUnknown("system", "capacity", "units", "installation", "accessories"),
        ], { outcome: "range", rangeAllowance: amount(country, [60000, 51000, 90000, 2200000, 205000, 57000]),
          rules: [
            charge("install-labour", "Assessed installation labour per unit", amount(country, [25000, 22000, 36500, 850000, 84000, 23500]), { field: "scope", equals: "validated" }, "units"),
            charge("budget-labour", "Budget installation labour per unit", amount(country, [20000, 17500, 29000, 720000, 68000, 18900]), { field: "scope", equals: "estimate" }, "units"),
            charge("equipment-allowance", "Larger equipment allowance per unit", amount(country, [15000, 13000, 22500, 550000, 51000, 13800]), { field: "capacity", equals: "large" }, "units"),
          ],
        });
      },
    }],
  },
  PLUMB: {
    name: "Plumbing", color: "#1c6575",
    aliases: ["plumber", "pipe repair", "drain cleaning", "blocked drain", "tap repair", "faucet", "toilet", "sink installation", "water heater", "leak repair"],
    related: ["TPL-HAND-001", "TPL-HVAC-001"], suggestions: ["PC07", "PC14", "PC29"],
    templates: [{
      title: "Plumbing service estimate", layout: "packages", outcome: "exact",
      services: ["Drain clearing", "Fixture replacement", "Standard service call"],
      disclaimer: "Routine pricing covers the selected known task. Unspecified leaks and faults require business review.",
      confirmation: "The plumbing team will review the task and contact you about scope and availability.",
      configure(country) {
        const fitting = country === "US" ? "faucet" : "tap";
        return config([
          scope("I know the routine task", "Unspecified leak or fault"),
          choice("task", "Routine task", [["fixture", "Routine fixture replacement"], ["drain", "Standard drain clearing"], ["service", "Known service visit"]], "fixture", confirmed),
          quantity("fixtures", "Fixtures or service points", amount(country, [7000, 5900, 10500, 190000, 20500, 6600]), "2", [1, 20], { when: confirmed }),
          choice("visit", "Call-out fee", [["included", "Already included in the service"], ["separate", "Add a single call-out fee",
            amount(country, [3500, 3000, 5600, 85000, 9500, 3300])]], "included", confirmed),
          extra("supply", "Include standard " + fitting + " connector kit", amount(country, [2200, 1800, 3200, 65000, 6500, 2000]), { field: "task", equals: "fixture" }),
          detail("job-notes", "Observed issue or known fixture details"),
          detail("service-address", "Service address or area", "address"),
        ], [manual(equals("scope", "unknown"))]);
      },
    }, {
      title: "Plumbing installation estimate", layout: "steps", outcome: "exact",
      services: ["Fixture installation", "Pipe and materials", "Labour and fixture removal"],
      disclaimer: "The estimate covers the selected standard installation and listed materials. Hidden conditions and unknown faults require review.",
      confirmation: "The installer will review the supplied materials, access and any removal requirements.",
      configure(country) {
        const ownerSupplies = { field: "supplier", equals: "business" } as const;
        const imperial = regionalSettings(country).measurement === "imperial";
        return config([
          scope("Standard scope is known", "Site or hidden conditions uncertain"),
          choice("fixture", "Installation scope", [["sink", "Sink and comparable fittings"], ["toilet", "Toilet installation"], ["utility", "Utility fixture"]], "sink", confirmed),
          quantity("fixtures", "Fixtures to install", 0, "2", [1, 40], { when: confirmed }),
          choice("supplier", "Who supplies the new fixtures?", [["business", "Include the business’s fixtures"], ["customer", "Customer supplies fixtures"]], "business", confirmed),
          choice("material", "Pipe allowance", [["none", "No supplied pipe allowance"], ["standard", "Standard pipe supplied by business"], ["premium", "Upgraded pipe supplied by business"]], "none", confirmed),
          quantity("length", "Entered pipe length", 0, "0", [0, 200], { unit: imperial ? "ft" : "m", step: 500, when: confirmed }),
          quantity("labour", "Installation labour", amount(country, [6000, 4900, 9600, 145000, 16700, 5700]), "3", [1, 80], { unit: "hours", step: 500, when: confirmed }),
          extra("removal", "Remove old fixtures once", amount(country, [3000, 2500, 4500, 95000, 9000, 2700]), confirmed),
          access(), detail("job-notes", "Access and existing fixture details"), detail("service-address", "Service address or area", "address"),
        ], [manual({ match: "any", terms: [equals("scope", "unknown"), equals("access", "restricted")] })], { rules: [
          charge("supplied-fixtures", "Business-supplied fixtures", amount(country, [12000, 9600, 18500, 350000, 36500, 11300]), ownerSupplies, "fixtures"),
          charge("standard-pipe", "Standard pipe", amount(country, imperial ? [400, 350, 650, 12000, 950, 380] : [1300, 1000, 1900, 35000, 3000, 1150]), { field: "material", equals: "standard" }, "length"),
          charge("upgraded-pipe", "Upgraded pipe", amount(country, imperial ? [700, 590, 1000, 19000, 1750, 650] : [2300, 1800, 3100, 55000, 5200, 2000]), { field: "material", equals: "premium" }, "length"),
        ] });
      },
    }],
  },
  ELEC: {
    name: "Electrical services", color: "#3452a0",
    aliases: ["electrician", "electrical contractor", "electrical installation", "lighting installation", "light fitting", "socket", "outlet", "switch", "wiring", "rewiring", "circuit", "electrical repair"],
    related: ["TPL-HAND-001", "TPL-HVAC-001"], suggestions: ["PC14", "PC29", "PC28"],
    templates: [{
      title: "Electrical service estimate", layout: "packages", outcome: "exact",
      services: ["Routine fittings", "Lighting and switches", "Standard service visit"],
      disclaimer: "Standard estimates cover defined routine tasks only. Faults or hazardous work require professional review.",
      confirmation: "The business will review the described work and contact you about next steps.",
      configure(country) {
        const socket = country === "US" ? "outlet" : "socket";
        return config([
          scope("Known routine fixture work", "Fault, unknown work or safety concern"),
          choice("task", "Type of work", [["light", "Light fitting"], ["socket", "Routine " + socket + " fitting"], ["switch", "Switch fitting"]], "light", confirmed),
          quantity("fittings", "Fittings", amount(country, [4500, 3700, 7100, 120000, 13000, 4200]), "3", [1, 24], { when: confirmed }),
          choice("visit", "Service visit", [["included", "Visit included"], ["separate", "Add a single service visit charge",
            amount(country, [2500, 2100, 3800, 75000, 7500, 2400])]], "included", confirmed),
          extra("removal", "Remove old fittings", amount(country, [1800, 1500, 2800, 48000, 5400, 1600]), confirmed),
          access(), detail("service-address", "Service address or area", "address"),
        ], [manual({ match: "any", terms: [equals("scope", "unknown"), equals("access", "restricted")] })]);
      },
    }, {
      title: "Electrical installation estimate", layout: "steps", outcome: "range",
      services: ["Multi-fixture installation", "Installation labour", "Materials and fitting removal"],
      disclaimer: "Estimates cover high-level installation scope. A qualified business must confirm site conditions and suitability.",
      confirmation: "The contractor will review the installation scope and confirm any assessment needed.",
      configure(country) {
        return config([
          choice("scope", "Installation scope", [["estimated", "Known scope for a budget range"], ["validated", "Assessed standard installation"], ["unknown", "System needs assessment"]]),
          choice("system", "Fittings and circuits", [["lighting", "Lighting fixtures"], ["fittings", "Fixtures and fittings"], ["circuits", "Discuss circuit scope"]]),
          quantity("fixtures", "Primary fixtures", amount(country, [4000, 3400, 6250, 115000, 12000, 3800]), "6", [0, 80]),
          quantity("additional-fixtures", "Additional fixture group", amount(country, [4000, 3400, 6250, 115000, 12000, 3800]), "0", [0, 80]),
          quantity("labour", "Installation labour", amount(country, [7500, 6200, 11500, 180000, 21000, 7100]), "4", [1, 100], { unit: "hours", step: 500 }),
          choice("materials", "Materials", [["included", "Already included or customer supplied"], ["separate", "Add one materials allowance",
            amount(country, [6000, 5200, 8900, 155000, 17500, 5700])]]),
          extra("removal", "Remove existing fittings once", amount(country, [4500, 3800, 6900, 125000, 14000, 4200])),
          access(), detail("job-notes", "Existing system and access notes"),
          detail("service-address", "Installation address or area", "address"),
        ], [
          manual(equals("scope", "unknown")),
          { ...manual(equals("access", "restricted")), id: "review-access" },
          { ...manual(equals("system", "circuits")), id: "review-circuits" },
          { id: "assessed-electrical", name: "Price assessed installation", when: { match: "all", terms: [equals("scope", "validated"),
            equals("access", "clear"), equals("system", "lighting")] }, then: { action: "outcome", outcome: "exact" } },
          ...hideWhenUnknown("fixtures", "additional-fixtures", "labour", "materials", "removal"),
        ], { outcome: "range", rangeAllowance: amount(country, [12000, 9500, 18000, 360000, 35500, 11300]) });
      },
    }],
  },
  ROOF: {
    name: "Roofing", color: "#49586c",
    aliases: ["roofer", "roof repair", "roof leak", "roof replacement", "re-roof", "roof tiles", "shingle", "metal roof", "flat roof"],
    related: [], suggestions: ["PC14", "PC19", "PC29"],
    templates: [{
      title: "Roof repair enquiry", layout: "steps", outcome: "manual",
      services: ["Repair assessment", "Leak enquiry", "Inspection request"],
      disclaimer: "Estimates require professional assessment. Use details you already know from a safe location.",
      confirmation: "The roofing team will review the issue and contact you about whether an assessment is appropriate.",
      configure(country) {
        const imperial = regionalSettings(country).measurement === "imperial";
        return config([
          choice("roof-type", "Roof type", [["shingle", "Shingle or tile"], ["metal", "Metal"], ["flat", "Flat roof"], ["unknown", "Not sure"]]),
          choice("problem", "Observed issue", [["leak", "Leak or water marks"], ["damage", "Missing or damaged covering"], ["other", "Other or unknown issue"]]),
          quantity("approx-area", imperial ? "Approximate area in 100 sq ft blocks" : "Approximate area in 10 m² blocks", 0, "", [0, 120],
            { step: 100, optional: true }),
          choice("storeys", "Building height", [["one", "One storey"], ["two", "Two storeys"], ["more", "Higher or not sure"]]),
          choice("urgency", "How soon do you need a reply?", [["planned", "When available"], ["soon", "Request a prompt review"]]),
          extra("inspection", "Ask about an on-site inspection", 0),
          detail("job-notes", "What you can safely observe"), detail("service-address", "Property address or area", "address"),
        ], [], { outcome: "manual" });
      },
    }, {
      title: "Roof replacement estimate", layout: "steps", outcome: "range",
      services: ["Measured replacement", "Material grade", "Tear-off and disposal"],
      disclaimer: "Use professionally supplied roof measurements only. The range assumes the selected scope and standard access.",
      confirmation: "The contractor will review measurements, material, access and removal before issuing a quotation.",
      configure(country) {
        const imperial = regionalSettings(country).measurement === "imperial";
        return config([
          choice("scope", "Measurement and site status", [["budget", "Measurements ready for budget range"], ["validated", "Standard scope professionally assessed"], ["unknown", "Area or existing condition unknown"]]),
          quantity("area", imperial ? "Measured area in 100 sq ft blocks" : "Measured area in 10 m² blocks",
            amount(country, imperial ? [40000, 31000, 57000, 1550000, 125000, 36500] : [43000, 35000, 63500, 1750000, 142000, 40900]),
            "10", [0.1, 150], { step: 100 }),
          choice("material", "Roofing material grade", [["standard", "Standard roof covering"], ["premium", "Premium covering allowance"]]),
          extra("removal", "Include tear-off per area block", 0),
          extra("disposal", "Separate disposal charge once", amount(country, [20000, 16500, 31000, 850000, 72500, 19000]), { field: "removal", equals: true }),
          access(),
          detail("job-notes", "Known roof condition and access"),
          detail("service-address", "Property address or area", "address"),
        ], [
          manual(equals("scope", "unknown")),
          { ...manual(equals("access", "restricted")), id: "review-access" },
          { id: "assessed-roof", name: "Price assessed roof replacement", when: { match: "all", terms: [equals("scope", "validated"), equals("access", "clear")] }, then: { action: "outcome", outcome: "exact" } },
          ...hideWhenUnknown("area", "material", "removal"),
        ], { outcome: "range", rangeAllowance: amount(country, [100000, 85000, 155000, 3800000, 340000, 94000]), rules: [
          charge("roof-removal", "Tear-off per measured block", amount(country, imperial ? [10000, 8200, 14500, 395000, 33000, 9400]
            : [10800, 9100, 16500, 460000, 36500, 10200]), { field: "removal", equals: true }, "area"),
          charge("roof-material", "Premium covering per measured block", amount(country, [6500, 5500, 9500, 290000, 24000, 6200]), { field: "material", equals: "premium" }, "area"),
          charge("surveyed-budget", "Indicative project allowance", amount(country, [80000, 65000, 115000, 3250000, 245000, 75000]), { field: "scope", equals: "budget" }),
        ] });
      },
    }],
  },
};

export function tradeTemplate(id: string): (TradeTemplate & { search: SearchMetadata }) | undefined {
  const match = /^TPL-(JUNK|HVAC|PLUMB|ELEC|ROOF)-(001|002)$/.exec(id);
  if (!match) return;
  const industry = tradeIndustries[match[1]];
  const template = industry.templates[match[2] === "001" ? 0 : 1];
  return { ...template, search: { version: 1, normalizedName: template.title.toLowerCase(),
    aliases: industry.aliases.map((alias) => alias.toLowerCase()), services: template.services, related: industry.related } };
}
