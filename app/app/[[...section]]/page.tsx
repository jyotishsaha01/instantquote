import { notFound } from "next/navigation";
import OwnerShell from "../../../src/features/owner-shell";
import { templates } from "../../../src/domain/templates";

const sections = ["overview", "onboarding", "builder", "leads", "integration", "templates"];

export default async function Page({ params, searchParams }: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ industry?: string; tab?: string }>;
}) {
  const [{ section = [] }, { industry, tab }] = await Promise.all([params, searchParams]);
  const active = section[0] ?? "overview";
  if (section.length > 1 || !sections.includes(active)) notFound();
  return <OwnerShell section={active} industry={templates.some((template) => template.id === industry) ? industry : undefined} initialTab={tab} />;
}
