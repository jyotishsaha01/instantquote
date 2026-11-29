import type { PortfolioDesign } from "./portfolio-designs.ts";

export const servicePortfolioDesigns = {
  "TPL-MKT-002": {
    design: { revision: 2, artwork: "retainer-studio", accent: "#395d40" },
    business: "Horizonline Digital",
    title: "Plan your marketing retainer",
    summary: "Estimate a term of campaign support across search or social, with reporting, creative reviews and conversion tracking.",
    description: "Set the channels and term for ongoing campaign work. Choose the reporting rhythm and creative support your team needs.",
    fields: {
      channel: { presentation: "cards" },
      months: { presentation: "stepper", description: "Enter the full term you want this estimate to cover." },
      package: { presentation: "cards" },
      "tracking-details": { description: "List existing measurement tools and conversions you need to track." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Name the creative formats or campaign channels to review." },
    },
    journey: {
      presentation: "retainer",
      estimateAction: "Scope my retainer",
      estimateHeading: "Service budget for the selected term",
      estimateNote: "The estimate covers the selected service term. Confirm media spend and platform costs separately with the agency.",
      sections: {
        channel: { title: "Channels and engagement term", detail: "Choose the channels in scope and the number of months of support." },
        package: { title: "Production and measurement", detail: "Select setup and reporting or add creative production. Include conversion tracking if needed." },
        "template-services": { title: "Reporting cadence and creative review", detail: "Set how often you want to review performance and whether to include campaign creative review." },
      },
      optionDescriptions: {
        "template-scope": { standard: "A monthly report for your team.", extended: "A weekly review alongside the monthly report." },
      },
    },
  },
  "TPL-CONS-001": {
    design: { revision: 2, artwork: "consultation-desk", accent: "#345474" },
    business: "Harbourline Consulting",
    title: "Scope your first consultation",
    summary: "Choose a discovery conversation or document review. Estimate session time, follow-ups and a written summary.",
    description: "Start with a conversation about your business question or brief the consultant on materials you want reviewed.",
    fields: {
      hours: { presentation: "stepper", width: "half", description: "Enter the time to reserve for the initial session." },
      service: { presentation: "cards" },
      "follow-ups": { presentation: "stepper", description: "Include only sessions beyond the initial consultation." },
      "report-details": { description: "Describe the decision or next steps the written recommendations should address." },
    },
    journey: {
      presentation: "consultation",
      estimateAction: "Estimate my consultation",
      estimateHeading: "Estimated consultation fee",
      estimateNote: "The consultant confirms the scope and availability before scheduling the work.",
      sections: {
        hours: { title: "Initial session", detail: "Set the meeting length and choose between a discovery conversation and a document review." },
        "follow-ups": { title: "Follow-through", detail: "Allow for additional sessions or a written summary if your team needs a record of recommendations." },
      },
      optionDescriptions: {
        service: { call: "A conversation to clarify the problem and next steps.", review: "A consultation that also accounts for reviewing your documents." },
      },
    },
  },
  "TPL-CONS-002": {
    design: { revision: 2, artwork: "advisory-workshop", accent: "#654d3c" },
    business: "Alderpoint Advisory",
    title: "Plan an advisory engagement",
    summary: "Estimate advisory time, follow-up sessions, stakeholder review, written recommendations and a decision workshop.",
    description: "Set aside time for the initial question, then choose whether the engagement needs stakeholder review, written recommendations or a workshop.",
    fields: {
      hours: { width: "half", presentation: "stepper" },
      service: { presentation: "cards" },
      "follow-ups": { presentation: "stepper" },
      "report-details": { description: "Note which decisions the written recommendations should support." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List workshop participants, objectives and any decision deadline." },
    },
    journey: {
      presentation: "consultation",
      estimateAction: "Draft my advisory scope",
      estimateHeading: "Estimated advisory fee",
      estimateNote: "The advisor confirms participants, deliverables and any milestones before the engagement starts.",
      sections: {
        hours: { title: "Initial brief and follow-up", detail: "Estimate the kickoff time, document review and follow-up sessions." },
        report: { title: "Written recommendations", detail: "Add a written record if it will support a decision or internal handover." },
        "template-services": { title: "Stakeholders and decisions", detail: "Extend the review to your stakeholders or include a facilitated decision workshop." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Advise on the initial brief.", extended: "Include a review with the stakeholders involved in the decision." },
      },
    },
  },
} satisfies Record<string, PortfolioDesign>;
