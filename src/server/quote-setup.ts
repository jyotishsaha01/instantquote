import "server-only";

import type { BusinessProfile } from "../domain/business-profile";
import { applyBusiness } from "../domain/business-profile";
import { legacyCurrencyPrices, type Quote } from "../domain/quote";
import type { SavedDraft } from "../domain/quote-draft";
import type { QuoteSetupCheck, QuoteSetupChecks } from "../domain/quote-setup";
import { privilegedSupabase, type serverSupabase } from "./supabase";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export function quoteFromSavedDraft({ configuration }: SavedDraft, profile: BusinessProfile): Quote {
  const currency = configuration.currencyOverride ?? profile.currency;
  return applyBusiness({ ...legacyCurrencyPrices(configuration, currency), currency, locale: profile.locale, timeZone: profile.timeZone, countryCode: profile.countryCode,
    business: profile.name, logo: profile.logoUrl, color: profile.color }, profile, configuration.appearance);
}

export async function readQuoteSetupChecks(client: Client, workspaceId: string, formId: string): Promise<QuoteSetupChecks> {
  const { data, error } = await client.from("workspace_quote_setup_checks").select("check_kind,version")
    .eq("workspace_id", workspaceId).eq("form_id", formId);
  if (error) throw error;
  return Object.fromEntries(data.map(({ check_kind, version }) => [check_kind, version]));
}

export function recordQuoteSetupCheck(workspaceId: string, userId: string, formId: string, kind: QuoteSetupCheck, version: number) {
  return privilegedSupabase().rpc("record_quote_setup_check", {
    p_workspace_id: workspaceId, p_actor_id: userId, p_form_id: formId, p_kind: kind, p_version: version,
  });
}
