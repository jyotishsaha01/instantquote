import "server-only";

import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { currentCatalogue } from "./product-catalogue";
import { templateFor } from "../domain/templates";
import { quickSample, sampleExpirySeconds, type QuickSample } from "../domain/quick-sample";
import { privilegedKey, secureCookies } from "./supabase";

const cookieName = "instantquote-sample";
const markerName = "instantquote-sample-seen";
const settings = { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/" } as const;
type PreparedSample = { id: string; expires: number; userId: string | null; sample: QuickSample };

const cookieContext = Buffer.from("instantquote-quick-sample-v1");
function sampleKey() {
  return createHmac("sha256", privilegedKey()).update(cookieContext).digest();
}
async function store(prepared: PreparedSample) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sampleKey(), nonce);
  cipher.setAAD(cookieContext);
  const payload = Buffer.concat([cipher.update(JSON.stringify(prepared), "utf8"), cipher.final()]);
  const cookie = Buffer.concat([nonce, cipher.getAuthTag(), payload]).toString("base64url");
  (await cookies()).set(cookieName, cookie, { ...settings, expires: new Date(prepared.expires) });
}

async function load() {
  const raw = (await cookies()).get(cookieName)?.value ?? "";
  if (!/^[A-Za-z0-9_-]{40,1800}$/.test(raw)) return null;
  try {
    const value = Buffer.from(raw, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", sampleKey(), value.subarray(0, 12));
    decipher.setAAD(cookieContext);
    decipher.setAuthTag(value.subarray(12, 28));
    const payload = Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]);
    const stored = JSON.parse(payload.toString("utf8")) as PreparedSample;
    const catalogue = await currentCatalogue();
    const sample = quickSample(stored.sample, (id) => catalogue.cards.some((card) => card.id === (templateFor(id)?.id ?? id)));
    if (!sample || stored.expires <= Date.now()) return null;
    return { ...stored, sample };
  } catch { return null; }
}

export async function prepareSample(sample: QuickSample, userId?: string) {
  await store({ sample, userId: userId ?? null, id: randomUUID(), expires: Date.now() + sampleExpirySeconds * 1000 });
}

export async function bindSample(userId: string) {
  const prepared = await load();
  if (prepared && !prepared.userId) await store({ ...prepared, userId });
}

export async function sampleFor(userId: string) {
  const prepared = await load();
  return prepared?.userId === userId ? prepared : null;
}

export async function clearSample() {
  (await cookies()).delete(cookieName);
}

export async function firstSampleToday() {
  const jar = await cookies();
  const day = new Date().toISOString().slice(0, 10);
  const marker = createHmac("sha256", privilegedKey()).update("sample-event:" + day).digest("base64url");
  if (jar.get(markerName)?.value === marker) return false;
  jar.set(markerName, marker, { ...settings, maxAge: 86400 });
  return true;
}
