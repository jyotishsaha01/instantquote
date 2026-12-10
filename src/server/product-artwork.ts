import "server-only";

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { studioArtwork } from "../domain/template-design";
import type { ProductEnvironment } from "../domain/product-configuration";
import { privilegedSupabase } from "./supabase";

export const artworkBucket = "product-artwork";
export const artworkUploadLimit = 5_000_000;

function assetPrefix(environment: ProductEnvironment,id: string) {
  return `${environment}/${id.replaceAll("-","")}`;
}

export async function productArtRecord(artwork: string) {
  if (!studioArtwork(artwork)) return null;
  const [,environment,id] = artwork.split("-");
  const uuid = [id.slice(0,8),id.slice(8,12),id.slice(12,16),id.slice(16,20),id.slice(20)].join("-");
  const { data,error } = await privilegedSupabase().from("product_artwork")
    .select("id,environment,published_at").eq("environment",environment).eq("id",uuid).maybeSingle();
  if (error) throw error;
  return data ? { ...data, prefix:assetPrefix(environment as ProductEnvironment,id) } : null;
}

export async function studioArtworkList(environment: ProductEnvironment) {
  const {data,error} = await privilegedSupabase().from("product_artwork").select("id,title,provenance,published_at")
    .eq("environment",environment).order("uploaded_at",{ascending:false}).limit(200);
  if (error) throw error;
  return data.map(({id,title,provenance,published_at}) =>
    ({key:`studio-${environment}-${id.replaceAll("-","")}`,title,provenance,released:Boolean(published_at)}));
}

export async function uploadProductArtwork(request: Request,environment: ProductEnvironment,actor: string) {
  const mediaType = request.headers.get("content-type");
  const inputTypes = {jpeg:"image/jpeg",png:"image/png",webp:"image/webp"} as const;
  if (!request.body || !mediaType?.toLowerCase().startsWith("multipart/form-data;")) return "invalid";
  let length = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller) {
      length += chunk.byteLength;
      if (length > artworkUploadLimit + 8192) controller.error(new Error("Artwork upload exceeds the limit."));
      else controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body,{headers:{"Content-Type":mediaType}}).formData().catch(() => null);
  if (length > artworkUploadLimit + 8192) return "size";
  const image = form?.get("image");
  const title = form?.get("title");
  const provenance = form?.get("provenance");
  const validText = (value: unknown,max: number): value is string => typeof value === "string" && Boolean(value.trim())
    && value.length <= max && value.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
  if (!validText(title,80) || !validText(provenance,280) || form?.get("rights") !== "confirmed"
    || !(image instanceof File) || !image.size) return "invalid";
  if (image.size > artworkUploadLimit) return "size";
  let variants: Buffer[];
  try {
    const picture = sharp(Buffer.from(await image.arrayBuffer()),{limitInputPixels:16_000_000,failOn:"warning"});
    const {format,pages} = await picture.metadata();
    if (!format || !Object.hasOwn(inputTypes,format) || inputTypes[format as keyof typeof inputTypes] !== image.type || (pages ?? 1) !== 1)
      return "invalid";
    variants = await Promise.all([640,1360].map((width) => picture.clone().autoOrient()
      .resize({width,height:Math.floor(width * .75),fit:"inside",withoutEnlargement:true}).webp({quality:82}).toBuffer()));
  } catch { return "invalid"; }
  if (variants.some((file) => file.byteLength > 2_000_000)) return "size";
  const id = randomUUID();
  const admin = privilegedSupabase();
  const bucket = admin.storage.from(artworkBucket);
  const paths = ["small","cover"].map((kind) => assetPrefix(environment,id) + "/" + kind + ".webp");
  try {
    for (const [index,path] of paths.entries()) {
      const {error} = await bucket.upload(path,variants[index],{contentType:"image/webp",upsert:false});
      if (error) throw error;
    }
    const {error} = await admin.from("product_artwork").insert({id,environment,title:title.trim(),provenance:provenance.trim(),actor});
    if (error) throw error;
  } catch {
    await bucket.remove(paths);
    throw new Error("Artwork could not be stored.");
  }
  return {key:`studio-${environment}-${id.replaceAll("-","")}`,title:title.trim()};
}
