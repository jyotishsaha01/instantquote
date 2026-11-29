import { QuickSampleBuilder } from "../../src/features/quick-sample";
import { templateFor, templates } from "../../src/domain/templates";

export default async function SamplePage({ searchParams }: { searchParams: Promise<{ industry?: string }> }) {
  const { industry } = await searchParams;
  return <QuickSampleBuilder initialTemplate={industry && templateFor(industry) ? industry : templates[0].id} />;
}
