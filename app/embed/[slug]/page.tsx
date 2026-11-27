import PublicQuote from "../../../src/features/public-quote";

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicQuote slug={slug} embed />;
}
