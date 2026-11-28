import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { secureCookies, supabaseConfig } from "./src/server/supabase";

export async function proxy(request: NextRequest) {
  if (!process.env.SUPABASE_URL) return NextResponse.next();
  const { url, key } = supabaseConfig();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: secureCookies },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (entries) => {
        entries.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        entries.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  if (request.nextUrl.pathname === "/invite") response.headers.set("Referrer-Policy", "same-origin");
  return response;
}

export const config = { matcher: ["/app/:path*", "/api/workspaces/:path*", "/reset-password", "/invite"] };
