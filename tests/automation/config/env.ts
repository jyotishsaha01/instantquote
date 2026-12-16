import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readAppEnvironment } from "../../../src/config/environment.ts";

export interface QaEnvironment {
  repoRoot: string;
  baseURL: string;
  host: string;
  port: number;
  reuseExistingServer: boolean;
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseSecretKey: string;
  mailpitUrl: string;
  testDbUrl: string;
  discoveryOnly: boolean;
  expectedAppCommit?: string;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0"]);

export function assertSafeLocalTarget(rawUrl: string, label: string, allowExtraHosts = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL for ${label}.`);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname.endsWith(".supabase.co") || hostname.endsWith(".supabase.in")) {
    throw new Error(`QA safety block: hosted Supabase target forbidden for ${label} (${hostname}).`);
  }
  const allowed = new Set(
    (process.env.QA_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => {
        try {
          return new URL(s.trim()).hostname.toLowerCase();
        } catch {
          return s.trim().toLowerCase();
        }
      })
      .filter(Boolean),
  );
  if (!LOOPBACK_HOSTS.has(hostname) && !(allowExtraHosts && allowed.has(hostname))) {
    throw new Error(
      `QA safety block: ${label} must target a local loopback address (got ${parsed.origin}). Set QA_ALLOWED_ORIGINS only for authorized isolated staging.`,
    );
  }
  return parsed;
}

export function isDiscoveryOnlyInvocation(): boolean {
  const listing = process.argv.includes("--list");
  if (!listing && process.env.QA_DISCOVERY_ONLY === "1") {
    throw new Error("QA_DISCOVERY_ONLY requires Playwright --list.");
  }
  return listing;
}

function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const entries: Record<string, string> = {};
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const rawValue = line.slice(eq + 1).trim();
    entries[key] = rawValue.replace(/^(['"])(.*)\1$/u, "$2");
  }
  return entries;
}

export function resolveRepoRoot(): string {
  return resolve(import.meta.dirname, "../../..");
}

export function loadQaEnvironment(options?: { discoveryOnly?: boolean }): QaEnvironment {
  const repoRoot = resolveRepoRoot();
  const discoveryOnly = options?.discoveryOnly ?? isDiscoveryOnlyInvocation();
  const fileEnv = parseEnvFile(resolve(repoRoot, ".env.local"));
  const merged: Record<string, string | undefined> = { ...fileEnv, ...process.env };

  if (merged.INSTANTQUOTE_ENV === "production") {
    throw new Error("QA automation refuses to run against INSTANTQUOTE_ENV=production.");
  }

  const baseURL = assertSafeLocalTarget(
    process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3016",
    "baseURL",
    true,
  ).origin;

  const validated = readAppEnvironment({
    ...merged,
    INSTANTQUOTE_ENV: "local",
    INSTANTQUOTE_APP_ORIGIN: baseURL,
  });

  if (!validated.supabase) {
    if (discoveryOnly) {
      const parsedBase = new URL(baseURL);
      return {
        repoRoot,
        baseURL,
        host: parsedBase.hostname,
        port: Number(parsedBase.port || "3016"),
        reuseExistingServer: false,
        supabaseUrl: "http://127.0.0.1:54321",
        supabasePublishableKey: "discovery-placeholder",
        supabaseSecretKey: "discovery-placeholder",
        mailpitUrl: "http://127.0.0.1:54324",
        testDbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
        discoveryOnly: true,
        expectedAppCommit: process.env.QA_APP_COMMIT || undefined,
      };
    }
    throw new Error(
      "QA automation requires an isolated local Supabase stack. Run `npm run backend:start` first.",
    );
  }

  const mailpitUrl = merged.INSTANTQUOTE_MAILPIT_URL;
  const testDbUrl = merged.INSTANTQUOTE_TEST_DB_URL;
  if (!mailpitUrl || !testDbUrl) {
    throw new Error(
      "Missing INSTANTQUOTE_MAILPIT_URL or INSTANTQUOTE_TEST_DB_URL in .env.local. Run `npm run backend:start`.",
    );
  }

  assertSafeLocalTarget(validated.supabase.url, "supabaseUrl");
  const safeMailpit = assertSafeLocalTarget(mailpitUrl, "mailpitUrl");
  assertSafeLocalTarget(testDbUrl, "testDbUrl");

  const parsedBase = new URL(validated.appOrigin);
  return {
    repoRoot,
    baseURL: validated.appOrigin,
    host: parsedBase.hostname,
    port: Number(parsedBase.port || "3016"),
    reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
    supabaseUrl: validated.supabase.url,
    supabasePublishableKey: validated.supabase.publishableKey,
    supabaseSecretKey: validated.supabase.secretKey,
    mailpitUrl: safeMailpit.origin,
    testDbUrl,
    discoveryOnly: false,
    expectedAppCommit: process.env.QA_APP_COMMIT || undefined,
  };
}
