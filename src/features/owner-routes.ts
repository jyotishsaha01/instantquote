import { notFound } from "next/navigation";
import { connectionProof, websiteAddress } from "../domain/website-integration";
import { templateFor } from "../domain/templates";

export type OwnerRoute = {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ industry?: string; tab?: string; form?: string; template?: string; new?: string; notice?: string; setup?: string; backup?: string; connect?: string; site?: string; share?: string; health?: string }>;
};

export async function ownerRoute({ params, searchParams }: OwnerRoute, authenticated = false) {
  const [{ section = [] }, { industry, tab, form, template, new: newForm, notice, setup, backup, connect, site, share, health }] = await Promise.all([params, searchParams]);
  const active = section[0] ?? "overview";
  const publicDemo = authenticated && (active === "quote" || active === "embed") && section.length === 2 && /^[a-z0-9-]{1,55}$/.test(section[1]);
  if (!publicDemo && (section.length > 1 || !["overview", "onboarding", "builder", "leads", "integration", "templates", ...(authenticated ? ["account", "settings", "team", "quotations", "bookings", "conversion", "quotation-emails", "workspaces", "private-templates", "service-library", "pricing-studio"] : [])].includes(active))) notFound();
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (template !== undefined && (!authenticated || active !== "builder" || form || typeof template !== "string" || !uuid.test(template))) notFound();
  return {
    template,
    startCustom: authenticated && active === "builder" && !form && !template && newForm === "custom",
    active, section, publicDemo,
    share: active === "integration" && share === "1",
    health: active === "integration" && health === "1",
    connection: active === "integration" && typeof connect === "string" && connectionProof.test(connect) ? connect : undefined,
    website: active === "integration" ? websiteAddress(site)?.href : undefined,
    notice: typeof notice === "string" ? notice : undefined,
    backup: typeof backup === "string" && uuid.test(backup) ? backup : undefined,
    industry: templateFor(industry) ? industry : undefined,
    setup: setup === "pricing" || setup === "enquiry" ? setup : undefined,
    tab: tab === "pricing" ? tab : undefined,
    form: typeof form === "string" && uuid.test(form) ? form : undefined,
  };
}
