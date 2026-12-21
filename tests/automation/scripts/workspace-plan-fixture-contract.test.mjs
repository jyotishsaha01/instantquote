import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { workspacePlanFixture } from "../helpers/workspace-plan-fixture.ts";

const pinnedCommit = "d53fc4d1977f6784b56220fba58ed1a24326f717";
const pinnedCheckout = process.env.QA_PINNED_APP_CHECKOUT;
const workspaceA = "00000000-0000-4000-8000-000000000001";
const workspaceB = "00000000-0000-4000-8000-000000000002";

test("workspace plan fixtures use distinct workspace and purpose keys and reject invalid inputs", () => {
  const normal = workspacePlanFixture(workspaceA, "agency", "entitlement");
  assert.notEqual(normal.industryKey, workspacePlanFixture(workspaceB, "agency", "entitlement").industryKey);
  assert.notEqual(normal.industryKey, workspacePlanFixture(workspaceA, "agency", "functional").industryKey);
  assert.throws(() => workspacePlanFixture("invalid", "free", "entitlement"), /Invalid/u);
  assert.throws(() => workspacePlanFixture(workspaceA, "unapproved", "entitlement"), /Invalid/u);
  assert.throws(() => workspacePlanFixture(workspaceA, "free", "functional"), /paid functional/u);
});

test("workspace plan fixture writes against the pinned policy migrations in disposable PostgreSQL", {
  skip: pinnedCheckout ? false : "Set QA_PINNED_APP_CHECKOUT to a checkout containing the pinned application commit.",
}, async () => {
  const app = resolve(pinnedCheckout);
  const migration = (name) => execFileSync("git", ["-C", app, "show", `${pinnedCommit}:supabase/migrations/${name}`], { encoding: "utf8" });
  const originals = [
    migration("20261129073531_pricing_library_entitlements.sql"),
    migration("20261129150131_template_publication_tiers.sql"),
  ];
  // Use a dedicated Unix socket and discard inherited PostgreSQL connection settings.
  const dir = mkdtempSync("/tmp/iq-r01-pg-");
  const data = join(dir, "data");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG")));
  const tool = (command, args, input) => execFileSync(command, args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], env, timeout: 20_000 }).trim();
  const pgArgs = ["--no-psqlrc", "-Atq", "-v", "ON_ERROR_STOP=1", "-h", dir, "-p", "5432", "-U", "fixtureadmin", "-d", "postgres"];
  const sql = (input) => tool("psql", pgArgs, input);
  let started = false;
  try {
    tool("initdb", ["-D", data, "-A", "trust", "-U", "fixtureadmin", "--no-locale"]);
    tool("pg_ctl", ["-D", data, "-l", join(dir, "postgres.log"), "-o", `-F -c listen_addresses='' -k ${dir} -p 5432`, "-w", "start"]);
    started = true;
    sql(`
      create role anon; create role authenticated; create role service_role;
      create schema private;
      create table public.workspaces (id uuid primary key);
      create table public.workspace_quote_forms (id uuid, workspace_id uuid, published_version integer);
      create table public.workspace_quote_versions (workspace_id uuid, form_id uuid, version integer, configuration jsonb);
      insert into public.workspaces (id) values ('${workspaceA}'), ('${workspaceB}');
    `);
    for (const migrationSql of originals) sql(migrationSql);
    sql(`
      insert into public.pricing_capability_policies
        (industry_key, plan_key, version, premium, allowed_capabilities, decision_reference)
      values ('home-cleaning', 'agency', 1, true, array['PC02'], 'Sentinel existing policy');
    `);
    const read = (workspaceId) => JSON.parse(sql(`select public.workspace_pricing_policy('${workspaceId}');`));
    const expectedLegacy = Array.from({ length: 20 }, (_, index) => `PC${String(index + 1).padStart(2, "0")}`);
    const assignmentTokens = new Set();
    for (const plan of ["free", "starter", "growth", "agency", "free"]) {
      sql(workspacePlanFixture(workspaceA, plan, "entitlement").sql);
      const { token, policy } = read(workspaceA);
      assignmentTokens.add(token);
      assert.deepEqual(policy, {
        plan, premium: plan !== "free", allowed: expectedLegacy, templates: [],
        authorConditions: plan === "agency", allowCompositions: false,
      });
    }
    assert.equal(assignmentTokens.size, 5, "Even repeated tiers must create a separate assignment");
    assert.equal(sql(`select count(*) from public.workspace_pricing_assignments where workspace_id = '${workspaceA}';`), "5");

    const parallel = [
      workspacePlanFixture(workspaceA, "agency", "functional"),
      workspacePlanFixture(workspaceB, "starter", "entitlement"),
      workspacePlanFixture(workspaceA, "growth", "entitlement"),
    ];
    await Promise.all(parallel.map(({ sql: command }) =>
      promisify(execFile)("psql", [...pgArgs, "-c", command], { env, timeout: 20_000 })));
    const latest = sql(`select plan_key from public.workspace_pricing_assignments where workspace_id = '${workspaceA}' order by id desc limit 1;`);
    assert.equal(read(workspaceA).policy.plan, latest);
    assert.equal(sql(`select count(*) from public.workspace_pricing_assignments where workspace_id = '${workspaceA}';`), "7");
    assert.equal(read(workspaceB).policy.plan, "starter");
    assert.deepEqual(read(workspaceB).policy.allowed, expectedLegacy);

    const functional = parallel[0];
    sql(functional.sql);
    const functionalAccess = read(workspaceA).policy;
    assert.equal(functionalAccess.allowed.length, 32);
    assert.equal(functionalAccess.allowed.at(-1), "PC32");
    assert.equal(functionalAccess.allowCompositions, true);
    const beforeRejected = read(workspaceA);
    sql(`insert into public.pricing_capability_policies
      (industry_key, plan_key, version, premium, allowed_capabilities, decision_reference)
      values ('${functional.industryKey}', 'agency', 2, true, array['PC02'], 'Another policy version');`);
    const versioned = read(workspaceA);
    assert.notEqual(versioned.token, beforeRejected.token);
    assert.throws(() => sql(functional.sql), { stderr: /Unexpected version or content/u });
    assert.deepEqual(read(workspaceA), versioned);

    const orphan = workspacePlanFixture("00000000-0000-4000-8000-000000000003", "agency", "entitlement");
    assert.throws(() => sql(orphan.sql), { stderr: /foreign key constraint/u });
    assert.equal(sql(`select count(*) from public.pricing_capability_policies where industry_key = '${orphan.industryKey}';`), "0");
    assert.equal(sql("select decision_reference from public.pricing_capability_policies where industry_key = 'home-cleaning';"), "Sentinel existing policy");
  } finally {
    if (started) tool("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  }
});
