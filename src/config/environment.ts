type Variables = Record<string, string | undefined>;
type EnvironmentMode = "local" | "production";

export const localAppOrigin = "http://127.0.0.1:3014";

function invalid(name: string, condition: string): never {
  throw new Error(`Invalid InstantQuote environment: ${name} ${condition}.`);
}

function origin(value: string | undefined, name: string, mode: EnvironmentMode) {
  const url = value && URL.parse(value);
  if (!url || !value || /[\s\\?#]/u.test(value) || url.username || url.password || url.pathname !== "/") {
    return invalid(name, "must be an origin without credentials, a path, query or fragment");
  }
  if (mode === "local" && !/^http:\/\/127\.0\.0\.1:[0-9]+\/?$/.test(value)) {
    return invalid(name, "must be an HTTP origin on 127.0.0.1 with an explicit port in local mode");
  }
  if (mode === "production" && (url.protocol !== "https:" || !url.hostname.includes(".")
    || !/[a-z]$/i.test(url.hostname) || /(?:^|\.)(localhost|local)$/i.test(url.hostname))) {
    return invalid(name, "must be an HTTPS origin on a non-local hostname in production mode");
  }
  return url.origin;
}

export function readAppEnvironment(env: Variables) {
  const mode = env.INSTANTQUOTE_ENV ?? "local";
  if (mode !== "local" && mode !== "production") return invalid("INSTANTQUOTE_ENV", "must be local or production");

  const secretKey = env.SUPABASE_SECRET_KEY;
  const testDatabase = env.INSTANTQUOTE_TEST_DB_URL;
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith("NEXT_PUBLIC_") && value && (
      /SECRET|SERVICE_ROLE|PASSWORD|(?:DATABASE|TEST_DB)_URL/i.test(name)
      || value === secretKey || value === testDatabase || value.includes("sb_secret_")
    )) return invalid("NEXT_PUBLIC_*", "must not contain server credentials");
  }

  const appOrigin = origin(env.INSTANTQUOTE_APP_ORIGIN ?? (mode === "local" ? localAppOrigin : undefined),
    "INSTANTQUOTE_APP_ORIGIN", mode);
  if (mode === "production" && (env.INSTANTQUOTE_MAILPIT_URL || testDatabase)) {
    return invalid("INSTANTQUOTE_MAILPIT_URL and INSTANTQUOTE_TEST_DB_URL", "must be unset in production mode");
  }
  if (env.INSTANTQUOTE_MAILPIT_URL) origin(env.INSTANTQUOTE_MAILPIT_URL, "INSTANTQUOTE_MAILPIT_URL", "local");
  if (testDatabase) {
    const url = URL.parse(testDatabase);
    if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1"
      || !url.port || !url.pathname.slice(1) || url.search || url.hash) {
      return invalid("INSTANTQUOTE_TEST_DB_URL", "must point to the isolated loopback PostgreSQL service");
    }
  }

  const { SUPABASE_URL: backendUrl, SUPABASE_PUBLISHABLE_KEY: publishableKey } = env;
  if (mode === "local" && !backendUrl && !publishableKey && !secretKey && !env.INSTANTQUOTE_MAILPIT_URL && !testDatabase) {
    return { mode, appOrigin, supabase: null };
  }
  const url = origin(backendUrl, "SUPABASE_URL", mode);
  if (!publishableKey || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
    return invalid("SUPABASE_PUBLISHABLE_KEY", "must be a Supabase publishable key");
  }
  if (!secretKey || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secretKey)) {
    return invalid("SUPABASE_SECRET_KEY", "must be a Supabase server secret key");
  }
  return { mode, appOrigin, supabase: { url, publishableKey, secretKey } };
}
