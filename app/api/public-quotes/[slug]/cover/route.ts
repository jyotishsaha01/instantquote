import { publishedQuoteImage } from "../../../../../src/server/quote-publications";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return publishedQuoteImage(request, (await params).slug, "cover");
}
