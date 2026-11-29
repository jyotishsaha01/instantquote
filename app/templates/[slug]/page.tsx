import { notFound } from "next/navigation";
import { QuickSampleBuilder } from "../../../src/features/quick-sample";
import { templateFor } from "../../../src/domain/templates";

export default async function TemplatePreview({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ workspace?: string }>;
}) {
  const { slug } = await params;
  const { workspace } = await searchParams;
  const template = templateFor(slug);
  if (!template) notFound();
  return <QuickSampleBuilder key={template.id} initialTemplate={template.id} immediate workspacePreview={workspace === "1"} />;
}
