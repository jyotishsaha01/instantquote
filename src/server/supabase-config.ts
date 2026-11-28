import "server-only";

import { createClient } from "@supabase/supabase-js";

export const appOrigin = "http://127.0.0.1:3014";

export function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) {
    throw new Error("Configure the isolated local Supabase stack.");
  }
  return { url, key };
}

export function privilegedKey() {
  supabaseConfig();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Configure the isolated local Supabase key.");
  return key;
}

export function privilegedSupabase() {
  return createClient(supabaseConfig().url, privilegedKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
