import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { appOrigin, secureCookies, supabaseConfig } from "./supabase-config";

export { appOrigin, privilegedKey, privilegedSupabase, secureCookies, supabaseConfig } from "./supabase-config";

export async function serverSupabase() {
  const { url, key } = supabaseConfig();
  const jar = await cookies();
  return createServerClient(url, key, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: secureCookies },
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

export function sameOrigin(request: Request) {
  return request.headers.get("origin") === appOrigin;
}
