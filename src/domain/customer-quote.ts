import { activeField, activeOptions } from "./field-library.ts";
import { publicPricingLibrary } from "./pricing-library.ts";
import { activeDeposit, activePriceValue, activeTip } from "./pricing-model.ts";
import { publicExperience } from "./quote-experience.ts";
import type { Quote } from "./quote.ts";

export function customerQuote({
  industry, title, business, color, logo, branding, cover, description, currency, fields, pricing, pricingModel,
  locale, timeZone, countryCode, fieldRegion, experience, conditions, design,
}: Quote): Quote {
  const active = new Set(fields.filter(activeField).map(({ id }) => id));
  const publicFields = fields.filter((field) => active.has(field.id)
    && (!field.settings?.serviceAddressFor || active.has(field.settings.serviceAddressFor))
    && (!field.settings?.pricingInputFor || pricingModel?.library?.rules.some(({ id, enabled }) => enabled && id === field.settings?.pricingInputFor)))
    .map((field) => {
      const options = activeOptions(field);
      if (field.measure?.tiersEnabled !== false) return { ...field, options };
      const { tiers: _tiers, tiersEnabled: _enabled, ...measure } = field.measure;
      return { ...field, measure, options };
    });
  return {
    industry, title, business, color, logo, branding, cover, description, currency, locale, timeZone, countryCode, fieldRegion, design,
    fields: publicFields,
    pricing: {
      base: activePriceValue(pricing, "base"), minimum: activePriceValue(pricing, "minimum"),
      surcharge: activePriceValue(pricing, "surcharge"), discount: activePriceValue(pricing, "discount"),
    },
    pricingModel: pricingModel && {
      ...pricingModel,
      rules: pricingModel.rules.filter(({ enabled }) => enabled !== false),
      taxes: pricingModel.taxes.filter(({ enabled }) => enabled !== false),
      tip: activeTip(pricingModel), deposit: activeDeposit(pricingModel),
      ...(pricingModel.library && { library: publicPricingLibrary(pricingModel.library, publicFields) }),
    },
    experience: publicExperience(experience),
    ...(conditions && { conditions: { ...conditions, rules: conditions.rules.map((rule) => ({ ...rule, name: "Customer condition" })) } }),
  };
}
