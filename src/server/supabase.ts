import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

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

export async function serverSupabase() {
  const { url, key } = supabaseConfig();
  const jar = await cookies();
  return createServerClient(url, key, {
    cookieOptions: { httpOnly: true, sameSite: "lax" },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (entries) => {
        try {
          entries.forEach(({ name, value, options }) => jar.set(name, value, options));
        } catch {
          // Server components are read-only. The request proxy handles session refresh.
        }
      },
    },
  });
}

export function privilegedSupabase() {
  return createClient(supabaseConfig().url, privilegedKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function sameOrigin(request: Request) {
  return request.headers.get("origin") === appOrigin;
}
