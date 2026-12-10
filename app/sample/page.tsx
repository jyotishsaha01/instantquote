import { catalogueView } from "../../src/server/product-catalogue";
import { ProductCatalogue } from "../../src/features/product-catalogue";
import { QuickSampleBuilder } from "../../src/features/quick-sample";
import { templateFor, templates } from "../../src/domain/templates";

export default async function SamplePage({ searchParams }: { searchParams: Promise<{ industry?: string }> }) {
  const { industry } = await searchParams;
  const catalogue = await catalogueView();
  const first = catalogue.cards.find(({id}) => id === industry || id === templateFor(industry)?.id);
  return <ProductCatalogue value={catalogue}><QuickSampleBuilder initialTemplate={first?.id ?? catalogue.cards[0]?.id ?? templates[0].id} /></ProductCatalogue>;
}
