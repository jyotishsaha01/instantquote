import { catalogueView } from "../../../src/server/product-catalogue";
import { ProductCatalogue } from "../../../src/features/product-catalogue";
import { notFound } from "next/navigation";
import { QuickSampleBuilder } from "../../../src/features/quick-sample";
import { templateFor } from "../../../src/domain/templates";

export default async function TemplatePreview({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ workspace?: string }>;
}) {
  const { slug } = await params;
  const { workspace } = await searchParams;
  const catalogue = await catalogueView();
  const alias = templateFor(slug)?.id;
  const template = catalogue.cards.find((item) => item.slug === slug || item.id === slug || item.id === alias);
  if (!template) notFound();
  return <ProductCatalogue value={catalogue}><QuickSampleBuilder key={template.id} initialTemplate={template.id} immediate workspacePreview={workspace === "1"} /></ProductCatalogue>;
}
