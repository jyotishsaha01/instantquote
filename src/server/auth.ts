import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { sampleDestination } from "../domain/quick-sample";
import { bindSample } from "./quick-sample";
import { NextResponse } from "next/server";
import { appOrigin, privilegedKey, secureCookies, serverSupabase, supabaseConfig } from "./supabase";

const recoveryCookie = "instantquote-recovery";
const nextCookie = "instantquote-next";
const cookieSettings = { httpOnly: true, sameSite: "lax", secure: secureCookies, path: "/" } as const;
const maxRecoverySeconds = 900;

export function formValue(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function safeNext(value: string | undefined, fallback = "/app") {
  if (value === "/invite") return value;
  if (typeof value !== "string" || !value || value.length > 256 || !/^\/app(?:\/|\?|$)/.test(value) || /[\\\x00-\x20]/.test(value)) return fallback;
  const target = new URL(value, appOrigin);
  return target.origin === appOrigin && /^\/app(?:\/|$)/.test(target.pathname) ? target.pathname + target.search : fallback;
}

export function go(path: string, notice?: string, next?: string) {
  const url = new URL(path, appOrigin);
  if (notice) url.searchParams.set("notice", notice);
  if (next && next !== "/app") url.searchParams.set("next", next);
  return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export function validEmail(value: string) {
  return value.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validPassword(value: string) {
  return value.length >= 12 && Buffer.byteLength(value) <= 72;
}

export async function signInToWorkspace(enteredEmail: string, password: string, next: string) {
  const email = enteredEmail.trim().toLowerCase();
  if (!validEmail(email) || !validPassword(password)) return false;
  const { data, error } = await (await serverSupabase()).auth.signInWithPassword({ email, password });
  if (error) return false;
  if (next === sampleDestination && data.user) await bindSample(data.user.id);
  await clearRecovery();
  return true;
}

export function personalName(value: unknown) {
  return typeof value === "string" && value.length <= 100 && value.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
    ? value.trim() : null;
}

export function temporaryAuthClient() {
  const { url, key } = supabaseConfig();
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
}

export async function rememberSignupDestination(next: string) {
  (await cookies()).set(nextCookie, next, { ...cookieSettings, maxAge: 3600 });
}

export async function takeSignupDestination() {
  const jar = await cookies();
  const next = safeNext(jar.get(nextCookie)?.value, "/app/onboarding");
  jar.delete(nextCookie);
  return next;
}

function recoveryProof(sessionId: string, expires: number) {
  return createHmac("sha256", privilegedKey()).update(`${sessionId}:${expires}`).digest("hex");
}

export async function allowRecovery(sessionId: string) {
  const expires = Math.floor(Date.now() / 1000) + maxRecoverySeconds;
  (await cookies()).set(recoveryCookie, `${expires}.${recoveryProof(sessionId, expires)}`, {
    ...cookieSettings, maxAge: maxRecoverySeconds,
  });
}

export async function canRecover(supabase: Awaited<ReturnType<typeof serverSupabase>>) {
  const cookie = (await cookies()).get(recoveryCookie)?.value ?? "";
  const match = /^(\d+)\.([0-9a-f]{64})$/.exec(cookie);
  if (!match || Number(match[1]) <= Date.now() / 1000) return false;
  const { data } = await supabase.auth.getClaims();
  const sessionId = data?.claims.session_id;
  if (typeof sessionId !== "string") return false;
  if (!timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(recoveryProof(sessionId, Number(match[1])), "hex"))) return false;
  const { data: verified, error } = await supabase.auth.getUser();
  return !error && Boolean(verified.user && verified.user.id === data?.claims.sub);
}

export async function clearRecovery() {
  (await cookies()).delete(recoveryCookie);
}
