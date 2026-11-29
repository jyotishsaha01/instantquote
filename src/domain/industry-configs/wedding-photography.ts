import type { CustomerExperience } from "../quote-experience.ts";
import type { Field } from "../quote.ts";
import type { TemplateDesign } from "../template-design.ts";

export const weddingPhotographyDesign = {
  templateId: "TPL-EVT-002", revision: 2, artwork: "wedding-colonnade",
  frame: "portfolio", layout: "packages", accent: "#725434",
} satisfies TemplateDesign;

const heading = (id: string, label: string): Field => ({
  id, label, kind: "content", rate: 0, required: false, options: [], settings: { preset: "heading" },
});

const extra = (id: string, label: string, rate: number, description: string): Field => ({
  id, label, kind: "checkbox", rate, required: false, options: [], settings: { preset: "checkbox", description },
});

export const weddingPhotography = {
  business: "Everlasting & Light",
  description: "Choose your coverage, add the details that matter, and see your estimate as you go.",
  fields: [
    {
      id: "package", label: "Photography packages", kind: "select", rate: 0, required: true,
      settings: { preset: "package", defaultValue: "wedding" },
      options: [
        { id: "essential", label: "Essential", cents: 79900, description: "4 hours · 1 photographer · 200 edited photos" },
        { id: "wedding", label: "Signature", cents: 149900, description: "8 hours · 1 photographer · 500 edited photos" },
        { id: "luxury", label: "Luxury", cents: 249900, description: "12 hours · 2 photographers · 800 edited photos" },
      ],
    },
    heading("wedding-details", "Your wedding details"),
    { id: "date", label: "Wedding date (optional)", kind: "date", required: false, rate: 0, options: [],
      settings: { preset: "date", width: "half" } },
    { id: "wedding-venue", label: "Venue or city (optional)", kind: "text", required: false, rate: 0, options: [],
      settings: { preset: "shortText", width: "half", placeholder: "For example, a garden venue", informationOnly: true } },
    { id: "wedding-hours", label: "Extra coverage", kind: "quantity", rate: 15000, required: true, options: [],
      measure: { unit: "hours", step: 1000 },
      settings: { preset: "quantity", presentation: "stepper", defaultValue: "0", maximum: 8000, width: "half" } },
    heading("wedding-extras", "Personalize your coverage"),
    extra("wedding-film", "Wedding film", 65000, "A short film of the ceremony and celebration."),
    extra("wedding-drone", "Drone footage", 25000, "Subject to venue permission and conditions."),
    { id: "wedding-drone-details", label: "Drone or venue restrictions (optional)", kind: "text", rate: 0, required: false,
      options: [], when: { field: "wedding-drone", equals: true }, settings: { preset: "shortText", informationOnly: true } },
    extra("wedding-album", "Wedding album", 20000, "A printed album of your favourite photographs."),
    extra("wedding-pre-session", "Pre-wedding session", 35000, "A photography session before the wedding day."),
    extra("wedding-express", "Express delivery", 15000, "Priority editing and gallery delivery."),
  ] satisfies Field[],
  experience: {
    disclaimer: "Coverage and availability are confirmed after your enquiry.",
    formalTerms: "The studio confirms the wedding date, availability, coverage and delivery terms in your formal quotation.",
    validityDays: 30,
  } satisfies CustomerExperience,
};
