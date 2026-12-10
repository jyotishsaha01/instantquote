import { standardPricing } from "../pricing-model.ts";
import type { Quote } from "../quote.ts";

export const homeCleaningTemplate = {
  id: "TPL-CLN-001",
  revision: 1,
  name: "Home cleaning",
  description: "Price by bedrooms, bathrooms, cleaning type and optional extras.",
  example: "Evergreen Cleaning Co.",
} as const;

// Fictional sample rates in USD minor units. Fresh drafts receive independent copies.
export const homeCleaning: Quote = {
  industry: homeCleaningTemplate.id,
  title: "Home cleaning estimate",
  business: homeCleaningTemplate.example,
  color: "#247868",
  logo: "",
  currency: "USD",
  pricing: { base: 5000, minimum: 10000, surcharge: 0, discount: 0 },
  pricingModel: {
    ...standardPricing(),
    rules: [{
      id: "PC10-weekly-cleaning",
      name: "Weekly cleaning discount",
      direction: "discount",
      mode: "percent",
      value: 1500,
      when: { field: "frequency", equals: "weekly" },
    }],
  },
  conditions: { version: 1, rules: [] },
  fields: [
    { id: "bedrooms", label: "Bedrooms", kind: "quantity", required: true, rate: 2500, options: [],
      settings: { preset: "quantity", defaultValue: "2" } },
    { id: "bathrooms", label: "Bathrooms", kind: "quantity", required: true, rate: 2000, options: [] },
    { id: "cleaning_type", label: "Cleaning type", kind: "select", required: true, rate: 0,
      options: [
        { id: "standard", label: "Standard clean", cents: 0 },
        { id: "deep", label: "Deep clean", cents: 4500 },
      ] },
    { id: "frequency", label: "Cleaning frequency", kind: "select", required: true, rate: 0,
      options: [
        { id: "one_time", label: "One-time", cents: 0 },
        { id: "weekly", label: "Weekly", cents: 0 },
        { id: "fortnightly", label: "Every two weeks", cents: 0 },
        { id: "monthly", label: "Monthly", cents: 0 },
      ] },
    { id: "oven_cleaning", label: "Oven cleaning", kind: "checkbox", required: false, rate: 3000, options: [] },
    { id: "oven_details", label: "Oven details (optional)", kind: "text", required: false, rate: 0, options: [],
      when: { field: "oven_cleaning", equals: true },
      settings: { preset: "shortText", placeholder: "For example, double oven" } },
    { id: "window_cleaning", label: "Window cleaning", kind: "checkbox", required: false, rate: 4000, options: [] },
  ],
};
