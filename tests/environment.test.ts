import { test } from "node:test";
import assert from "node:assert/strict";
import { readAppEnvironment } from "../src/config/environment.ts";

const local = {
  SUPABASE_URL: "http://127.0.0.1:30576",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_" + "synthetic_test",
  SUPABASE_SECRET_KEY: "sb_secret_" + "synthetic_test",
  INSTANTQUOTE_MAILPIT_URL: "http://127.0.0.1:32343",
  INSTANTQUOTE_TEST_DB_URL: "postgresql://127.0.0.1:31236/postgres",
};
const production = {
  INSTANTQUOTE_ENV: "production",
  INSTANTQUOTE_APP_ORIGIN: "https://app.example.com/",
  SUPABASE_URL: "https://api.example.com/",
  SUPABASE_PUBLISHABLE_KEY: local.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: local.SUPABASE_SECRET_KEY,
};

test("F21-02 local demo and the isolated backend validate independently of the Next.js build mode", () => {
  assert.deepEqual(readAppEnvironment({ NODE_ENV: "production" }), {
    mode: "local", appOrigin: "http://127.0.0.1:3014", supabase: null,
  });
  const configured = readAppEnvironment(local);
  assert.equal(configured.mode, "local");
  assert.equal(configured.supabase?.url, local.SUPABASE_URL);
  assert.throws(() => readAppEnvironment({ ...local, SUPABASE_SECRET_KEY: "" }), /SUPABASE_SECRET_KEY/);
  assert.throws(() => readAppEnvironment({ ...local, SUPABASE_URL: production.SUPABASE_URL }), /SUPABASE_URL/);
  assert.throws(() => readAppEnvironment({ ...local, INSTANTQUOTE_MAILPIT_URL: "https://example.com" }), /MAILPIT_URL/);
  assert.throws(() => readAppEnvironment({ ...local, INSTANTQUOTE_TEST_DB_URL: "postgresql://example.com:5432/postgres" }), /TEST_DB_URL/);
});

test("F21-02 explicit production configuration requires HTTPS and excludes local services", () => {
  const configured = readAppEnvironment(production);
  assert.equal(configured.mode, "production");
  assert.equal(configured.appOrigin, "https://app.example.com");
  assert.equal(configured.supabase?.url, "https://api.example.com");
  assert.throws(() => readAppEnvironment({ ...production, INSTANTQUOTE_APP_ORIGIN: "" }), /INSTANTQUOTE_APP_ORIGIN/);
  assert.throws(() => readAppEnvironment({ ...production, SUPABASE_URL: "https://127.0.0.1:30576" }), /SUPABASE_URL/);
  assert.throws(() => readAppEnvironment({ ...production, SUPABASE_URL: "https://api.example.com/private" }), /SUPABASE_URL/);
  assert.throws(() => readAppEnvironment({ ...production, INSTANTQUOTE_TEST_DB_URL: local.INSTANTQUOTE_TEST_DB_URL }), /must be unset/);
  assert.throws(() => readAppEnvironment({ ...production, INSTANTQUOTE_ENV: "staging" }), /INSTANTQUOTE_ENV/);
});

test("F21-02 rejects public credential aliases without logging their values", () => {
  for (const env of [
    { ...local, NEXT_PUBLIC_CONFIGURATION: local.SUPABASE_SECRET_KEY },
    { ...local, NEXT_PUBLIC_DATABASE_URL: local.INSTANTQUOTE_TEST_DB_URL },
    { ...local, NEXT_PUBLIC_CONFIGURATION: "sb_secret_" + "unrelated_synthetic_test" },
    { ...local, SUPABASE_PUBLISHABLE_KEY: local.SUPABASE_SECRET_KEY },
  ]) {
    assert.throws(() => readAppEnvironment(env), (error: unknown) => {
      return error instanceof Error && !error.message.includes("synthetic_test")
        && /NEXT_PUBLIC|SUPABASE_PUBLISHABLE_KEY/.test(error.message);
    });
  }
});
