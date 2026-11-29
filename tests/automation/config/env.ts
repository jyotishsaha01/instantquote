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

export function loadQaEnvironment(): QaEnvironment {
  const repoRoot = resolveRepoRoot();
  const fileEnv = parseEnvFile(resolve(repoRoot, ".env.local"));
  const merged: Record<string, string | undefined> = { ...fileEnv, ...process.env };

  if (merged.INSTANTQUOTE_ENV === "production") {
    throw new Error("QA automation refuses to run against INSTANTQUOTE_ENV=production.");
  }

  const baseURL = new URL(
    process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3016",
  ).origin;

  const validated = readAppEnvironment({
    ...merged,
    INSTANTQUOTE_ENV: "local",
    INSTANTQUOTE_APP_ORIGIN: baseURL,
  });

  if (!validated.supabase) {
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
    mailpitUrl: new URL(mailpitUrl).origin,
    testDbUrl,
  };
}
