import { notFound } from "next/navigation";
import { templates } from "../domain/templates";

export type OwnerRoute = {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ industry?: string; tab?: string; form?: string; notice?: string; setup?: string }>;
};

export async function ownerRoute({ params, searchParams }: OwnerRoute, authenticated = false) {
  const [{ section = [] }, { industry, tab, form, notice, setup }] = await Promise.all([params, searchParams]);
  const active = section[0] ?? "overview";
  const publicDemo = authenticated && (active === "quote" || active === "embed") && section.length === 2 && /^[a-z0-9-]{1,55}$/.test(section[1]);
  if (!publicDemo && (section.length > 1 || !["overview", "onboarding", "builder", "leads", "integration", "templates", ...(authenticated ? ["account", "settings", "team", "quotations", "conversion", "quotation-emails", "workspaces"] : [])].includes(active))) notFound();
  return {
    active, section, publicDemo,
    notice: typeof notice === "string" ? notice : undefined,
    industry: templates.some((template) => template.id === industry) ? industry : undefined,
    setup: setup === "pricing" || setup === "enquiry" ? setup : undefined,
    tab: tab === "pricing" ? tab : undefined,
    form: typeof form === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(form) ? form : undefined,
  };
}
