import { founderAccess } from "../../../../src/server/founder-studio";
import { studioArtworkList, uploadProductArtwork } from "../../../../src/server/product-artwork";
import { sameOrigin } from "../../../../src/server/supabase";
import { failed, json } from "../../../../src/server/workspaces";

export async function GET(request: Request) {
  return handle(request,false);
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  return handle(request,true);
}

async function handle(request: Request,upload: boolean) {
  try {
    const authority = await founderAccess();
    if (authority.status !== 200) return failed(authority.status);
    const environment = new URL(request.url).searchParams.get("environment");
    if (environment !== "live" && environment !== "sandbox") return failed(400);
    if (!upload) return json(await studioArtworkList(environment));
    const result = await uploadProductArtwork(request,environment,authority.account.user.id);
    if (result === "size") return json({error:"Choose an image under 5 MB."},413);
    if (result === "invalid") return json({error:"Choose a valid PNG, JPEG or WebP and record who generated it and where."},422);
    return json(result,201);
  } catch { return failed(503); }
}
