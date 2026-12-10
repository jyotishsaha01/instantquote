import { homeCleaningTemplate } from "./industry-configs/home-cleaning.ts";
import { catalogueQuote, officialTemplates } from "./industry-configs/catalogue.ts";
import { quoteCurrencyChange, type Currency, type Field, type Quote } from "./quote.ts";

const quantity = (id: string, label: string, rate: number): Field =>
  ({ id, label, rate, kind: "quantity", required: true, options: [] });
const extra = (id: string, label: string, rate: number): Field =>
  ({ id, label, rate, kind: "checkbox", required: false, options: [] });

const legacyTemplates = [
  { id: "cleaning", name: "Home cleaning", example: "Evergreen Cleaning Co.", title: "Home cleaning estimate",
    description: "Price by room count, service type and optional extras.", base: 5000, minimum: 6000, fields: [
      quantity("rooms", "Bedrooms", 2500),
      { id: "service", label: "Service type", kind: "select", required: true, rate: 0, options: [
        { id: "regular", label: "Standard clean", cents: 0 },
        { id: "deep", label: "Deep clean", cents: 4500 },
      ] } satisfies Field,
      extra("oven", "Oven cleaning", 3000),
    ] },
  { id: "detailing", name: "Car detailing", example: "Juniper Auto Studio", title: "Car detailing estimate",
    description: "Build packages around vehicle size, quantity and add-ons.", base: 5900, minimum: 5900, fields: [
      quantity("vehicles", "Vehicles", 3000),
      { id: "vehicle", label: "Vehicle size", kind: "select", required: true, rate: 0, options: [
        { id: "car", label: "Sedan or hatchback", cents: 0 },
        { id: "large", label: "SUV or truck", cents: 2500 },
      ] } satisfies Field,
      extra("interior", "Interior shampoo", 3500),
    ] },
  { id: "washing", name: "Pressure washing", example: "Clearstone Exterior Care", title: "Exterior cleaning estimate",
    description: "Quote by surface area and simplify common add-ons.", base: 6500, minimum: 8500, fields: [
      quantity("area", "Surface area (m²)", 350),
      { id: "surface", label: "Surface type", kind: "select", required: true, rate: 0, options: [
        { id: "concrete", label: "Concrete", cents: 0 },
        { id: "paver", label: "Pavers", cents: 1800 },
      ] } satisfies Field,
      extra("treatment", "Stain pre-treatment", 2500),
    ] },
];

export const templates = officialTemplates.filter(({ id, industryId }) => id === industryId);
export { officialTemplates };
const templateAliases: Readonly<Record<string, string>> = {
  cleaning: homeCleaningTemplate.id,
  detailing: "TPL-AUT-001",
  washing: "TPL-PW-001",
};

export function templateFor(industry?: string) {
  const key = industry && Object.hasOwn(templateAliases, industry) ? templateAliases[industry] : industry;
  return officialTemplates.find(({ id, slug }) => id === key || slug === key);
}

export function fromTemplate(industry: string, country = "US"): Quote {
  const id = Object.hasOwn(templateAliases, industry) ? industry : templateFor(industry)?.id ?? industry;
  const official = catalogueQuote(id, country);
  if (official) return official;
  const template = legacyTemplates.find((item) => item.id === industry) ?? legacyTemplates[0];
  return {
    industry: template.id, title: template.title, business: template.example, color: "#225642", logo: "",
    currency: "USD", fields: structuredClone(template.fields),
    pricing: { base: template.base, minimum: template.minimum, surcharge: 0, discount: 0 },
  };
}

export function fromTemplateWithConditions(industry: string, currency: Currency = "USD", country = "US"): Quote {
  const quote = fromTemplate(industry, country);
  if (quote.design) {
    return currency === quote.currency ? quote : { ...quote, ...quoteCurrencyChange(quote, currency) };
  }
  const id = quote.industry as "cleaning" | "detailing" | "washing";
  const followUps: Record<typeof id, Field> = {
    cleaning: { id: "oven-details", label: "Oven details (optional)", kind: "text", required: false, rate: 0, options: [],
      settings: { preset: "shortText", placeholder: "For example, double oven" } },
    detailing: { id: "finish-option", label: "Finish preference (optional)", kind: "select", required: false, rate: 0,
      settings: { preset: "dropdown", informationOnly: true }, options: [
        { id: "no-preference", label: "No preference", cents: 0 },
        { id: "compact", label: "Compact vehicle finish", cents: 0 },
        { id: "large-fit", label: "Large vehicle finish", cents: 0 },
      ] },
    washing: { id: "paver-details", label: "Paver details (optional)", kind: "text", required: false, rate: 0, options: [],
      settings: { preset: "shortText", placeholder: "For example, sealed stone" } },
  };
  return { ...quote, fields: [...quote.fields, followUps[id]], conditions: { version: 1, template: { id, followUps: true }, rules: [] } };
}
