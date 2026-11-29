import "server-only";

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { privilegedSupabase, sameOrigin } from "./supabase";
import { asProfile, failed, json, coverBucket, logoBucket, workspaceAccess } from "./workspaces";

import { brandImages } from "../domain/branding";

type Image = keyof typeof brandImages;
type Context = { params: Promise<{ id: string }> };

async function read({ params }: Context, kind: Image) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "read");
    if (access.status !== 200) return failed(access.status);
    const path = kind === "logo" ? access.row.logo_path : access.row.cover_path;
    if (!path) return failed(404);
    const { data } = await access.supabase.storage.from(kind === "logo" ? logoBucket : coverBucket).download(path);
    if (!data) return failed(404);
    return new Response(data, { headers: {
      "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return failed(503);
  }
}

async function readImage(request: Request, kind: Image) {
  const { inputBytes, width, height } = brandImages[kind];
  const contentType = request.headers.get("content-type");
  if (!request.body || !contentType || !/^multipart\/form-data\s*;/i.test(contentType)) return;

  let received = 0;
  let tooLarge = false;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > inputBytes + 8192) {
        tooLarge = true;
        controller.error(new Error("Image request exceeds the upload limit."));
        return;
      }
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: { "Content-Type": contentType } }).formData().catch(() => null);
  if (tooLarge) return "too-large" as const;
  const file = form?.get(kind);
  if (!(file instanceof File) || file.size === 0 || file.size > inputBytes) return;
  const mime: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: kind === "logo" ? 4_194_304 : 16_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    if (!metadata.format || !Object.hasOwn(mime, metadata.format) || mime[metadata.format] !== file.type || (metadata.pages ?? 1) !== 1) return;
    const safe = await image.autoOrient().resize(width, height, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    return safe.length <= inputBytes ? safe : undefined;
  } catch {
    return;
  }
}

async function replace(request: Request, { params }: Context, uploading: boolean, kind: Image) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);

    let newPath: string | null = null;
    const { inputBytes, displayLimit } = brandImages[kind];
    const previous = kind === "logo" ? access.row.logo_path : access.row.cover_path;
    const admin = privilegedSupabase();
    const bucket = admin.storage.from(kind === "logo" ? logoBucket : coverBucket);
    if (uploading) {
      const sizeError = () => json({ error: "Choose an image up to " + displayLimit + "." }, 413);
      if (Number(request.headers.get("content-length")) > inputBytes + 8192) return sizeError();
      const image = await readImage(request, kind);
      if (image === "too-large") return sizeError();
      if (!image) return json({ error: "Choose a valid PNG, JPG or WebP image up to " + displayLimit + "." }, 422);
      newPath = `${access.row.id}/${randomUUID()}.webp`;
      const { error } = await bucket.upload(newPath, image, { contentType: "image/webp", upsert: false });
      if (error) return failed(503);
    } else if (!previous) {
      return json(asProfile(access.row));
    }

    const { data: updated, error } = await admin.rpc(kind === "logo" ? "replace_workspace_logo" : "replace_workspace_cover", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_previous_path: previous, p_new_path: newPath,
    });
    if (error) return failed(503); // Keep the staged object if the write outcome is unknown.
    if (!updated) {
      if (newPath && (await bucket.remove([newPath])).error) console.warn("Staged workspace image cleanup needs a retry.");
      return failed(409);
    }
    if (previous) {
      const [forms, quotations] = await Promise.all([
        admin.from("workspace_quote_versions").select("version").eq("workspace_id", id).eq(kind === "logo" ? "logo_path" : "cover_path", previous).limit(1),
        admin.from("workspace_quotation_versions").select("id").eq("workspace_id", id)
          .eq(kind === "logo" ? "snapshot->>logoPath" : "snapshot->>coverPath", previous).limit(1),
      ]);
      if (forms.error || quotations.error) console.warn("Workspace image reference check needs a retry.");
      else if (!forms.data.length && !quotations.data.length && (await bucket.remove([previous])).error) {
        console.warn("Workspace image cleanup needs a retry.");
      }
    }
    return json(asProfile({ ...access.row, [kind === "logo" ? "logo_path" : "cover_path"]: newPath }));
  } catch {
    return failed(503);
  }
}

export function workspaceImageHandlers(kind: Image) {
  return {
    GET: (_request: Request, context: Context) => read(context, kind),
    POST: (request: Request, context: Context) => replace(request, context, true, kind),
    DELETE: (request: Request, context: Context) => replace(request, context, false, kind),
  };
}
