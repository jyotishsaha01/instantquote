import { QuickSampleBuilder } from "../../src/features/quick-sample";
import { templates } from "../../src/domain/templates";

export default async function SamplePage({ searchParams }: { searchParams: Promise<{ industry?: string }> }) {
  const { industry } = await searchParams;
  const selected = templates.find(({ id }) => id === industry) ?? templates[0];
  return <QuickSampleBuilder initialTemplate={selected.id} />;
}
