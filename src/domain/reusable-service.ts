import { isCurrency, type Currency } from "./currency.ts";
import { activeField, activeOptions, fieldPreset, sellingField, safeFieldText } from "./field-library.ts";
import { type PricingAccess } from "./pricing-entitlements.ts";
import { type PricingCapabilityId } from "./pricing-capabilities.ts";
import { activeQuantityTiers, pricingLimit, quantityLimit, quantityPricing, roundPricing, type PricingUnit, type QuantityPricing } from "./pricing-model.ts";
import type { Field, Option } from "./quote.ts";

export const serviceChargingMethods = {
  fixed: { label: "Fixed charge", capability: "PC07", units: [] },
  optional: { label: "Optional add-on", capability: "PC06", units: [] },
  quantity: { label: "Per quantity", capability: "PC02", units: ["items", "people", "in", "ft", "yd", "mm", "cm", "m", "oz", "lb", "g", "kg", "US gal", "L"] },
  hourly: { label: "Per hour", capability: "PC03", units: ["hours"] },
  area: { label: "Per area", capability: "PC04", units: ["m²", "sq ft", "sq yd"] },
  duration: { label: "Per day or minute", capability: "PC15", units: ["days", "minutes"] },
  distance: { label: "Per distance", capability: "PC16", units: ["miles", "km"] },
} as const satisfies Record<string, { label: string; capability: PricingCapabilityId; units: readonly PricingUnit[] }>;

export type ServiceChargingMethod = keyof typeof serviceChargingMethods;
export type ServiceRate = { method: ServiceChargingMethod; amount: number; measure?: QuantityPricing; taxable: boolean };
export type ReusableKind = "service" | "package";
export type PackageComponent = { id: string; serviceId?: string; name: string; rate: ServiceRate; included: number; extra: boolean };
export type PackagePrice = { mode: "fixed" | "calculated" | "markup" | "margin"; amount: number; taxable: boolean; optional?: boolean };
export type PackageDiscount = { mode: "fixed" | "percent"; amount: number };
type Details = { name: string; description: string; category: string; currency: Currency };
export type ReusableService = Details & { kind: "service"; rate: ServiceRate };
export type ReusablePackage = Details & { kind: "package"; price: PackagePrice; discount: PackageDiscount | null; components: PackageComponent[] };
export type ReusableDefinition = ReusableService | ReusablePackage;
export type DraftSource = { form: string; field: string; option?: string };
export type ReusableItem = {
  id: string; definition: ReusableDefinition; revision: number; archived: boolean; enabled: boolean; source: DraftSource | null;
};
export type ReusableAllowance = {
  plan: "free" | "starter" | "growth" | "agency";
  services: { used: number; limit: number };
  packages: { used: number; limit: number };
  capacity: { blockSize: number; blockPrice: number; currency: Currency; activeBlocks: number; requestedBlocks: number } | null;
};
export const reusableIdentifier = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export const reusableUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const packageComponentLimit = 8;

function hasKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key)));
}

const integer = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const named = (value: unknown): value is string => safeFieldText(value, 60) && Boolean(value.trim());
const uuid = (value: unknown): value is string => typeof value === "string" && reusableUuid.test(value);

export function serviceRate(value: unknown): value is ServiceRate {
  if (!hasKeys(value, ["method", "amount", "measure", "taxable"]) || typeof value.method !== "string"
    || !Object.hasOwn(serviceChargingMethods, value.method) || !integer(value.amount, pricingLimit)
    || typeof value.taxable !== "boolean") return false;
  const method = serviceChargingMethods[value.method as ServiceChargingMethod];
  return method.units.length ? quantityPricing(value.measure) && (method.units as readonly string[]).includes(value.measure.unit)
    : value.measure === undefined;
}

export function componentIdentity(component: PackageComponent) {
  return component.serviceId ?? component.id;
}

function packageComponent(value: unknown): value is PackageComponent {
  if (!hasKeys(value, ["id", "serviceId", "name", "rate", "included", "extra"]) || !uuid(value.id)
    || (value.serviceId !== undefined && !uuid(value.serviceId)) || !named(value.name)
    || !serviceRate(value.rate) || !integer(value.included, quantityLimit)
    || typeof value.extra !== "boolean" || (!value.included && !value.extra)) return false;
  return value.included % (value.rate.measure?.step ?? 1000) === 0;
}

