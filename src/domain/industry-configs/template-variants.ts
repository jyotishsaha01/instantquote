import type { CustomerExperience } from "../quote-experience.ts";
import type { PricingModel } from "../pricing-model.ts";
import type { FieldSettings } from "../field-library.ts";
import type { TemplateDesign } from "../template-design.ts";

type Variant = {
  title: string;
  summary: string;
  base: number;
  scope: [label: string, standard: string, extended: string, addedRate: number];
  extra: [label: string, rate: number, followUp: string];
  layout: NonNullable<CustomerExperience["layout"]>;
  outcome?: PricingModel["outcome"];
  allowance?: number;
  defaults?: Record<string, string>;
  deposit?: number;
  presentation?: {
    design: Pick<TemplateDesign, "revision" | "artwork" | "frame" | "accent">;
    business: string;
    title: string;
    description: string;
    fields?: Record<string, Pick<FieldSettings, "description" | "presentation">>;
  };
};

export const templateVariants: Record<string, Variant> = {
  CLN: { title: "Deep and recurring cleaning", summary: "Plan a deep clean or regular visits with extra care for busy households.",
    base: 7500, scope: ["Cleaning scope", "Whole home", "Whole home and utility spaces", 4000],
    extra: ["Inside cupboards", 2400, "Cupboards to include"], layout: "steps", defaults: { cleaning_type: "deep", frequency: "weekly" } },
  COM: { title: "Commercial cleaning contract", summary: "Scope a recurring property contract with coverage zones and periodic services.",
    base: 11500, scope: ["Coverage", "Offices and shared areas", "Include washrooms and kitchen", 6500],
    extra: ["Periodic floor care", 5200, "Floor finish and access times"], layout: "steps", allowance: 7500 },
  CRP: { title: "Carpet and upholstery packages", summary: "Choose fabric care for carpets, upholstered seating and high-traffic areas.",
    base: 6500, scope: ["Care package", "Carpet refresh", "Carpet and three-seat sofa", 6800],
    extra: ["Fabric protection", 3500, "Fabric or fibre details"], layout: "packages" },
  WIN: { title: "Multi-storey window cleaning", summary: "Price access and glass cleaning for multi-storey properties.",
    base: 7000, scope: ["Cleaning scope", "Accessible exterior glass", "Include interior glass", 5200],
    extra: ["Skylight cleaning", 2800, "Skylight location and access"], layout: "calculator" },
  MOVC: { title: "End-of-tenancy deep clean", summary: "Scope handover cleaning with room count and optional inventory services.",
    base: 14500, scope: ["Handover package", "Standard handover", "Handover and intensive degreasing", 6500],
    extra: ["Inventory-ready final check", 1800, "Handover time or agent requirements"], layout: "steps", allowance: 10000 },
  AUT: { title: "Premium interior and exterior detailing", summary: "Compare interior restoration and exterior finish packages for your vehicle.",
    base: 10900, scope: ["Finish package", "Detail and finish", "Detail and machine polish", 8800],
    extra: ["Leather conditioning", 3500, "Interior material or concerns"], layout: "packages" },
  WASH: { title: "Fleet wash estimate", summary: "Estimate recurring or scheduled cleaning for multiple company vehicles.",
    base: 4500, scope: ["Fleet service", "Depot wash", "Wash at multiple sites", 5500],
    extra: ["Cab interior wipe-down", 1800, "Cab types and depot instructions"], layout: "calculator" },
  CER: { title: "Multi-stage coating and protection", summary: "Compare protection scopes and preparation for a multi-stage coating.",
    base: 21000, scope: ["Protection scope", "Paintwork protection", "Paintwork, glass and wheels", 13500],
    extra: ["Trim protection", 4800, "Areas of trim to protect"], layout: "packages", allowance: 15000 },
  PW: { title: "Exterior and patio washing bundle", summary: "Scope patios, exterior paths and surface treatment in one visit.",
    base: 9500, scope: ["Exterior scope", "Patio and main approach", "Include low exterior walls", 8500],
    extra: ["Patio joint resanding", 6500, "Paver dimensions and joint material"], layout: "calculator",
    presentation: {
      design: { revision: 2, artwork: "clearstone-patio", frame: "showcase", accent: "#2359d2" },
      business: "Clearstone Exterior Care",
      title: "Exterior & patio washing",
      description: "Refresh your patio, driveway or exterior paths. Choose your surface and scope for an instant estimate.",
      fields: {
        area: { description: "Enter the total area you’d like cleaned." },
        surface: { presentation: "cards", description: "Choose the main material in the area." },
      },
    },
  },
  LAND: { title: "Landscape project estimate", summary: "Plan a site refresh with labour, materials and access considerations.",
    base: 14500, scope: ["Project scope", "Garden refresh", "Garden refresh and planting beds", 18000],
    extra: ["Mulch installation", 6500, "Mulch depth or material preference"], layout: "steps", allowance: 14000 },
  LAWN: { title: "Seasonal lawn care plan", summary: "Estimate a lawn visit and optional seasonal work.",
    base: 4800, scope: ["Visit scope", "Mowing and tidy-up", "Mowing and seasonal lawn care", 4200],
    extra: ["Leaf collection", 2900, "Collection areas"], layout: "calculator" },
  PEST: { title: "Recurring treatment estimate", summary: "Scope inspection visits and property coverage for a recurring service.",
    base: 12500, scope: ["Coverage", "Internal inspection", "Internal and perimeter inspection", 4500],
    extra: ["Follow-up monitoring visit", 3200, "Access or follow-up preferences"], layout: "steps", outcome: "range", allowance: 6500 },
  PAINT: { title: "Whole-home paint estimate", summary: "Estimate interior paint work with finish choices and optional preparation.",
    base: 13500, scope: ["Scope of work", "Walls only", "Walls, ceilings and trim", 15500],
    extra: ["Colour consultation", 4200, "Rooms or finishes to discuss"], layout: "steps", allowance: 12500 },
  FLOOR: { title: "Floor removal and installation", summary: "Estimate replacement flooring, transitions and preparation.",
    base: 18500, scope: ["Installation scope", "Standard fitting", "Fitting with subfloor preparation", 18500],
    extra: ["Doorway transitions", 3800, "Thresholds and adjacent surfaces"], layout: "calculator", allowance: 25000 },
  FENCE: { title: "Fence replacement and gates", summary: "Scope replacement fencing with gate and clearance options.",
    base: 22000, scope: ["Installation scope", "Straight run", "Straight run and corner sections", 16000],
    extra: ["Gate latch upgrade", 4500, "Gate type and latch needs"], layout: "steps", allowance: 22000 },
  HAND: { title: "Multi-task repair estimate", summary: "Estimate a visit covering several repairs and optional disposal.",
    base: 8500, scope: ["Visit scope", "General repairs", "Repairs and fitting work", 3800],
    extra: ["Parts pickup", 2400, "Parts or supplier details"], layout: "single" },
  VID: { title: "Commercial video production", summary: "Price shooting time, crew, deliverables and optional production services.",
    base: 33000, scope: ["Production scope", "Single-location production", "Multi-location production", 18000],
    extra: ["Social media cutdowns", 9500, "Deliverable sizes and durations"], layout: "steps", allowance: 18000 },
  CAT: { title: "Wedding catering package", summary: "Estimate guest catering with menu, staffing, rentals and reception options.",
    base: 19000, scope: ["Reception service", "Meal service", "Meal service and welcome reception", 16000],
    extra: ["Late-night refreshments", 8500, "Dietary or service requirements"], layout: "packages" },
  EVENT: { title: "Full event planning", summary: "Scope planning, staffing and on-site coordination for your event.",
    base: 40000, scope: ["Planning scope", "One venue", "Multiple locations", 18500],
    extra: ["Rehearsal coordination", 7500, "Rehearsal time and location"], layout: "steps", allowance: 25000 },
  WEB: { title: "E-commerce website estimate", summary: "Scope a storefront build with product setup and optional launch support.",
    base: 42000, scope: ["Storefront scope", "Standard storefront", "Storefront and catalogue import", 22000],
    extra: ["Launch training", 12000, "Team size or training priorities"], layout: "steps", allowance: 25000 },
  GRAPH: { title: "Brand identity package", summary: "Compare identity deliverables and optional production-ready collateral.",
    base: 42000, scope: ["Identity scope", "Core identity", "Core identity and usage guidelines", 17000],
    extra: ["Print-ready stationery", 9500, "Stationery formats"], layout: "packages" },
  MKT: { title: "Monthly marketing retainer", summary: "Estimate campaign management, reporting and optional content production.",
    base: 42000, scope: ["Reporting coverage", "Monthly report", "Weekly review and monthly report", 12000],
    extra: ["Campaign creative review", 9800, "Formats or channels to review"], layout: "steps", allowance: 18000 },
  CONS: { title: "Project advisory estimate", summary: "Estimate advisory time and optional deliverables for an ongoing project.",
    base: 10500, scope: ["Advisory scope", "Initial advisory", "Advisory and stakeholder review", 16000],
    extra: ["Decision workshop", 10500, "Workshop participants or objectives"], layout: "single" },
  EQ: { title: "Multi-equipment rental", summary: "Compare equipment hire, rental duration and site handling extras.",
    base: 6500, scope: ["Equipment package", "Standard rental set", "Rental set and supporting equipment", 11500],
    extra: ["On-site orientation", 6500, "Site briefing requirements"], layout: "calculator" },
  FURN: { title: "Event rental bundle", summary: "Create a furniture package with quantities, rental days and setup.",
    base: 9000, scope: ["Event package", "Seating package", "Seating and reception package", 12500],
    extra: ["Evening collection", 6200, "Collection time and venue access"], layout: "packages" },
  MOVE: { title: "Multi-room moving estimate", summary: "Estimate a larger move with distance, crew time and protected items.",
    base: 18500, scope: ["Move scope", "Multi-room move", "Move and unpacking", 22000],
    extra: ["Fragile item wrapping", 6200, "Items that need extra protection"], layout: "steps", allowance: 14000 },
  DEL: { title: "Multi-stop courier estimate", summary: "Price a multi-stop delivery with distance, parcel weight and handling.",
    base: 3700, scope: ["Delivery service", "Scheduled route", "Priority route", 2500],
    extra: ["Signature collection", 900, "Signatory or handover instructions"], layout: "calculator" },
  PRINT: { title: "Bulk print production", summary: "Compare print runs, paper stock, finishes and additional handling.",
    base: 4700, scope: ["Production scope", "One print run", "Multiple collated versions", 3800],
    extra: ["Proofing and test prints", 2800, "Proof format or special instructions"], layout: "calculator" },
  PET: { title: "Multi-pet grooming package", summary: "Estimate grooming for multiple pets with coat care and optional extras.",
    base: 6400, scope: ["Grooming package", "Wash and trim", "Wash, trim and coat care", 3200],
    extra: ["Brush-out session", 1900, "Pet coat or handling preferences"], layout: "packages" },
};
