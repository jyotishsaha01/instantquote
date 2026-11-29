import { currencies } from "./business-profile.ts";
import { manualQuotationVersion } from "./manual-quotation.ts";
import { maxCents, type Currency } from "./quote.ts";

export type CatalogueService = { id: string; name: string; currency: Currency; unitCents: number; version: number; archived: boolean };
export type ServiceCataloguePage = { services: CatalogueService[]; hasMore: boolean };

export function catalogueServiceChange(input: Record<string, unknown> | null) {
  if (!input || !manualQuotationVersion(input.version, 0)) return null;
  const { action, version, name, currency, unitCents } = input;
  if (action === "archive" || action === "restore") {
    return version > 0 && Object.keys(input).every((key) => key === "action" || key === "version")
      ? { action, version, name: null, currency: null, unitCents: null } : null;
  }
  if (action !== "save" || Object.keys(input).some((key) => !["action", "version", "name", "currency", "unitCents"].includes(key))
    || typeof name !== "string" || !name.trim() || name.length > 120 || !name.isWellFormed() || /[\u0000-\u001f\u007f]/u.test(name)
    || !currencies.some((code) => code === currency) || typeof unitCents !== "number" || !Number.isInteger(unitCents)
    || unitCents < 0 || unitCents > maxCents) return null;
  return { action, version, name: name.trim(), currency: currency as Currency, unitCents };
}

export function serviceCatalogueFilters(params: URLSearchParams) {
  const page = params.get("page") ?? "1";
  const query = (params.get("q") ?? "").trim();
  const currency = params.get("currency");
  const status = params.get("status") ?? "active";
  if (!/^[1-9][0-9]{0,3}$/.test(page) || query.length > 120 || !query.isWellFormed() || /[\u0000-\u001f\u007f]/u.test(query)
    || (currency !== null && !currencies.some((code) => code === currency)) || (status !== "active" && status !== "archived")) return null;
  return { page: Number(page), query, currency, status };
}
