import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { asProfile, failed, json, logoBucket, maxLogoBytes, workspaceAccess } from "../../../../../src/server/workspaces";

export const runtime = "nodejs";
const maxLogoRequestBytes = maxLogoBytes + 8192;
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "read");
    if (access.status !== 200) return failed(access.status);
    if (!access.row.logo_path) return failed(404);
    const { data } = await access.supabase.storage.from(logoBucket).download(access.row.logo_path);
    if (!data) return failed(404);
    return new Response(data, { headers: {
      "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return failed(503);
  }
}

async function logoImage(request: Request) {
  const contentType = request.headers.get("content-type");
  if (!request.body || !contentType || !/^multipart\/form-data\s*;/i.test(contentType)) return;

  let received = 0;
  let tooLarge = false;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxLogoRequestBytes) {
        tooLarge = true;
        controller.error(new Error("Logo request exceeds the upload limit."));
        return;
      }
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: { "Content-Type": contentType } }).formData().catch(() => null);
  if (tooLarge) return "too-large" as const;
  const file = form?.get("logo");
  if (!(file instanceof File) || file.size === 0 || file.size > maxLogoBytes) return;
  const mime: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 4_194_304, failOn: "warning" });
    const metadata = await image.metadata();
    if (!metadata.format || !Object.hasOwn(mime, metadata.format) || mime[metadata.format] !== file.type || (metadata.pages ?? 1) !== 1) return;
    const safe = await image.autoOrient().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    return safe.length <= maxLogoBytes ? safe : undefined;
  } catch {
    return;
  }
}

async function replace(request: Request, { params }: Context, uploading: boolean) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);

    let newPath: string | null = null;
    const previous = access.row.logo_path;
    const admin = privilegedSupabase();
    const bucket = admin.storage.from(logoBucket);
    if (uploading) {
      if (Number(request.headers.get("content-length")) > maxLogoRequestBytes) return failed(413);
      const image = await logoImage(request);
      if (image === "too-large") return failed(413);
      if (!image) return failed(422);
      newPath = `${access.row.id}/${randomUUID()}.webp`;
      const { error } = await bucket.upload(newPath, image, { contentType: "image/webp", upsert: false });
      if (error) return failed(503);
    } else if (!previous) {
      return json(asProfile(access.row));
    }

    const { data: updated, error } = await admin.rpc("replace_workspace_logo", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_previous_path: previous, p_new_path: newPath,
    });
    if (error) return failed(503); // Keep the staged object if the write outcome is unknown.
    if (!updated) {
      if (newPath && (await bucket.remove([newPath])).error) console.warn("Staged workspace logo cleanup needs a retry.");
      return failed(409);
    }
    if (previous) {
      const [forms, quotations] = await Promise.all([
        admin.from("workspace_quote_versions").select("version").eq("workspace_id", id).eq("logo_path", previous).limit(1),
        admin.from("workspace_quotation_versions").select("id").eq("workspace_id", id)
          .eq("snapshot->>logoPath", previous).limit(1),
      ]);
      if (forms.error || quotations.error) console.warn("Workspace logo reference check needs a retry.");
      else if (!forms.data.length && !quotations.data.length && (await bucket.remove([previous])).error) {
        console.warn("Workspace logo cleanup needs a retry.");
      }
    }
    return json(asProfile({ ...access.row, logo_path: newPath }));
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, context: Context) {
  return replace(request, context, true);
}

export async function DELETE(request: Request, context: Context) {
  return replace(request, context, false);
}