export function reusableDefinition(value: unknown): value is ReusableDefinition {
  if (!hasKeys(value, ["kind", "name", "description", "category", "currency", "rate", "price", "discount", "components"])
    || !named(value.name) || !safeFieldText(value.description, 250, true) || !safeFieldText(value.category, 55)
    || !isCurrency(value.currency)) return false;
  if (value.kind === "service") {
    return !Object.hasOwn(value, "price") && !Object.hasOwn(value, "discount") && !Object.hasOwn(value, "components") && serviceRate(value.rate);
  }
  if (value.kind !== "package" || Object.hasOwn(value, "rate") || !hasKeys(value.price, ["mode", "amount", "taxable", "optional"]) || typeof value.price.taxable !== "boolean"
    || (value.price.optional !== undefined && typeof value.price.optional !== "boolean")
    || !["fixed", "calculated", "markup", "margin"].some((mode) => value.price && (value.price as PackagePrice).mode === mode)
    || !integer(value.price.amount, pricingLimit) || (value.price.mode === "calculated" && value.price.amount !== 0)
    || !Array.isArray(value.components) || value.components.length < 1 || value.components.length > packageComponentLimit
    || !value.components.every(packageComponent) || !value.components.some(({ included }) => included > 0)
    || new Set(value.components.map(componentIdentity)).size !== value.components.length
    || new Set(value.components.map(({ id }) => id)).size !== value.components.length) return false;
  if (value.discount !== null && (!hasKeys(value.discount, ["mode", "amount"])
    || (value.discount.mode !== "fixed" && value.discount.mode !== "percent")
    || !integer(value.discount.amount, value.discount.mode === "fixed" ? pricingLimit : 10000))) return false;
  return packageTotal(value as ReusablePackage) !== null;
}

export function reusableRestriction(definition: ReusableDefinition, access: PricingAccess) {
  const methods = new Set<PricingCapabilityId>();
  function check(rate: ServiceRate) {
    methods.add(serviceChargingMethods[rate.method].capability);
    if (activeQuantityTiers(rate.measure)?.length) methods.add("PC13");
  }
  if (definition.kind === "service") check(definition.rate);
  else {
    methods.add("PC05");
    if (definition.price.mode === "markup") methods.add("PC25");
    if (definition.price.mode === "margin") methods.add("PC26");
    if (definition.discount?.amount) methods.add(definition.discount.mode === "fixed" ? "PC09" : "PC10");
    for (const component of definition.components) {
      if (component.extra || definition.price.mode === "calculated") check(component.rate);
      if (component.extra) {
        methods.add("PC12");
        if (component.rate.method === "fixed") methods.add("PC02");
      }
    }
  }
  return [...methods].some((id) => !access.allowed.includes(id)) ? "This pricing method requires an eligible workspace plan." : null;
}

export function packageTotal(definition: ReusablePackage): number | null {
  const subtotal = definition.price.mode === "calculated" ? definition.components.reduce((sum, component) => {
    if (!component.included) return sum;
    const rate = activeQuantityTiers(component.rate.measure)?.findLast(({ from }) => component.included >= from)?.rate ?? component.rate.amount;
    return sum + roundPricing(BigInt(rate) * BigInt(component.included), 1000n);
  }, 0n) : BigInt(definition.price.amount);
  if (subtotal > BigInt(pricingLimit)) return null;
  const discount = definition.discount;
  if (!discount) return Number(subtotal);
  // Use the same percentage rounding and zero floor as quotation pricing.
  if (discount.mode === "percent") return Number(roundPricing(subtotal * BigInt(10000 - discount.amount), 10000n));
  return Math.max(0, Number(subtotal) - discount.amount);
}

export function serviceRateFromField(field: Field): ServiceRate | null {
  if (!activeField(field) || !sellingField(field) || field.settings?.pricingInputFor) return null;
  const measure = field.measure ?? { unit: "items", step: 1000 };
  const method = field.kind === "checkbox" ? "optional" : field.kind !== "quantity" ? null :
    (Object.keys(serviceChargingMethods) as ServiceChargingMethod[]).find((method) =>
      (serviceChargingMethods[method].units as readonly string[]).includes(measure.unit));
  if (!method) return null;
  return { method, amount: field.rate, taxable: field.taxable !== false, ...(field.kind === "quantity" && { measure }) };
}

export function packageOptionsFromField(field: Field): Option[] {
  return field.kind === "select" && activeField(field) && sellingField(field) && !field.settings?.pricingInputFor
    ? activeOptions(field).filter(({ id, cents }) => (cents > 0 || fieldPreset(field) === "package")
      && !(field.id.startsWith("library-") && id === "skip")) : [];
}

export type ReusableCopy = {
  id: string;
  currency: Currency;
  signature: string;
  identities: string[];
  rates: number[];
  included?: number[];
};

export function reusableCopies(value: unknown): value is ReusableCopy[] {
  return Array.isArray(value) && value.length <= 28 && value.every((copy) =>
    hasKeys(copy, ["id", "currency", "signature", "identities", "rates", "included"]) && uuid(copy.id) && isCurrency(copy.currency)
    && safeFieldText(copy.signature, 2200) && Array.isArray(copy.identities) && copy.identities.length <= packageComponentLimit
    && copy.identities.every(uuid) && new Set(copy.identities).size === copy.identities.length
    && Array.isArray(copy.rates) && copy.rates.length >= 1 && copy.rates.length <= packageComponentLimit + 1
    && copy.rates.every((rate) => integer(rate, pricingLimit))
    && (copy.included === undefined || (Array.isArray(copy.included) && copy.included.length === copy.identities.length
      && copy.included.every((count) => integer(count, quantityLimit)))))
    && new Set(value.map(({ id }) => id)).size === value.length;
}
