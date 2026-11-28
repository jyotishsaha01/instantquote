import { notFound } from "next/navigation";
import { templates } from "../domain/templates";

export type OwnerRoute = {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ industry?: string; tab?: string }>;
};

export async function ownerRoute({ params, searchParams }: OwnerRoute, authenticated = false) {
  const [{ section = [] }, { industry, tab }] = await Promise.all([params, searchParams]);
  const active = section[0] ?? "overview";
  const publicDemo = authenticated && (active === "quote" || active === "embed") && section.length === 2 && /^[a-z0-9-]{1,55}$/.test(section[1]);
  if (!publicDemo && (section.length > 1 || !["overview", "onboarding", "builder", "leads", "integration", "templates", ...(authenticated ? ["settings", "team"] : [])].includes(active))) notFound();
  return {
    active, section, publicDemo,
    industry: templates.some((template) => template.id === industry) ? industry : undefined,
    tab: tab === "pricing" ? tab : undefined,
  };
}
