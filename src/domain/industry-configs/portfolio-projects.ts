import type { PortfolioDesign } from "./portfolio-designs.ts";

export const projectPortfolioDesigns = {
  "TPL-FLOOR-001": {
    design: { revision: 2, artwork: "oak-floor-surfaces", accent: "#76512f" },
    business: "Grainline Flooring",
    title: "Choose your new floor",
    summary: "Compare laminate and engineered wood by floor area, layout allowance and removal needs.",
    description: "Measure the rooms you want to refloor, compare finishes, and make an allowance for your chosen layout.",
    fields: {
      area: { description: "Add the areas of all rooms to be fitted. Allowance for offcuts is selected separately." },
      material: { presentation: "cards" },
      waste: { presentation: "cards" },
      "removal-details": { description: "Tell us what’s down now, such as carpet, vinyl or old boards." },
    },
    journey: {
      presentation: "materials",
      estimateAction: "Compare floor finishes",
      estimateHeading: "Flooring budget range",
      estimateNote: "Final measurements, material selection and installation conditions are confirmed at a site visit.",
      sections: {
        area: { title: "Measure the rooms", detail: "Enter the combined floor area in the unit shown." },
        material: { title: "Select the flooring and layout", detail: "Compare the two finishes and plan for extra cutting if the layout is patterned." },
        removal: { title: "Clear the existing floor", detail: "Include removal if the installer needs to lift a surface before fitting." },
      },
      optionDescriptions: {
        material: { laminate: "A wood-look surface for an efficient room refresh.", engineered: "A real wood face over a layered board." },
        waste: { standard: "For a straightforward layout.", pattern: "Allow for more cuts and offcuts on a patterned layout." },
      },
    },
  },
  "TPL-FLOOR-002": {
    design: { revision: 2, artwork: "subfloor-to-finish", accent: "#8e542c" },
    business: "Threshold Floorworks",
    title: "Floor removal & installation",
    summary: "Build a replacement budget covering removal, subfloor preparation, installation and doorway transitions.",
    description: "Plan the work from the old floor to the finished surface, including optional preparation and thresholds.",
    fields: {
      area: { description: "Use the combined area of the rooms being replaced." },
      material: { presentation: "cards" },
      waste: { description: "Choose the allowance for the new layout." },
      "removal-details": { description: "List the old flooring, adhesive and any known removal constraints." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "List doorway counts and the flooring on the other side." },
    },
    journey: {
      presentation: "materials",
      estimateAction: "Scope my replacement",
      estimateHeading: "Replacement project range",
      estimateNote: "The range reflects the scope selected. The fitter checks the exposed subfloor before confirming corrective work.",
      sections: {
        area: { title: "Rooms and replacement finish", detail: "Set the area, material and cutting allowance for the rooms being replaced." },
        removal: { title: "Lift the old surface", detail: "Include removal when the rooms won’t already be cleared." },
        "template-services": { title: "Fit, prepare and finish", detail: "Compare installation scopes and add doorway transitions where surfaces meet." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Fit the new material over a ready subfloor.", extended: "Include preparation before the new material is installed." },
      },
    },
  },
  "TPL-FENCE-001": {
    design: { revision: 2, artwork: "cedar-fence-install", accent: "#415c37" },
    business: "Cedarline Boundary Works",
    title: "Plan a new fence",
    summary: "Estimate a fence installation by boundary length, timber or composite, and gate count.",
    description: "Measure the boundary, choose the material and tell us where you need access through the fence.",
    fields: {
      length: { width: "half", description: "Enter the total fence run in the unit shown." },
      gates: { presentation: "stepper", description: "Count the gates that need installing with the fence." },
      material: { presentation: "cards" },
      "removal-details": { description: "Mention existing panels or posts and access from the road or garden." },
    },
    journey: {
      presentation: "work-order",
      estimateAction: "Estimate my boundary",
      estimateHeading: "Fence installation range",
      estimateNote: "Boundary, slope, ground conditions and access are confirmed on site.",
      sections: {
        length: { title: "Set the fence line", detail: "Measure the full run and choose a board material." },
        gates: { title: "Gate access and clearance", detail: "Count the openings and include removal if there’s an existing fence in the way." },
      },
      optionDescriptions: {
        material: { timber: "Natural wood boards and visible grain.", composite: "A consistent board finish with less routine upkeep." },
      },
    },
  },
  "TPL-FENCE-002": {
    design: { revision: 2, artwork: "fence-and-gate", accent: "#526c62" },
    business: "Fieldpost Fence & Gate",
    title: "Fence replacement & gates",
    summary: "Scope a replacement fence with corners, gate hardware and an option to clear the old boundary.",
    description: "Plan the new fence line and its gates, from clearing existing panels to choosing the layout and latch.",
    fields: {
      length: { description: "Add the length of the replacement runs, including any returns." },
      material: { presentation: "cards" },
      gates: { presentation: "stepper" },
      "removal-details": { description: "Describe the existing fence and any tight access for removing the posts." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Share the gate type and any access or latch requirements." },
    },
    journey: {
      presentation: "work-order",
      estimateAction: "Plan my replacement",
      estimateHeading: "Boundary project range",
      estimateNote: "The installer confirms the site, corner posts, groundworks and gate hardware before quoting.",
      sections: {
        length: { title: "Survey the replacement line", detail: "Set the measured run, material and number of access gates." },
        removal: { title: "Prepare the boundary", detail: "Choose whether the old fence needs to come out." },
        "template-services": { title: "Corners and gate hardware", detail: "Include a corner return and a gate latch upgrade if the project needs them." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Replacement follows a straight boundary.", extended: "The new line turns a corner or has a return." },
      },
    },
  },
  "TPL-HAND-001": {
    design: { revision: 2, artwork: "hourly-handyman", accent: "#315777" },
    business: "Latch & Level Home Repairs",
    title: "Price a handyman visit",
    summary: "Estimate an hourly repair, assembly or installation visit with materials and fitting removal options.",
    description: "Choose the main job, estimate the hours needed, and tell us whether to bring small materials.",
    fields: {
      hours: { presentation: "stepper", description: "Estimate the total time on site for this visit." },
      task: { presentation: "cards" },
      materials: { presentation: "cards" },
      "removal-details": { description: "List old fittings that should be taken away." },
    },
    journey: {
      presentation: "work-order",
      estimateAction: "Price my repair visit",
      estimateHeading: "Estimated visit charge",
      estimateNote: "The business confirms time and materials once it has reviewed the job.",
      sections: {
        hours: { title: "Time and type of work", detail: "Allow enough time for the main task, including setup." },
        materials: { title: "What to bring and take away", detail: "Choose who provides small supplies and add removal where needed." },
      },
      optionDescriptions: {
        task: { general: "Small fixes and adjustments.", assembly: "Build or assemble items supplied on site.", install: "Fit or mount new items and hardware." },
      },
    },
  },
  "TPL-HAND-002": {
    design: { revision: 2, artwork: "multi-task-repairs", accent: "#80501d" },
    business: "Workbench Home Services",
    title: "One visit, several repairs",
    summary: "Build a work order for several fixes, with fitting work, parts collection and optional disposal.",
    description: "Bundle the jobs on your list into one visit. Estimate the labour, then add fittings, parts pickup and disposal if they’re needed.",
    fields: {
      hours: { presentation: "stepper", description: "Combine the estimated hours for all tasks on your list." },
      task: { presentation: "cards", description: "Choose the main type of work for the visit." },
      materials: { presentation: "cards" },
      "removal-details": { description: "List the fittings that should be removed and taken away." },
      "template-scope": { presentation: "cards" },
      "template-extra-details": { description: "Give the part description and preferred supplier or collection location." },
    },
    journey: {
      presentation: "work-order",
      estimateAction: "Build my work order",
      estimateHeading: "Estimated work order",
      estimateNote: "The business reviews the combined task list and confirms specialist parts before agreeing the work.",
      sections: {
        hours: { title: "Time for the full task list", detail: "Enter the combined labour estimate and the main work type." },
        materials: { title: "Supplies and disposal", detail: "Include small materials or removal if the visit needs them." },
        "template-services": { title: "Fittings and parts pickup", detail: "Extend the work order to include fittings and supplier pickup." },
      },
      optionDescriptions: {
        "template-scope": { standard: "Group general repairs into one visit.", extended: "Include fitting work alongside the repairs." },
      },
    },
  },
} satisfies Record<string, PortfolioDesign>;
