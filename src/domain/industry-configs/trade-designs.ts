import type { PortfolioDesign } from "./portfolio-designs.ts";

export const tradePortfolioDesigns = {
  "TPL-JUNK-001": {
    design: { revision: 2, artwork: "household-junk", accent: "#37624d" },
    business: "Fieldway Household Clearance",
    title: "Clear space at home",
    summary: "Junk and rubbish removal by load or bulky item, with an access check before collection.",
    description: "Choose a load size or price a permitted bulky item. Tell us how the crew can reach the pickup point.",
    fields: { "bulky-items": { presentation: "stepper" } },
    journey: {
      presentation: "clearance", estimateAction: "Get my removal estimate",
      estimateHeading: "Household removal estimate",
      estimateNote: "Loads and item-based service are alternative pricing methods. Extra items apply only outside the chosen load.",
      sections: {
        method: { title: "What needs to go?", detail: "Choose one pricing method. Select review for anything you’re unsure the business can accept." },
        access: { title: "Pickup access", detail: "Tell us whether the pickup point is easy to reach." },
      },
      optionDescriptions: {
        "load-size": { quarter: "A small collection of household pieces.", half: "A mid-size collection of eligible household items.", full: "A larger collection. Final capacity is confirmed by the crew." },
      },
    },
  },
  "TPL-JUNK-002": {
    design: { revision: 2, artwork: "commercial-clearance", accent: "#805321" },
    business: "Clearbay Commercial",
    title: "Plan an office clearance",
    summary: "Break down office junk removal by permitted furniture, labour, access and one disposal charge.",
    description: "Build a clearance scope around the items you know, crew time and the site’s loading arrangements.",
    fields: {
      desks: { width: "half", presentation: "stepper" }, cabinets: { width: "half", presentation: "stepper" },
      labour: { presentation: "stepper" },
    },
    journey: {
      presentation: "clearance", estimateAction: "Request a clearance estimate",
      estimateHeading: "Commercial clearance estimate",
      estimateNote: "A standard itemized estimate assumes eligible items and agreed access. A separate disposal fee applies once when selected.",
      sections: {
        scope: { title: "Clearance inventory", detail: "Enter the known desk and cabinet counts. Send uncertain or restricted work to review." },
        labour: { title: "Crew and disposal", detail: "Include additional labour and select any separate disposal fee." },
        access: { title: "Loading and access", detail: "Flag lifts, floor access or loading windows for the team." },
      },
    },
  },
  "TPL-HVAC-001": {
    design: { revision: 2, artwork: "ac-service", accent: "#2e628a" },
    business: "Coolhaven Service Co.",
    title: "Schedule attention for your AC",
    summary: "Price planned AC or air conditioning maintenance by unit, cleaning scope and replacement filters.",
    description: "Choose planned maintenance for accessible equipment or ask a technician to review an uncertain fault.",
    fields: { units: { presentation: "stepper" }, "unit-type": { width: "half" }, "preferred-date": { width: "half" } },
    journey: {
      presentation: "mechanical", estimateAction: "Get my AC service estimate",
      estimateHeading: "AC service estimate",
      estimateNote: "When selected, one replacement filter per unit is priced separately. A filter check is included in routine service.",
      sections: {
        scope: { title: "Service or fault review", detail: "Choose routine maintenance when the work is known." },
        "unit-type": { title: "Equipment and service package", detail: "Count the units and choose the cleaning and filter options." },
        frequency: { title: "Visit preferences", detail: "Tell the team whether you want to discuss future maintenance." },
      },
    },
  },
  "TPL-HVAC-002": {
    design: { revision: 2, artwork: "hvac-installation", accent: "#375e8a" },
    business: "Northline Climate Systems",
    title: "Plan a heating or cooling installation",
    summary: "Scope new or replacement HVAC equipment, labour, removal and site-dependent allowances.",
    description: "Choose an equipment category and installation scope, then allow for access, replacement work and mounting accessories.",
    fields: {
      system: { width: "half" }, capacity: { width: "half" }, units: { presentation: "stepper" },
    },
    journey: {
      presentation: "mechanical", estimateAction: "Request an installation estimate",
      estimateHeading: "Installation budget",
      estimateNote: "The selected equipment category, labour and listed add-ons define the budget. Equipment sizing requires the business’s assessment.",
      sections: {
        scope: { title: "Assessment status", detail: "Use budget pricing for a known scope. Select review if the equipment, site or infrastructure is uncertain." },
        system: { title: "Equipment specification", detail: "Select the equipment type and business-defined category." },
        installation: { title: "Installation and removal", detail: "Choose new installation or replacement and include only the additional work needed." },
      },
    },
  },
  "TPL-PLUMB-001": {
    design: { revision: 2, artwork: "plumbing-service", accent: "#246184" },
    business: "Clearflow Plumbing",
    title: "Plan a routine plumbing visit",
    summary: "Estimate known drain or fixture work with transparent call-out and optional connector costs.",
    description: "Choose known fixture or drain work for an estimate. Send an unspecified leak or fault to the business for review.",
    fields: { fixtures: { presentation: "stepper" } },
    journey: {
      presentation: "waterworks", estimateAction: "Get my plumbing service estimate",
      estimateHeading: "Routine service estimate",
      estimateNote: "The estimate adds one call-out only when it is outside the selected service.",
      sections: {
        scope: { title: "Describe the work", detail: "Choose a known service or tell the business that the issue needs assessment." },
        task: { title: "Fixture, drain or service visit", detail: "Set the task and number of service points." },
        visit: { title: "Visit inclusions", detail: "Choose whether a call-out is already included and add a connector kit where relevant." },
      },
    },
  },
  "TPL-PLUMB-002": {
    design: { revision: 2, artwork: "plumbing-installation", accent: "#256d67" },
    business: "Tidemark Fixture Installation",
    title: "Scope your plumbing installation",
    summary: "Plan fixtures, material supply, measured pipe, labour and old-fixture removal.",
    description: "Specify who supplies the fixtures, what installation labour is required and whether pipe or removal belongs in the estimate.",
    fields: { fixtures: { presentation: "stepper" }, material: { width: "half" }, length: { width: "half" }, labour: { presentation: "stepper" } },
    journey: {
      presentation: "waterworks", estimateAction: "Request a plumbing installation estimate",
      estimateHeading: "Installation estimate",
      estimateNote: "Customer-supplied fixtures are excluded from the materials charge. Confirm access and hidden conditions with the installer.",
      sections: {
        scope: { title: "Installation readiness", detail: "Use the standard estimate only for known scope and accessible work." },
        fixture: { title: "Fixtures and supply", detail: "Select the type and quantity, then say who provides the fixtures." },
        material: { title: "Pipe, labour and removal", detail: "Add only the pipe you want supplied. Include installation time and removal if needed." },
      },
    },
  },
  "TPL-ELEC-001": {
    design: { revision: 2, artwork: "electrical-service", accent: "#2f57a5" },
    business: "Brightline Electrical Service",
    title: "Price routine electrical work",
    summary: "Estimate routine light, switch or outlet fitting, with transparent visit and removal charges.",
    description: "Choose a known routine fitting and count the units. Unknown faults and safety concerns go to a professional for review.",
    fields: { fittings: { presentation: "stepper" } },
    journey: {
      presentation: "electrical", estimateAction: "Get my electrical service estimate",
      estimateHeading: "Routine fitting estimate",
      estimateNote: "A separate service visit appears once only when it is outside the routine fitting service.",
      sections: {
        scope: { title: "Routine work or a fault?", detail: "Select routine work only when the type of fitting is already known." },
        task: { title: "Fittings and visit inclusions", detail: "Choose your fittings, quantity and whether the visit is included." },
        access: { title: "Site access", detail: "Tell the business whether the work area is readily accessible." },
      },
    },
  },
  "TPL-ELEC-002": {
    design: { revision: 2, artwork: "electrical-installation", accent: "#835636" },
    business: "Phasepoint Installation",
    title: "Scope an electrical installation",
    summary: "Plan lighting or fixture groups, labour, materials, removal and an access review.",
    description: "Build a high-level installation brief from fixture quantities, labour and a single materials allowance where needed.",
    fields: {
      fixtures: { width: "half", presentation: "stepper" }, "additional-fixtures": { width: "half", presentation: "stepper" }, labour: { presentation: "stepper" },
    },
    journey: {
      presentation: "electrical", estimateAction: "Request an electrical installation estimate",
      estimateHeading: "Installation budget",
      estimateNote: "Estimates cover the stated scope only. Circuit work or uncertain systems require professional review.",
      sections: {
        scope: { title: "Assessment and scope", detail: "Select review for an unknown system, restricted access or circuit scope." },
        fixtures: { title: "Fixture groups and labour", detail: "Count each fixture once across the two groups." },
        materials: { title: "Supply, removal and access", detail: "Add materials only if the business is supplying them separately." },
      },
    },
  },
  "TPL-ROOF-001": {
    design: { revision: 2, artwork: "roof-repair-review", accent: "#89533e" },
    business: "Stonecrest Roof Care",
    title: "Tell us what your roof needs",
    summary: "Request a roof repair review by roof type, observed issue, height and inspection preference.",
    description: "Describe the issue using details you already know. Leave area blank when it isn’t safely known.",
    fields: { "approx-area": { description: "Optional. Only use a measurement you already have." }, storeys: { width: "half" }, urgency: { width: "half" } },
    journey: {
      presentation: "roofing", estimateAction: "Request a roof repair estimate",
      estimateHeading: "Roof repair review",
      estimateNote: "A roofing professional must review the issue before proposing a repair price or inspection.",
      sections: {
        "roof-type": { title: "Roof and observed issue", detail: "Choose the closest description, or select Not sure." },
        storeys: { title: "Access and inspection", detail: "Tell the team the building height and whether you want to discuss a site visit." },
      },
    },
  },
  "TPL-ROOF-002": {
    design: { revision: 2, artwork: "roof-replacement", accent: "#475976" },
    business: "Ridgewell Roofing",
    title: "Plan a roof replacement",
    summary: "Scope measured roof replacement with material allowances, tear-off, disposal and access.",
    description: "Use an existing professional measurement to build a budget, or request review when the area or existing conditions are unknown.",
    fields: { area: { description: "For example, enter 10 for 1,000 sq ft or 100 m², using the unit in the field label." } },
    journey: {
      presentation: "roofing", estimateAction: "Get a roof replacement estimate",
      estimateHeading: "Roof replacement budget",
      estimateNote: "The budget is an indication based on measured blocks and the selected scope. The contractor confirms material and access.",
      sections: {
        scope: { title: "Measurement and assessment", detail: "Choose review if you do not have a reliable professional measurement." },
        material: { title: "Covering, tear-off and disposal", detail: "Choose the covering grade and whether the existing roof needs removal." },
        access: { title: "Site access", detail: "Flag access limitations for the contractor before the scope is confirmed." },
      },
    },
  },
} satisfies Record<string, PortfolioDesign>;
