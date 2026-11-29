const definitions = {
  PC01: ["Fixed base price", "Start every estimate with a fixed selling price."],
  PC02: ["Quantity", "Multiply a rate by the quantity entered."],
  PC03: ["Hourly", "Use hours and an allowed fraction of an hour."],
  PC04: ["Area", "Price the area entered in a named unit."],
  PC05: ["Packages", "Apply one selling price for a selected package."],
  PC06: ["Optional add-ons", "Add the selected extras to the estimate."],
  PC07: ["Fixed charge", "Add a fixed named charge."],
  PC08: ["Percentage surcharge", "Apply a percentage to the defined subtotal."],
  PC09: ["Fixed discount", "Subtract a fixed amount, down to zero."],
  PC10: ["Percentage discount", "Apply a percentage discount in calculation order."],
  PC11: ["Minimum service price", "Apply the minimum after discounts."],
  PC12: ["Conditional pricing", "Apply a price only when an eligible answer matches."],
  PC13: ["Bulk pricing", "Set a lower rate for larger quantities. The selected band sets the rate for every unit."],
  PC14: ["Estimated range", "Show lower and upper estimates for review."],
  PC15: ["Duration", "Apply a rate to the duration entered."],
  PC16: ["Distance", "Price a distance the customer enters."],
  PC17: ["Seasonal adjustment", "Apply an adjustment within a configured service-date window."],
  PC18: ["Indicative deposit", "Estimate an amount within the total. No payment is collected."],
  PC19: ["Manual review", "Collect the enquiry for review before offering a price."],
  PC20: ["Named tax", "Use selling amounts in the selected currency with owner-configured taxes."],
  PC21: ["Graduated bulk pricing", "Only units within a band use that band's price."],
  PC22: ["Maximum cap", "Cap the whole pre-tax estimate after discounts and the minimum."],
  PC23: ["Regular customer discount", "Set a per-visit price or percentage discount for each service frequency."],
  PC24: ["Service bundle", "A selected bundle replaces the selling prices of its included extras."],
  PC25: ["Cost-plus markup", "Derive a fixed selling price. Only the selling price is saved."],
  PC26: ["Profit margin", "Derive a selling price for a gross margin before operating costs."],
  PC27: ["Pricing matrix", "Use one selling price for a pair of answers. Missing cells are unavailable."],
  PC28: ["Repeatable measurements", "Price measurements separately for each customer-added item."],
  PC29: ["Labour and materials", "Add named selling amounts for labour, materials, equipment or services."],
  PC30: ["Per-person pricing", "Price guest categories and specify the minimum total headcount."],
  PC31: ["Measurements", "Price length or length × width using compatible units."],
  PC32: ["One-time setup fee", "Apply one fee per estimate, independent of the number of items."],
} as const;

export type PricingCapabilityId = keyof typeof definitions;
export type LibraryCapability = Exclude<PricingCapabilityId, `PC0${number}` | `PC1${number}` | "PC20">;
export type CapabilityLifecycle = "active" | "deprecated" | "retired";
export type CapabilityDescriptor = {
  id: PricingCapabilityId; revision: number; minimumEngine: number; lifecycle: CapabilityLifecycle;
  entitlement: "existing" | "policy"; label: string; help: string; fixture: string;
};

export const pricingCapabilities: readonly CapabilityDescriptor[] = (Object.keys(definitions) as PricingCapabilityId[])
  .map((id) => {
    const [label, help] = definitions[id];
    const entitlement = id <= "PC20" ? "existing" : "policy";
    return { id, revision: 1, minimumEngine: id <= "PC11" ? 1 : 2, lifecycle: "active", entitlement, label, help, fixture: id + "-01" };
  });

// Retain supported retired revisions here when a new revision replaces them.
const historicalRevisions: readonly CapabilityDescriptor[] = [];
const byRevision = new Map([...pricingCapabilities, ...historicalRevisions]
  .map((descriptor) => [descriptor.id + ":" + descriptor.revision, descriptor]));

export function isPricingCapability(id: unknown): id is PricingCapabilityId {
  return typeof id === "string" && Object.hasOwn(definitions, id);
}

export function isLibraryCapability(id: unknown): id is LibraryCapability {
  return isPricingCapability(id) && id > "PC20";
}

export function capabilityRevision(id: unknown, revision: unknown, engine: number, usage: "read" | "publish") {
  const descriptor = isPricingCapability(id) && typeof revision === "number" ? byRevision.get(id + ":" + revision) : undefined;
  return descriptor && descriptor.minimumEngine <= engine
    && (usage === "read" || descriptor.lifecycle === "active") ? descriptor : undefined;
}

const recommendations: Record<string, readonly PricingCapabilityId[]> = {
  cleaning: ["PC23", "PC28", "PC24", "PC32"],
  detailing: ["PC27", "PC24", "PC32"],
  washing: ["PC31", "PC22", "PC32"],
  photography: ["PC24", "PC32", "PC22"],
  construction: ["PC29", "PC31", "PC25"],
  consulting: ["PC22", "PC32", "PC21"],
  catering: ["PC30", "PC24", "PC21"],
};

export function recommendedCapabilities(industry: string, template: string) {
  return recommendations[industry.trim().toLowerCase()] ?? recommendations[template] ?? ["PC22", "PC32", "PC24"] as const;
}
