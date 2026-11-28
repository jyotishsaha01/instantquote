import "server-only";

import { createClient } from "@supabase/supabase-js";
import { readAppEnvironment } from "../config/environment.ts";

const environment = readAppEnvironment(process.env);
export const appOrigin = environment.appOrigin;
export const secureCookies = environment.mode === "production";

function backendConfig() {
  if (!environment.supabase) throw new Error("Configure the isolated local Supabase stack.");
  return environment.supabase;
}

export function supabaseConfig() {
  const { url, publishableKey } = backendConfig();
  return { url, key: publishableKey };
}

export function privilegedKey() {
  return backendConfig().secretKey;
}

export function privilegedSupabase() {
  return createClient(supabaseConfig().url, privilegedKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
