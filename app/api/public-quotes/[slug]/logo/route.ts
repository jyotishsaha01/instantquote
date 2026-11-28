import { readPublishedQuote } from "../../../../../src/server/quote-publications";
import { privilegedSupabase } from "../../../../../src/server/supabase";
import { logoBucket } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const quote = await readPublishedQuote((await params).slug);
    if (!quote?.logoPath || new URL(request.url).searchParams.get("v") !== String(quote.version)) {
      return new Response(null, { status: 404, headers });
    }
    const { data } = await privilegedSupabase().storage.from(logoBucket).download(quote.logoPath);
    return data ? new Response(data, { headers: { ...headers, "Content-Type": "image/webp" } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
