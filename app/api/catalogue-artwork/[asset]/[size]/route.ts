import { founderAccess } from "../../../../../src/server/founder-studio";
import { artworkBucket, productArtRecord } from "../../../../../src/server/product-artwork";
import { privilegedSupabase } from "../../../../../src/server/supabase";
import { failed } from "../../../../../src/server/workspaces";

export async function GET(_request: Request,{params}: {params:Promise<{asset:string;size:string}>}) {
  try {
    const {asset,size} = await params;
    if (size !== "small" && size !== "cover") return failed(404);
    const artwork = await productArtRecord(asset);
    if (!artwork) return failed(404);
    const released = artwork.environment === "live" && Boolean(artwork.published_at);
    if (!released && (await founderAccess()).status !== 200) return failed(404);
    const {data,error} = await privilegedSupabase().storage.from(artworkBucket).download(artwork.prefix + "/" + size + ".webp");
    if (error || !data) return failed(404);
    return new Response(data,{headers:{"Content-Type":"image/webp","X-Content-Type-Options":"nosniff",
      "Cache-Control":released ? "public, max-age=31536000, immutable" : "private, no-store"}});
  } catch { return failed(503); }
}
