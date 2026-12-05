import "server-only";

import { cache } from "react";
import { customerQuote } from "../domain/customer-quote";
import { productCatalogue } from "../domain/product-catalogue";
import { productQuote, type ProductTemplate } from "../domain/product-configuration";
import { defaultQuotationEmailTemplate, quotationEmailTemplate } from "../domain/quotation-email-template";
import { pricingRestriction, templateTierRestriction, type PricingAccess } from "../domain/pricing-entitlements";
import type { QuickSample } from "../domain/quick-sample";
import { templateFor } from "../domain/templates";
import type { DraftConfiguration } from "../domain/quote-draft";
import { releasedProduct } from "./founder-studio";
import { privilegedSupabase } from "./supabase";

export const currentCatalogue = cache(async () => productCatalogue(await releasedProduct()));

export async function catalogueView() {
  const { samples, ...catalogue } = await currentCatalogue();
  return { ...catalogue,samples:Object.fromEntries(Object.entries(samples).map(([id,quote]) => [id,customerQuote(quote)])) };
}

export async function productTemplateRelease(origin: string, configuration?: DraftConfiguration, pinnedVersion?: number | null): Promise<ProductTemplate | null> {
  const revision = pinnedVersion ? pinnedVersion + 1 : configuration?.design?.revision;
  if (!revision || revision < 2 || (!pinnedVersion && configuration?.design?.templateId !== origin)
    || !/^TPL-[A-Z0-9]{1,16}-[0-9]{3,6}$/.test(origin)) return null;
  // The release number is recorded in the copied template design. Historical
  // releases remain available to existing forms after activation or retirement.
  const { data,error } = await privilegedSupabase().from("product_configuration_versions").select("snapshot,active")
    .eq("environment","live").eq("kind","template").eq("key",origin).eq("version",revision - 1).maybeSingle();
  if (error) throw error;
  return data?.active ? data.snapshot as ProductTemplate : null;
}

export async function productTemplateBaseline(origin: string, configuration: DraftConfiguration, pinnedVersion?: number | null) {
  return (await productTemplateRelease(origin,configuration,pinnedVersion))?.configuration ?? null;
}

export async function savedProductSample(sample: QuickSample) {
  const id = templateFor(sample.template)?.id ?? sample.template;
  if (!sample.release) return undefined;
  const release = await productTemplateRelease(id,undefined,sample.release - 1);
  if (!release) throw new Error("The sample release is unavailable.");
  return productQuote(release);
}

export async function productPricingRestriction(configuration: DraftConfiguration, access: PricingAccess, origin: string,
  pinnedVersion?: number | null) {
  const release = await productTemplateRelease(origin,configuration,pinnedVersion);
  if (release?.eligiblePlans && !release.eligiblePlans.includes(access.plan ?? "free")
    && configuration.pricingModel?.rules.some(({id,enabled}) => enabled !== false && id.startsWith("offer-"))) {
    return "A configured discount is outside this workspace’s approved plan. The existing form history is preserved.";
  }
  const issue = pricingRestriction(configuration,access,origin,release ? { title:release.name,tier:release.tier } : undefined);
  if (issue) return issue;
  const appearance = configuration.design?.templateId;
  if (appearance && appearance !== origin) {
    const design = await productTemplateRelease(appearance,configuration);
    if (design) return templateTierRestriction(appearance,access,{title:design.name,tier:design.tier});
  }
  return null;
}

export async function productEmailDefault() {
  const records = await releasedProduct();
  const template = records.find(({kind,key,active}) => kind === "notification" && key === "quotation-email" && active);
  return quotationEmailTemplate(template?.snapshot) ?? defaultQuotationEmailTemplate;
}
