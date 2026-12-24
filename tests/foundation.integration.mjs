import { emailDigest, processTransactionalEmailBatch, transactionalMessageId } from "../src/server/transactional-email-jobs.ts";
import { mailpitTransactionalTransport } from "../src/server/transactional-email-delivery.ts";
import { sesDeliveryEvent, snsCanonical, verifiedSnsEnvelope } from "../src/server/ses-feedback.ts";
import { test } from "node:test";
import { performanceFixture, seedBusinessPerformance } from "./business-performance-fixture.mjs";
import assert from "node:assert/strict";
import { createHash, createHmac, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { mailpitEnquiryNotificationDelivery } from "../src/server/enquiry-notification-delivery.ts";
import { enquiryNotificationMessageId, processEnquiryNotificationBatch } from "../src/server/quote-enquiry-notifications.ts";

const app = "http://127.0.0.1:3014";
const endpoints = [process.env.SUPABASE_URL, process.env.INSTANTQUOTE_MAILPIT_URL, process.env.INSTANTQUOTE_TEST_DB_URL];
for (const endpoint of endpoints) {
  const url = new URL(endpoint);
  assert.equal(url.hostname, "127.0.0.1", "Integration tests require the isolated loopback stack.");
  assert.ok(Number(url.port) >= 20000 && Number(url.port) <= 32767);
}
const [api, mail, dbUrl] = endpoints;
const publishable = process.env.SUPABASE_PUBLISHABLE_KEY;
assert.ok(publishable);
const nonce = randomUUID().slice(0, 12);
const bucket = "workspace-logos";
const emailA = `studio-a-${nonce}@example.com`;
const emailB = `studio-b-${nonce}@example.com`;
const passwordA = `A-${randomUUID()}`;
const passwordB = `B-${randomUUID()}`;
const resetPassword = `R-${randomUUID()}`;
const businessA = { name: "QA Juniper Auto", contactEmail: emailA, locale: "en-GB", timeZone: "Europe/London", currency: "GBP", color: "#214e75" };
const businessB = { name: "QA Clearwater Services", contactEmail: emailB, locale: "en-US", timeZone: "America/New_York", currency: "USD", color: "#69448d" };

function browser(initialCookies) {
  const cookies = new Map(initialCookies);
  async function request(path, init = {}) {
    const url = new URL(path, app);
    assert.equal(url.origin, app);
    const headers = new Headers(init.headers);
    if (cookies.size) headers.set("Cookie", [...cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", app);
    const response = await fetch(url, { ...init, headers, redirect: "manual" });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1)[0];
      const split = pair.indexOf("=");
      if (/;\s*max-age=0(?:;|$)/i.test(cookie) || !pair.slice(split + 1)) cookies.delete(pair.slice(0, split));
      else cookies.set(pair.slice(0, split), pair.slice(split + 1));
    }
    return response;
  }
  return {
    request,
    copy: () => browser(cookies),
    auth: (intent, form = {}) => request("/auth/session", { method: "POST", body: new URLSearchParams({ intent, ...form }) }),
    save: (path, method, body) => request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  };
}

function location(response) {
  assert.ok(response.status === 303 || response.status === 307, `Expected a redirect, got ${response.status}`);
  return new URL(response.headers.get("location"), app);
}

async function mailbox(email, type) {
  const waitingFor = {
    email: "Verify your InstantQuote email",
    recovery: "Reset your InstantQuote password",
    email_change: "Confirm your InstantQuote email change",
  }[type];
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await fetch(`${mail}/api/v1/messages`).then((response) => response.json());
    const hit = list.messages.find((message) => message.Subject === waitingFor && message.To.some(({ Address }) => Address === email));
    if (hit) {
      const detail = await fetch(`${mail}/api/v1/message/${hit.ID}`).then((response) => response.json());
      const path = detail.HTML.match(/href="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&");
      assert.ok(path, "Expected a confirmation link in captured mail.");
      const link = new URL(path);
      assert.equal(link.origin, app);
      assert.equal(link.searchParams.get("type"), type);
      return link;
    }
    await setTimeout(150);
  }
  assert.fail("Mailpit did not receive the expected message.");
}

async function register(tab, email, password) {
  assert.equal(location(await tab.auth("signup", { email, password, next: "/app/onboarding?industry=cleaning" })).searchParams.get("notice"), "check-email");
  assert.equal(location(await tab.auth("login", { email, password })).searchParams.get("notice"), "login-failed");
  assert.equal(location(await tab.request("/app")).pathname, "/login");
  const link = await mailbox(email, "email");
  const verified = location(await tab.request(link.href));
  assert.equal(verified.pathname, "/app/onboarding");
  assert.equal(verified.searchParams.get("industry"), "cleaning");
  assert.equal(location(await tab.request(link.href)).searchParams.get("notice"), "invalid-link");
  assert.match(await (await tab.request("/app/onboarding")).text(), /Set up your first quote/);
}

function anonymousClient() {
  return createClient(api, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function userClient(email, password) {
  const client = anonymousClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert.equal(error?.message, undefined);
  return { client, userId: data.user.id };
}

function localSql(sql, allowFailure = false) {
  const database = new URL(dbUrl);
  const env = { ...process.env, PGHOST: database.hostname, PGPORT: database.port, PGDATABASE: database.pathname.slice(1),
    PGUSER: decodeURIComponent(database.username), PGPASSWORD: decodeURIComponent(database.password) };
  const result = spawnSync("psql", ["--no-psqlrc", "-Atq", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", env });
  assert.equal(result.error?.message, undefined);
  if (allowFailure) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /permission denied|row-level security/);
  } else {
    assert.equal(result.status, 0, result.stderr);
  }
  return result.stdout.trim();
}

function transaction(role, userId, statements, allowFailure = false) {
  assert.match(userId, /^[a-f0-9-]{36}$/);
  const sessionId = localSql(`select id from auth.sessions where user_id = '${userId}' order by created_at desc limit 1;`);
  assert.match(sessionId, /^[a-f0-9-]{36}$/);
  const claims = JSON.stringify({ role, sub: userId, session_id: sessionId });
  return localSql(`begin; set local role ${role}; set local request.jwt.claims = '${claims}'; ${statements} rollback;`, allowFailure);
}

function logoBody(buffer, type = "image/png") {
  const form = new FormData();
  form.set("logo", new File([buffer], "fictional-logo.png", { type }));
  return form;
}

function streamedLogo(buffer) {
  const form = new Response(logoBody(buffer));
  return { method: "POST", headers: { "Content-Type": form.headers.get("content-type") }, body: form.body, duplex: "half" };
}

test("foundation works against two isolated fictional accounts", async (t) => {
  const a = browser();
  const b = browser();
  let profileA, profileB, userA, userB, pathA, pathB;
  const logoA = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#214e75" } }).png().toBuffer();
  const logoB = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#a94533" } }).png().toBuffer();

  await t.test("unverified and signed-out users are blocked, verification links are one-use", async () => {
    const anonymous = browser();
    assert.equal(location(await anonymous.request("/app/settings")).pathname, "/login");
    assert.equal((await anonymous.save("/api/workspaces", "POST", businessA)).status, 401);
    await register(a, emailA, passwordA);
    await register(b, emailB, passwordB);
  });

  await t.test("concurrent onboarding is idempotent and profiles survive a new login", async () => {
    const responses = await Promise.all([
      a.save("/api/workspaces", "POST", businessA), a.save("/api/workspaces", "POST", businessA),
    ]);
    assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
    [profileA] = await Promise.all(responses.map((response) => response.json()));
    const profileAgain = await a.save("/api/workspaces", "POST", businessA).then((response) => response.json());
    assert.equal(profileAgain.id, profileA.id);
    const createB = await b.save("/api/workspaces", "POST", businessB);
    assert.equal(createB.status, 200);
    profileB = await createB.json();
    assert.notEqual(profileA.id, profileB.id);
    const [first, second] = await Promise.all([userClient(emailA, passwordA), userClient(emailB, passwordB)]);
    userA = first;
    userB = second;
    assert.equal(transaction("authenticated", userA.userId, "select count(*) from public.workspaces; select count(*) from public.workspace_memberships;"), "1\n1");
    assert.equal(transaction("authenticated", userB.userId, "select count(*) from public.workspaces; select count(*) from public.workspace_memberships;"), "1\n1");
    const edited = await a.save(`/api/workspaces/${profileA.id}`, "PATCH", { ...businessA, name: "QA Juniper Updated" });
    assert.equal(edited.status, 200);
    assert.equal(location(await a.auth("logout")).searchParams.get("notice"), "logged-out");
    assert.equal(location(await a.request("/app/settings")).pathname, "/login");
    assert.equal(location(await a.auth("login", { email: emailA, password: passwordA })).pathname, "/app");
    const loaded = await a.request(`/api/workspaces/${profileA.id}`).then((response) => response.json());
    assert.equal(loaded.name, "QA Juniper Updated");
    assert.equal(loaded.currency, "GBP");
    assert.match(await (await a.request("/app/settings")).text(), /QA Juniper Updated/);
    const settingsB = await (await b.request("/app/settings")).text();
    assert.match(settingsB, /QA Clearwater Services/);
    assert.doesNotMatch(settingsB, /QA Juniper Updated/);
  });

  await t.test("valid logos are separate, while invalid images and forged origins are rejected", async () => {
    const logos = await Promise.all([
      a.request(`/api/workspaces/${profileA.id}/logo`, { method: "POST", body: logoBody(logoA) }),
      b.request(`/api/workspaces/${profileB.id}/logo`, streamedLogo(logoB)),
    ]);
    assert.deepEqual(logos.map(({ status }) => status), [200, 200]);
    [profileA, profileB] = await Promise.all(logos.map((response) => response.json()));
    assert.notEqual(profileA.logoUrl, profileB.logoUrl);
    const imageA = await a.request(profileA.logoUrl);
    const imageB = await b.request(profileB.logoUrl);
    assert.equal(imageA.headers.get("content-type"), "image/webp");
    assert.equal(imageB.headers.get("content-type"), "image/webp");
    assert.notDeepEqual(Buffer.from(await imageA.arrayBuffer()), Buffer.from(await imageB.arrayBuffer()));
    assert.equal((await a.request(`/api/workspaces/${profileA.id}/logo`, { method: "POST", body: logoBody("fake") })).status, 422);
    const oversized = new Uint8Array(272_000);
    for (const upload of [{ method: "POST", body: logoBody(oversized) }, streamedLogo(oversized)]) {
      assert.equal((await a.request(`/api/workspaces/${profileA.id}/logo`, upload)).status, 413);
    }
    const unchanged = await a.request(`/api/workspaces/${profileA.id}`);
    assert.equal((await unchanged.json()).logoUrl, profileA.logoUrl);
    assert.equal((await a.request(`/api/workspaces/${profileA.id}`, { method: "PATCH", headers: { Origin: "http://example.com" } })).status, 403);
    pathA = (await userA.client.from("workspaces").select("logo_path").single()).data.logo_path;
    pathB = (await userB.client.from("workspaces").select("logo_path").single()).data.logo_path;
  });

  await t.test("F22-05 local usage reports stored logo metadata and refuses production mode", async () => {
    const result = spawnSync(process.execPath, ["scripts/local-storage-usage.mjs"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const usage = JSON.parse(result.stdout);
    const expectedBytes = Number(localSql(`select sum((metadata ->> 'size')::bigint) from storage.objects
      where bucket_id = '${bucket}' and name in ('${pathA}', '${pathB}');`));
    assert.ok(expectedBytes > 0);
    assert.ok(usage.logoObjects >= 2);
    assert.ok(usage.storedLogoBytes >= expectedBytes);
    assert.ok(Number.isSafeInteger(usage.objectsWithoutSize));
    assert.doesNotMatch(result.stdout, /example[.]com|[a-f0-9-]{36}/);

    const production = spawnSync(process.execPath, ["scripts/local-storage-usage.mjs"], {
      encoding: "utf8", env: { ...process.env, INSTANTQUOTE_ENV: "production" },
    });
    assert.equal(production.status, 1);
    assert.equal(production.stdout, "");
    assert.match(production.stderr, /isolated local PostgreSQL/);
  });

  await t.test("both tenants deny cross-workspace reads and writes through app API, REST, SQL and Storage", async () => {
    for (const [tab, actor, ownPath, other, otherPath] of [[a, userA, pathA, profileB, pathB], [b, userB, pathB, profileA, pathA]]) {
      assert.equal((await tab.request(`/api/workspaces/${other.id}`)).status, 404);
      assert.equal((await tab.save(`/api/workspaces/${other.id}`, "PATCH", businessA)).status, 404);
      assert.equal((await tab.request(other.logoUrl)).status, 404);
      assert.equal((await tab.request(`/api/workspaces/${other.id}/logo`, { method: "DELETE" })).status, 404);
      const exposed = await actor.client.from("workspaces").select("id").eq("id", other.id);
      assert.equal(exposed.error?.message, undefined);
      assert.deepEqual(exposed.data, []);
      const updated = await actor.client.from("workspaces").update({ name: "Forbidden edit" }).eq("id", other.id).select("id");
      assert.equal(updated.error?.message, undefined);
      assert.deepEqual(updated.data, []);
      assert.equal(transaction("authenticated", actor.userId, `select count(*) from public.workspaces where id = '${other.id}'; with changed as (update public.workspaces set name = 'Forbidden SQL edit' where id = '${other.id}' returning id) select count(*) from changed; select count(*) from storage.objects where name = '${otherPath}';`), "0\n0\n0");
      transaction("authenticated", actor.userId, `insert into public.workspace_memberships (workspace_id,user_id,role) values ('${other.id}','${actor.userId}','owner');`, true);
      transaction("authenticated", actor.userId, `update public.workspaces set logo_path = '${otherPath}';`, true);
      const storage = actor.client.storage.from(bucket);
      assert.ok((await storage.download(otherPath)).error);
      assert.ok((await storage.upload(`${other.id}/${randomUUID()}.webp`, new Blob(["fake"], { type: "image/webp" }))).error);
      const directDelete = await storage.remove([otherPath]);
      assert.ok(directDelete.error || directDelete.data.length === 0);
      assert.equal((await storage.download(ownPath)).error, null);
    }
    assert.equal((await browser().request(profileA.logoUrl)).status, 401);
    assert.ok((await anonymousClient().from("workspaces").select("id")).error);
    assert.equal((await a.request(`/api/workspaces/${profileA.id}`).then((response) => response.json())).name, "QA Juniper Updated");
    assert.equal((await b.request(`/api/workspaces/${profileB.id}`).then((response) => response.json())).name, "QA Clearwater Services");
  });

  await t.test("logo replacement removes the previous object and can be removed independently", async () => {
    const response = await a.request(`/api/workspaces/${profileA.id}/logo`, { method: "POST", body: logoBody(logoB) });
    assert.equal(response.status, 200);
    const replacement = await response.json();
    assert.notEqual(replacement.logoUrl, profileA.logoUrl);
    assert.ok((await userA.client.storage.from(bucket).download(pathA)).error);
    assert.equal((await a.request(replacement.logoUrl)).status, 200);
    assert.equal((await a.request(`/api/workspaces/${profileA.id}/logo`, { method: "DELETE" }).then((item) => item.json())).logoUrl, "");
    assert.equal((await b.request(profileB.logoUrl)).status, 200);
  });

  await t.test("password recovery requires the captured link and the replacement password works", async () => {
    assert.equal(location(await a.auth("reset-password", { password: resetPassword, confirm: resetPassword })).pathname, "/forgot-password");
    assert.equal(location(await a.auth("logout")).pathname, "/login");
    assert.equal(location(await a.auth("forgot-password", { email: emailA })).searchParams.get("notice"), "check-reset");
    const link = await mailbox(emailA, "recovery");
    assert.equal(location(await a.request(link.href)).pathname, "/reset-password");
    assert.match(await (await a.request("/reset-password")).text(), /Choose a new password/);
    const changed = await a.auth("reset-password", { password: resetPassword, confirm: resetPassword });
    assert.equal(location(changed).searchParams.get("notice"), "password-updated");
    assert.equal(location(await a.auth("login", { email: emailA, password: passwordA })).searchParams.get("notice"), "login-failed");
    assert.equal(location(await a.auth("login", { email: emailA, password: resetPassword })).pathname, "/app");
    assert.equal(location(await a.request(link.href)).searchParams.get("notice"), "invalid-link");
    assert.match(await (await a.request("/app")).text(), /QA Juniper Updated/);
  });

  await t.test("anonymous landing, original demo builder and browser-only sample route remain available", async () => {
    const guest = browser();
    for (const [path, text] of [["/", /Try a sample quote/], ["/demo/builder", /Quote builder/], ["/quote/example", /Quote unavailable/]]) {
      const response = await guest.request(path);
      assert.equal(response.status, 200);
      assert.match(await response.text(), text);
    }
    const landing = await (await guest.request("/")).text();
    assert.match(landing, /href="\/login"[^>]*>Sign in<\/a>/, "FND-005: the landing page links directly to sign-in");
    assert.match(landing, /href="\/signup"[^>]*>Create account<\/a>/, "FND-005: the landing page links directly to account creation");
    const fictionalEmail = "phase-two-retest@example.test";
    const invalidPassword = "Fictional-password-never-rendered";
    const failedLogin = location(await guest.auth("login", { email: fictionalEmail, password: invalidPassword }));
    assert.equal(failedLogin.searchParams.get("notice"), "login-failed");
    assert.ok(!failedLogin.href.includes(fictionalEmail));
    const failedPage = await (await guest.request(failedLogin.href)).text();
    assert.match(failedPage,/We couldn.t sign you in/,"FND-004: the legacy redirect stays generic");
    assert.ok(!failedPage.includes(invalidPassword), "FND-004: the typed password is never echoed");
  });
});

test("workspace role enforcement and tenant isolation", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret, "The isolated Supabase test environment needs its fixture key.");
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const objects = fixtures.storage.from(bucket);
  const userIds = [];
  const workspaceIds = [];
  const image = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#69448d" } }).png().toBuffer();

  t.after(async () => {
    for (const id of workspaceIds) {
      const { data, error } = await objects.list(id);
      assert.equal(error, null);
      if (data.length) assert.equal((await objects.remove(data.map(({ name }) => `${id}/${name}`))).error, null);
      localSql(`delete from public.workspaces where id = '${id}';`);
    }
    for (const id of userIds) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label) {
    const email = `role-${label}-${nonce}@example.com`;
    const password = `T-${randomUUID()}`;
    const { data, error } = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(error, null);
    userIds.push(data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), tab };
  }

  async function workspace(owner, values) {
    const created = await owner.tab.save("/api/workspaces", "POST", { ...values, role: "member" });
    assert.equal(created.status, 200);
    const { id } = await created.json();
    assert.match(id, /^[\da-f-]{36}$/);
    workspaceIds.push(id);
    const url = `/api/workspaces/${id}`;
    const upload = await owner.tab.request(`${url}/logo`, { method: "POST", body: logoBody(image) });
    assert.equal(upload.status, 200);
    const { data, error } = await owner.client.from("workspaces").select("logo_path").eq("id", id).single();
    assert.equal(error, null);
    return { id, url, path: data.logo_path, profile: await upload.json(), values };
  }

  const ownerA = await actor("owner-a");
  const ownerB = await actor("owner-b");
  const admin = await actor("admin");
  const member = await actor("member");
  const a = await workspace(ownerA, businessA);
  const b = await workspace(ownerB, businessB);
  localSql(`insert into public.workspace_memberships (workspace_id, user_id, role) values
    ('${a.id}', '${admin.userId}', 'admin'), ('${a.id}', '${member.userId}', 'member');`);

  await t.test("TC-M05-R03-01 Owners and Managers can edit, Members can read", async () => {
    for (const [account, expectedRole] of [[ownerA, "owner"], [admin, "admin"], [member, "member"]]) {
      const roles = await account.client.from("workspace_memberships").select("workspace_id,role");
      assert.equal(roles.error, null);
      assert.deepEqual(roles.data, [{ workspace_id: a.id, role: expectedRole }]);
      assert.equal((await account.tab.request(a.url)).status, 200);
      assert.equal((await account.tab.request(a.profile.logoUrl)).status, 200);
      assert.equal((await account.client.storage.from(bucket).download(a.path)).error, null);
    }

    const ownerSettings = await (await ownerA.tab.request("/app/settings")).text();
    assert.match(ownerSettings, /Save business profile/);
    const adminSettings = await (await admin.tab.request("/app/settings")).text();
    assert.match(adminSettings, /Save business profile/);
    const memberSettings = await (await member.tab.request("/app/settings")).text();
    assert.match(memberSettings, /QA Juniper Auto/);
    assert.doesNotMatch(memberSettings, /QA Clearwater Services|Save business profile/);
    assert.match(memberSettings, /<fieldset disabled=""|<fieldset disabled>/);
    assert.match(memberSettings, /Only workspace owners and managers can edit these details/);

    const name = "QA Juniper Admin Edit";
    const edited = await admin.tab.save(a.url, "PATCH", { ...businessA, name, role: "owner", id: b.id });
    assert.equal(edited.status, 200);
    assert.equal((await edited.json()).id, a.id);
    assert.equal((await ownerA.tab.request(a.url).then((response) => response.json())).name, name);
    assert.equal((await ownerB.tab.request(b.url).then((response) => response.json())).name, businessB.name);
    const updated = await admin.client.from("workspaces").update({ name: businessA.name }).eq("id", a.id).select("id");
    assert.equal(updated.error, null);
    assert.deepEqual(updated.data, [{ id: a.id }]);
    assert.equal((await admin.tab.request(`${a.url}/logo`, { method: "POST", body: logoBody("fake") })).status, 422);
    assert.equal((await admin.tab.request(`${a.url}/logo`, { method: "DELETE" })).status, 200);
    assert.ok((await member.client.storage.from(bucket).download(a.path)).error);
    const upload = await admin.tab.request(`${a.url}/logo`, { method: "POST", body: logoBody(image) });
    assert.equal(upload.status, 200);
    a.profile = await upload.json();
    a.path = (await ownerA.client.from("workspaces").select("logo_path").single()).data.logo_path;
    assert.equal((await member.tab.request(a.profile.logoUrl)).status, 200);
  });

  await t.test("TC-M05-R03-02 client input, account metadata and direct writes cannot grant a role", async () => {
    const forged = { ...businessA, name: "Forbidden change", role: "owner", workspace_id: a.id };
    assert.equal((await member.client.auth.updateUser({ data: { role: "owner", workspace_id: a.id } })).error, null);
    assert.equal((await member.client.auth.refreshSession()).error, null);
    assert.equal((await member.tab.save(a.url, "PATCH", forged)).status, 403);
    assert.equal((await member.tab.request(`${a.url}/logo`, { method: "POST", body: logoBody(image) })).status, 403);
    assert.equal((await member.tab.request(`${a.url}/logo`, { method: "DELETE" })).status, 403);
    assert.equal((await admin.tab.request(a.url, { method: "PATCH", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await admin.tab.save(a.url, "PATCH", { ...businessA, name: "" })).status, 400);

    const repeat = await member.tab.save("/api/workspaces", "POST", forged);
    assert.equal(repeat.status, 200);
    const current = await repeat.json();
    assert.equal(current.id, a.id);
    assert.equal(current.name, businessA.name);
    const direct = await member.client.from("workspaces").update({ name: forged.name }).eq("id", a.id).select("id");
    assert.equal(direct.error, null);
    assert.deepEqual(direct.data, []);
    for (const account of [ownerA, admin, member]) {
      assert.ok((await account.client.from("workspace_memberships").update({ role: "owner" }).eq("user_id", member.userId)).error);
      assert.ok((await account.client.from("workspace_memberships").insert({ workspace_id: b.id, user_id: account.userId, role: "owner" })).error);
      const params = { p_workspace_id: a.id, p_actor_id: ownerA.userId, p_previous_path: a.path, p_new_path: null };
      assert.ok((await account.client.rpc("replace_workspace_logo", params)).error);
      assert.ok((await account.client.storage.from(bucket).createSignedUrl(a.path, 60)).error);
      assert.ok((await account.client.storage.from(bucket).upload(`${a.id}/${randomUUID()}.webp`, new Blob([image], { type: "image/webp" }))).error);
      transaction("authenticated", account.userId, `update public.workspaces set logo_path = null where id = '${a.id}';`, true);
    }
    const blocked = await fixtures.rpc("replace_workspace_logo", {
      p_workspace_id: a.id, p_actor_id: member.userId, p_previous_path: a.path, p_new_path: null,
    });
    assert.equal(blocked.error, null);
    assert.equal(blocked.data, false);
    const staged = `${a.id}/${randomUUID()}.webp`;
    const webp = await sharp(image).webp().toBuffer();
    assert.equal((await objects.upload(staged, webp, { contentType: "image/webp" })).error, null);
    assert.ok((await ownerA.client.storage.from(bucket).download(staged)).error);
    const stale = await fixtures.rpc("replace_workspace_logo", {
      p_workspace_id: a.id, p_actor_id: ownerA.userId, p_previous_path: staged, p_new_path: null,
    });
    assert.equal(stale.error, null);
    assert.equal(stale.data, false);
    assert.equal((await ownerA.tab.request(a.profile.logoUrl)).status, 200);
  });

  await t.test("TC-M20-R01-01 absent memberships deny reads and writes across both tenants", async () => {
    for (const [account, foreign] of [[ownerA, b], [admin, b], [member, b], [ownerB, a]]) {
      assert.equal((await account.tab.request(foreign.url)).status, 404);
      assert.equal((await account.tab.save(foreign.url, "PATCH", foreign.values)).status, 404);
      assert.equal((await account.tab.request(foreign.profile.logoUrl)).status, 404);
      assert.equal((await account.tab.request(`${foreign.url}/logo`, { method: "POST", body: logoBody(image) })).status, 404);
      assert.equal((await account.tab.request(`${foreign.url}/logo`, { method: "DELETE" })).status, 404);
      const table = account.client.from("workspaces");
      assert.deepEqual((await table.select("id").eq("id", foreign.id)).data, []);
      assert.deepEqual((await table.update({ name: "Forbidden tenant edit" }).eq("id", foreign.id).select("id")).data, []);
      assert.equal(transaction("authenticated", account.userId, `
        select count(*) from public.workspaces where id = '${foreign.id}';
        select count(*) from public.workspace_memberships where workspace_id = '${foreign.id}';
        with changed as (update public.workspaces set name = 'Forbidden tenant edit'
          where id = '${foreign.id}' returning id) select count(*) from changed;
      `), "0\n0\n0");
      const storage = account.client.storage.from(bucket);
      assert.ok((await storage.download(foreign.path)).error);
      assert.ok((await storage.upload(`${foreign.id}/${randomUUID()}.webp`, new Blob([image], { type: "image/webp" }))).error);
      const removed = await storage.remove([foreign.path]);
      assert.ok(removed.error || removed.data.length === 0);
    }
    assert.equal((await browser().request(a.profile.logoUrl)).status, 401);
    assert.ok((await anonymousClient().storage.from(bucket).download(a.path)).error);
    for (const [account, own] of [[ownerA, a], [ownerB, b]]) {
      assert.equal((await account.tab.request(own.url).then((response) => response.json())).name, own.values.name);
      assert.equal((await account.tab.request(own.profile.logoUrl)).status, 200);
    }
  });

  await t.test("downgrading or removing a membership takes effect in existing sessions", async () => {
    localSql(`insert into public.workspace_memberships (workspace_id, user_id, role) values ('${b.id}', '${admin.userId}', 'member');`);
    assert.equal((await admin.tab.request(b.url)).status, 200);
    assert.equal((await admin.tab.save(b.url, "PATCH", businessB)).status, 403);
    assert.equal((await admin.tab.save(a.url, "PATCH", businessA)).status, 200);
    localSql(`update public.workspace_memberships set role = 'member' where workspace_id = '${a.id}' and user_id = '${admin.userId}';`);
    assert.equal((await admin.tab.request(a.url)).status, 200);
    assert.equal((await admin.tab.save(a.url, "PATCH", businessA)).status, 403);
    assert.equal((await admin.tab.request(`${a.url}/logo`, { method: "DELETE" })).status, 403);
    assert.equal(transaction("authenticated", admin.userId, `
      with changed as (update public.workspaces set name = 'Forbidden after downgrade'
        where id = '${a.id}' returning id) select count(*) from changed;
    `), "0");

    localSql(`delete from public.workspace_memberships where workspace_id = '${a.id}' and user_id = '${admin.userId}';`);
    assert.equal((await admin.tab.request(a.url)).status, 404);
    assert.equal((await admin.tab.request(a.profile.logoUrl)).status, 404);
    assert.ok((await admin.client.storage.from(bucket).download(a.path)).error);
    assert.deepEqual((await admin.client.from("workspaces").select("id")).data, [{ id: b.id }]);
    const settings = await admin.tab.request("/app/settings").then((response) => response.text());
    assert.match(settings, /QA Clearwater Services/);
    assert.doesNotMatch(settings, /QA Juniper Auto|Save business profile/);
  });
});

test("workspace invitations and owner-managed team changes", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label, verified = true) {
    const email = `team-${label}-${nonce}@example.com`;
    const password = `F-${randomUUID()}`;
    const tab = browser();
    if (!verified) return { tab, email, password };
    const { data, error } = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(error, null);
    users.push(data.user.id);
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), tab, email, password };
  }

  async function createWorkspace(owner, values) {
    const response = await owner.tab.save("/api/workspaces", "POST", { ...values, contactEmail: owner.email });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    assert.match(id, /^[\da-f-]{36}$/);
    workspaces.push(id);
    const url = `/api/workspaces/${id}`;
    return { id, url, team: `${url}/team`, values };
  }

  async function invite(owner, workspace, email, role = "member") {
    const response = await owner.tab.save(workspace.team, "POST", { action: "invite", email, role });
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.delivered, true, "Mailpit should capture every local invitation.");
    const link = new URL(result.link);
    assert.equal(link.origin, app);
    assert.equal(link.pathname, "/invite");
    assert.equal(link.search, "");
    assert.match(link.hash, /^#[A-Za-z0-9_-]{43}$/);
    return link;
  }

  const acceptPath = "/api/workspaces/invitations/accept";
  const accept = (account, link) => account.tab.save(acceptPath, "POST", { token: link.hash.slice(1) });
  const roster = async (owner, workspace) => {
    const response = await owner.tab.request(workspace.team);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  };
  const owner = await actor("owner");
  const otherOwner = await actor("other");
  const invitee = await actor("new", false);
  const candidate = await actor("candidate");
  const first = await createWorkspace(owner, businessA);
  const second = await createWorkspace(otherOwner, businessB);
  let invitation, joined;

  await t.test("TC-M05-R03-03 owners issue private, email-bound invitations through Team", async () => {
    const page = await owner.tab.request("/app/team");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Workspace team/);
    assert.equal((await browser().request(first.team)).status, 401);
    assert.equal((await otherOwner.tab.request(first.team)).status, 404);
    assert.equal((await otherOwner.tab.save(first.team, "POST", { action: "invite", email: invitee.email, role: "member" })).status, 404);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "invite", email: invitee.email, role: "owner" })).status, 400);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "invite", email: "x".repeat(3000), role: "admin" })).status, 400);
    assert.equal((await owner.tab.request(first.team, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    invitation = await invite(owner, first, invitee.email.toUpperCase());
    const team = await roster(owner, first);
    assert.equal(team.invitations.length, 1);
    assert.equal(team.invitations[0].email, invitee.email);
    assert.deepEqual(Object.keys(team.invitations[0]).sort(), ["email", "expiresAt", "id", "role"]);
    const hash = createHash("sha256").update(invitation.hash.slice(1)).digest("hex");
    assert.equal(localSql(`select encode(token_hash, 'hex') from public.workspace_invitations where workspace_id = '${first.id}';`), hash);
    assert.ok((await owner.client.from("workspace_invitations").select("token_hash")).error);
    assert.ok((await anonymousClient().rpc("workspace_team", { p_workspace_id: first.id })).error);
    const directRead = await otherOwner.client.rpc("workspace_team", { p_workspace_id: first.id });
    assert.equal(directRead.error, null);
    assert.equal(directRead.data, null);
    const messages = await fetch(`${mail}/api/v1/messages`).then((response) => response.json());
    const message = messages.messages.find((item) => item.Subject === "Your InstantQuote workspace invitation" &&
      item.To.some(({ Address }) => Address === invitee.email));
    assert.ok(message, "Expected the fictional invitation in the local inbox.");
    const body = await fetch(`${mail}/api/v1/message/${message.ID}`).then((response) => response.json());
    assert.ok(body.Text.includes(invitation.href), "The inbox should contain the copyable link.");
  });

  await t.test("TC-M05-R03-04 a newly verified user can accept once without leaking the token", async () => {
    const landing = await invitee.tab.request(invitation.href);
    assert.equal(landing.status, 200);
    assert.equal(landing.headers.get("referrer-policy"), "same-origin");
    assert.match(await landing.text(), /Join a workspace/);
    assert.equal((await accept(candidate, invitation)).status, 404);
    assert.equal((await accept(invitee, invitation)).status, 401);
    assert.equal((await candidate.client.rpc("accept_workspace_invitation", { p_token: invitation.hash.slice(1) })).data, null);

    const signUp = location(await invitee.tab.auth("signup", { email: invitee.email, password: invitee.password, next: "/invite" }));
    assert.equal(signUp.searchParams.get("notice"), "check-email");
    assert.equal(signUp.searchParams.get("next"), "/invite");
    assert.equal((await accept(invitee, invitation)).status, 401);
    const verification = await mailbox(invitee.email, "email");
    assert.equal(location(await invitee.tab.request(verification.href)).pathname, "/invite");
    joined = { ...await userClient(invitee.email, invitee.password), tab: invitee.tab };
    users.push(joined.userId);
    const outcomes = await Promise.all([accept(joined, invitation), accept(joined, invitation)]);
    assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 404]);
    assert.equal((await accept(joined, invitation)).status, 404);
    const settings = await (await joined.tab.request("/app/settings")).text();
    assert.match(settings, /QA Juniper Auto/);
    assert.doesNotMatch(settings, /Save business profile/);
    assert.equal((await joined.tab.request("/app/team")).status, 404);
    assert.equal((await joined.tab.request(first.team)).status, 403);
    const team = await roster(owner, first);
    assert.deepEqual(team.invitations, []);
    assert.equal(team.members.find(({ id }) => id === joined.userId).role, "member");
  });

  await t.test("TC-M20-R01-02/F25-02/F25-03 rotates invitation links by ID and applies expiry, cancellation and rate limits in the database", async () => {
    const olderLink = await invite(owner, first, candidate.email, "manager");
    const pending = (await roster(owner, first)).invitations[0];
    assert.equal((await otherOwner.tab.save(second.team, "POST", { action: "revoke", id: pending.id })).status, 404);
    assert.equal((await otherOwner.tab.save(second.team, "POST", { action: "resend", id: pending.id })).status, 404);
    assert.equal((await otherOwner.tab.save(first.team, "POST", { action: "resend", id: pending.id })).status, 404);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "invite", email: candidate.email, role: "member" })).status, 429);
    const renew = (account) => account.tab.save(first.team, "POST", { action: "resend", id: pending.id, email: otherOwner.email, role: "owner" });
    assert.equal((await renew(owner)).status, 429);
    assert.equal((await renew(joined)).status, 403);
    localSql(`update public.workspace_invitations set issued_at = now() - interval '61 seconds' where id = '${pending.id}';`);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "invite", email: candidate.email, role: "member" })).status, 409);
    const rotations = await Promise.all([renew(owner), renew(owner)]);
    assert.deepEqual(rotations.map(({ status }) => status).sort(), [201, 429]);
    const reissued = await rotations.find(({ status }) => status === 201).json();
    assert.equal(reissued.delivered, true);
    const renewed = new URL(reissued.link);
    assert.ok(renewed.hash !== olderLink.hash);
    const current = (await roster(owner, first)).invitations;
    assert.equal(current.length, 1);
    assert.equal(current[0].role, "admin");
    assert.equal(current[0].email, candidate.email);
    assert.equal((await accept(candidate, olderLink)).status, 404);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "revoke", id: pending.id })).status, 200);
    assert.equal((await accept(candidate, renewed)).status, 404);
    assert.equal((await renew(owner)).status, 404);
    localSql(`update public.workspace_invitations set issued_at = now() - interval '61 seconds' where id = '${pending.id}';`);
    const expired = await invite(owner, first, candidate.email);
    localSql(`update public.workspace_invitations set expires_at = now() - interval '1 second' where id = '${pending.id}';`);
    assert.equal((await accept(candidate, expired)).status, 404);
    assert.equal((await candidate.tab.request(first.url)).status, 404);
    assert.deepEqual((await roster(owner, first)).invitations, []);
    assert.equal((await renew(owner)).status, 404);
    assert.ok((await anonymousClient().rpc("resend_workspace_invitation", {
      p_workspace_id: first.id, p_invitation_id: pending.id, p_token_hash: "0".repeat(64),
    })).error);
  });

  await t.test("TC-M05-R03-05 only owners change roles and removal revokes access in active sessions", async () => {
    const setRole = (role) => owner.tab.save(first.team, "POST", { action: "role", id: joined.userId, role });
    assert.equal((await owner.tab.save(first.team, "POST", { action: "invite", email: invitee.email, role: "admin" })).status, 409);
    assert.equal((await setRole("admin")).status, 200);
    const edit = await joined.client.from("workspaces").update({ name: first.values.name }).eq("id", first.id).select("id");
    assert.equal(edit.error, null);
    assert.deepEqual(edit.data, [{ id: first.id }]);
    assert.equal((await joined.tab.save(first.url, "PATCH", first.values)).status, 200);
    assert.equal((await joined.tab.request(first.team)).status, 403);
    assert.equal((await joined.tab.save(first.team, "POST", { action: "role", id: joined.userId, role: "owner" })).status, 403);
    const forged = await joined.client.rpc("change_workspace_team", {
      p_workspace_id: first.id, p_action: "role", p_target_id: joined.userId, p_role: "owner", p_email: null, p_token_hash: null,
    });
    assert.equal(forged.error, null);
    assert.equal(forged.data, "forbidden");
    transaction("authenticated", owner.userId, `delete from public.workspace_memberships where workspace_id = '${first.id}';`, true);
    assert.equal((await setRole("member")).status, 200);
    assert.equal((await joined.tab.save(first.url, "PATCH", first.values)).status, 403);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "remove", id: otherOwner.userId })).status, 404);

    const secondMembership = await invite(owner, first, otherOwner.email, "admin");
    assert.equal((await accept(otherOwner, secondMembership)).status, 200);
    assert.equal((await roster(owner, first)).members.find(({ id }) => id === otherOwner.userId).role, "admin");
    assert.match(await (await otherOwner.tab.request("/app")).text(), /Active workspace/);
    assert.equal((await otherOwner.tab.request(`${second.url}/active`, { method: "POST" })).status, 200);
    assert.equal((await otherOwner.tab.request("/app/team")).status, 200);
    assert.equal((await otherOwner.tab.request(`${first.url}/active`, { method: "POST" })).status, 200);
    assert.equal((await otherOwner.tab.request("/app/team")).status, 404);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "remove", id: otherOwner.userId })).status, 200);
    assert.equal((await otherOwner.tab.request(`${first.url}/active`, { method: "POST" })).status, 404);
    const fallback = await (await otherOwner.tab.request("/app/settings")).text();
    assert.match(fallback, /QA Clearwater Services/);
    assert.doesNotMatch(fallback, /QA Juniper Auto/);
  });

  await t.test("F25-05/F25-07 protects membership history, records effective changes and omits invitation secrets", async () => {
    const activities = (await roster(owner, first)).activity;
    for (const action of ["owner_assigned", "invited", "resent", "cancelled", "accepted", "role_changed", "removed"]) {
      assert.ok(activities.some((entry) => entry.action === action), `Missing ${action} activity`);
    }
    assert.equal(activities.filter(({ action }) => action === "resent").length, 1);
    assert.ok(activities.some((entry) => entry.action === "role_changed" && entry.subjectEmail === invitee.email
      && entry.previousRole === "member" && entry.newRole === "admin"));
    assert.doesNotMatch(JSON.stringify(activities), /token|digest|link/i);
    const otherActivity = (await roster(otherOwner, second)).activity;
    assert.deepEqual(otherActivity.map(({ action }) => action), ["owner_assigned"]);
    assert.equal((await joined.tab.request(first.team)).status, 403);
    assert.equal((await otherOwner.tab.request(first.team)).status, 404);
    assert.equal((await joined.client.rpc("workspace_team", { p_workspace_id: first.id })).data, null);
    transaction("authenticated", owner.userId, "select * from private.workspace_team_activity;", true);
    transaction("authenticated", owner.userId, "delete from private.workspace_team_activity;", true);
  });

  await t.test("TC-M05-R03-06 simultaneous removal and demotion preserve the last owner", async () => {
    assert.equal((await owner.tab.save(first.team, "POST", { action: "role", id: owner.userId, role: "admin" })).status, 409);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "remove", id: owner.userId })).status, 409);
    assert.equal((await owner.tab.save(first.team, "POST", { action: "role", id: joined.userId, role: "owner" })).status, 200);
    const writes = await Promise.all([
      owner.tab.save(first.team, "POST", { action: "remove", id: owner.userId }),
      joined.tab.save(first.team, "POST", { action: "role", id: joined.userId, role: "admin" }),
    ]);
    assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(localSql(`select count(*) from public.workspace_memberships where workspace_id = '${first.id}' and role = 'owner';`), "1");
  });
});

test("business workspace management", async (t) => {
  const fixtures = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  t.after(async () => {
    localSql(`delete from public.workspaces where id in ('${ids.join("','")}');`);
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label, allowance) {
    const email = `workspace-${label}-${nonce}@example.com`;
    const password = `W-${randomUUID()}`;
    const created = await fixtures.auth.admin.createUser({
      email, password, email_confirm: true,
      ...(allowance ? { app_metadata: { workspace_creation_allowance: allowance } } : {}),
    });
    assert.equal(created.error, null);
    users.push(created.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), email, password, tab };
  }

  const owner = await actor("owner", 2);
  const guest = await actor("guest");
  const [firstId, secondId, thirdId, guestId, invalidId] = ids;
  const first = { ...businessA, name: "QA North Workshop", industry: "Restoration", countryCode: "GB", website: "https://north.example.com" };
  const second = { ...businessB, name: "QA Southern Workshop", industry: "Gardening", countryCode: "AU",
    locale: "en-AU", timeZone: "Australia/Sydney", currency: "AUD" };
  const guestBusiness = { ...businessB, name: "QA Guest Workshop", industry: "Repair", countryCode: "US" };
  const create = (actor, id, values) => actor.tab.save("/api/workspaces", "POST", { ...values, contactEmail: actor.email, requestId: id });
  const endpoint = (id, suffix = "") => `/api/workspaces/${id}${suffix}`;
  const activate = (actor, id) => actor.tab.request(endpoint(id, "/active"), { method: "POST" });
  const membership = (actor, id, action, targetId) => actor.tab.save(endpoint(id, "/membership"), "POST", { action, targetId });
  const legacy = (actor, values) => actor.tab.save("/api/workspaces", "POST", { ...values, contactEmail: actor.email });
  const sqlWorkspaceCount = (id) => localSql(`select count(*) from public.workspaces where id = '${id}';`);

  await t.test("F24-02/F24-03/F24-07 creates complete workspaces atomically and enforces the live creation allowance", async () => {
    assert.equal((await browser().save("/api/workspaces", "POST", { ...first, requestId: firstId })).status, 401);
    const initial = await create(owner, firstId, first);
    assert.equal(initial.status, 201);
    assert.equal((await initial.json()).website, "https://north.example.com/");
    assert.equal((await create(owner, invalidId, { ...first, countryCode: "ZZ" })).status, 400);
    const invalidRpc = await owner.client.rpc("create_workspace", { p_id: invalidId, p_name: first.name, p_contact_email: "",
      p_locale: "en-GB", p_time_zone: "Invalid/Zone", p_currency: "GBP", p_brand_color: "#225642",
      p_industry: first.industry, p_country_code: "GB", p_website_url: "" });
    assert.equal(invalidRpc.error?.code, "23514");
    assert.equal(sqlWorkspaceCount(invalidId), "0");

    const retries = await Promise.all([create(owner, secondId, second), create(owner, secondId, second)]);
    assert.deepEqual(retries.map(({ status }) => status), [201, 201]);
    for (const response of retries) assert.equal((await response.json()).id, secondId);
    assert.equal((await create(owner, thirdId, second)).status, 403);
    assert.equal(sqlWorkspaceCount(thirdId), "0");
    assert.equal(localSql(`select count(*) from public.workspace_memberships where user_id = '${owner.userId}' and role = 'owner';`), "2");

    const noAllowance = await owner.client.auth.updateUser({ data: { workspace_creation_allowance: 20 } });
    assert.equal(noAllowance.error, null);
    assert.equal((await create(owner, thirdId, second)).status, 403);
    const patches = [firstId, secondId].map((id) => sqlWorkspaceCount(id));
    assert.deepEqual(patches, ["1", "1"]);
    assert.ok((await anonymousClient().rpc("can_create_workspace")).error);
  });

  await t.test("F24-01/F24-04/F24-05 isolates settings, drafts and permissions and restores selection on another login", async () => {
    assert.equal((await create(guest, guestId, guestBusiness)).status, 201);
    assert.equal((await create(guest, thirdId, second)).status, 403);
    assert.equal((await legacy(guest, guestBusiness).then((response) => response.json())).id, guestId);
    const configuration = { schemaVersion: 1, industry: "fictional-services", title: "Private North draft", currencyOverride: null,
      fields: [{ id: "hours", label: "Hours", kind: "quantity", required: true, rate: 2500, options: [] }],
      pricing: { base: 3000, minimum: 6000, surcharge: 1000, discount: 0 } };
    assert.equal((await owner.tab.save(endpoint(firstId, "/draft"), "PUT", { revision: 0, configuration })).status, 200);
    assert.equal((await activate(owner, firstId)).status, 200);
    assert.match(await (await owner.tab.request("/app/builder")).text(), /Private North draft/);
    assert.equal((await activate(owner, secondId)).status, 200);
    const builder = await owner.tab.request("/app/builder");
    assert.equal(builder.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await builder.text(), /Private North draft/);
    const profile = await owner.tab.request(endpoint(secondId)).then((response) => response.json());
    assert.deepEqual([profile.industry, profile.countryCode, profile.website, profile.currency, profile.timeZone],
      [second.industry, second.countryCode, "", "AUD", "Australia/Sydney"]);
    assert.equal((await owner.tab.save(endpoint(secondId), "PATCH", { ...second, website: "https://southern.example.com" })).status, 200);
    assert.equal((await owner.tab.request(endpoint(firstId)).then((response) => response.json())).website, "https://north.example.com/");
    assert.equal(location(await owner.tab.auth("logout")).searchParams.get("notice"), "logged-out");
    assert.equal(location(await owner.tab.request("/app/workspaces")).pathname, "/login");
    const credentials = { email: owner.email, password: owner.password };
    const fresh = browser();
    assert.equal(location(await fresh.auth("login", credentials)).pathname, "/app");
    assert.equal(location(await owner.tab.auth("login", credentials)).pathname, "/app");
    assert.match(await (await fresh.request("/app")).text(), /Manage QA Southern Workshop/);
    assert.ok((await (await fresh.request("/app")).text()).includes("QA North Workshop · Owner"));
    assert.match(await (await guest.tab.request("/app")).text(), /Manage QA Guest Workshop/);
    assert.doesNotMatch(await (await guest.tab.request("/app")).text(), /QA Southern Workshop/);
  });

  await t.test("F24-04/F24-05 denies cross-workspace selection and protects per-account preference rows", async () => {
    assert.equal((await activate(guest, firstId)).status, 404);
    for (const suffix of ["", "/draft", "/enquiries", "/quotations"]) {
      assert.equal((await guest.tab.request(endpoint(firstId, suffix))).status, 404);
    }
    assert.equal((await owner.tab.request(endpoint(firstId, "/active"), { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    const preference = await guest.client.from("workspace_preferences").select("workspace_id").eq("user_id", owner.userId);
    assert.equal(preference.error, null);
    assert.deepEqual(preference.data, []);
    assert.equal((await guest.client.from("workspace_preferences").update({ workspace_id: firstId }).eq("user_id", guest.userId)).error?.code, "42501");
    assert.ok((await anonymousClient().from("workspace_preferences").select("workspace_id")).error);
    assert.match(await (await owner.tab.request("/app")).text(), /Manage QA Southern Workshop/);
  });

  await t.test("F24-05 keeps actual enquiries, issued quotations and dashboard counts isolated when switching", async () => {
    const formUrl = endpoint(firstId, "/forms");
    const response = await owner.tab.save(formUrl, "POST", { action: "create", template: "cleaning" });
    assert.equal(response.status, 201);
    const { id: formId } = await response.json();
    const forms = await (await owner.tab.request(formUrl)).json();
    const { slug } = forms.find(({ id }) => id === formId);
    assert.equal((await owner.tab.save(formUrl, "POST", {
      action: "publish", form: formId, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true,
    })).status, 200);
    const customer = browser();
    const publicPath = `/api/public-quotes/${slug}/enquiries`;
    const payload = {
      version: 1, submissionKey: randomUUID(), name: "Fictional North Enquiry", email: "north-customer@example.com",
      answers: { rooms: "2", service: "deep", oven: true }, consent: true,
    };
    assert.equal((await customer.save(publicPath, "POST", { ...payload, totalCents: 1 })).status, 400);
    const submitted = await customer.save(publicPath, "POST", payload);
    assert.equal(submitted.status, 201);
    const { receipt } = await submitted.json();
    const { reference } = receipt;
    assert.ok(receipt.totalCents > 1);
    const duplicate = await customer.save(publicPath, "POST", payload);
    assert.equal(duplicate.status, 200);
    assert.deepEqual((await duplicate.json()).receipt, receipt);
    for (const page of [`/quote/${slug}`, `/embed/${slug}`]) {
      const internal = await customer.request(page);
      assert.equal(internal.status, 200);
      assert.doesNotMatch(await internal.text(), /Private North draft|Fictional North Enquiry|north-customer@example\.com/);
    }
    const suffix = `/enquiries/${reference}/quotation`;
    assert.equal((await owner.tab.save(endpoint(firstId, suffix), "POST", { validUntil: "2099-12-31", terms: "Fictional workspace test" })).status, 201);

    for (const [actor, id, expected] of [[owner, firstId, 1], [owner, secondId, 0], [guest, guestId, 0], [owner, firstId, 1]]) {
      assert.equal((await activate(actor, id)).status, 200);
      const dashboard = await (await actor.tab.request("/app")).text();
      assert.doesNotMatch(dashboard, /Recent sample enquiries|Olivia Martin|north-customer@example\.com/);
      assert.match(dashboard, expected ? /Fictional North Enquiry/ : /No customer enquiries yet/);
      assert.equal(dashboard.includes("Fictional North Enquiry"), Boolean(expected));
      assert.equal(dashboard.includes("Published version 1"), Boolean(expected));
      assert.doesNotMatch(await (await actor.tab.request("/app/leads")).text(), /Sample enquiries|Olivia Martin/);
      assert.ok(dashboard.includes(`<span>Customer enquiries</span>`));
      for (const metric of ["Customer enquiries", "Published quote pages"]) {
        const html = dashboard.split(`<span>${metric}</span>`)[1]?.split("</article>")[0];
        assert.ok(html?.includes(`<strong>${expected}</strong>`), `Expected ${expected} for ${metric}`);
      }
      const inbox = await actor.tab.request(endpoint(id, "/enquiries"));
      assert.equal(inbox.status, 200);
      const { enquiries } = await inbox.json();
      assert.deepEqual(enquiries.map(({ reference }) => reference), expected ? [reference] : []);
      const issued = await actor.tab.request(endpoint(id, suffix));
      assert.equal(issued.status, expected ? 200 : 404);
      if (expected) assert.equal((await issued.json()).quotation.customerName, "Fictional North Enquiry");
      const quotations = await actor.tab.request(endpoint(id, "/quotations"));
      assert.equal(quotations.status, 200);
      assert.equal((await quotations.json()).usage.used, expected);
    }
    assert.equal((await guest.tab.request(endpoint(firstId, suffix))).status, 404);
    const shareUrl = endpoint(firstId, suffix + "/share");
    const share = await owner.tab.save(shareUrl, "POST", { action: "create", generation: null });
    assert.equal(share.status, 200);
    const { token, generation } = await share.json();
    const view = (candidate) => customer.save("/api/public-quotations/access", "POST", { action: "view", token: candidate });
    assert.equal((await view(randomUUID().replaceAll("-", "").padEnd(43, "a"))).status, 404);
    const customerQuote = await view(token);
    assert.equal(customerQuote.status, 200);
    assert.equal(customerQuote.headers.get("cache-control"), "private, no-store");
    assert.equal(customerQuote.headers.get("referrer-policy"), "no-referrer");
    assert.doesNotMatch(JSON.stringify(await customerQuote.json()), /north-customer@example\.com|workspace_id|token/i);
    assert.equal((await owner.tab.save(shareUrl, "POST", { action: "revoke", generation })).status, 200);
    assert.equal((await view(token)).status, 404);
    assert.equal((await activate(owner, secondId)).status, 200);
  });

  await t.test("F29-07 exports scoped data and deletes only confirmed current unissued drafts", async () => {
    const exportPath = (id, kind) => endpoint(id, "/export") + "?kind=" + kind;
    assert.equal((await browser().request(exportPath(firstId, "enquiries"))).status, 401);
    assert.equal((await guest.tab.request(exportPath(firstId, "enquiries"))).status, 404);
    assert.equal((await owner.tab.request(exportPath(firstId, "unknown"))).status, 400);
    const leads = await owner.tab.request(exportPath(firstId, "enquiries"));
    assert.equal(leads.status, 200);
    assert.equal(leads.headers.get("cache-control"), "private, no-store");
    assert.match(leads.headers.get("content-disposition"), /attachment.*instantquote-enquiries\.csv/);
    const csv = await leads.text();
    assert.match(csv, /Fictional North Enquiry.*north-customer@example\.com/);
    const separate = await owner.tab.request(exportPath(secondId, "enquiries"));
    assert.equal(separate.status, 200);
    assert.doesNotMatch(await separate.text(), /Fictional North Enquiry/);

    const quotes = await owner.tab.request(exportPath(firstId, "quotations"));
    assert.equal(quotes.status, 200);
    assert.match(await quotes.text(), /"Revision"[\s\S]*Fictional North Enquiry/);
    const privateProfile = await guest.tab.request("/api/account/export");
    assert.equal(privateProfile.status, 200);
    assert.match(privateProfile.headers.get("content-disposition"), /attachment.*instantquote-account\.json/);
    const profile = await privateProfile.json();
    assert.equal(profile.email, guest.email);
    assert.deepEqual(profile.workspaces.map(({ id }) => id), [guestId]);
    assert.deepEqual(Object.keys(profile).sort(), ["createdAt", "email", "emailVerifiedAt", "name", "workspaces"]);
    assert.equal((await browser().request("/api/account/export")).status, 401);

    const draftId = randomUUID();
    const path = endpoint(firstId, "/quotations/" + draftId);
    const draft = {
      title: "=Fictional draft", customerName: "Fictional Export QA", customerEmail: "",
      currency: "GBP", validUntil: "2099-12-31", terms: "", discountCents: 0, taxCents: 0,
      items: [{ label: "Routine visit", quantity: 1, unitCents: 5000 }],
    };
    assert.equal((await owner.tab.save(path, "PUT", { draft, version: 0 })).status, 201);
    const fresh = browser();
    await fresh.auth("login", { email: owner.email, password: owner.password });
    assert.deepEqual(await (await fresh.request(path)).json(), { draft, version: 1 });
    assert.equal((await owner.tab.save(path, "DELETE", { version: 1 })).status, 400);
    assert.equal((await owner.tab.save(path, "DELETE", { version: 2, confirm: true })).status, 409);
    assert.equal((await owner.tab.save(endpoint(secondId, "/quotations/" + draftId), "DELETE", { version: 1, confirm: true })).status, 404);
    assert.equal((await owner.client.from("workspace_manual_quotation_drafts").delete()
      .eq("workspace_id", firstId).eq("id", draftId)).error?.code, "42501");
    assert.ok((await owner.client.rpc("delete_manual_quotation_draft", {
      p_workspace_id: firstId, p_actor_id: owner.userId, p_quotation_id: draftId, p_version: 1,
    })).error);

    const membership = "where workspace_id = '" + firstId + "' and user_id = '" + guest.userId + "'";
    localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values ('${firstId}','${guest.userId}','member');`);
    try {
      assert.equal((await guest.tab.request(exportPath(firstId, "enquiries"))).status, 403);
      assert.equal((await guest.tab.request(exportPath(firstId, "quotations"))).status, 403);
      assert.equal((await guest.tab.save(path, "DELETE", { version: 1, confirm: true })).status, 403);
      localSql("update public.workspace_memberships set role = 'admin' " + membership + ";");
      assert.equal((await guest.tab.request(exportPath(firstId, "enquiries"))).status, 200);
      assert.equal((await guest.tab.save(path, "DELETE", { version: 1, confirm: true })).status, 403);
    } finally {
      localSql("delete from public.workspace_memberships " + membership + ";");
    }

    assert.equal((await owner.tab.save(path, "DELETE", { version: 1, confirm: true })).status, 200);
    assert.equal((await fresh.request(path)).status, 404);
    const issueId = randomUUID();
    const issuePath = endpoint(firstId, "/quotations/" + issueId);
    assert.equal((await owner.tab.save(issuePath, "PUT", { draft, version: 0 })).status, 201);
    const issue = await owner.tab.save(issuePath, "POST", { version: 1 });
    assert.equal(issue.status, 201);
    assert.equal((await owner.tab.save(issuePath, "DELETE", { version: 1, confirm: true })).status, 409);
    assert.match(await (await owner.tab.request(exportPath(firstId, "quotations"))).text(), /"'=Fictional draft"/);
    assert.equal((await owner.tab.request(issuePath)).status, 200);

    const racingPath = endpoint(firstId, "/quotations/" + randomUUID());
    assert.equal((await owner.tab.save(racingPath, "PUT", { draft, version: 0 })).status, 201);
    const [deletion, issuance] = await Promise.all([
      owner.tab.save(racingPath, "DELETE", { version: 1, confirm: true }),
      fresh.save(racingPath, "POST", { version: 1 }),
    ]);
    assert.ok((deletion.status === 200 && issuance.status === 404) ||
      (deletion.status === 409 && issuance.status === 201));
    assert.equal((await fresh.request(racingPath)).status, issuance.status === 201 ? 200 : 404);
  });

  await t.test("F28-01/F28-02/F28-04/F28-05 dashboard and resumable setup use persisted, isolated workspace activity", async () => {
    assert.equal((await activate(owner, secondId)).status, 200);
    const formsUrl = endpoint(secondId, "/forms");
    const setupUrl = endpoint(secondId, "/quote-setup");
    const demo = await browser().request("/demo");
    assert.match(await demo.text(), /Recent sample enquiries.*Olivia Martin/);
    assert.match(await (await owner.tab.request("/app/onboarding")).text(), /Choose a template/);

    const created = await owner.tab.save(formsUrl, "POST", { action: "create", template: "cleaning" });
    assert.equal(created.status, 201);
    const { id: form } = await created.json();
    const draftPath = endpoint(secondId, "/draft") + "?form=" + form;
    const guide = "/app/onboarding?form=" + form;
    const dashboard = await owner.tab.request("/app");
    assert.equal(dashboard.headers.get("cache-control"), "private, no-store");
    assert.match(await dashboard.text(), /Draft forms.*<strong>1<\/strong>.*No publications yet/);
    assert.match(await (await owner.tab.request(guide)).text(), /2 of .*6.* steps complete/);

    const answers = { rooms: "2", service: "deep", oven: true };
    const check = (action, version = 1, input = answers) => ({ action, form, version, answers: input });
    const send = (payload, actor = owner, path = setupUrl) => actor.tab.save(path, "POST", payload);
    assert.equal((await browser().save(setupUrl, "POST", check("pricing"))).status, 401);
    assert.equal((await send(check("pricing"), guest)).status, 404);
    assert.equal((await owner.tab.request(setupUrl, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await send(check("pricing"), owner, endpoint(firstId, "/quote-setup"))).status, 404);
    assert.equal((await send({ ...check("pricing"), totalCents: 1 })).status, 400);
    assert.equal((await send(check("pricing", 1, { rooms: "2", service: "invalid" }))).status, 422);
    assert.equal((await send({ action: "share", form, version: 1 })).status, 409);
    assert.equal((await send(check("enquiry"))).status, 409);
    const checked = await send(check("pricing"));
    assert.equal(checked.status, 200);
    assert.deepEqual(await checked.json(), { complete: true, estimate: { totalCents: 17500, currency: "AUD" } });
    assert.equal((await send(check("pricing"))).status, 200);
    assert.match(await (await owner.tab.request(guide)).text(), /3 of .*6.* steps complete/);

    const previous = await (await owner.tab.request(draftPath)).json();
    assert.equal((await owner.tab.save(draftPath, "PUT", { ...previous,
      configuration: { ...previous.configuration, title: "Fictional South estimate" } })).status, 200);
    assert.equal((await send(check("pricing"))).status, 409);
    assert.match(await (await owner.tab.request(guide)).text(), /2 of .*6.* steps complete/);
    const settings = { action: "publish", form, lastVersion: 0, publishedVersion: null, revision: 2, pricingChecked: true };
    assert.equal((await owner.tab.save(formsUrl, "POST", settings)).status, 200);
    assert.match(await (await owner.tab.request(guide)).text(), /4 of .*6.* steps complete/);
    assert.equal((await send({ action: "share", form, version: 1 })).status, 200);
    const tested = await send(check("enquiry"));
    assert.deepEqual(await tested.json(), { complete: true, estimate: { totalCents: 17500, currency: "AUD" } });
    const rows = "from public.workspace_quote_enquiries where workspace_id = '" + secondId + "'";
    assert.equal(localSql("select count(*) " + rows), "0");
    assert.equal(localSql("select count(*) from public.workspace_quote_enquiry_outbox where workspace_id = '" + secondId + "'"), "0");
    const fresh = browser();
    assert.equal(location(await fresh.auth("login", { email: owner.email, password: owner.password })).pathname, "/app");
    assert.match(await (await fresh.request(guide)).text(), /Your quotation form is ready/);
    const overview = await (await fresh.request("/app")).text();
    assert.match(overview, /Published quote pages.*<strong>1<\/strong>.*Customer enquiries.*<strong>0<\/strong>/);
    assert.doesNotMatch(overview, /Setup test|Fictional North Enquiry|Olivia Martin/);
    assert.match(overview, /Recent business activity.*Fictional South estimate/);

    const checks = "workspace_quote_setup_checks";
    const own = await owner.client.from(checks).select("check_kind").eq("workspace_id", secondId);
    assert.equal(own.error, null);
    assert.deepEqual(own.data.map(({ check_kind }) => check_kind).sort(), ["enquiry", "pricing", "share"]);
    assert.deepEqual((await guest.client.from(checks).select("version").eq("workspace_id", secondId)).data, []);
    assert.equal((await owner.client.from(checks).update({ version: 99 }).eq("form_id", form)).error?.code, "42501");

    const unchanged = await owner.tab.save(formsUrl, "POST", { ...settings, lastVersion: 1, publishedVersion: 1 });
    assert.equal(unchanged.status, 200);
    assert.equal((await unchanged.json()).outcome, "unchanged");
    assert.equal((await send(check("enquiry"))).status, 200);
    const current = await (await owner.tab.request(draftPath)).json();
    assert.equal((await owner.tab.save(draftPath,"PUT",{...current,
      configuration:{...current.configuration,title:"Updated South estimate"},
    })).status,200);
    assert.equal((await owner.tab.save(formsUrl,"POST",{...settings,revision:3,lastVersion:1,publishedVersion:1})).status,200);
    assert.equal((await send(check("enquiry"))).status, 409);
    assert.match(await (await owner.tab.request(guide)).text(), /4 of .*6.* steps complete/);
  });

  await t.test("F24-06 transfers ownership or leaves with current membership checks and an authorized fallback", async () => {
    assert.equal((await membership(owner, secondId, "leave")).status, 409);
    assert.equal((await membership(owner, secondId, "transfer", guest.userId)).status, 404);
    assert.equal((await membership(owner, secondId, "transfer", owner.userId)).status, 400);
    assert.equal((await membership(guest, secondId, "leave")).status, 404);
    const foreignRpc = await guest.client.rpc("change_workspace_membership", {
      p_workspace_id: secondId, p_action: "transfer", p_target_id: guest.userId,
    });
    assert.equal(foreignRpc.data, "not-found");
    const invitation = await owner.tab.save(endpoint(secondId, "/team"), "POST", { action: "invite", email: guest.email, role: "member" });
    assert.equal(invitation.status, 201);
    const token = new URL((await invitation.json()).link).hash.slice(1);
    assert.equal((await guest.tab.save("/api/workspaces/invitations/accept", "POST", { token })).status, 200);
    assert.ok((await (await guest.tab.request("/app")).text()).includes("QA Southern Workshop · Member"));
    assert.equal((await membership(guest, secondId, "transfer", owner.userId)).status, 403);
    assert.equal((await guest.tab.request("/app/team")).status, 404);

    const transfer = await membership(owner, secondId, "transfer", guest.userId);
    assert.equal(transfer.status, 200);
    assert.equal((await owner.tab.request(endpoint(secondId, "/team"))).status, 403);
    assert.equal((await guest.tab.request(endpoint(secondId, "/team"))).status, 200);
    const accountRemoval = await fixtures.auth.admin.deleteUser(guest.userId);
    assert.ok(accountRemoval.error, "An account with memberships cannot delete a shared workspace by deleting its identity.");
    assert.equal(sqlWorkspaceCount(secondId), "1");
    assert.equal((await membership(guest, secondId, "leave")).status, 409);
    assert.equal((await membership(owner, secondId, "leave")).status, 200);
    const activity = (await (await guest.tab.request(endpoint(secondId, "/team"))).json()).activity;
    assert.ok(activity.some((entry) => entry.action === "role_changed" && entry.subjectEmail === guest.email && entry.newRole === "owner"));
    assert.ok(activity.some((entry) => entry.action === "left" && entry.subjectEmail === owner.email));
    assert.equal((await owner.tab.request(endpoint(secondId))).status, 404);
    assert.equal((await activate(owner, secondId)).status, 404);
    assert.equal((await create(owner, thirdId, second)).status, 403);
    const fallback = await (await owner.tab.request("/app")).text();
    assert.match(fallback, /Manage QA North Workshop/);
    assert.doesNotMatch(fallback, /QA Southern Workshop/);
    assert.equal(localSql(`select count(*) from public.workspace_preferences where user_id = '${owner.userId}';`), "0");
  });

  await t.test("F25-05/F25-06 Members handle routine enquiries and prepare drafts within their workspace", async () => {
    const team = endpoint(firstId, "/team");
    const invitation = await owner.tab.save(team, "POST", { action: "invite", email: guest.email, role: "member" });
    assert.equal(invitation.status, 201);
    const token = new URL((await invitation.json()).link).hash.slice(1);
    assert.equal((await guest.tab.save("/api/workspaces/invitations/accept", "POST", { token })).status, 200);
    const inbox = await guest.tab.request(endpoint(firstId, "/enquiries"));
    assert.equal(inbox.status, 200);
    const { enquiries: [enquiry] } = await inbox.json();
    assert.equal(enquiry.name, "Fictional North Enquiry");
    const followUp = `/enquiries/${enquiry.reference}/follow-up`;
    const details = { status: "contacted", notes: "Fictional follow-up.", version: 1 };
    assert.equal((await guest.tab.save(endpoint(guestId, followUp), "PATCH", details)).status, 404);
    assert.equal((await guest.tab.save(endpoint(firstId, followUp), "PATCH", { ...details, totalCents: 1 })).status, 400);
    assert.equal((await guest.tab.save(endpoint(firstId, followUp), "PATCH", details)).status, 200);
    assert.equal((await guest.tab.save(endpoint(firstId, followUp), "PATCH", details)).status, 409);
    assert.equal((await (await owner.tab.request(endpoint(firstId, followUp))).json()).followUp.notes, details.notes);
    assert.equal((await guest.tab.request(endpoint(firstId, `/enquiries/${enquiry.reference}/quotation`))).status, 403);
    assert.equal((await guest.tab.save(endpoint(firstId, "/forms"), "POST", { action: "create", template: "cleaning" })).status, 403);
    assert.equal((await guest.tab.save(endpoint(firstId, "/quote-setup"), "POST",
      { action: "share", form: firstId, version: 1 })).status, 403);
    assert.equal((await activate(guest, firstId)).status, 200);
    assert.equal((await guest.tab.request("/app/onboarding")).status, 404);
    const memberDashboard = await (await guest.tab.request("/app")).text();
    assert.match(memberDashboard, /View quote forms.*Fictional North Enquiry/);
    assert.doesNotMatch(memberDashboard, /Browse templates|Resume setup|Create or edit forms/);
    for (const path of ["/team", "/services", "/conversion", "/quotation-email-template"]) {
      assert.equal((await guest.tab.request(endpoint(firstId, path))).status, 403);
    }

    const id = randomUUID();
    const quote = `/quotations/${id}`;
    const draft = {
      title: "Draft for owner review", customerName: enquiry.name, customerEmail: "north-customer@example.com",
      currency: "GBP", validUntil: "2099-12-31", terms: "", discountCents: 0, taxCents: 0,
      items: [{ label: "Routine visit", quantity: 2, unitCents: 3000 }],
    };
    assert.equal((await guest.tab.request("/app/quotations")).status, 200);
    assert.equal((await guest.tab.save(endpoint(firstId, quote), "PUT", { draft, version: 0 })).status, 201);
    const read = await guest.tab.request(endpoint(firstId, quote));
    assert.equal(read.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await read.json(), { draft, version: 1 });
    assert.equal((await guest.tab.request(endpoint(guestId, quote))).status, 404);
    assert.deepEqual((await guest.client.from("workspace_manual_quotation_drafts").select("id").eq("id", id)).data, [{ id }]);
    assert.ok((await guest.client.from("workspace_manual_quotation_drafts").update({ version: 999 })
      .eq("workspace_id", firstId).eq("id", id)).error);
    assert.ok((await guest.client.rpc("issue_manual_quotation", {
      p_workspace_id: firstId, p_actor_id: owner.userId, p_quotation_id: id, p_version: 1,
    })).error);
    assert.equal((await guest.tab.save(endpoint(firstId, quote), "POST", { version: 1 })).status, 403);
    const issued = await owner.tab.save(endpoint(firstId, quote), "POST", { version: 1 });
    assert.equal(issued.status, 201);
    assert.equal((await issued.json()).quotation.totalCents, 6000);
    assert.equal((await guest.tab.request(endpoint(firstId, quote))).status, 404);
    assert.deepEqual((await guest.client.from("workspace_manual_quotation_drafts").select("id").eq("id", id)).data, []);
    assert.deepEqual(await (await guest.tab.request(endpoint(firstId, "/quotations"))).json(), {
      quotations: [], usage: null, hasMore: false,
    });
    assert.equal((await owner.tab.save(team, "POST", { action: "remove", id: guest.userId })).status, 200);
    assert.equal((await guest.tab.request(endpoint(firstId, "/enquiries"))).status, 404);
    assert.equal((await guest.tab.save(endpoint(firstId, quote), "PUT", { draft, version: 1 })).status, 404);
    assert.deepEqual((await guest.client.from("workspace_quote_enquiries").select("id").eq("workspace_id", firstId)).data, []);
  });
});

test("persistent workspace quote drafts", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label) {
    const email = `draft-${label}-${nonce}@example.com`;
    const password = `D-${randomUUID()}`;
    const created = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(created.error, null);
    users.push(created.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), email, password, tab };
  }

  async function workspace(owner, values) {
    const response = await owner.tab.save("/api/workspaces", "POST", { ...values, contactEmail: owner.email });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    workspaces.push(id);
    return { id, url: `/api/workspaces/${id}/draft` };
  }

  const owner = await actor("owner");
  const outsider = await actor("other-tenant");
  const member = await actor("teammate");
  const first = await workspace(owner, businessA);
  const second = await workspace(outsider, businessB);
  const configuration = { schemaVersion: 1, industry: "fictional-services", title: "Workshop private draft", currencyOverride: "EUR",
    fields: [{ id: "hours", label: "Hours", kind: "quantity", required: true, rate: 2500, options: [] }],
    pricing: { base: 3000, minimum: 6000, surcharge: 1000, discount: 0 } };
  const write = (actor, target, revision, configuration) => actor.tab.save(target.url, "PUT", { revision, configuration });
  const get = async (actor, target) => {
    const response = await actor.tab.request(target.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  };
  let current;

  await t.test("TC-M08-R03-01 confirmed edits survive a fresh session and never appear on the public demo", async () => {
    assert.equal(await get(owner, first), null);
    const response = await write(owner, first, 0, configuration);
    assert.equal(response.status, 200);
    current = await response.json();
    assert.deepEqual(current, { revision: 1, configuration });
    assert.equal((await write(owner, first, 0, configuration)).status, 409, "FND-006: an exact stale replay conflicts");
    const stale = await fixtures.rpc("save_workspace_quote_draft", {
      p_workspace_id: first.id, p_actor_id: owner.userId, p_revision: 0, p_configuration: configuration,
    });
    assert.equal(stale.error, null);
    assert.equal(stale.data, "conflict");
    assert.deepEqual(await get(owner, first), current);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email: owner.email, password: owner.password })).pathname, "/app");
    assert.deepEqual(await get({ tab }, first), current);
    const builder = await tab.request("/app/builder");
    assert.equal(builder.status, 200);
    assert.match(await builder.text(), /Workshop private draft/);
    for (const path of ["/quote/sample-quote", "/demo/builder", "/app/quote/sample-quote"]) {
      const page = await tab.request(path);
      assert.equal(page.status, 200);
      assert.doesNotMatch(await page.text(), /Workshop private draft/);
    }
  });

  await t.test("TC-M08-R03-02 concurrent creation and edits reject the stale writer", async () => {
    const edited = { ...configuration, title: "Workspace revision A" };
    const competing = { ...configuration, title: "Workspace revision B" };
    const outcomes = await Promise.all([write(owner, first, 1, edited), write(owner, first, 1, competing)]);
    assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 409]);
    current = await outcomes.find((response) => response.ok).json();
    assert.equal(current.revision, 2);
    assert.deepEqual(await get(owner, first), current);
    const repeat = await write(owner, first, 1, current.configuration);
    assert.equal(repeat.status, 409);
    assert.match((await repeat.json()).error, /changed in another tab/);
    assert.deepEqual(await get(owner, first), current);

    const creation = await Promise.all([write(outsider, second, 0, edited), write(outsider, second, 0, competing)]);
    assert.deepEqual(creation.map((response) => response.status).sort(), [200, 409]);
    assert.equal((await get(outsider, second)).revision, 1);
    assert.equal((await write(owner, first, 0, configuration)).status, 409);
  });

  await t.test("TC-M08-R03-03 validates draft structure, revisions and scope without changing a saved draft", async () => {
    const invalid = [
      { ...configuration, schemaVersion: 2 },
      { ...configuration, currencyOverride: "NOT" },
      { ...configuration, logo: "https://example.com/asset" },
      { ...configuration, pricing: { ...configuration.pricing, discount: 10001 } },
      { ...configuration, fields: [...configuration.fields, ...configuration.fields] },
      { ...configuration, fields: [{ ...configuration.fields[0], rate: 0.5 }] },
      { ...configuration, fields: [{ ...configuration.fields[0], kind: "executable" }] },
      { ...configuration, title: "x".repeat(66_000) },
    ];
    for (const item of invalid) assert.equal((await write(owner, first, 2, item)).status, 400);
    for (const revision of [-1, "2", 2.1, 2_147_483_647]) {
      assert.equal((await write(owner, first, revision, configuration)).status, 400);
    }
    assert.equal((await owner.tab.save(first.url, "PUT", { ...current, workspace_id: second.id })).status, 400);
    assert.equal((await owner.tab.request(first.url, { method: "PUT", headers: { Origin: "https://example.com" } })).status, 403);
    assert.deepEqual(await get(owner, first), current);
    const partial = { ...configuration, title: "", currencyOverride: null,
      fields: [{ ...configuration.fields[0], label: "", kind: "select" }] };
    const saved = await write(owner, first, 2, partial);
    assert.equal(saved.status, 200);
    current = await saved.json();
    assert.deepEqual(current.configuration, partial);
  });

  await t.test("TC-M20-R01-03 isolates drafts through the API, RLS and direct database grants", async () => {
    const anonymous = browser();
    assert.equal((await anonymous.request(first.url)).status, 401);
    assert.equal((await anonymous.save(first.url, "PUT", current)).status, 401);
    for (const [actor, foreign] of [[owner, second], [outsider, first]]) {
      assert.equal((await actor.tab.request(foreign.url)).status, 404);
      assert.equal((await write(actor, foreign, 1, configuration)).status, 404);
      assert.deepEqual((await actor.client.from("workspace_quote_drafts").select("workspace_id,configuration")
        .eq("workspace_id", foreign.id)).data, []);
      assert.equal(transaction("authenticated", actor.userId, `
        select count(*) from public.workspace_quote_drafts where workspace_id = '${foreign.id}';
      `), "0");
    }
    assert.ok((await owner.client.from("workspace_quote_drafts").update({ revision: 50 }).eq("workspace_id", first.id)).error);
    assert.ok((await owner.client.rpc("save_workspace_quote_draft", {
      p_workspace_id: first.id, p_actor_id: owner.userId, p_revision: current.revision, p_configuration: configuration,
    })).error);
    const denied = await fixtures.rpc("save_workspace_quote_draft", {
      p_workspace_id: first.id, p_actor_id: outsider.userId, p_revision: current.revision, p_configuration: configuration,
    });
    assert.equal(denied.error, null);
    assert.equal(denied.data, "forbidden");
    assert.deepEqual(await get(owner, first), current);
  });

  await t.test("workspace members can preview, admins can save, and removed sessions lose access", async () => {
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${first.id}','${member.userId}','member');`);
    assert.deepEqual(await get(member, first), current);
    assert.equal((await write(member, first, current.revision, configuration)).status, 403);
    const html = await (await member.tab.request("/app/builder")).text();
    assert.match(html, /You can preview this draft/);
    assert.match(html, /<fieldset class="draft-fields" disabled/);
    const team = `/api/workspaces/${first.id}/team`;
    assert.equal((await owner.tab.save(team, "POST", { action: "role", id: member.userId, role: "admin" })).status, 200);
    const response = await write(member, first, current.revision, configuration);
    assert.equal(response.status, 200);
    current = await response.json();
    assert.equal((await owner.tab.save(team, "POST", { action: "remove", id: member.userId })).status, 200);
    assert.equal((await member.tab.request(first.url)).status, 404);
    assert.equal((await write(member, first, current.revision, configuration)).status, 404);
    assert.deepEqual(await get(owner, first), current);
  });
});

test("versioned quote forms and publication", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  const guest = browser();
  const logos = await Promise.all(["#225642", "#69448d"].map((background) =>
    sharp({ create: { width: 20, height: 20, channels: 3, background } }).png().toBuffer()));
  t.after(async () => {
    const storage = fixtures.storage.from(bucket);
    for (const id of workspaces) {
      const objects = await storage.list(id);
      assert.equal(objects.error, null);
      if (objects.data.length) assert.equal((await storage.remove(objects.data.map(({ name }) => `${id}/${name}`))).error, null);
      localSql(`delete from public.workspaces where id = '${id}';`);
    }
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label) {
    const email = `forms-${label}-${nonce}@example.com`;
    const password = `P-${randomUUID()}`;
    const created = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(created.error, null);
    users.push(created.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), tab, email };
  }

  async function workspace(actor, values) {
    const response = await actor.tab.save("/api/workspaces", "POST", { ...values, contactEmail: actor.email });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    workspaces.push(id);
    return { id, base: `/api/workspaces/${id}`, actor };
  }

  const one = await workspace(await actor("owner"), businessA);
  const two = await workspace(await actor("outsider"), businessB);
  const member = await actor("member");
  const draftPath = (workspace, form) => `${workspace.base}/draft?form=${form.id}`;
  const command = (workspace, input) => workspace.actor.tab.save(`${workspace.base}/forms`, "POST", input);
  const publication = (workspace, form, action, extra = {}) => command(workspace, {
    action, form: form.id, lastVersion: form.lastVersion, publishedVersion: form.publishedVersion, pausedVersion: form.pausedVersion, ...extra,
  });
  async function forms(workspace) {
    const response = await workspace.actor.tab.request(`${workspace.base}/forms`);
    assert.equal(response.status, 200);
    return response.json();
  }
  async function create(workspace, template) {
    const response = await command(workspace, { action: "create", template });
    assert.equal(response.status, 201);
    const created = await response.json();
    return (await forms(workspace)).find(({ id }) => id === created.id);
  }
  async function draft(workspace, form) {
    const response = await workspace.actor.tab.request(draftPath(workspace, form));
    assert.equal(response.status, 200);
    return response.json();
  }
  async function changeDraft(workspace, form, saved, changes) {
    const response = await workspace.actor.tab.save(draftPath(workspace, form), "PUT", {
      revision: saved.revision, configuration: { ...saved.configuration, ...changes },
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  let first, second, original, revised;
  const refreshFirst = async () => { first = (await forms(one)).find(({ id }) => id === first.id); };
  await t.test("TC-M10-R01-01 independently saved forms require a valid confirmed draft before publication", async () => {
    first = await create(one, "cleaning");
    second = await create(one, "detailing");
    assert.notEqual(first.id, second.id);
    assert.notEqual(first.slug, second.slug);
    const otherDraft = await draft(one, second);
    const initial = await draft(one, first);
    assert.equal(first.title, initial.configuration.title);
    const incomplete = await changeDraft(one, first, initial, { title: "" });
    assert.equal((await publication(one, first, "publish", { revision: incomplete.revision, pricingChecked: true })).status, 422);
    assert.equal((await publication(one, first, "publish", { revision: initial.revision, pricingChecked: true })).status, 409);
    original = await changeDraft(one, first, incomplete, { title: "Public original version" });
    assert.equal((await publication(one, first, "publish", { revision: original.revision, pricingChecked: false })).status, 400);
    assert.deepEqual(await draft(one, second), otherDraft);
    assert.match(await (await guest.request(`/quote/${first.slug}`)).text(), /Quote unavailable/);
    assert.equal((await one.actor.tab.request(`${one.base}/forms`, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
  });

  await t.test("TC-M10-R03-01 publish swaps one immutable public version and keeps changes private until republish", async () => {
    assert.equal((await one.actor.tab.request(`${one.base}/logo`, { method: "POST", body: logoBody(logos[0]) })).status, 200);
    const action = { revision: original.revision, pricingChecked: true, configuration: { title: "Forged public title" } };
    const race = await Promise.all([publication(one, first, "publish", action), publication(one, first, "publish", action)]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 200]);
    assert.deepEqual((await Promise.all(race.map((response) => response.json()))).map(({ outcome }) => outcome).sort(), ["replay", "saved"]);
    await refreshFirst();
    assert.equal(first.publishedVersion, 1);
    const hosted = `/quote/${first.slug}`;
    const embed = `/embed/${first.slug}`;
    const logo = `/api/public-quotes/${first.slug}/logo?v=1`;
    for (const path of [hosted, embed]) {
      const response = await guest.request(path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /Public original version/);
      assert.doesNotMatch(html, /Forged public title|Send sample enquiry/);
      assert.ok(!html.includes(one.id) && !html.includes(one.actor.email));
    }
    const before = await guest.request(logo);
    assert.equal(before.status, 200);
    const oldLogo = Buffer.from(await before.arrayBuffer());
    assert.equal((await one.actor.tab.request(`${one.base}/logo`, { method: "POST", body: logoBody(logos[1]) })).status, 200);
    assert.deepEqual(Buffer.from(await (await guest.request(logo)).arrayBuffer()), oldLogo);
    revised = await changeDraft(one, first, original, { title: "New draft only until published" });
    assert.doesNotMatch(await (await guest.request(hosted)).text(), /New draft only until published/);
    assert.equal((await publication(one, first, "publish", { revision: revised.revision, pricingChecked: true })).status, 200);
    await refreshFirst();
    assert.equal(first.publishedVersion, 2);
    assert.equal((await guest.request(logo)).status, 404);
    const newerLogo = await guest.request(`/api/public-quotes/${first.slug}/logo?v=2`);
    assert.equal(newerLogo.status, 200);
    assert.notDeepEqual(Buffer.from(await newerLogo.arrayBuffer()), oldLogo);
    for (const path of [hosted, embed]) assert.match(await (await guest.request(path)).text(), /New draft only until published/);
    assert.ok((await fixtures.from("workspace_quote_versions").update({ business_name: "Attempted overwrite" })
      .eq("workspace_id", one.id).eq("form_id", first.id).eq("version", 1)).error);
  });

  await t.test("TC-GM05-02 workspace time zones persist and are validated at API and database boundaries", async () => {
    const profile = { ...businessA, contactEmail: one.actor.email, timeZone: "Asia/Kolkata" };
    assert.equal((await one.actor.tab.save(one.base, "PATCH", { ...profile, timeZone: "Invalid/Zone" })).status, 400);
    const direct = await one.actor.client.from("workspaces").update({ time_zone: "Invalid/Zone" }).eq("id", one.id);
    assert.equal(direct.error?.code, "23514");
    assert.equal((await two.actor.tab.save(one.base, "PATCH", profile)).status, 404);
    assert.equal((await one.actor.tab.save(one.base, "PATCH", profile)).status, 200);
    assert.equal((await (await one.actor.tab.request(one.base)).json()).timeZone, profile.timeZone);
    assert.equal((await (await two.actor.tab.request(two.base)).json()).timeZone, businessB.timeZone);
  });

  await t.test("TC-M10-R03-02 archive removes public access and restore stages a draft before republishing", async () => {
    assert.equal((await publication(one, first, "archive")).status, 200);
    await refreshFirst();
    assert.equal(first.publishedVersion, null);
    assert.match(await (await guest.request(`/quote/${first.slug}`)).text(), /Quote unavailable/);
    assert.match(await (await guest.request(`/embed/${first.slug}`)).text(), /Quote unavailable/);
    assert.equal((await guest.request(`/api/public-quotes/${first.slug}/logo?v=2`)).status, 404);
    assert.equal((await publication(one, first, "restore", { restoreVersion: 1, revision: revised.revision, confirmed: true })).status, 200);
    await refreshFirst();
    assert.equal(first.publishedVersion, null);
    assert.match(await (await guest.request(`/quote/${first.slug}`)).text(), /Quote unavailable/);
    const restored = await draft(one, first);
    assert.equal(restored.revision, revised.revision + 1);
    assert.equal(restored.configuration.title, "Public original version");
    assert.equal((await publication(one, first, "publish", { revision: restored.revision })).status, 200);
    await refreshFirst();
    assert.equal(first.publishedVersion, 3);
    assert.match(await (await guest.request(`/quote/${first.slug}`)).text(), /Public original version/);
    const historyResponse = await one.actor.tab.request(`${one.base}/forms?form=${first.id}`);
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json();
    assert.deepEqual(history.map(({ version, restoredFrom, title }) => [version, restoredFrom, title]), [
      [3, 1, "Public original version"], [2, null, "New draft only until published"], [1, null, "Public original version"],
    ]);
    assert.deepEqual(history.map(({ timeZone }) => timeZone), ["Asia/Kolkata", businessA.timeZone, businessA.timeZone]);
    assert.ok(history.every(({ createdAt }) => Date.parse(createdAt) > 0 && /(?:Z|\+00:00)$/.test(createdAt)));
    assert.ok((await one.actor.client.from("workspace_quote_versions").update({ time_zone: "UTC" })
      .eq("workspace_id", one.id).eq("form_id", first.id).eq("version", 1)).error);
  });

  await t.test("TC-M18-R01-01 configured active form limits serialize concurrent publishes and preserve drafts", async () => {
    let left = await create(two, "cleaning");
    let right = await create(two, "washing");
    localSql(`update public.workspaces set quote_form_publish_limit = 1 where id = '${two.id}';`);
    const launch = { revision: 1, pricingChecked: true };
    const result = await Promise.all([publication(two, left, "publish", launch), publication(two, right, "publish", launch)]);
    assert.deepEqual(result.map(({ status }) => status).sort(), [200, 409]);
    assert.match((await result.find(({ status }) => status === 409).json()).error, /active form limit/);
    [left, right] = await forms(two);
    const live = left.publishedVersion === null ? right : left;
    const queued = live === left ? right : left;
    assert.equal((await draft(two, queued)).revision, 1);
    assert.equal((await publication(two, live, "archive")).status, 200);
    assert.equal((await publication(two, queued, "publish", launch)).status, 200);
    assert.equal((await publication(one, second, "publish", launch)).status, 200);
    assert.equal((await forms(one)).filter(({ publishedVersion }) => publishedVersion !== null).length, 2);
  });

  await t.test("TC-M20-R01-04 authorizes private drafts and history at API, RLS and RPC boundaries", async () => {
    assert.equal((await guest.request(`${one.base}/forms`)).status, 401);
    assert.equal((await two.actor.tab.request(`${one.base}/forms?form=${first.id}`)).status, 404);
    assert.equal((await two.actor.tab.request(`${two.base}/forms?form=${first.id}`)).status, 404);
    assert.equal((await two.actor.tab.request(draftPath(two, first))).status, 404);
    assert.equal((await publication(two, first, "restore", { restoreVersion: 1 })).status, 404);
    assert.deepEqual((await two.actor.client.from("workspace_quote_versions").select("version").eq("workspace_id", one.id)).data, []);
    assert.deepEqual((await two.actor.client.from("workspace_quote_forms").select("slug").eq("workspace_id", one.id)).data, []);
    const orphan = await fixtures.from("workspace_quote_drafts").insert({
      workspace_id: two.id, form_id: first.id, revision: 1, configuration: original.configuration,
    });
    assert.equal(orphan.error?.code, "23503");
    assert.equal(transaction("authenticated", two.actor.userId, `
      select count(*) from public.workspace_quote_versions where workspace_id = '${one.id}';
    `), "0");
    assert.ok((await anonymousClient().rpc("current_workspace_quote", { p_slug: first.slug })).error);
    assert.ok((await one.actor.client.from("workspace_quote_forms").update({ published_version: null }).eq("id", first.id)).error);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${one.id}','${member.userId}','member');`);
    assert.equal((await member.tab.request(`${one.base}/forms?form=${first.id}`)).status, 200);
    assert.equal((await publication({ ...one, actor: member }, first, "archive")).status, 403);
    assert.equal((await member.tab.save(`${one.base}/forms`, "POST", { action: "create", template: "cleaning" })).status, 403);
  });
});

test("published quote enquiries", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function actor(label) {
    const email = `enquiry-${label}-${nonce}@example.com`;
    const password = `Q-${randomUUID()}`;
    const created = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(created.error, null);
    users.push(created.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { ...await userClient(email, password), tab, email };
  }

  async function workspace(actor, values) {
    const response = await actor.tab.save("/api/workspaces", "POST", { ...values, contactEmail: actor.email });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    workspaces.push(id);
    return { id, actor, base: `/api/workspaces/${id}` };
  }

  const owner = await workspace(await actor("owner"), businessA);
  const other = await workspace(await actor("outsider"), businessB);
  const teammate = await actor("teammate");
  const industry = "enquiry-policy-" + nonce;
  localSql(`insert into public.pricing_capability_policies
    (industry_key,plan_key,version,premium,allow_compositions,allowed_capabilities,decision_reference)
    values ('${industry}','starter',1,true,true,array(select 'PC' || lpad(i::text,2,'0') from generate_series(1,32) i),'Synthetic notification policy');`);
  t.after(() => localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`));
  localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
    values ('${owner.id}','${industry}','starter','Synthetic paid workspace'),
      ('${other.id}','${industry}','starter','Synthetic paid workspace');`);
  const guest = browser();
  const formsUrl = `${owner.base}/forms`;
  assert.equal((await owner.actor.tab.save(formsUrl, "POST", { action: "create", template: "cleaning" })).status, 201);
  async function currentForm() {
    const response = await owner.actor.tab.request(formsUrl);
    assert.equal(response.status, 200);
    return (await response.json())[0];
  }
  const form = await currentForm();
  const publicEndpoint = `/api/public-quotes/${form.slug}/enquiries`;
  const inboxUrl = `${owner.base}/enquiries`;
  const formDraft = `${owner.base}/draft?form=${form.id}`;
  const submitted = {
    version: 1, submissionKey: randomUUID(), name: "Fictional Customer", email: `customer-${nonce}@example.com`,
    answers: { rooms: "2", service: "deep", oven: true }, consent: true,
  };
  const send = (input, session = guest) => session.save(publicEndpoint, "POST", input);
  const publish = (sequence, active, revision) => owner.actor.tab.save(formsUrl, "POST", {
    action: "publish", form: form.id, lastVersion: sequence, publishedVersion: active, revision, pricingChecked: true,
  });
  const count = (table) => localSql(`select count(*) from public.${table} where workspace_id = '${owner.id}';`);
  async function readInbox(actor = owner.actor, url = inboxUrl) {
    const response = await actor.tab.request(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  }
  let receipt;

  await t.test("TC-M11-R02-01 recalculates the estimate and commits contact, version, consent and notification together", async () => {
    assert.equal((await send(submitted)).status, 404);
    assert.equal((await publish(0, null, 1)).status, 200);
    for (const pathname of [`/quote/${form.slug}`, `/embed/${form.slug}`]) {
      const page = await guest.request(pathname);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.match(html, /Home cleaning estimate/);
      assert.match(html, /Choose what you need to see your estimate/);
      assert.match(html, /Send enquiry/);
    }
    const response = await send(submitted);
    assert.equal(response.status, 201);
    const body = await response.json();
    receipt = body.receipt;
    assert.deepEqual(Object.keys(receipt).sort(), ["currency", "reference", "totalCents"]);
    assert.equal(receipt.totalCents, 17500);
    assert.equal(receipt.currency, "GBP");
    const { enquiries } = await readInbox();
    assert.equal(enquiries.length, 1);
    const [item] = enquiries;
    assert.equal(item.reference, receipt.reference);
    assert.equal(item.quoteTitle, "Home cleaning estimate");
    assert.equal(item.quoteVersion, 1);
    assert.equal(item.email, submitted.email);
    assert.equal(item.answers.find(({ fieldId }) => fieldId === "service").displayValue, "Deep clean");
    assert.equal(item.lineItems.reduce((total, line) => total + line.cents, 0), receipt.totalCents);
    assert.equal(localSql(`select consent_version || ':' || pricing_engine_version
      from public.workspace_quote_enquiries where workspace_id = '${owner.id}';`), "enquiry-contact-v1:1");
    assert.equal(count("workspace_quote_enquiry_outbox"), "1");
  });

  await t.test("TC-M11-R02-02 rejects tampered estimates, invalid answers, forged origins and missing consent", async () => {
    for (const changes of [{ totalCents: 1 }, { currency: "USD" }, { consent: false }, { email: "invalid" },
      { website: "filled" }, { name: "x".repeat(17_000) }]) {
      assert.equal((await send({ ...submitted, submissionKey: randomUUID(), ...changes })).status, 400);
    }
    for (const answers of [{ ...submitted.answers, service: "missing" }, { ...submitted.answers, rooms: "-1" },
      { service: "deep" }, { ...submitted.answers, invented: "value" }]) {
      assert.equal((await send({ ...submitted, submissionKey: randomUUID(), answers })).status, 422);
    }
    assert.equal((await guest.request(publicEndpoint, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal(count("workspace_quote_enquiries"), "1");
    assert.equal(count("workspace_quote_enquiry_outbox"), "1");
  });

  await t.test("TC-M11-R02-03 simultaneous retries return one receipt and one queued notification", async () => {
    const input = { ...submitted, submissionKey: randomUUID(), email: `retry-${nonce}@example.com` };
    const responses = await Promise.all([send(input), send(input, browser())]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
    const outcomes = await Promise.all(responses.map((response) => response.json()));
    assert.deepEqual(outcomes[0], outcomes[1]);
    const reused = await send({ ...input, name: "Different fictional customer" });
    assert.equal(reused.status, 409);
    assert.deepEqual(Object.keys(await reused.json()).sort(), ["code", "error"]);
    assert.equal(count("workspace_quote_enquiries"), "2");
    assert.equal(count("workspace_quote_enquiry_outbox"), "2");
  });

  await t.test("TC-M11-R02-04 stale submissions require review and preserve earlier receipts after republishing", async () => {
    const original = await (await owner.actor.tab.request(formDraft)).json();
    const revised = await owner.actor.tab.save(formDraft, "PUT", {
      revision: original.revision,
      configuration: { ...original.configuration, title: "Revised cleaning estimate",
        pricing: { ...original.configuration.pricing, base: 9000 } },
    });
    assert.equal(revised.status, 200);
    assert.equal((await publish(1, 1, 2)).status, 200);
    const retry = await send(submitted);
    assert.equal(retry.status, 200);
    assert.deepEqual((await retry.json()).receipt, receipt);
    const newSubmission = { ...submitted, submissionKey: randomUUID(), email: `reviewed-${nonce}@example.com` };
    const outdated = await send(newSubmission);
    assert.equal(outdated.status, 409);
    const stale = await outdated.json();
    assert.equal(stale.code, "stale");
    assert.equal(stale.publication.version, 2);
    assert.equal(stale.publication.quote.title, "Revised cleaning estimate");
    assert.ok(!JSON.stringify(stale).includes(submitted.email));
    assert.equal(count("workspace_quote_enquiries"), "2");
    const confirmed = await send({ ...newSubmission, version: 2 });
    assert.equal(confirmed.status, 201);
    assert.equal((await confirmed.json()).receipt.totalCents, 21500);
    const { enquiries } = await readInbox();
    assert.equal(enquiries.find((item) => item.reference === receipt.reference).totalCents, 17500);
    assert.equal(enquiries[0].quoteVersion, 2);
    assert.equal(enquiries[0].totalCents, 21500);
  });

  await t.test("TC-M20-R01-05 protects private contact and snapshot data across workspace roles and database access", async () => {
    assert.equal((await guest.request(inboxUrl)).status, 401);
    assert.equal((await other.actor.tab.request(inboxUrl)).status, 404);
    assert.equal((await other.actor.tab.request(`${other.base}/enquiries?before=${receipt.reference}`)).status, 404);
    assert.deepEqual((await readInbox(other.actor, `${other.base}/enquiries`)).enquiries, []);
    assert.deepEqual((await other.actor.client.from("workspace_quote_enquiries").select("id,customer_email")
      .eq("workspace_id", owner.id)).data, []);
    assert.ok((await anonymousClient().from("workspace_quote_enquiries").select("customer_email")).error);
    assert.ok((await owner.actor.client.from("workspace_quote_enquiries").select("submission_key,request_hash")).error);
    assert.ok((await owner.actor.client.from("workspace_quote_enquiry_outbox").select("enquiry_id")).error);
    assert.ok((await owner.actor.client.from("workspace_quote_enquiries").update({ total_cents: 1 })
      .eq("id", receipt.reference)).error);
    assert.ok((await anonymousClient().rpc("submit_quote_enquiry", {
      p_slug: form.slug, p_version: 2, p_submission_key: randomUUID(), p_request_hash: "0".repeat(64),
      p_customer_name: "Fictional", p_customer_email: submitted.email, p_snapshot: null,
    })).error);
    assert.equal(transaction("authenticated", other.actor.userId, `
      select count(id) from public.workspace_quote_enquiries where workspace_id = '${owner.id}';
    `), "0");
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${owner.id}','${teammate.userId}','member');`);
    assert.equal((await readInbox(teammate)).enquiries.length, 3);
    assert.equal((await teammate.client.from("workspace_quote_enquiries").select("id")).data.length, 3);
    const team = `${owner.base}/team`;
    assert.equal((await owner.actor.tab.save(team, "POST", { action: "role", id: teammate.userId, role: "admin" })).status, 200);
    assert.equal((await readInbox(teammate)).enquiries.length, 3);
    assert.equal((await owner.actor.tab.save(team, "POST", { action: "remove", id: teammate.userId })).status, 200);
    assert.equal((await teammate.tab.request(inboxUrl)).status, 404);
  });

  await t.test("bounds rapid submissions, pages the private inbox and recovers receipts after archive", async () => {
    const active = (await currentForm()).publishedVersion;
    const frequent = { ...submitted, version: active, email: `limit-${nonce}@example.com` };
    const bursts = await Promise.all(Array.from({ length: 6 }, () => send({ ...frequent, submissionKey: randomUUID() })));
    assert.deepEqual(bursts.map(({ status }) => status).sort(), [201, 201, 201, 201, 201, 429]);
    const extra = await Promise.all(Array.from({ length: 17 }, (_, index) =>
      send({ ...frequent, submissionKey: randomUUID(), email: `more-${index}-${nonce}@example.com` })));
    assert.ok(extra.every(({ status }) => status === 201));
    const first = await readInbox();
    assert.equal(first.enquiries.length, 24);
    assert.ok(first.nextCursor);
    const rest = await readInbox(owner.actor, `${inboxUrl}?before=${first.nextCursor}`);
    assert.equal(rest.enquiries.length, 1);
    assert.equal(rest.nextCursor, null);
    assert.ok(!first.enquiries.some((item) => item.reference === rest.enquiries[0].reference));
    assert.equal(first.matchingCount, 25);
    const oldest = await readInbox(owner.actor, `${inboxUrl}?order=oldest`);
    assert.equal(oldest.enquiries[0].reference, rest.enquiries[0].reference);
    const end = await readInbox(owner.actor, `${inboxUrl}?order=oldest&before=${oldest.nextCursor}`);
    assert.equal(end.enquiries.length, 1);
    assert.equal(end.enquiries[0].reference, first.enquiries[0].reference);
    assert.equal(count("workspace_quote_enquiry_outbox"), "25");
    assert.equal((await owner.actor.tab.save(formsUrl, "POST", {
      action: "archive", form: form.id, lastVersion: 2, publishedVersion: 2,
    })).status, 200);
    assert.equal((await send({ ...frequent, submissionKey: randomUUID() })).status, 404);
    assert.deepEqual((await (await send(submitted)).json()).receipt, receipt);
    assert.equal(count("workspace_quote_enquiries"), "25");
  });

  await t.test("ES01–32 · phone-only and notes, independent enquiry policy, repeat-safe receipt and original snapshot", async () => {
    const free = await workspace(await actor("free"), businessB);
    const freeForms = free.base + "/forms";
    const created = await free.actor.tab.save(freeForms, "POST", { action:"create", template:"TPL-EVT-001" });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const path = free.base + "/draft?form=" + id;
    const { configuration, revision } = await (await free.actor.tab.request(path)).json();
    const experience = { ...configuration.experience, contactMethod: "phone", askNotes: true };
    const edited = await free.actor.tab.save(path, "PUT", { revision, configuration: { ...configuration, experience } });
    assert.equal(edited.status, 200);
    const initial = await free.actor.tab.save(freeForms, "POST", { action:"publish", form:id, lastVersion:0,
      publishedVersion:null, revision:(await edited.json()).revision, pricingChecked:true });
    assert.equal(initial.status, 200);
    const { slug } = await initial.json();
    const endpoint = `/api/public-quotes/${slug}/enquiries`;
    assert.equal((await guest.request(`/quote/${slug}`)).status, 200);
    const data = { version:1, submissionKey:randomUUID(), name:"Fictional Alex",
      phone:"+1 (202) 555-0117", notes:"Please confirm the second photographer.\nThank you.",
      answers:{ package:"wedding", "wedding-album":true, "wedding-film":true, "wedding-hours":"0" }, consent:true, source:"popup" };
    const sendFree = (patch = {}) => guest.save(endpoint, "POST", { ...data, ...patch });
    const invalidPhone = await sendFree({ phone:"1" });
    assert.equal(invalidPhone.status, 400);
    assert.equal((await invalidPhone.json()).contactField, "phone");
    const wrongMethod = await sendFree({ phone:"", email:"alex@example.test" });
    assert.equal(wrongMethod.status, 422);
    assert.equal((await wrongMethod.json()).contactField, "phone");
    assert.equal((await sendFree({ workspaceId:other.id })).status, 400);
    assert.equal((await sendFree({ totalCents:1 })).status, 400);
    assert.equal((await sendFree({ website:"bot" })).status, 400);
    const attempts = await Promise.all([sendFree(), sendFree()]);
    assert.deepEqual(attempts.map(({status}) => status).sort(), [200,201]);
    const first = (await attempts[0].json()).receipt;
    assert.deepEqual((await attempts[1].json()).receipt, first);
    assert.equal(first.totalCents, 234900);
    assert.equal((await sendFree({ notes:"Different content" })).status, 409);
    const inbox = (await (await free.actor.tab.request(free.base + "/enquiries")).json()).enquiries;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].email, null);
    assert.equal(inbox[0].phone, "+12025550117");
    assert.equal(inbox[0].notes, data.notes);
    assert.equal(inbox[0].source, "popup");
    assert.equal((await other.actor.tab.request(free.base + "/enquiries")).status, 404);
    assert.equal(localSql(`select count(*) from public.workspace_quote_enquiry_outbox where workspace_id = '${free.id}';`), "0");
    localSql(`insert into public.workspace_quote_enquiry_outbox (workspace_id,enquiry_id) values ('${free.id}','${first.reference}');`);
    const legacy = await fixtures.rpc("claim_quote_enquiry_notifications", { p_workspace_id: free.id });
    assert.equal(legacy.error, null);
    assert.deepEqual(legacy.data, []);
    const rapid = await Promise.all(Array.from({length:5}, () => sendFree({ submissionKey:randomUUID() })));
    assert.deepEqual(rapid.map(({status}) => status).sort(), [201,201,201,201,429]);
    assert.deepEqual((await (await sendFree()).json()).receipt, first);
  });

  const delivery = mailpitEnquiryNotificationDelivery(mail);
  const runBatch = (transport = delivery) => processEnquiryNotificationBatch(fixtures, transport, other.id);
  const captured = new Set();
  t.after(async () => {
    if (!captured.size) return;
    const response = await fetch(`${mail}/api/v1/messages`, {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ IDs: [...captured] }),
    });
    assert.equal(response.status, 200);
  });
  let notificationEndpoint;
  const notificationInput = () => ({
    ...submitted, submissionKey: randomUUID(), email: `notification-${randomUUID()}@example.com`,
  });
  async function submitForNotification() {
    const response = await guest.save(notificationEndpoint, "POST", notificationInput());
    assert.equal(response.status, 201);
    return (await response.json()).receipt.reference;
  }
  async function notificationStatus(reference) {
    const { enquiries } = await readInbox(other.actor, `${other.base}/enquiries`);
    return enquiries.find((item) => item.reference === reference)?.notification;
  }
  async function capturedNotifications(reference) {
    const id = enquiryNotificationMessageId(other.id, reference);
    const query = new URLSearchParams({ query: `message-id:${id}` });
    const response = await fetch(`${mail}/api/v1/search?${query}`);
    assert.equal(response.status, 200);
    const { messages } = await response.json();
    const matches = messages.filter(({ MessageID }) => MessageID === id);
    for (const message of matches) captured.add(message.ID);
    return matches;
  }
  const makeDue = (reference) => localSql(`update public.workspace_quote_enquiry_outbox
    set next_attempt_at = statement_timestamp() - interval '1 second'
    where workspace_id = '${other.id}' and enquiry_id = '${reference}';`);

  await t.test("TC-M15-R01-01 duplicate submissions and concurrent workers produce one private notification", async () => {
    const url = `${other.base}/forms`;
    assert.equal((await other.actor.tab.save(url, "POST", { action: "create", template: "cleaning" })).status, 201);
    const [publishedForm] = await (await other.actor.tab.request(url)).json();
    assert.equal((await other.actor.tab.save(url, "POST", {
      action: "publish", form: publishedForm.id, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true,
    })).status, 200);
    notificationEndpoint = `/api/public-quotes/${publishedForm.slug}/enquiries`;
    const input = notificationInput();
    const responses = await Promise.all([guest.save(notificationEndpoint, "POST", input), guest.save(notificationEndpoint, "POST", input)]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
    const [first, second] = await Promise.all(responses.map((response) => response.json()));
    assert.deepEqual(first, second);
    const { reference } = first.receipt;
    assert.deepEqual(await notificationStatus(reference), { status: "queued", sentAt: null });
    assert.deepEqual((await Promise.all([runBatch(), runBatch()])).sort(), [0, 1]);
    const status = await notificationStatus(reference);
    assert.equal(status.status, "sent");
    assert.ok(Date.parse(status.sentAt) > 0);
    const messages = await capturedNotifications(reference);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].Subject, "New quotation enquiry");
    assert.deepEqual(messages[0].To.map(({ Address }) => Address), [other.actor.email]);
    const detail = await fetch(`${mail}/api/v1/message/${messages[0].ID}`).then((response) => response.json());
    assert.match(detail.Text, /QA Clearwater Services.*new quotation enquiry/);
    assert.match(detail.Text, /\/app\/leads/);
    assert.ok(!detail.Text.includes(input.email) && !detail.Text.includes(input.name));
  });

  await t.test("TC-EA04-01 a lost Mailpit response retries independently and reconciles the existing capture", async () => {
    const reference = await submitForNotification();
    let sends = 0;
    const uncertain = { ...delivery, async send(message) {
      sends++;
      await delivery.send(message);
      throw new Error("Simulated lost response");
    } };
    assert.equal(await runBatch(uncertain), 1);
    assert.deepEqual(await notificationStatus(reference), { status: "retrying", sentAt: null });
    assert.equal(await runBatch(uncertain), 0);
    assert.equal((await capturedNotifications(reference)).length, 1);
    makeDue(reference);
    assert.equal(await runBatch(uncertain), 1);
    assert.equal((await notificationStatus(reference)).status, "sent");
    assert.equal(sends, 1);
    assert.equal((await capturedNotifications(reference)).length, 1);
  });

  await t.test("TC-EA04-02 sustained provider failures leave the enquiry available and stop sending after five attempts", async () => {
    const reference = await submitForNotification();
    let sends = 0;
    const offline = {
      hasDelivered: async () => false,
      async send() { sends++; throw new Error("Simulated provider outage"); },
    };
    for (const delay of [15, 30, 60, 120, 240]) {
      assert.equal(await runBatch(offline), 1);
      assert.equal((await notificationStatus(reference)).status, "retrying");
      const remaining = Number(localSql(`select extract(epoch from (next_attempt_at - statement_timestamp()))
        from public.workspace_quote_enquiry_outbox where workspace_id = '${other.id}' and enquiry_id = '${reference}';`));
      assert.ok(remaining > delay - 5 && remaining <= delay);
      makeDue(reference);
    }
    assert.equal(await runBatch(offline), 1);
    assert.deepEqual(await notificationStatus(reference), { status: "failed", sentAt: null });
    assert.equal(sends, 5);
    assert.equal(await runBatch(offline), 0);
  });

  await t.test("TC-M20-R01-06 stale leases and unauthenticated or tenant credentials cannot change notification state", async () => {
    const reference = await submitForNotification();
    const claim = await fixtures.rpc("claim_quote_enquiry_notifications", { p_workspace_id: other.id });
    assert.equal(claim.error, null);
    assert.equal(claim.data.length, 1);
    const [job] = claim.data;
    const completion = {
      p_workspace_id: other.id, p_enquiry_id: reference, p_claim_token: job.claim_token, p_outcome: "sent",
    };
    assert.equal(await runBatch(), 0);
    for (const client of [anonymousClient(), other.actor.client, owner.actor.client]) {
      assert.ok((await client.rpc("claim_quote_enquiry_notifications", { p_workspace_id: other.id })).error);
      assert.ok((await client.rpc("complete_quote_enquiry_notification", completion)).error);
      assert.ok((await client.from("workspace_quote_enquiry_outbox").select("delivery_status")).error);
    }
    assert.equal((await guest.request(`${other.base}/enquiries`)).status, 401);
    assert.equal((await owner.actor.tab.request(`${other.base}/enquiries`)).status, 404);
    assert.equal((await fixtures.rpc("complete_quote_enquiry_notification", { ...completion, p_workspace_id: owner.id })).data, false);
    makeDue(reference);
    assert.equal(await runBatch(), 1);
    assert.equal((await fixtures.rpc("complete_quote_enquiry_notification", completion)).data, false);
    assert.equal((await notificationStatus(reference)).status, "sent");
    assert.equal((await capturedNotifications(reference)).length, 1);
  });

  await t.test("TC-M15-R01-02 missing contact email is visible and the customer still receives a saved enquiry receipt", async () => {
    assert.equal((await other.actor.tab.save(other.base, "PATCH", { ...businessB, contactEmail: "" })).status, 200);
    const reference = await submitForNotification();
    assert.equal(await runBatch(), 1);
    assert.deepEqual(await notificationStatus(reference), { status: "missing-recipient", sentAt: null });
    assert.equal((await capturedNotifications(reference)).length, 0);
  });

  const quotationPath = (workspace, reference) => `${workspace.base}/enquiries/${reference}/quotation`;
  const quotationInput = { validUntil: "2099-12-31", terms: "Payment after service." };
  let issuedQuotation;

  await t.test("TC-M13-R01-01 issues the exact archived estimate once and retains the immutable snapshot", async () => {
    const path = quotationPath(owner, receipt.reference);
    assert.equal((await owner.actor.tab.save(path, "POST", { ...quotationInput, totalCents: 1 })).status, 400);
    assert.equal((await owner.actor.tab.save(path, "POST", { ...quotationInput, validUntil: "2099-02-30" })).status, 400);
    assert.equal((await owner.actor.tab.save(path, "POST", { ...quotationInput, validUntil: "2000-01-01" })).status, 400);
    const initial = await (await owner.actor.tab.request(path)).json();
    assert.equal(initial.quotation, null);
    assert.equal(initial.usage.used, 0);
    assert.equal(initial.usage.allowance, 5);
    assert.match(initial.usage.resetsAt, /-01T00:00:00(?:Z|\+00:00)$/);

    assert.equal((await owner.actor.tab.save(owner.base, "PATCH", {
      ...businessA, name: "Fictional updated business", contactEmail: owner.actor.email, timeZone: "Asia/Kolkata",
    })).status, 200);
    const race = await Promise.all([0, 1].map(() => owner.actor.tab.save(path, "POST", quotationInput)));
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 201]);
    const [first, second] = await Promise.all(race.map((response) => response.json()));
    assert.deepEqual(first, second);
    issuedQuotation = first.quotation;
    assert.equal(issuedQuotation.revision, 1);
    assert.equal(issuedQuotation.totalCents, 17500);
    assert.equal(issuedQuotation.currency, "GBP");
    assert.equal(issuedQuotation.sourceVersion, 1);
    assert.equal(issuedQuotation.pricingEngineVersion, 1);
    assert.equal(issuedQuotation.businessName, businessA.name);
    assert.equal(issuedQuotation.timeZone, "Asia/Kolkata");
    assert.equal(issuedQuotation.customerEmail, submitted.email);
    assert.equal(issuedQuotation.lines.reduce((total, line) => total + line.cents, 0), 17500);
    assert.equal(issuedQuotation.validUntil, quotationInput.validUntil);
    assert.equal((await owner.actor.tab.save(path, "POST", { ...quotationInput, terms: "Different terms" })).status, 409);
    assert.equal((await owner.actor.tab.save(owner.base, "PATCH", { ...businessA, contactEmail: owner.actor.email })).status, 200);
    assert.deepEqual((await (await owner.actor.tab.request(path)).json()).quotation, issuedQuotation);
  });

  await t.test("TC-P1.8-C02-01 parallel issuance counts five distinct quotations per UTC month", async () => {
    const { enquiries } = await readInbox();
    const paths = enquiries.filter(({ reference }) => reference !== receipt.reference).slice(0, 6)
      .map(({ reference }) => quotationPath(owner, reference));
    const results = await Promise.all(paths.map((path) => owner.actor.tab.save(path, "POST", quotationInput)));
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 201, 201, 201, 409, 409]);
    for (const response of results.filter(({ status }) => status === 409)) {
      const limited = await response.json();
      assert.equal(limited.code, "quotation-limit");
      assert.equal(limited.usage.used, 5);
    }
    const path = quotationPath(owner, receipt.reference);
    assert.equal((await owner.actor.tab.save(path, "POST", quotationInput)).status, 200);
    const { usage, quotation } = await (await owner.actor.tab.request(path)).json();
    assert.equal(usage.used, 5);
    assert.deepEqual(quotation, issuedQuotation);
    const next = await owner.actor.client.rpc("workspace_quotation_usage", {
      p_workspace_id: owner.id, p_now: usage.resetsAt,
    }).single();
    assert.equal(next.error, null);
    assert.equal(next.data.used, 0);
    assert.equal((await readInbox()).enquiries.length, enquiries.length);
  });

  await t.test("TC-M20-R01-07 protects formal quotation data and issuance at API, RLS and RPC boundaries", async () => {
    const path = quotationPath(owner, receipt.reference);
    const foreignReference = quotationPath(other, receipt.reference);
    assert.equal((await guest.request(path)).status, 401);
    assert.equal((await other.actor.tab.request(path)).status, 404);
    assert.equal((await other.actor.tab.request(foreignReference)).status, 404);
    assert.equal((await other.actor.tab.save(foreignReference, "POST", quotationInput)).status, 404);
    assert.equal((await other.actor.tab.request(path + "?asset=logo")).status, 404);
    assert.equal((await owner.actor.tab.request(path, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${owner.id}','${teammate.userId}','member');`);
    assert.equal((await teammate.tab.request(path)).status, 403);
    assert.equal((await teammate.tab.save(path, "POST", quotationInput)).status, 403);
    for (const client of [other.actor.client, teammate.client]) {
      assert.deepEqual((await client.from("workspace_quotation_versions").select("snapshot").eq("workspace_id", owner.id)).data, []);
    }
    assert.ok((await owner.actor.client.rpc("issue_enquiry_quotation", {
      p_workspace_id: owner.id, p_actor_id: owner.actor.userId, p_enquiry_id: receipt.reference,
      p_valid_until: quotationInput.validUntil, p_terms: quotationInput.terms,
    })).error);
    for (const client of [owner.actor.client, fixtures]) {
      assert.ok((await client.from("workspace_quotation_versions").update({ total_cents: 1 })
        .eq("workspace_id", owner.id).eq("id", issuedQuotation.id)).error);
    }
  });

  await t.test("TC-M13-R02-01 downloads the issued PDF at the Free limit without changing the saved quotation", async () => {
    const path = quotationPath(owner, receipt.reference);
    const first = await owner.actor.tab.request(path + "/pdf");
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("content-type"), "application/pdf");
    assert.equal(first.headers.get("content-disposition"), `attachment; filename="quotation-${issuedQuotation.id}-r1.pdf"`);
    assert.equal(first.headers.get("cache-control"), "private, no-store");
    assert.equal(first.headers.get("x-content-type-options"), "nosniff");
    const pdf = Buffer.from(await first.arrayBuffer());
    assert.match(pdf.toString("ascii", 0, 8), /^%PDF-/);
    assert.match(pdf.toString("ascii", -32), /%%EOF/);

    assert.equal((await owner.actor.tab.save(owner.base, "PATCH", {
      ...businessA, name: "Fictional changed branding", contactEmail: owner.actor.email, locale: "en-US", timeZone: "UTC",
    })).status, 200);
    const second = await owner.actor.tab.request(path + "/pdf?logoUrl=https%3A%2F%2Fexample.com%2Flogo");
    assert.equal(second.status, 200);
    assert.deepEqual(Buffer.from(await second.arrayBuffer()), pdf);
    const { usage, quotation } = await (await owner.actor.tab.request(path)).json();
    assert.equal(usage.used, 5);
    assert.deepEqual(quotation, issuedQuotation);
  });

  await t.test("TC-M13-R02-02 authorizes PDF downloads and bounds repeated local rendering", async () => {
    const path = quotationPath(owner, receipt.reference) + "/pdf";
    assert.equal((await guest.request(path)).status, 401);
    assert.equal((await other.actor.tab.request(path)).status, 404);
    assert.equal((await other.actor.tab.request(quotationPath(other, receipt.reference) + "/pdf")).status, 404);
    assert.equal((await teammate.tab.request(path)).status, 403);
    const { enquiries } = await readInbox(other.actor, other.base + "/enquiries");
    assert.ok(enquiries.length);
    const otherQuotation = quotationPath(other, enquiries[0].reference);
    assert.equal((await other.actor.tab.request(otherQuotation + "/pdf")).status, 404);
    assert.equal((await other.actor.tab.save(otherQuotation, "POST", { ...quotationInput, terms: "नमस्ते" })).status, 201);
    const unsupported = await other.actor.tab.request(otherQuotation + "/pdf");
    assert.equal(unsupported.status, 422);
    assert.match((await unsupported.json()).error, /cannot display some characters/);

    for (let attempt = 0; attempt < 26; attempt++) {
      const response = await owner.actor.tab.request(path);
      if (response.status === 429) {
        assert.match(response.headers.get("retry-after"), /^\d+$/);
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        return;
      }
      assert.equal(response.status, 200);
      await response.arrayBuffer();
    }
    assert.fail("Repeated downloads should trigger the PDF render limit.");
  });


  const sharePath = quotationPath(owner, receipt.reference) + "/share";
  const customerPath = "/api/public-quotations/access";
  const linkAction = (action, generation) => owner.actor.tab.save(sharePath, "POST", { action, generation });
  const confirmation = (quote) => ({
    revision: quote.revision, totalCents: quote.totalCents, currency: quote.currency, acknowledged: true,
  });
  const openQuotation = (token, action = "view", quote = issuedQuotation) => guest.save(customerPath, "POST", {
    token, action, ...(action === "accept" && confirmation(quote)),
  });
  const disabledOptions = { acceptanceEnabled: false, email: null, phone: null, whatsapp: null };
  let share;
  let acceptedAt;

  await t.test("TC-M13-R03-01 stores a digest and returns only the immutable customer view", async () => {
    const shell = await guest.request("/quotation");
    assert.equal(shell.status, 200);
    assert.equal(shell.headers.get("referrer-policy"), "no-referrer");
    assert.match(shell.headers.get("cache-control"), /no-store/);
    assert.match(shell.headers.get("x-robots-tag"), /noindex/);
    assert.equal(shell.headers.get("x-frame-options"), "DENY");
    assert.equal((await guest.request(customerPath)).status, 405);
    assert.deepEqual(await (await owner.actor.tab.request(sharePath)).json(), {
      generation: null, expiresAt: null, acceptedAt: null, options: disabledOptions,
    });
    const competing = await Promise.all([linkAction("create", null), linkAction("create", null)]);
    assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
    share = await competing.find(({ status }) => status === 200).json();
    assert.match(share.token, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(Date.parse(share.expiresAt) <= Date.now() + 30 * 86400_000);
    const stored = await fixtures.from("workspace_quotation_share_links").select("token_digest")
      .eq("workspace_id", owner.id).eq("quotation_id", issuedQuotation.id).single();
    assert.equal(stored.error, null);
    assert.equal(stored.data.token_digest, createHash("sha256").update(share.token).digest("hex"));
    assert.deepEqual(await (await owner.actor.tab.request(sharePath)).json(), {
      generation: share.generation, expiresAt: share.expiresAt, acceptedAt: null, options: disabledOptions,
    });
    const viewed = await openQuotation(share.token);
    assert.equal(viewed.status, 200);
    assert.equal(viewed.headers.get("cache-control"), "private, no-store");
    assert.equal(viewed.headers.get("referrer-policy"), "no-referrer");
    const { quotation, viewUntil, options } = await viewed.json();
    assert.deepEqual(options, disabledOptions);
    assert.equal(viewUntil, share.expiresAt);
    for (const key of ["id", "revision", "totalCents", "lines", "businessName", "terms"]) {
      assert.deepEqual(quotation[key], issuedQuotation[key]);
    }
    assert.ok(!("customerEmail" in quotation) && !("businessEmail" in quotation) && !("workspace_id" in quotation) && !("formId" in quotation));
    const pdf = await openQuotation(share.token, "pdf");
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.equal(pdf.headers.get("cache-control"), "private, no-store");
    assert.equal((await openQuotation(share.token, "logo")).status, 404);
    assert.equal((await openQuotation("A".repeat(43))).status, 404);
    assert.equal((await guest.request(customerPath, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
  });

  await t.test("TC-M13-R03-03 opts into acceptance and contact options and records one timestamp on concurrent retries", async () => {
    assert.equal((await openQuotation(share.token, "accept")).status, 409);
    for (const action of ["decline", "reject", "revision-request"]) {
      assert.equal((await openQuotation(share.token, action)).status, 404);
    }
    const settings = { acceptanceEnabled: true, email: "quotes@example.com", phone: "+1 (202) 555-0123", whatsapp: "+12025550124" };
    const patch = { generation: share.generation, ...settings };
    for (const change of [{ email: "javascript:alert(1)" }, { phone: "911" }, { whatsapp: "+12025550124?text=hello" }]) {
      assert.equal((await owner.actor.tab.save(sharePath, "PATCH", { ...patch, ...change })).status, 400);
    }
    assert.equal((await other.actor.tab.save(sharePath, "PATCH", patch)).status, 404);
    assert.equal((await teammate.tab.save(sharePath, "PATCH", patch)).status, 403);
    assert.equal((await owner.actor.tab.request(sharePath, { method: "PATCH", headers: { Origin: "https://example.com" } })).status, 403);
    const saved = await owner.actor.tab.save(sharePath, "PATCH", patch);
    assert.equal(saved.status, 200);
    const configured = await saved.json();
    assert.equal((await owner.actor.tab.save(sharePath, "PATCH", patch)).status, 409);
    share.generation = configured.generation;
    const open = await (await openQuotation(share.token)).json();
    assert.deepEqual(open.options, { ...settings, phone: "+12025550123" });
    assert.equal(open.acceptedAt, null);
    assert.equal((await guest.save(customerPath, "POST", { token: share.token, action: "accept" })).status, 400);
    assert.equal((await guest.save(customerPath, "POST", {
      token: share.token, action: "accept", ...confirmation(issuedQuotation), acknowledged: false,
    })).status, 400);
    for (const different of [{ totalCents: 1 }, { revision: 2 }, { currency: "AUD" }]) {
      const response = await openQuotation(share.token, "accept", { ...issuedQuotation, ...different });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, "mismatch");
    }
    assert.equal((await guest.save(customerPath, "POST", {
      token: share.token, action: "accept", ...confirmation(issuedQuotation), workspaceId: other.id,
    })).status, 404);
    assert.equal((await (await openQuotation(share.token)).json()).status, "active");
    const original = await (await openQuotation(share.token, "pdf")).arrayBuffer();

    const responses = await Promise.all([openQuotation(share.token, "accept"), openQuotation(share.token, "accept")]);
    assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
    const [first, second] = await Promise.all(responses.map((response) => response.json()));
    assert.deepEqual(first, second);
    acceptedAt = first.acceptedAt;
    assert.ok(Date.parse(acceptedAt) > 0);
    const manager = await (await owner.actor.tab.request(sharePath)).json();
    assert.equal(manager.acceptedAt, acceptedAt);
    assert.equal((await (await openQuotation(share.token)).json()).acceptedAt, acceptedAt);
    assert.equal((await (await openQuotation(share.token)).json()).status, "accepted");
    const row = await fixtures.from("workspace_quotation_acceptances").select("revision,accepted_at,total_cents,currency,terms_acknowledged,business_notification_pending")
      .eq("workspace_id", owner.id).eq("quotation_id", issuedQuotation.id).single();
    assert.equal(row.error, null);
    assert.equal(row.data.revision, issuedQuotation.revision);
    assert.equal(row.data.accepted_at, acceptedAt);
    assert.equal(row.data.total_cents, 17500);
    assert.equal(row.data.currency, issuedQuotation.currency);
    assert.equal(row.data.terms_acknowledged, true);
    assert.equal(row.data.business_notification_pending, true);
    assert.deepEqual(await (await openQuotation(share.token, "pdf")).arrayBuffer(), original);
    const lead = await (await owner.actor.tab.request(`${inboxUrl}/${receipt.reference}/follow-up`)).json();
    assert.deepEqual(lead.followUp, { status: "new", notes: "", version: 1 });
    assert.ok((await fixtures.from("workspace_quotation_acceptances").update({ accepted_at: "2000-01-01T00:00:00Z" })
      .eq("workspace_id", owner.id)).error);

    const cleared = await owner.actor.tab.save(sharePath, "PATCH", { generation: share.generation, ...disabledOptions });
    assert.equal(cleared.status, 200);
    share.generation = (await cleared.json()).generation;
    const after = await (await openQuotation(share.token)).json();
    assert.deepEqual(after.options, disabledOptions);
    assert.equal(after.acceptedAt, acceptedAt);
    assert.deepEqual((await (await owner.actor.tab.request(quotationPath(owner, receipt.reference))).json()).quotation, issuedQuotation);
  });

  await t.test("TC-M13-R03-02 rotation, revocation and access expiry block reads and supersession keeps accepted history", async () => {
    const rotated = await linkAction("create", share.generation);
    assert.equal(rotated.status, 200);
    const replacement = await rotated.json();
    assert.notEqual(replacement.token, share.token);
    const assertUnavailable = async (token) => {
      for (const action of ["view", "logo", "pdf", "accept"]) assert.equal((await openQuotation(token, action)).status, 404);
    };
    await assertUnavailable(share.token);
    assert.equal((await (await openQuotation(replacement.token)).json()).acceptedAt, acceptedAt);
    assert.equal((await linkAction("revoke", share.generation)).status, 409);
    const revocation = await linkAction("revoke", replacement.generation);
    assert.equal(revocation.status, 200);
    const revoked = await revocation.json();
    assert.equal(revoked.expiresAt, null);
    await assertUnavailable(replacement.token);
    const active = await (await linkAction("create", revoked.generation)).json();
    localSql(`update public.workspace_quotation_share_links set expires_at = statement_timestamp() - interval '1 second'
      where workspace_id = '${owner.id}' and quotation_id = '${issuedQuotation.id}';`);
    await assertUnavailable(active.token);
    const latest = await (await linkAction("create", active.generation)).json();
    assert.equal((await openQuotation(latest.token)).status, 200);
    const quotePath = `${owner.base}/quotations/${issuedQuotation.id}`;
    const revisions = quotePath + "/revisions";
    const change = { revision: 1, terms: "Revised terms only", validUntil: quotationInput.validUntil,
      requestId: randomUUID(), pricing: null };
    assert.equal((await guest.request(revisions)).status, 401);
    assert.equal((await other.actor.tab.request(revisions)).status, 404);
    assert.equal((await other.actor.tab.request(other.base + "/quotations/" + issuedQuotation.id + "/revisions")).status, 404);
    assert.equal((await teammate.tab.save(revisions, "POST", change)).status, 403);
    assert.equal((await owner.actor.tab.request(revisions, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.actor.tab.save(revisions, "POST", { ...change, validUntil: "2026-02-30" })).status, 422);
    assert.equal((await owner.actor.tab.save(revisions, "POST", { ...change, terms: issuedQuotation.terms })).status, 422);
    assert.ok((await owner.actor.client.rpc("revise_workspace_quotation", {
      p_workspace_id: owner.id, p_actor_id: owner.actor.userId, p_quotation_id: issuedQuotation.id,
      p_revision: 1, p_request_id: change.requestId, p_changes: change,
    })).error);
    const responses = await Promise.all([change, change, { ...change, requestId: randomUUID(), terms: "Different terms" }]
      .map((input) => owner.actor.tab.save(revisions, "POST", input)));
    const winner = responses.find((response) => response.status === 201);
    assert.ok(winner);
    const revised = (await winner.json()).quotation;
    if (revised.terms === change.terms) {
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201, 409]);
      assert.deepEqual((await responses.find((response) => response.status === 200).json()).quotation, revised);
    } else {
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409, 409]);
    }
    assert.equal(revised.revision, 2);
    assert.equal(revised.id, issuedQuotation.id);
    assert.equal(revised.totalCents, 17500);
    assert.equal(revised.sourceVersion, 1);
    assert.deepEqual(revised.lines, issuedQuotation.lines);
    assert.equal((await owner.actor.tab.save(revisions, "POST", { ...change, terms: "Changed retry" })).status, 409);
    const archived = await openQuotation(latest.token);
    assert.equal(archived.status, 200);
    const archivedQuote = await archived.json();
    assert.equal(archivedQuote.status, "accepted");
    assert.equal(archivedQuote.acceptedAt, acceptedAt);
    assert.equal(archivedQuote.quotation.revision, 1);
    assert.equal((await openQuotation(latest.token, "accept")).status, 200);
    const history = await (await owner.actor.tab.request(revisions)).json();
    assert.deepEqual(history.revisions.map(({ revision, acceptedAt, status }) => [revision, acceptedAt, status]), [[2, null, "issued"], [1, acceptedAt, "accepted"]]);
    assert.deepEqual((await (await owner.actor.tab.request(quotePath + "?revision=1")).json()).quotation, issuedQuotation);
    assert.equal((await other.actor.tab.request(quotePath + "/pdf?revision=1")).status, 404);
    const reviewer = await actor("revision-reviewer");
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${owner.id}','${reviewer.userId}','admin');`);
    const historicPdf = await reviewer.tab.request(quotePath + "/pdf?revision=1");
    assert.equal(historicPdf.status, 200);
    assert.match(historicPdf.headers.get("content-disposition"), /-r1[.]pdf/);
    assert.equal((await owner.actor.tab.save(quotePath + "/share?revision=1", "POST",
      { action: "create", generation: null })).status, 409);
    const updatedShare = await owner.actor.tab.save(quotePath + "/share?revision=2", "POST",
      { action: "create", generation: null });
    assert.equal(updatedShare.status, 200);
    const customer = await (await openQuotation((await updatedShare.json()).token)).json();
    assert.equal(customer.quotation.revision, 2);
    assert.equal(customer.acceptedAt, null);
    const historicShare = quotePath + "/share?revision=1";
    assert.equal((await other.actor.tab.request(historicShare)).status, 404);
    const historicLink = await (await owner.actor.tab.request(historicShare)).json();
    assert.equal(historicLink.generation, latest.generation);
    assert.equal((await owner.actor.tab.save(historicShare, "POST", { action: "revoke", generation: historicLink.generation })).status, 200);
    await assertUnavailable(latest.token);
    assert.equal((await (await owner.actor.tab.request(quotationPath(owner, receipt.reference))).json()).usage.used, 5);
  });

  await t.test("TC-M20-R01-08 keeps link administration and digests within the service boundary", async () => {
    assert.equal((await guest.request(sharePath)).status, 401);
    assert.equal((await other.actor.tab.request(sharePath)).status, 404);
    assert.equal((await teammate.tab.request(sharePath)).status, 403);
    assert.equal((await other.actor.tab.save(sharePath, "POST", { action: "create", generation: null })).status, 404);
    assert.equal((await owner.actor.tab.request(sharePath, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    for (const client of [anonymousClient(), owner.actor.client, other.actor.client]) {
      assert.ok((await client.from("workspace_quotation_share_links").select("token_digest")).error);
      assert.ok((await client.rpc("read_shared_quotation", { p_digest: createHash("sha256").update(share.token).digest("hex") })).error);
      assert.ok((await client.from("workspace_quotation_acceptances").select("accepted_at")).error);
      assert.equal((await client.rpc("accept_shared_quotation", { p_digest: createHash("sha256").update(share.token).digest("hex"),
        p_revision: issuedQuotation.revision, p_total_cents: issuedQuotation.totalCents, p_currency: issuedQuotation.currency, p_acknowledged: true,
      })).error?.code, "42501");
    }
  });

  await t.test("QA01–20 · expired and superseded links retain the issued PDF and prevent new acceptance", async () => {
    const studio = await workspace(await actor("acceptance-lifecycle"), businessB);
    const url = studio.base + "/quotations/" + randomUUID();
    const draft = {
      title: "Fictional acceptance fixture", customerName: "Alex Review", customerEmail: "review@example.com",
      currency: "USD", items: [{ label: "Service", unitCents: 234900, quantity: 1 }], discountCents: 0, taxCents: 0,
      validUntil: localSql("select (statement_timestamp() at time zone 'America/New_York')::date + 3;"), terms: "Named coverage.",
    };
    const saved = await studio.actor.tab.save(url, "PUT", { version: 0, draft });
    assert.equal(saved.status, 201);
    const review = await (await studio.actor.tab.request(url + "?preview=1")).json();
    const issued = await studio.actor.tab.save(url, "POST", { version: review.version, review: review.review });
    assert.equal(issued.status, 201);
    const { quotation } = await issued.json();
    const linkPath = url + "/share";
    const created = await studio.actor.tab.save(linkPath, "POST", { action: "create", generation: null });
    assert.equal(created.status, 200);
    const link = await created.json();
    const configured = await studio.actor.tab.save(linkPath, "PATCH", {
      generation: link.generation, ...disabledOptions, acceptanceEnabled: true, email: "questions@example.com",
    });
    assert.equal(configured.status, 200);
    const acceptanceDeadline = (await (await openQuotation(link.token)).json()).expiresAt;
    const initial = await (await openQuotation(link.token, "pdf")).arrayBuffer();

    // Age only the synthetic quotation. The immutable record cannot be edited through the app.
    localSql(`update public.workspace_quotation_versions set valid_until = (statement_timestamp() at time zone 'America/New_York')::date - 1
      where (workspace_id,id,revision) = ('${studio.id}','${quotation.id}',1);
      update public.workspace_quotation_share_links set expires_at = statement_timestamp() - interval '1 second'
      where (workspace_id,quotation_id,revision) = ('${studio.id}','${quotation.id}',1);`);
    const expired = await openQuotation(link.token, "accept", quotation);
    assert.equal(expired.status, 409);
    assert.equal((await expired.json()).code, "expired");
    const readExpired = await (await openQuotation(link.token)).json();
    assert.equal(readExpired.status, "expired");
    assert.equal(readExpired.options.email, "questions@example.com");
    assert.equal((await openQuotation(link.token, "pdf")).status, 200);

    // Restore the synthetic date so that a concurrent revision is the only reason acceptance could fail.
    localSql(`update public.workspace_quotation_versions set valid_until = '${draft.validUntil}'
      where (workspace_id,id,revision) = ('${studio.id}','${quotation.id}',1);
      update public.workspace_quotation_share_links set expires_at = '${acceptanceDeadline}'
      where (workspace_id,quotation_id,revision) = ('${studio.id}','${quotation.id}',1);`);
    const change = { revision: 1, terms: "Revised coverage terms.", validUntil: draft.validUntil, pricing: null, requestId: randomUUID() };
    const [revision, acceptance] = await Promise.all([
      studio.actor.tab.save(url + "/revisions", "POST", change),
      openQuotation(link.token, "accept", quotation),
    ]);
    assert.equal(revision.status, 201);
    assert.ok([200,409].includes(acceptance.status));
    const archived = await (await openQuotation(link.token)).json();
    assert.equal(archived.quotation.revision, 1);
    const ledger = await fixtures.from("workspace_quotation_acceptances").select("revision,accepted_at,business_notification_pending")
      .eq("workspace_id", studio.id).eq("quotation_id", quotation.id);
    assert.equal(ledger.error, null);
    if (acceptance.status === 409) {
      assert.equal((await acceptance.json()).code, "superseded");
      assert.equal(archived.status, "superseded");
      assert.equal(ledger.data.length, 0);
      assert.equal((await openQuotation(link.token, "accept", quotation)).status, 409);
    } else {
      assert.equal(archived.status, "accepted");
      assert.equal(ledger.data.length, 1);
      assert.equal(ledger.data[0].revision, 1);
      assert.equal(ledger.data[0].business_notification_pending, false);
      assert.equal(ledger.data[0].accepted_at, (await acceptance.json()).acceptedAt);
    }
    assert.deepEqual(await (await openQuotation(link.token, "pdf")).arrayBuffer(), initial);
    const dashboard = await (await studio.actor.tab.request(url + "/revisions")).json();
    assert.equal(dashboard.revisions[0].revision, 2);
    assert.equal(dashboard.revisions[0].acceptedAt, null);

    const secondLink = await (await studio.actor.tab.save(url + "/share?revision=2", "POST", { action: "create", generation: null })).json();
    assert.equal((await studio.actor.tab.save(url + "/share?revision=2", "PATCH", {
      generation: secondLink.generation, ...disabledOptions, acceptanceEnabled: true,
    })).status, 200);
    const second = (await (await openQuotation(secondLink.token)).json()).quotation;
    assert.equal((await studio.actor.tab.save(url + "/revisions", "POST", {
      ...change, revision: 2, terms: "Latest coverage terms.", requestId: randomUUID(),
    })).status, 201);
    const old = await openQuotation(secondLink.token, "accept", second);
    assert.equal(old.status, 409);
    assert.equal((await old.json()).code, "superseded");
    assert.equal((await (await openQuotation(secondLink.token)).json()).status, "superseded");
    assert.equal((await openQuotation(secondLink.token, "pdf")).status, 200);

    localSql(`update public.workspace_quotation_share_links set expires_at = statement_timestamp() - interval '1 second',
      view_until = statement_timestamp() - interval '1 second'
      where (workspace_id,quotation_id,revision) = ('${studio.id}','${quotation.id}',1);`);
    assert.equal((await openQuotation(link.token)).status, 404);
  });

  await t.test("BR01–20 · accepts one reviewed booking and records separate, versioned business decisions", async () => {
    const studio = await workspace(await actor("free-booking"), businessB);
    const manager = await actor("booking-manager");
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${studio.id}','${manager.userId}','admin'),('${studio.id}','${teammate.userId}','member');`);
    const forms = studio.base + "/forms";
    const created = await studio.actor.tab.save(forms, "POST", { action: "create", template: "TPL-EVT-001" });
    assert.equal(created.status, 201);
    const { id: form } = await created.json();
    const published = await studio.actor.tab.save(forms, "POST", { action: "publish", form, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true });
    assert.equal(published.status, 200);
    const { slug } = await published.json();
    const today = localSql("select (clock_timestamp() at time zone 'America/New_York')::date;");
    const yesterday = localSql("select (clock_timestamp() at time zone 'America/New_York')::date - 1;");
    const date = localSql("select (clock_timestamp() at time zone 'America/New_York')::date + 45;");
    const submitted = await guest.save(`/api/public-quotes/${slug}/enquiries`, "POST", {
      version: 1, submissionKey: randomUUID(), consent: true, name: "Alex Booking", email: "alex-booking@example.com",
      phone: "+12025550172", answers: { package: "wedding", "wedding-album": true, "wedding-film": true, "wedding-hours": "0",
        date, "wedding-venue": "Rosewood Gardens" },
    });
    assert.equal(submitted.status, 201);
    const { receipt } = await submitted.json();
    assert.equal(receipt.totalCents, 234900);
    const started = await studio.actor.tab.save(studio.base + "/quotations", "POST", { enquiry: receipt.reference });
    assert.equal(started.status, 200);
    const path = studio.base + "/quotations/" + (await started.json()).id;
    const review = await (await studio.actor.tab.request(path + "?preview=1")).json();
    assert.ok(review.review);
    const issued = await studio.actor.tab.save(path, "POST", { version: review.version, review: review.review });
    assert.equal(issued.status, 201);
    const { quotation: quote } = await issued.json();
    const linkPath = path + "/share?revision=1";
    const link = await (await studio.actor.tab.save(linkPath, "POST", { action: "create", generation: null })).json();
    const settings = { enabled: true, kind: "wedding", time: true, location: true, notes: true };
    const beforeAcceptance = await studio.actor.tab.save(linkPath, "PATCH", { generation: link.generation, ...disabledOptions, acceptanceEnabled: true });
    assert.equal(beforeAcceptance.status, 200);
    let { generation } = await beforeAcceptance.json();
    const endpoint = "/api/public-quotations/booking";
    const requestAsCustomer = (details, token = link.token) => guest.save(endpoint, "POST", { token, ...(details && { details }) });
    const firstChoice = { date, time: "afternoon", location: "Rosewood Gardens", notes: "Please call about parking.\nUse the west gate." };
    assert.equal((await requestAsCustomer(firstChoice)).status, 404);
    assert.equal((await requestAsCustomer()).status, 404);
    assert.equal((await openQuotation(link.token, "accept", quote)).status, 200);
    assert.deepEqual(await (await requestAsCustomer()).json(), {});
    assert.equal((await requestAsCustomer(firstChoice)).status, 409);
    assert.equal((await requestAsCustomer(firstChoice,"0".repeat(43))).status, 404);
    assert.equal((await guest.request(endpoint, { method: "POST", headers: { Origin: "https://invalid.example.com" } })).status, 403);
    assert.equal((await guest.save(endpoint, "POST", { token: link.token, details: firstChoice, workspaceId: other.id })).status, 404);
    assert.equal((await teammate.tab.save(linkPath, "PATCH", { generation, booking: settings })).status, 403);
    assert.equal((await other.actor.tab.save(linkPath, "PATCH", { generation, booking: settings })).status, 404);

    const update = async (booking) => {
      const response = await studio.actor.tab.save(linkPath, "PATCH", { generation, booking });
      assert.equal(response.status, 200);
      generation = (await response.json()).generation;
    };
    await update({ ...settings, notes: false });
    const offer = await (await requestAsCustomer()).json();
    assert.deepEqual(offer.offer, { settings: { ...settings, notes: false }, today, preferredDate: date, preferredLocation: "Rosewood Gardens" });
    assert.equal((await requestAsCustomer(firstChoice)).status, 422);
    await update(settings);
    assert.equal((await requestAsCustomer({ ...firstChoice, date: yesterday })).status, 422);
    assert.equal((await requestAsCustomer({ ...firstChoice, date: "2027-02-30" })).status, 400);
    const responses = await Promise.all([requestAsCustomer(firstChoice), requestAsCustomer(firstChoice)]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200,201]);
    const [saved, replay] = await Promise.all(responses.map((response) => response.json()));
    assert.deepEqual(saved, replay);
    assert.deepEqual(await (await requestAsCustomer()).json(), saved);
    assert.equal(saved.request.status, "pending");
    assert.match(saved.request.id, /^[a-f0-9-]{36}$/);
    assert.ok(!("workspace_id" in saved.request) && !("business_notification_pending" in saved.request));
    assert.equal((await requestAsCustomer({ ...firstChoice, time: "morning" })).status, 409);
    await update({ ...settings, enabled: false });
    assert.equal((await (await requestAsCustomer()).json()).request.id, saved.request.id);

    const dashboard = studio.base + "/bookings";
    const recordPath = dashboard + "?booking=" + saved.request.id;
    assert.equal((await guest.request(dashboard)).status, 401);
    assert.equal((await teammate.tab.request(dashboard)).status, 403);
    assert.equal((await other.actor.tab.request(recordPath)).status, 404);
    assert.equal((await other.actor.tab.request(other.base + "/bookings?booking=" + saved.request.id)).status, 404);
    const list = await (await manager.tab.request(dashboard)).json();
    assert.equal(list.total, 1);
    assert.equal(list.pending, 1);
    assert.equal(list.confirmed, 0);
    assert.equal(list.requests[0].customer, quote.customerName);
    assert.equal(list.requests[0].totalCents, 234900);
    const decide = (tab, version, status, target = dashboard) => tab.save(target, "PATCH", { booking: saved.request.id, version, status });
    assert.equal((await decide(teammate.tab, 1, "confirmed")).status, 403);
    assert.equal((await decide(other.actor.tab, 1, "confirmed", other.base + "/bookings")).status, 404);
    assert.equal((await decide(manager.tab, 1, "cancelled")).status, 409);
    const decisions = await Promise.all([decide(studio.actor.tab, 1, "confirmed"), decide(manager.tab, 1, "confirmed")]);
    assert.deepEqual(decisions.map(({ status }) => status).sort(), [200,409]);
    assert.equal((await (await requestAsCustomer()).json()).request.status, "confirmed");
    assert.equal((await (await studio.actor.tab.request(dashboard)).json()).confirmed, 1);
    assert.equal((await decide(manager.tab, 2, "cancelled")).status, 200);
    assert.equal((await (await requestAsCustomer()).json()).request.status, "cancelled");
    assert.equal((await decide(manager.tab, 3, "confirmed")).status, 409);
    const detail = await (await manager.tab.request(recordPath)).json();
    assert.equal(detail.email, "alex-booking@example.com");
    assert.equal(detail.quotationId, quote.id);
    assert.equal(detail.enquiryId, receipt.reference);
    assert.deepEqual(detail.history.map(({ version, status }) => [version,status]), [[1,"pending"],[2,"confirmed"],[3,"cancelled"]]);
    assert.equal((await (await openQuotation(link.token)).json()).status, "accepted");
    const followUp = await (await studio.actor.tab.request(studio.base + "/enquiries/" + receipt.reference + "/follow-up")).json();
    assert.equal(followUp.followUp.status, "new");
    assert.equal((await fixtures.from("workspace_booking_requests").select("business_notification_pending").eq("workspace_id",studio.id).single()).data.business_notification_pending, false);
    const history = await fixtures.from("workspace_booking_events").select("customer_notification_pending").eq("workspace_id",studio.id);
    assert.ok(history.data.every(({ customer_notification_pending }) => !customer_notification_pending));
    for (const client of [anonymousClient(), studio.actor.client, other.actor.client]) {
      assert.equal((await client.from("workspace_booking_requests").select("id")).error?.code, "42501");
      assert.equal((await client.rpc("read_workspace_bookings", { p_workspace: studio.id, p_booking: saved.request.id, p_offset: 0 })).error?.code, "42501");
    }
    assert.equal((await studio.actor.tab.save(linkPath, "POST", { action: "revoke", generation })).status, 200);
    assert.equal((await requestAsCustomer()).status, 404);
    assert.equal((await requestAsCustomer(firstChoice)).status, 404);
  });

  await t.test("BR07, BR13, BR15 · allows same-day preferences, saves paid intents and handles unavailable dates", async () => {
    const studio = await workspace(await actor("paid-booking"), businessB);
    localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${studio.id}','${industry}','starter','Synthetic paid workspace');`);
    const day = localSql("select (clock_timestamp() at time zone 'America/New_York')::date;");
    const validity = localSql("select (clock_timestamp() at time zone 'America/New_York')::date + 14;");
    for (const status of ["unavailable", "confirmed"]) {
      const path = studio.base + "/quotations/" + randomUUID();
      const draft = { title: "Site visit", customerName: "Fictional Customer", customerEmail: "request@example.com", currency: "USD",
        terms: "Written terms.", validUntil: validity, items: [{ label: "Visit", quantity: 1, unitCents: 7500 }], discountCents: 0, taxCents: 0 };
      assert.equal((await studio.actor.tab.save(path,"PUT",{ version:0,draft })).status, 201);
      const review = await (await studio.actor.tab.request(path + "?preview=1")).json();
      const issued = await studio.actor.tab.save(path, "POST", { version: review.version, review: review.review });
      assert.equal(issued.status, 201);
      const { quotation } = await issued.json();
      const share = await (await studio.actor.tab.save(path + "/share","POST",{ action:"create",generation:null })).json();
      const options = await studio.actor.tab.save(path + "/share","PATCH",{ generation:share.generation, ...disabledOptions, acceptanceEnabled:true });
      assert.equal(options.status, 200);
      const { generation } = await options.json();
      assert.equal((await studio.actor.tab.save(path + "/share","PATCH",{ generation, booking: {enabled:true,kind:"site",time:false,location:false,notes:false} })).status, 200);
      assert.equal((await openQuotation(share.token,"accept",quotation)).status, 200);
      const payload = { token:share.token, details:{ date:day,time:null,location:null,notes:null } };
      const booked = await guest.save("/api/public-quotations/booking","POST",payload);
      assert.equal(booked.status, 201);
      const { request } = await booked.json();
      assert.equal(request.date, day);
      assert.equal((await studio.actor.tab.save(studio.base + "/bookings","PATCH",{ booking:request.id,version:1,status })).status, 200);
      const idempotent = await guest.save("/api/public-quotations/booking","POST",payload);
      assert.equal(idempotent.status, 200);
      assert.equal((await idempotent.json()).request.status, status);
      const jobs = await fixtures.from("workspace_booking_requests").select("business_notification_pending").eq("workspace_id",studio.id).eq("id",request.id).single();
      assert.equal(jobs.data.business_notification_pending, true);
      const changed = await fixtures.from("workspace_booking_events").select("customer_notification_pending").eq("workspace_id",studio.id).eq("booking_id",request.id).eq("version",2).single();
      assert.equal(changed.data.customer_notification_pending, status === "confirmed");
    }
  });

  await t.test("EN01–20 · paid event matrix, secure links, provider recovery, suppression and entitlement recheck", async () => {
    const studio = await workspace(await actor("transactional-email"), businessB);
    const free = await workspace(await actor("free-transactional-email"), businessB);
    localSql(`insert into public.pricing_capability_policies (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${industry}','agency',1,true,array(select 'PC' || lpad(i::text,2,'0') from generate_series(1,32) i),'Synthetic paid policy');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${studio.id}','${industry}','agency','Synthetic paid workspace');`);
    const prefsPath = studio.base + "/transactional-email";
    const settings = { email:studio.actor.email, enquiries:true, acceptances:true, bookings:true, version:0 };
    assert.equal((await studio.actor.tab.request(prefsPath)).status,200);
    assert.equal((await free.actor.tab.request(free.base + "/transactional-email")).status,403);
    assert.equal((await free.actor.tab.save(free.base + "/transactional-email","POST",{quote:randomUUID(),revision:1})).status,403);
    assert.equal((await other.actor.tab.request(prefsPath)).status,404);
    assert.equal((await studio.actor.tab.save(prefsPath,"PUT",{...settings,email:"other@example.com"})).status,422);
    assert.equal((await studio.actor.tab.save(prefsPath,"PUT",settings)).status,200);
    assert.equal((await (await studio.actor.tab.request(prefsPath)).json()).verified,true);
    assert.equal((await studio.actor.tab.save(prefsPath,"PUT",settings)).status,409);

    const forms = studio.base + "/forms";
    const { id: form } = await (await studio.actor.tab.save(forms,"POST",{action:"create",template:"TPL-EVT-001"})).json();
    const publication = await studio.actor.tab.save(forms,"POST",{action:"publish",form,lastVersion:0,publishedVersion:null,revision:1,pricingChecked:true});
    assert.equal(publication.status,200);
    const {slug} = await publication.json();
    const customerEmail = `en413-${nonce}@example.com`;
    const payload = {version:1,submissionKey:randomUUID(),consent:true,name:"Alex Rowan",email:customerEmail,
      answers:{package:"wedding","wedding-album":true,"wedding-film":true,"wedding-hours":"0"}};
    const source = await guest.save("/api/public-quotes/"+slug+"/enquiries","POST",payload);
    assert.equal(source.status,201);
    const {receipt} = await source.json();
    assert.equal(receipt.totalCents,234900);
    assert.equal((await guest.save("/api/public-quotes/"+slug+"/enquiries","POST",payload)).status,200);

    const jobs = async () => {
      const result = await fixtures.from("workspace_transactional_email_outbox")
        .select("id,kind,state,record_id,revision").eq("workspace_id",studio.id);
      assert.equal(result.error,null);
      return result.data;
    };
    const transport = mailpitTransactionalTransport(mail);
    const captures = [];
    const messages = new Map();
    t.after(async () => {
      if (captures.length) await fetch(`${mail}/api/v1/messages`,{
        method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({IDs:captures}),
      });
    });
    async function capture(job) {
      const query = new URLSearchParams({query:"message-id:"+transactionalMessageId(job.id)});
      const {messages:found} = await fetch(`${mail}/api/v1/search?${query}`).then((response)=>response.json());
      assert.equal(found.length,1,job.kind);
      captures.push(found[0].ID);
      const message = await fetch(`${mail}/api/v1/message/${found[0].ID}`).then((response)=>response.json());
      assert.match(message.HTML,/Powered by InstantQuote/);
      assert.equal(message.From.Address,"notifications@instantquote.local");
      messages.set(job.kind,message);
      return message;
    }
    assert.equal((await jobs()).length,2);
    await processTransactionalEmailBatch(fixtures,{provider:"mailpit",send:async()=>({state:"retrying"})},studio.id);
    assert.ok((await jobs()).every((job)=>job.state==="retrying"));
    const stillSaved = await readInbox(studio.actor,studio.base+"/enquiries");
    assert.equal(stillSaved.enquiries[0].reference,receipt.reference);
    localSql(`update public.workspace_transactional_email_outbox set due_at=clock_timestamp()-interval '1 second' where workspace_id='${studio.id}';`);
    await Promise.all([processTransactionalEmailBatch(fixtures,transport,studio.id),processTransactionalEmailBatch(fixtures,transport,studio.id)]);
    for (const job of await jobs()) assert.equal(job.state,"captured");

    const validity = localSql("select (clock_timestamp() at time zone 'America/New_York')::date+14;");
    const date = localSql("select (clock_timestamp() at time zone 'America/New_York')::date+45;");
    async function issue(email, enquiry) {
      let id = randomUUID();
      if (enquiry) {
        const draft = await studio.actor.tab.save(studio.base+"/quotations","POST",{enquiry});
        assert.equal(draft.status,200);
        id=(await draft.json()).id;
      }
      const path=studio.base+"/quotations/"+id;
      if (!enquiry) assert.equal((await studio.actor.tab.save(path,"PUT",{version:0,draft:{
        title:"Wedding photography",customerName:"Alex Rowan",customerEmail:email,currency:"USD",terms:"Photography coverage.",validUntil:validity,
        items:[{label:"Signature",quantity:1,unitCents:234900}],discountCents:0,taxCents:0,
      }})).status,201);
      const review = await (await studio.actor.tab.request(path+"?preview=1")).json();
      assert.ok(review.review);
      const issue = await studio.actor.tab.save(path,"POST",{version:review.version,review:review.review});
      assert.equal(issue.status,201);
      const {quotation} = await issue.json();
      const sharePath=path+"/share";
      const share=await (await studio.actor.tab.save(sharePath,"POST",{action:"create",generation:null})).json();
      const contact=await studio.actor.tab.save(sharePath,"PATCH",{generation:share.generation,...disabledOptions,acceptanceEnabled:true});
      assert.equal(contact.status,200);
      const options=await studio.actor.tab.save(sharePath,"PATCH",{generation:(await contact.json()).generation,
        booking:{enabled:true,kind:"wedding",time:true,location:true,notes:false}});
      assert.equal(options.status,200);
      return {quotation,share,sharePath,generation:(await options.json()).generation};
    }

    const first=await issue(customerEmail,receipt.reference);
    assert.equal((await jobs()).length,2);
    const queue=await Promise.all([0,1].map(()=>studio.actor.tab.save(prefsPath,"POST",{quote:first.quotation.id,revision:1})));
    assert.deepEqual(queue.map(({status})=>status).sort(),[200,202]);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);
    const sent=(await jobs()).find(({kind})=>kind==="quotation-issued");
    const quoteEmail=await capture(sent);
    assert.match(quoteEmail.Text,/2,349[.]00/);
    assert.ok(!quoteEmail.Text.includes(first.share.token));
    const mailToken=/\/quotation#([A-Za-z0-9_-]{43})/.exec(quoteEmail.Text)?.[1];
    assert.ok(mailToken);
    assert.equal((await openQuotation(mailToken)).status,200);
    assert.equal((await openQuotation(first.share.token)).status,200);
    assert.equal((await openQuotation(mailToken,"accept",first.quotation)).status,200);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);

    async function requestBooking(token) {
      const request=await guest.save("/api/public-quotations/booking","POST",{token,details:{date,time:"morning",location:null,notes:null}});
      assert.equal(request.status,201);
      const {request:record}=await request.json();
      await processTransactionalEmailBatch(fixtures,transport,studio.id);
      return record;
    }
    const record=await requestBooking(mailToken);
    const dashboard=studio.base+"/bookings";
    assert.equal((await studio.actor.tab.save(dashboard,"PATCH",{booking:record.id,version:1,status:"confirmed"})).status,200);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);
    assert.equal((await studio.actor.tab.save(dashboard,"PATCH",{booking:record.id,version:2,status:"cancelled"})).status,200);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);
    const second=await issue(customerEmail);
    assert.equal((await openQuotation(second.share.token,"accept",second.quotation)).status,200);
    const another=await requestBooking(second.share.token);
    assert.equal((await studio.actor.tab.save(dashboard,"PATCH",{booking:another.id,version:1,status:"unavailable"})).status,200);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);
    for (const job of (await jobs()).filter((job)=>job.id!==sent.id)) {
      assert.equal(job.state,"captured",job.kind);
      const message=await capture(job);
      assert.equal(message.To[0].Address,job.kind.endsWith("-business")?studio.actor.email:customerEmail);
    }
    assert.equal(messages.size,10);
    assert.match(messages.get("booking-customer").Text,/awaiting confirmation/i);
    assert.match(messages.get("booking-confirmed").Text,/Confirmed date/);
    assert.match(messages.get("booking-unavailable").Text,/alternative/);
    assert.match(messages.get("booking-cancelled").Text,/cancelled/);

    const rotated=await studio.actor.tab.save(first.sharePath,"POST",{action:"create",generation:first.generation});
    assert.equal(rotated.status,200);
    assert.equal((await openQuotation(mailToken)).status,404);

    // A provider timeout after intent preparation stays unconfirmed. A signed callback
    // uses this same RPC to reconcile the job and suppress further sends to a hard-bounced address.
    const suppressAddress=`suppressed-${nonce}@example.com`;
    const pending=await issue(suppressAddress);
    assert.equal((await studio.actor.tab.save(prefsPath,"POST",{quote:pending.quotation.id,revision:1})).status,202);
    let attempts=0;
    const providerAcceptances = [];
    const ambiguous={provider:"ses",send:async({eventId})=>{
      attempts++;
      providerAcceptances.push(eventId); // The simulated provider accepted the message but its response was lost.
      return {state:"unconfirmed"};
    }};
    await processTransactionalEmailBatch(fixtures,ambiguous,studio.id);
    await processTransactionalEmailBatch(fixtures,ambiguous,studio.id);
    assert.equal(attempts,1);
    const unresolved=(await jobs()).find((job)=>job.record_id===pending.quotation.id);
    assert.equal(unresolved.state,"unconfirmed");
    assert.deepEqual(providerAcceptances,[unresolved.id]);
    const feedback={p_id:unresolved.id,p_receipt:"fixture-accepted",p_recipient:emailDigest(suppressAddress),p_status:"bounced",p_suppress:true};
    assert.equal((await studio.actor.client.rpc("record_transactional_email_event",feedback)).error?.code,"42501");
    const {privateKey,publicKey} = generateKeyPairSync("rsa",{modulusLength:2048});
    const topic = {arn:"arn:aws:sns:us-east-1:123456789012:instantquote-test",hostname:"sns.us-east-1.amazonaws.com"};
    async function applyProviderFeedback(eventType) {
      const event = {
        eventType, bounce:{bounceType:"Permanent"},
        mail:{messageId:feedback.p_receipt,destination:[suppressAddress],tags:{instantquote_job:[unresolved.id]}},
      };
      const envelope = {
        Type:"Notification",Message:JSON.stringify(event),MessageId:randomUUID(),Timestamp:new Date().toISOString(),
        TopicArn:topic.arn,SignatureVersion:"2",SigningCertURL:`https://${topic.hostname}/SimpleNotificationService-localfixture.pem`,
      };
      const signature = sign("RSA-SHA256",Buffer.from(snsCanonical(envelope)),privateKey).toString("base64");
      assert.equal(await verifiedSnsEnvelope({...envelope,Signature:signature},topic,async()=>publicKey),true);
      const decoded = sesDeliveryEvent(envelope.Message);
      assert.ok(decoded);
      const result = await fixtures.rpc("record_transactional_email_event",{
        p_id:decoded.id,p_receipt:decoded.receipt,p_recipient:emailDigest(decoded.address),
        p_status:decoded.status,p_suppress:decoded.suppress,
      });
      assert.equal(result.error,null);
      assert.equal(result.data,true);
    }
    await applyProviderFeedback("Send");
    assert.equal((await jobs()).find((job)=>job.id===unresolved.id).state,"sent");
    await applyProviderFeedback("Delivery");
    await applyProviderFeedback("Delivery");
    assert.equal((await jobs()).find((job)=>job.id===unresolved.id).state,"delivered");
    assert.equal((await fixtures.rpc("record_transactional_email_event",{...feedback,p_recipient:emailDigest(customerEmail)})).data,false);
    await applyProviderFeedback("Bounce");
    await applyProviderFeedback("Bounce");
    await applyProviderFeedback("Complaint");
    await applyProviderFeedback("Delivery");
    assert.equal((await jobs()).find((job)=>job.id===unresolved.id).state,"complained");
    const suppressed=await issue(suppressAddress);
    assert.equal((await studio.actor.tab.save(prefsPath,"POST",{quote:suppressed.quotation.id,revision:1})).status,202);
    await processTransactionalEmailBatch(fixtures,ambiguous,studio.id);
    assert.equal(attempts,1);
    assert.equal((await jobs()).find((job)=>job.record_id===suppressed.quotation.id).state,"skipped");
    t.after(()=>localSql(`delete from public.transactional_email_suppressions where recipient_hash='${emailDigest(suppressAddress)}';`));

    const stale=await issue(customerEmail);
    assert.equal((await studio.actor.tab.save(prefsPath,"POST",{quote:stale.quotation.id,revision:1})).status,202);
    localSql(`update public.workspace_transactional_email_outbox set created_at=clock_timestamp()-interval '25 hours'
      where workspace_id='${studio.id}' and record_id='${stale.quotation.id}';`);
    await processTransactionalEmailBatch(fixtures,ambiguous,studio.id);
    assert.equal((await jobs()).find((job)=>job.record_id===stale.quotation.id).state,"skipped");

    assert.equal((await openQuotation(stale.share.token,"accept",stale.quotation)).status,200);
    assert.equal((await studio.actor.tab.save(prefsPath,"PUT",{...settings,acceptances:false,version:1})).status,200);
    await processTransactionalEmailBatch(fixtures,transport,studio.id);
    const savedAcceptance=(await jobs()).find((job)=>job.record_id===stale.quotation.id && job.kind==="acceptance-customer");
    assert.equal(savedAcceptance.state,"captured");
    await capture(savedAcceptance);
    assert.equal((await jobs()).find((job)=>job.record_id===stale.quotation.id && job.kind==="acceptance-business").state,"skipped");

    const latestEnquiry=await guest.save("/api/public-quotes/"+slug+"/enquiries","POST",{...payload,submissionKey:randomUUID()});
    assert.equal(latestEnquiry.status,201);
    const latestReceipt=(await latestEnquiry.json()).receipt;
    localSql(`delete from public.workspace_pricing_assignments where workspace_id='${studio.id}';`);
    await processTransactionalEmailBatch(fixtures,ambiguous,studio.id);
    assert.equal((await jobs()).find((job)=>job.record_id===latestReceipt.reference && job.kind==="enquiry-customer").state,"skipped");
    assert.equal(attempts,1);
    assert.equal((await studio.actor.tab.request(prefsPath)).status,403);
  });

  await t.test("TC-M13-R04-01 online acceptance ends at midnight in the quotation time zone", async () => {
    const { enquiries } = await readInbox(other.actor, other.base + "/enquiries");
    const record = enquiries.find((item) => item.reference !== enquiries[0].reference);
    assert.ok(record);
    const path = quotationPath(other, record.reference);
    const validUntil = localSql("select (statement_timestamp() at time zone 'America/New_York')::date;");
    const expiry = localSql("select floor(extract(epoch from ((statement_timestamp() at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York'))::bigint;");
    assert.equal((await other.actor.tab.save(path, "POST", { validUntil, terms: "" })).status, 201);
    const shared = await other.actor.tab.save(path + "/share", "POST", { action: "create", generation: null });
    assert.equal(shared.status, 200);
    const opened = await (await openQuotation((await shared.json()).token)).json();
    assert.equal(Date.parse(opened.expiresAt), Number(expiry) * 1000);
    assert.ok(Date.parse(opened.viewUntil) >= Date.parse(opened.expiresAt));
  });

  await t.test("TC-M14-R01-01 persists notes and audited statuses with scoped search, stale-edit protection and immutable pricing", async () => {
    const followUp = `${inboxUrl}/${receipt.reference}/follow-up`;
    const first = await (await owner.actor.tab.request(followUp)).json();
    assert.deepEqual(first, { followUp: { status: "new", notes: "", version: 1 }, history: [] });
    const draft = { status: "contacted", notes: "Arrange a visit.", version: 1 };
    assert.equal((await guest.request(followUp)).status, 401);
    assert.equal((await other.actor.tab.request(followUp)).status, 404);
    assert.equal((await other.actor.tab.save(followUp, "PATCH", draft)).status, 404);
    assert.equal((await teammate.tab.save(followUp, "PATCH", { ...draft, totalCents: 1 })).status, 400);
    assert.equal((await owner.actor.tab.request(followUp, { method: "PATCH", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.actor.tab.save(followUp, "PATCH", { ...draft, totalCents: 1 })).status, 400);
    const saved = await Promise.all([0, 1].map(() => owner.actor.tab.save(followUp, "PATCH", draft)));
    assert.deepEqual(saved.map(({ status }) => status).sort(), [200, 409]);
    const current = await (await owner.actor.tab.request(followUp)).json();
    assert.deepEqual(current.followUp, { ...draft, version: 2 });
    assert.equal(current.history.length, 1);
    assert.equal(current.history[0].previousStatus, "new");
    assert.equal(current.history[0].status, "contacted");
    assert.equal(current.history[0].changedByYou, true);
    assert.ok(Date.parse(current.history[0].changedAt) > 0);
    const notesOnly = { status: "contacted", notes: "Call on Tuesday.", version: 2 };
    assert.equal((await owner.actor.tab.save(followUp, "PATCH", notesOnly)).status, 200);
    assert.equal((await (await owner.actor.tab.request(followUp)).json()).history.length, 1);
    const q = encodeURIComponent(submitted.email.toUpperCase());
    const matched = await readInbox(owner.actor, `${inboxUrl}?status=contacted&q=${q}`);
    assert.deepEqual(matched.enquiries.map(({ reference }) => reference), [receipt.reference]);
    assert.equal(matched.enquiries[0].totalCents, receipt.totalCents);
    assert.equal(matched.enquiries[0].followUp.notes, notesOnly.notes);
    assert.equal((await readInbox(owner.actor, `${inboxUrl}?q=%25`)).enquiries.length, 0);
    assert.equal((await readInbox(other.actor, `${other.base}/enquiries?q=${q}`)).enquiries.length, 0);
    assert.ok((await owner.actor.client.from("workspace_enquiry_status_events").select("status")).error);
    assert.ok((await owner.actor.client.rpc("save_enquiry_follow_up", {
      p_workspace_id: owner.id, p_actor_id: owner.actor.userId, p_enquiry_id: receipt.reference,
      p_version: 3, p_status: "lost", p_notes: "",
    })).error);
  });

  await t.test("LM01–18 · reads and filters durable leads, separates estimates by currency, and protects updates and exports", async () => {
    const free = await workspace(await actor("lead-dashboard"), businessB);
    const created = await free.actor.tab.save(free.base + "/forms", "POST", { action: "create", template: "TPL-EVT-001" });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const publication = await free.actor.tab.save(free.base + "/forms", "POST", {
      action: "publish", form: id, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true,
    });
    assert.equal(publication.status, 200);
    const { slug } = await publication.json();
    const path = free.base + "/enquiries";
    const exportPath = free.base + "/export?kind=enquiries";
    assert.deepEqual((await readInbox(free.actor, path)).summary, { total: 0, newCount: 0, wonCount: 0, openValue: [] });

    const submitted = await guest.save(`/api/public-quotes/${slug}/enquiries`, "POST", {
      version: 1, submissionKey: randomUUID(), name: "Alex Test", email: "alex@example.com",
      phone: "+12025550173", source: "popup", consent: true,
      answers: { package: "wedding", "wedding-album": true, "wedding-film": true, "wedding-hours": "0" },
    });
    assert.equal(submitted.status, 201);
    const { receipt } = await submitted.json();
    assert.equal(receipt.totalCents, 234900);

    localSql(`
      insert into public.workspace_quote_enquiries
        (workspace_id, form_id, quote_version, submission_key, request_hash, customer_name, customer_email, quote_title,
          answers, line_items, total_cents, currency, pricing_engine_version, estimate_details, follow_up_status, source, created_at)
      select '${free.id}', '${id}', 1, gen_random_uuid(), repeat('0',64), name, email, 'Synthetic workshop quote',
          '[]', '[]', total, currency, 2, outcome::jsonb, status, source, received::timestamptz
      from (values
        ('=SUM(1,1)', 'formula@example.com', 7000, 'GBP', '{"outcome":"exact"}', 'contacted', 'hosted', '2026-11-01T03:59:00Z'),
        ('Range Customer', 'range@example.com', 79900, 'USD', '{"outcome":"range","upperCents":89900}', 'quotation-sent', 'inline', '2026-11-02T04:59:00Z'),
        ('Review Customer', 'review@example.com', null, 'USD', '{"outcome":"manual"}', 'new', 'unknown', '2026-11-01T04:00:00Z'),
        ('Won Customer', 'won@example.com', 249900, 'USD', '{"outcome":"exact"}', 'won', 'hosted', '2026-11-02T05:00:00Z'),
        ('Lost Customer', 'lost@example.com', 99900, 'USD', '{"outcome":"exact"}', 'lost', 'hosted', '2026-11-01T15:00:00Z')
      ) as fixture(name,email,total,currency,outcome,status,source,received);
    `);
    const snapshot = (await readInbox(free.actor, path + "?q=" + receipt.reference)).enquiries[0];
    assert.equal(snapshot.phone, "+12025550173");
    assert.equal(snapshot.source, "popup");
    assert.deepEqual(snapshot.lineItems.map(({ cents }) => cents), [149900, 20000, 65000]);
    const data = await readInbox(free.actor, path + "?q=RANGE@EXAMPLE.COM&source=inline&status=quotation-sent&from=2026-11-01&until=2026-11-01");
    assert.equal(data.matchingCount, 1);
    assert.equal(data.enquiries[0].estimate.upperCents, 89900);
    assert.deepEqual(data.summary, {
      total: 6, newCount: 2, wonCount: 1,
      openValue: [{ currency: "GBP", minorUnits: "7000" }, { currency: "USD", minorUnits: "314800" }],
    });
    assert.deepEqual((await readInbox(free.actor, path + "?from=2026-11-01&until=2026-11-01&order=oldest"))
      .enquiries.map(({ name }) => name), ["Review Customer", "Lost Customer", "Range Customer"]);
    assert.deepEqual((await readInbox(free.actor, path + "?from=2026-11-01&until=2026-11-01"))
      .enquiries.map(({ name }) => name), ["Range Customer", "Lost Customer", "Review Customer"]);
    assert.equal((await readInbox(free.actor, path + "?source=unknown")).enquiries[0].name, "Review Customer");
    for (const query of ["source=email", "status=declined", "order=anything", "from=2026-02-30", "from=2026-12-03&until=2026-12-01"]) {
      assert.equal((await free.actor.tab.request(path + "?" + query)).status, 400);
    }

    const foreign = await readInbox(other.actor, other.base + "/enquiries?q=" + receipt.reference);
    assert.equal(foreign.matchingCount, 0);
    assert.equal((await other.actor.tab.request(path)).status, 404);
    assert.equal((await guest.request(path)).status, 401);
    const rpc = `select public.workspace_enquiry_dashboard('${free.id}', '', null, null, null, null, null, null, 'UTC', false)->'summary'->>'total';`;
    assert.equal(transaction("authenticated", other.actor.userId, rpc), "0");
    assert.ok((await anonymousClient().rpc("workspace_enquiry_dashboard", {
      p_workspace_id: free.id, p_search: "", p_status: null, p_before_at: null, p_before_id: null, p_source: null,
      p_from: null, p_until: null, p_time_zone: "UTC", p_oldest_first: false,
    })).error);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${free.id}','${teammate.userId}','member');`);
    assert.equal((await readInbox(teammate, path)).summary.total, 6);
    assert.equal((await teammate.tab.request(exportPath)).status, 403);
    assert.equal((await other.actor.tab.request(exportPath)).status, 404);
    const followUp = path + "/" + receipt.reference + "/follow-up";
    const changes = { status: "quotation-sent", notes: "Private follow-up for the studio.", version: 1 };
    assert.equal((await teammate.tab.save(followUp, "PATCH", changes)).status, 200);
    assert.equal((await free.actor.tab.save(followUp, "PATCH", { ...changes, status: "lost" })).status, 409);
    assert.equal((await other.actor.tab.request(followUp)).status, 404);
    const after = await readInbox(free.actor, path + "?q=" + receipt.reference + "&status=quotation-sent");
    assert.equal(after.summary.newCount, 1);
    assert.equal(after.matchingCount, 1);
    assert.deepEqual(after.enquiries[0], { ...snapshot, followUp: { ...changes, version: 2 } });
    const stored = await (await free.actor.tab.request(followUp)).json();
    assert.equal(stored.history[0].status, "quotation-sent");
    assert.equal(stored.history[0].changedByYou, false);

    const download = await free.actor.tab.request(exportPath);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("cache-control"), "private, no-store");
    const csv = await download.text();
    assert.match(csv, /"'=SUM\(1,1\)","formula@example.com"/);
    assert.match(csv, /"'\+12025550173","popup"/);
    assert.doesNotMatch(csv, /Private follow-up/);
    assert.equal((await free.actor.tab.save(free.base + "/team", "POST",
      { action: "role", id: teammate.userId, role: "admin" })).status, 200);
    assert.equal((await teammate.tab.request(exportPath)).status, 200);
    assert.equal((await free.actor.tab.save(free.base + "/team", "POST",
      { action: "remove", id: teammate.userId })).status, 200);
    assert.equal((await teammate.tab.request(path)).status, 404);
  });

  await t.test("QM01–20 · enquiry import, approved issue, saved revision and immutable history", async () => {
    const studio = await workspace(await actor("quotation-management"), businessB);
    const list = studio.base + "/quotations";
    const forms = studio.base + "/forms";
    const { id: form } = await (await studio.actor.tab.save(forms, "POST", { action: "create", template: "TPL-EVT-001" })).json();
    const publication = await studio.actor.tab.save(forms, "POST", { action: "publish", form, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true });
    assert.equal(publication.status, 200);
    const { slug } = await publication.json();
    const result = await guest.save(`/api/public-quotes/${slug}/enquiries`, "POST", {
      version: 1, consent: true, submissionKey: randomUUID(), name: "Alex Quotation", email: "alex-quote@example.com",
      phone: "+12025550171", answers: { package: "wedding", "wedding-album": true, "wedding-film": true, "wedding-hours": "0" },
    });
    assert.equal(result.status, 201);
    const { receipt } = await result.json();
    assert.equal(receipt.totalCents, 234900);
    const start = { enquiry: receipt.reference };
    assert.equal((await other.actor.tab.save(list, "POST", start)).status, 404);
    assert.equal((await other.actor.tab.save(other.base + "/quotations", "POST", start)).status, 404);
    const actorId = studio.actor.userId;
    localSql(`insert into public.workspace_memberships (workspace_id, user_id, role) values ('${studio.id}', '${teammate.userId}', 'member');`);
    const starts = await Promise.all([studio.actor.tab, teammate.tab].map((tab) => tab.save(list, "POST", start)));
    assert.deepEqual(starts.map(({ status }) => status), [200, 200]);
    const [{ id }, second] = await Promise.all(starts.map((response) => response.json()));
    assert.equal(second.id, id);
    const path = list + "/" + id;
    const opened = await (await teammate.tab.request(path)).json();
    assert.equal(opened.draft.customerName, "Alex Quotation");
    assert.equal(opened.draft.customerEmail, "alex-quote@example.com");
    assert.equal(opened.enquiry.totalCents, 234900);
    assert.equal(opened.enquiry.phone, "+12025550171");
    assert.deepEqual(opened.draft.items.map(({unitCents}) => unitCents), [149900, 20000, 65000]);
    assert.equal((await studio.actor.tab.save(path, "POST", { version: opened.version })).status, 422);
    assert.equal((await studio.actor.tab.save(path, "POST", { version: opened.version, totalCents: 1 })).status, 400);
    assert.equal((await teammate.tab.save(path, "POST", { version: opened.version })).status, 403);
    const validUntil = localSql("select current_date + 30;");
    const draft = { ...opened.draft, validUntil, terms: "Original business terms." };
    const saved = await studio.actor.tab.save(path, "PUT", { version: opened.version, draft });
    assert.equal(saved.status, 200);
    const { version } = await saved.json();
    const previewResponse = await studio.actor.tab.request(path + "?preview=1");
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.version, version);
    assert.equal(preview.quotation.totalCents, 234900);
    assert.equal(preview.quotation.issuedAt, "");
    assert.equal((await other.actor.tab.request(path + "?preview=1")).status, 404);
    assert.equal((await studio.actor.tab.save(path, "POST", { version, review: "0".repeat(64) })).status, 409);
    const updated = await studio.actor.tab.save(path, "PUT", { version, draft: { ...draft, terms: "Confirmed original terms." } });
    assert.equal(updated.status, 200);
    assert.equal((await studio.actor.tab.save(path, "POST", { version, review: preview.review })).status, 409);
    const ready = await (await studio.actor.tab.request(path + "?preview=1")).json();
    const approval = { version: ready.version, review: ready.review };
    assert.equal((await teammate.tab.save(path, "POST", approval)).status, 403);
    const commits = await Promise.all([0,1].map(() => studio.actor.tab.save(path, "POST", approval)));
    assert.deepEqual(commits.map(({status}) => status).sort(), [200,201]);
    const first = (await commits[0].json()).quotation;
    assert.deepEqual((await commits[1].json()).quotation, first);
    assert.equal(first.totalCents, 234900);
    assert.equal(first.revision, 1);
    assert.equal((await (await studio.actor.tab.request(path)).json()).enquiry.reference, receipt.reference);
    assert.equal((await (await studio.actor.tab.save(list, "POST", start)).json()).id, id);

    const create = { quotation: id, revision: 1 };
    assert.equal((await teammate.tab.save(list, "POST", create)).status, 403);
    const revisions = await Promise.all([0,1].map(() => studio.actor.tab.save(list, "POST", create)));
    assert.deepEqual(revisions.map(({status}) => status), [200,200]);
    const { id: revisionId } = await revisions[0].json();
    assert.equal((await revisions[1].json()).id, revisionId);
    const revisionPath = list + "/" + revisionId;
    assert.equal((await teammate.tab.request(revisionPath)).status, 404);
    const pending = await (await studio.actor.tab.request(revisionPath)).json();
    assert.deepEqual(pending.base, { id, revision: 1 });
    assert.equal((await studio.actor.tab.save(revisionPath, "PUT", { version: pending.version, draft: { ...pending.draft, currency: "GBP" } })).status, 422);
    const edit = await studio.actor.tab.save(revisionPath, "PUT", { version: pending.version, draft: { ...pending.draft, discountCents: 23490 } });
    assert.equal(edit.status, 200);
    const review = await (await studio.actor.tab.request(revisionPath + "?preview=1")).json();
    assert.equal(review.quotation.totalCents, 211410);
    assert.equal(review.quotation.revision, 2);
    assert.equal((await (await studio.actor.tab.request(path)).json()).quotation.totalCents, 234900);
    const issueRevision = { version: review.version, review: review.review };
    assert.equal((await studio.actor.tab.save(revisionPath, "POST", issueRevision)).status, 201);
    assert.equal((await studio.actor.tab.save(revisionPath, "POST", issueRevision)).status, 200);
    assert.equal((await studio.actor.tab.save(list, "POST", create)).status, 409);
    const history = (await (await studio.actor.tab.request(path + "/revisions")).json()).revisions;
    assert.deepEqual(history.map(({revision,totalCents,status}) => [revision,totalCents,status]), [
      [2,211410,"issued"], [1,234900,"superseded"],
    ]);
    const found = await (await studio.actor.tab.request(list + "?q=Alex&status=issued")).json();
    assert.deepEqual(found.quotations.map(({id,totalCents}) => [id,totalCents]), [[id,211410]]);
    assert.equal((await (await teammate.tab.request(list + "?q=Alex")).json()).quotations.length, 0);
    assert.equal((await studio.actor.tab.request(list + "?status=wrong")).status, 400);

    assert.equal((await studio.actor.tab.save(studio.base, "PATCH", { ...businessB, name: "New current business name", color: "#4a3f91" })).status, 200);
    const generatorPath = studio.base + "/draft?form=" + form;
    const generator = await (await studio.actor.tab.request(generatorPath)).json();
    const changed = await studio.actor.tab.save(generatorPath, "PUT", {
      revision: generator.revision, configuration: { ...generator.configuration, pricing: { ...generator.configuration.pricing, base: 2500 } },
    });
    assert.equal(changed.status, 200);
    assert.equal((await studio.actor.tab.save(forms, "POST", { action: "publish", form, lastVersion: 1, publishedVersion: 1,
      revision: (await changed.json()).revision, pricingChecked: true })).status, 200);
    const original = await (await studio.actor.tab.request(path + "?revision=1")).json();
    assert.deepEqual(original.quotation, first);
    assert.equal(original.enquiry.totalCents, 234900);
    assert.equal(localSql(`select count(*) from public.workspace_quotation_versions where workspace_id = '${studio.id}';`), "2");
    assert.equal(transaction("authenticated", teammate.userId,
      `select count(*) from public.workspace_quotation_versions where workspace_id = '${studio.id}';`), "0");
    assert.ok((await studio.actor.client.rpc("issue_reviewed_quotation_draft", {
      p_workspace_id: studio.id, p_actor_id: actorId, p_draft_id: revisionId, p_version: issueRevision.version, p_review: issueRevision.review,
    })).error);
  });

  await t.test("PDF01–18 · protected document preview, explicit appearance revision and byte-stable issued downloads", async () => {
    const studio = await workspace(await actor("pdf-management"), businessB);
    const list = studio.base + "/quotations";
    const id = randomUUID();
    const route = list + "/" + id;
    const document = route + "/pdf";
    const logoFile = await sharp({ create: { width: 96, height: 52, channels: 3, background: "#927450" } }).png().toBuffer();
    const logoBody = new FormData();
    logoBody.set("logo", new Blob([logoFile], { type: "image/png" }), "fictional-logo.png");
    assert.equal((await studio.actor.tab.request(studio.base + "/logo", { method: "POST", body: logoBody })).status, 200);
    const logoPath = (await fixtures.from("workspaces").select("logo_path").eq("id",studio.id).single()).data.logo_path;
    t.after(() => fixtures.storage.from("workspace-logos").remove([logoPath]));

    const original = { title: "Event photography", customerName: "Élodie Dvořák", customerEmail: "pdf@example.com", currency: "USD",
      items: [{ label: "Photography coverage", quantity: 2, unitCents: 12525 }, { label: "Album", quantity: 1, unitCents: 3000 }],
      validUntil: localSql("select current_date + 30;"), terms: "Venue access and delivery dates subject to agreement.",
      discountCents: 1500, taxCents: 2250,
    };
    const save = await studio.actor.tab.save(route, "PUT", { version: 0, draft: original });
    assert.equal(save.status, 201);
    const ready = await (await studio.actor.tab.request(route + "?preview=1")).json();
    assert.equal(ready.quotation.totalCents, 28800);
    const options = { version: 1, style: "elegant", color: "#927450", introduction: "Welcome to your photography quotation." };
    const preview = { review: ready.review, settings: options, page: 1 };
    const image = await studio.actor.tab.save(document, "POST", preview);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.equal(image.headers.get("cache-control"), "private, no-store");
    assert.equal(image.headers.get("x-quotation-pages"), "1");
    assert.equal((await guest.save(document, "POST", preview)).status, 401);
    assert.equal((await other.actor.tab.save(document, "POST", preview)).status, 404);
    assert.equal((await studio.actor.tab.save(document, "POST", { ...preview, settings: { ...options, logoUrl: "https://example.test/logo" } })).status, 400);
    assert.equal((await studio.actor.tab.save(document, "POST", { ...preview, review: "0".repeat(64) })).status, 409);
    assert.equal((await studio.actor.tab.request(document)).status, 404);
    const draftPdf = await studio.actor.tab.save(document, "POST", { review: ready.review, settings: options });
    assert.equal(draftPdf.status, 200);
    assert.match(draftPdf.headers.get("content-disposition"), /draft-quotation-/);
    assert.match(Buffer.from(await draftPdf.arrayBuffer()).toString("latin1"), /\/Subtype \/Image/);

    const saved = await studio.actor.tab.save(route, "PUT", { version: ready.version, draft: { ...original, pdf: options } });
    assert.equal(saved.status, 200);
    assert.equal((await studio.actor.tab.save(document, "POST", preview)).status, 409);
    const approve = async (path) => {
      const { review, version } = await (await studio.actor.tab.request(path + "?preview=1")).json();
      const issued = await studio.actor.tab.save(path, "POST", { version, review });
      assert.equal(issued.status, 201);
      return (await issued.json()).quotation;
    };
    const first = await approve(route);
    assert.equal(first.totalCents, 28800);
    assert.deepEqual(first.pdf, options);
    const pdf = await studio.actor.tab.request(document + "?revision=1");
    assert.equal(pdf.status, 200);
    const frozen = Buffer.from(await pdf.arrayBuffer());
    const share = await studio.actor.tab.save(route + "/share", "POST", { action: "create", generation: null });
    assert.equal(share.status, 200);
    const { token } = await share.json();
    const customerPdf = await guest.save("/api/public-quotations/access", "POST", { action: "pdf", token });
    assert.equal(customerPdf.status, 200);
    assert.deepEqual(Buffer.from(await customerPdf.arrayBuffer()), frozen);

    const { id: revision } = await (await studio.actor.tab.save(list, "POST", { quotation: id, revision: 1 })).json();
    const path = list + "/" + revision;
    const draft = await (await studio.actor.tab.request(path)).json();
    const modern = { version: 1, style: "modern", color: "#172554", showLogo: false, showIntroduction: false, showThankYou: false };
    assert.equal((await studio.actor.tab.save(path, "PUT", { version: draft.version, draft: { ...draft.draft, pdf: modern } })).status, 200);
    const second = await approve(path);
    assert.equal(second.revision, 2);
    assert.equal(second.totalCents, 28800);
    assert.deepEqual(second.pdf, modern);
    assert.equal((await studio.actor.tab.save(studio.base, "PATCH", {
      ...businessB, name: "Updated business branding", color: "#17c093",
    })).status, 200);
    const historic = await studio.actor.tab.request(document + "?revision=1&color=%23000000");
    assert.deepEqual(Buffer.from(await historic.arrayBuffer()), frozen);
    const modernPdf = Buffer.from(await (await studio.actor.tab.request(document + "?revision=2")).arrayBuffer());
    assert.doesNotMatch(modernPdf.toString("latin1"), /\/Subtype \/Image/);
    assert.notDeepEqual(modernPdf, frozen);
    assert.equal((await other.actor.tab.request(document + "?revision=1&page=1")).status, 404);
  });

  await t.test("TC-M13-OUTCOME-01 records scoped declined and lost outcomes without rewriting quotations or customer acceptance", async () => {
    const path = `${owner.base}/quotations/${issuedQuotation.id}/outcome`;
    assert.equal((await guest.request(path)).status, 401);
    assert.equal((await other.actor.tab.request(path)).status, 404);
    assert.equal((await teammate.tab.save(path, "PATCH", { status: "lost", version: 0, revision: 2 })).status, 403);
    assert.deepEqual(await (await owner.actor.tab.request(path)).json(), { status: "open", version: 0, history: [] });
    assert.equal((await owner.actor.tab.save(path, "PATCH", { status: "declined", version: 0, revision: 1 })).status, 409);
    const draft = { status: "declined", version: 0, revision: 2 };
    const duplicate = await Promise.all([0, 1].map(() => owner.actor.tab.save(path, "PATCH", draft)));
    assert.deepEqual(duplicate.map(({ status }) => status).sort(), [200, 409]);
    const update = await owner.actor.tab.save(path, "PATCH", { status: "lost", version: 1, revision: 2 });
    assert.equal(update.status, 200);
    const outcome = await update.json();
    assert.equal(outcome.status, "lost");
    assert.deepEqual(outcome.history.map(({ previousStatus, status, revision, recordedByYou }) =>
      [previousStatus, status, revision, recordedByYou]), [
      ["declined", "lost", 2, true], ["open", "declined", 2, true],
    ]);
    assert.ok(outcome.history.every(({ recordedAt }) => Date.parse(recordedAt) > 0));
    const stored = await (await owner.actor.tab.request(quotationPath(owner, receipt.reference))).json();
    assert.equal(stored.quotation.revision, 2);
    assert.equal(stored.quotation.totalCents, issuedQuotation.totalCents);
    const acceptance = await fixtures.from("workspace_quotation_acceptances").select("accepted_at")
      .eq("workspace_id", owner.id).eq("quotation_id", issuedQuotation.id).eq("revision", 1).single();
    assert.equal(acceptance.data.accepted_at, acceptedAt);
    assert.ok((await owner.actor.client.from("workspace_quotation_outcome_events").select("status")).error);
    assert.ok((await fixtures.from("workspace_quotation_outcome_events").update({ status: "open" })
      .eq("workspace_id", owner.id)).error);
  });

  await t.test("TC-M13-R01-02 saves and issues standalone manual quotations with secure document access and a shared allowance", async (scenario) => {
    const business = await workspace(await actor("manual"), businessB);
    const logo = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#256c52" } }).png().toBuffer();
    const upload = new FormData();
    upload.set("logo", new Blob([logo], { type: "image/png" }), "studio.png");
    assert.equal((await business.actor.tab.request(business.base + "/logo", { method: "POST", body: upload })).status, 200);
    const savedLogo = (await fixtures.from("workspaces").select("logo_path").eq("id", business.id).single()).data.logo_path;
    scenario.after(async () => { assert.equal((await fixtures.storage.from(bucket).remove([savedLogo])).error, null); });
    const list = business.base + "/quotations";
    const quoteId = randomUUID();
    const path = list + "/" + quoteId;
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${business.id}','${teammate.userId}','member');`);
    assert.equal((await business.actor.tab.request("/app/quotations")).status, 200);
    assert.equal((await other.actor.tab.request(path)).status, 404);
    assert.equal((await guest.request(list)).status, 401);
    assert.deepEqual(await (await teammate.tab.request(list)).json(), { quotations: [], usage: null, hasMore: false });

    const draft = {
      title: "Manual service quote", customerName: "Casey Example", customerEmail: "casey@example.com",
      validUntil: quotationInput.validUntil, terms: "30 days", currency: "EUR", taxCents: 35, discountCents: 62,
      items: [{ label: "Service session", quantity: 2, unitCents: 141 }, { label: "Parts", quantity: 1, unitCents: 5000 }],
    };
    assert.equal((await teammate.tab.save(path, "POST", { version: 1 })).status, 403);
    assert.equal((await business.actor.tab.request(path, { method: "PUT", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await business.actor.tab.save(path, "PUT", { version: 0, draft: { ...draft, totalCents: 1 } })).status, 400);
    assert.equal((await business.actor.tab.save(path, "PUT", { version: 0, draft: { ...draft, title: "" } })).status, 201);
    assert.equal((await business.actor.tab.save(path, "POST", { version: 1 })).status, 422);
    const updated = await business.actor.tab.save(path, "PUT", { version: 1, draft });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).version, 2);
    assert.equal((await business.actor.tab.save(path, "PUT", { version: 1, draft: { ...draft, taxCents: 0 } })).status, 409);
    assert.deepEqual(await (await business.actor.tab.request(path)).json(), { draft, version: 2 });
    const before = await (await business.actor.tab.request(list)).json();
    assert.equal(before.quotations[0].title, draft.title);
    assert.equal(before.quotations[0].issuedAt, null);
    assert.equal(before.usage.used, 0);
    assert.equal((await business.actor.tab.save(path, "POST", { version: 1 })).status, 409);
    assert.equal((await business.actor.tab.save(path, "POST", { version: 2, totalCents: 1 })).status, 400);
    assert.equal((await other.actor.tab.save(path, "POST", { version: 2 })).status, 404);
    assert.equal((await other.actor.tab.request(other.base + "/quotations/" + quoteId)).status, 404);
    assert.deepEqual((await other.actor.client.from("workspace_manual_quotation_drafts").select("draft")
      .eq("workspace_id", business.id)).data, []);
    assert.deepEqual((await teammate.client.from("workspace_manual_quotation_drafts").select("draft")
      .eq("workspace_id", business.id)).data, [{ draft }]);
    assert.ok((await business.actor.client.from("workspace_manual_quotation_drafts").update({ version: 7 })
      .eq("workspace_id", business.id).eq("id", quoteId)).error);
    assert.ok((await business.actor.client.rpc("issue_manual_quotation", {
      p_workspace_id: business.id, p_actor_id: business.actor.userId, p_quotation_id: quoteId, p_version: 2,
    })).error);
    const issued = await Promise.all([0, 1].map(() => business.actor.tab.save(path, "POST", { version: 2 })));
    assert.deepEqual(issued.map(({ status }) => status).sort(), [200, 201]);
    const quote = (await issued[0].json()).quotation;
    assert.deepEqual(quote, (await issued[1].json()).quotation);
    assert.equal(quote.id, quoteId);
    assert.equal(quote.totalCents, 5255);
    assert.deepEqual(quote.lines.map((line) => line.cents), [282, 5000, -62, 35]);
    assert.equal(quote.sourceVersion, null);
    assert.equal(quote.currency, "EUR");
    assert.equal(quote.hasLogo, true);
    assert.equal((await business.actor.tab.save(path, "PUT", { draft, version: 2 })).status, 409);
    assert.equal((await business.actor.tab.request(business.base + "/logo", { method: "DELETE" })).status, 200);
    assert.equal((await business.actor.tab.request(path + "?asset=logo")).status, 200);
    assert.equal((await other.actor.tab.request(path + "?asset=logo")).status, 404);
    assert.equal((await teammate.tab.request(path + "/pdf")).status, 403);
    const pdf = await business.actor.tab.request(path + "/pdf");
    assert.equal(pdf.status, 200);
    assert.match(Buffer.from(await pdf.arrayBuffer()).toString("ascii", 0, 8), /^%PDF-/);
    const shared = await business.actor.tab.save(path + "/share", "POST", { action: "create", generation: null });
    assert.equal(shared.status, 200);
    const token = (await shared.json()).token;
    const publicView = await guest.save("/api/public-quotations/access", "POST", { token, action: "view" });
    assert.equal(publicView.status, 200);
    const customerQuote = (await publicView.json()).quotation;
    assert.equal(customerQuote.totalCents, 5255);
    assert.equal("customerEmail" in customerQuote, false);
    assert.deepEqual((await (await business.actor.tab.request(path)).json()).quotation, quote);
    const after = await (await business.actor.tab.request(list)).json();
    assert.equal(after.usage.used, 1);
    assert.equal(after.quotations[0].issuedAt, quote.issuedAt);

    const pricedRevision = await business.actor.tab.save(path + "/revisions", "POST", {
      revision: 1, requestId: randomUUID(), validUntil: quote.validUntil, terms: quote.terms,
      pricing: { items: [{ label: "Revised service", quantity: 2, unitCents: 9703 }], discountCents: 32, taxCents: 18 },
    });
    assert.equal(pricedRevision.status, 201);
    assert.equal((await pricedRevision.json()).quotation.totalCents, 19392);
    assert.equal((await (await business.actor.tab.request(list)).json()).usage.used, 1);
    assert.equal((await (await business.actor.tab.request(path + "?revision=1")).json()).quotation.totalCents, 5255);
    const priorCustomerView = await guest.save("/api/public-quotations/access", "POST", { token, action: "view" });
    assert.equal(priorCustomerView.status, 200);
    const priorCustomer = await priorCustomerView.json();
    assert.equal(priorCustomer.status, "superseded");
    assert.equal(priorCustomer.quotation.totalCents, 5255);

    const capped = owner.base + "/quotations/" + randomUUID();
    assert.equal((await owner.actor.tab.save(capped, "PUT", { draft, version: 0 })).status, 201);
    const result = await owner.actor.tab.save(capped, "POST", { version: 1 });
    assert.equal(result.status, 409);
    assert.equal((await result.json()).code, "quotation-limit");
    assert.deepEqual(await (await owner.actor.tab.request(capped)).json(), { draft, version: 1 });
  });

  await t.test("TC-M17-R01-01 reports deduplicated published activity and scoped acceptance records", async () => {
    const reportPath = owner.base + "/conversion?days=7";
    const traffic = `/api/public-quotes/${form.slug}/traffic`;
    const archived = await currentForm();
    assert.equal((await guest.save(traffic, "POST", { version: 2, visitId: randomUUID(), estimated: false })).status, 404);
    const draftPath = owner.base + "/draft?form=" + form.id;
    const before = await (await owner.actor.tab.request(draftPath)).json();
    assert.equal((await owner.actor.tab.save(formsUrl, "POST", {
      action: "restore", form: form.id, lastVersion: archived.lastVersion, publishedVersion: null, restoreVersion: 2,
      revision: before.revision, confirmed: true,
    })).status, 200);
    assert.equal((await owner.actor.tab.save(formsUrl, "POST", {
      action: "publish", form: form.id, lastVersion: archived.lastVersion, publishedVersion: null, revision: before.revision + 1,
    })).status, 200);
    const live = await currentForm();
    const record = { version: live.publishedVersion, visitId: randomUUID(), estimated: false };
    for (const value of [{ ...record, version: live.publishedVersion + 100 }, { ...record, visitId: "invalid" }]) {
      const failed = await guest.save(traffic, "POST", value);
      assert.equal(failed.status, value.visitId === "invalid" ? 400 : 404);
    }
    assert.equal((await guest.save(traffic, "POST", { ...record, email: "private@example.com" })).status, 400);
    assert.equal((await guest.request(traffic, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.actor.tab.save(traffic, "POST", { ...record, visitId: randomUUID(), estimated: true })).status, 204);
    const events = await Promise.all([
      record, record, { ...record, estimated: true }, { ...record, visitId: randomUUID() },
    ].map((event) => guest.save(traffic, "POST", event)));
    assert.deepEqual(events.map(({ status }) => status), [204, 204, 204, 204]);

    const outcomePath = `${owner.base}/quotations/${issuedQuotation.id}/outcome`;
    assert.equal((await owner.actor.tab.save(outcomePath, "PATCH", { status: "won", revision: 2, version: 2 })).status, 200);
    assert.equal((await owner.actor.tab.save(`${inboxUrl}/${receipt.reference}/follow-up`, "PATCH",
      { status: "won", notes: "", version: 3 })).status, 200);

    assert.equal((await owner.actor.tab.request("/app/conversion")).status, 200);
    assert.equal((await guest.request(reportPath)).status, 401);
    assert.equal((await other.actor.tab.request(reportPath)).status, 404);
    assert.equal((await teammate.tab.request(reportPath)).status, 403);
    assert.equal((await owner.actor.tab.request(owner.base + "/conversion?days=1000")).status, 400);
    for (const client of [anonymousClient(), owner.actor.client, other.actor.client]) {
      assert.ok((await client.from("workspace_quote_form_visits").select("visit_digest")).error);
      assert.ok((await client.rpc("workspace_conversion_report", {
        p_workspace_id: owner.id, p_actor_id: owner.actor.userId, p_days: 7,
      })).error);
      assert.ok((await client.rpc("record_quote_form_visit", {
        p_slug: form.slug, p_version: record.version, p_visit_id: record.visitId, p_estimated: true, p_actor_id: null,
      })).error);
    }
    const response = await owner.actor.tab.request(reportPath);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const report = await response.json();
    assert.equal(report.views, 2);
    assert.equal(report.enquiries, Number(count("workspace_quote_enquiries")));
    assert.equal(report.accepted, 1);
    assert.deepEqual(report.sources.find(({ source }) => source === "unknown"),
      { source: "unknown", views: 2, enquiries: report.enquiries });
    assert.equal(report.timeZone, "UTC");
    assert.equal((Date.parse(report.lastDate) - Date.parse(report.firstDate)) / 86400000, 6);
    assert.doesNotMatch(JSON.stringify(report), /example[.]com|customerEmail|visitId/);
    const foreign = await (await other.actor.tab.request(other.base + "/conversion?days=90")).json();
    assert.equal(foreign.timeZone, "America/New_York");
    assert.equal(foreign.views, 0);
    assert.equal(foreign.accepted, 0);
    assert.deepEqual(foreign.sources.find(({ source }) => source === "unknown"), {
      source: "unknown", views: 0,
      enquiries: Number(localSql(`select count(*) from public.workspace_quote_enquiries
        where workspace_id='${other.id}' and not analytics_excluded;`)),
    });
  });

  await t.test("TC-OWN17-01 reuses same-currency services in manual quotations and preserves issued prices when the catalogue changes", async () => {
    const list = owner.base + "/services";
    const serviceId = randomUUID();
    const path = list + "/" + serviceId;
    const input = { action: "save", version: 0, name: "Seasonal clean 100%", currency: "GBP", unitCents: 1250 };
    assert.equal((await guest.request(list)).status, 401);
    assert.equal((await teammate.tab.save(path, "PUT", input)).status, 403);
    assert.equal((await other.actor.tab.save(path, "PUT", input)).status, 404);
    assert.equal((await owner.actor.tab.request(path, { method: "PUT", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.actor.tab.save(path, "PUT", { ...input, unitCents: -1 })).status, 400);
    assert.equal((await owner.actor.tab.save(path, "PUT", input)).status, 201);
    assert.equal((await owner.actor.tab.save(path, "PUT", input)).status, 200);
    assert.equal((await other.actor.tab.save(other.base + "/services/" + serviceId, "PUT", { ...input, version: 1 })).status, 404);
    assert.deepEqual((await other.actor.client.from("workspace_catalogue_services").select("name").eq("workspace_id", owner.id)).data, []);
    assert.deepEqual((await teammate.client.from("workspace_catalogue_services").select("unit_cents").eq("workspace_id", owner.id)).data, []);
    assert.ok((await owner.actor.client.from("workspace_catalogue_services").update({ unit_cents: 1 })
      .eq("workspace_id", owner.id).eq("id", serviceId)).error);
    assert.ok((await owner.actor.client.rpc("save_catalogue_service", {
      p_workspace_id: owner.id, p_actor_id: owner.actor.userId, p_service_id: serviceId, p_version: 1, p_action: "archive",
      p_name: null, p_currency: null, p_unit_cents: null,
    })).error);
    async function services(base = "", actor = owner.actor) {
      const result = await actor.tab.request(list + base);
      assert.equal(result.status, 200);
      return (await result.json()).services;
    }
    const [{ name, currency, unitCents, version }] = await services("?currency=GBP&q=clean");
    assert.equal(name, input.name);
    assert.equal(unitCents, 1250);
    assert.deepEqual(await services("?currency=USD"), []);
    assert.deepEqual(await services("?q=cleanA"), []);
    assert.equal((await services("?q=%25")).length, 1);
    assert.deepEqual(await services("?q=_"), []);

    const otherService = other.base + "/services/" + serviceId;
    assert.equal((await other.actor.tab.save(otherService, "PUT", input)).status, 201);
    const quotePath = other.base + "/quotations/" + randomUUID();
    const draft = { title: "Seasonal visit", customerName: "Fictional Casey", customerEmail: "",
      terms: "", validUntil: quotationInput.validUntil, currency, items: [{ label: name, unitCents, quantity: 2 }],
      discountCents: 0, taxCents: 0 };
    assert.equal((await other.actor.tab.save(quotePath, "PUT", { draft, version: 0 })).status, 201);
    const quote = await other.actor.tab.save(quotePath, "POST", { version: 1 });
    assert.equal(quote.status, 201);
    assert.equal((await quote.json()).quotation.totalCents, 2500);
    assert.equal((await other.actor.tab.save(otherService, "PUT", { ...input, version, unitCents: 1500 })).status, 200);
    assert.equal((await owner.actor.tab.save(path, "PUT", { ...input, version, unitCents: 2000 })).status, 200);
    assert.equal((await owner.actor.tab.save(path, "PUT", { action: "archive", version })).status, 409);
    assert.equal((await owner.actor.tab.save(path, "PUT", { action: "archive", version: 2 })).status, 200);
    assert.deepEqual(await services(), []);
    assert.equal((await services("?status=archived"))[0].archived, true);
    assert.equal((await owner.actor.tab.save(path, "PUT", { action: "restore", version: 3 })).status, 200);
    assert.equal((await services())[0].unitCents, 2000);
    assert.equal((await (await other.actor.tab.request(quotePath)).json()).quotation.totalCents, 2500);
  });

  await t.test("TC-M13-AUTO-01 issues opted-in exact quotations once, shares a secure link, and keeps enquiries above the threshold or quota", async () => {
    const acct = await workspace(await actor("automatic"), { ...businessA, timeZone: "Asia/Kolkata" });
    const forms = acct.base + "/forms";
    assert.equal((await acct.actor.tab.save(forms, "POST", { action: "create", template: "cleaning" })).status, 201);
    const [form] = await (await acct.actor.tab.request(forms)).json();
    const formDraft = acct.base + "/draft?form=" + form.id;
    const endpoint = `/api/public-quotes/${form.slug}/enquiries`;
    const initial = await (await acct.actor.tab.request(formDraft)).json();
    const automatic = { validityDays: 5, maxTotalCents: 10000, terms: "", acceptanceEnabled: true };
    const submit = (input) => guest.save(endpoint, "POST", input);
    const publish = (lastVersion, publishedVersion, revision) => acct.actor.tab.save(forms, "POST", {
      action: "publish", form: form.id, lastVersion, publishedVersion, revision, pricingChecked: true,
    });
    assert.equal((await other.actor.tab.save(formDraft, "PUT", { ...initial })).status, 404);
    const configure = (revision, options) => acct.actor.tab.save(formDraft, "PUT", {
      revision, configuration: { ...initial.configuration, automaticIssuance: options },
    });
    assert.equal((await configure(initial.revision, automatic)).status, 200);
    assert.equal((await publish(0, null, 2)).status, 422);
    automatic.terms = "Fictional terms for automatic quotations.";
    assert.equal((await configure(2, automatic)).status, 200);
    assert.equal((await publish(0, null, 3)).status, 200);
    const payload = (version) => ({ ...submitted, version, email: `auto-${randomUUID()}@example.com`, submissionKey: randomUUID() });
    const above = await submit(payload(1));
    assert.equal(above.status, 201);
    const aboveReceipt = (await above.json()).receipt;
    assert.equal(aboveReceipt.totalCents, 17500);
    assert.equal(aboveReceipt.formalQuotationUrl, undefined);
    const aboveQuote = await (await acct.actor.tab.request(quotationPath(acct, aboveReceipt.reference))).json();
    assert.equal(aboveQuote.quotation, null);
    assert.equal(aboveQuote.usage.used, 0);

    const enabled = { ...automatic, maxTotalCents: 25000 };
    assert.equal((await configure(3, enabled)).status, 200);
    assert.equal((await publish(1, 1, 4)).status, 200);
    assert.equal((await submit(payload(1))).status, 409);
    const first = payload(2);
    const attempts = await Promise.all([submit(first), submit(first)]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201]);
    const [a, b] = await Promise.all(attempts.map((response) => response.json()));
    assert.deepEqual(a, b);
    assert.match(a.receipt.formalQuotationUrl, /^[/]quotation#[0-9A-Za-z_-]{43}$/);
    const token = a.receipt.formalQuotationUrl.split("#")[1];
    const publicResult = await openQuotation(token);
    assert.equal(publicResult.status, 200);
    const issued = await publicResult.json();
    assert.equal(issued.quotation.terms, enabled.terms);
    assert.equal(issued.quotation.totalCents, 17500);
    assert.equal(issued.quotation.validUntil, localSql("select (statement_timestamp() at time zone 'Asia/Kolkata')::date + 4;"));
    assert.equal(issued.options.acceptanceEnabled, true);
    assert.equal("customerEmail" in issued.quotation, false);
    assert.equal((await openQuotation(token, "accept", issued.quotation)).status, 200);
    const digest = createHash("sha256").update(token).digest("hex");
    assert.equal((await fixtures.from("workspace_quotation_acceptances").select("business_notification_pending")
      .eq("workspace_id", acct.id).eq("quotation_id", issued.quotation.id).single()).data.business_notification_pending, false);
    assert.equal((await fixtures.from("workspace_quotation_share_links").select("token_digest")
      .eq("workspace_id", acct.id).single()).data.token_digest, digest);
    assert.equal((await submit({ ...first, name: "Mismatched fictional user" })).status, 409);
    const ownerView = await (await acct.actor.tab.request(quotationPath(acct, a.receipt.reference))).json();
    assert.equal(ownerView.quotation.sourceVersion, 2);
    assert.equal(ownerView.usage.used, 1);
    assert.equal((await other.actor.tab.request(quotationPath(acct, a.receipt.reference))).status, 404);
    assert.ok((await acct.actor.client.rpc("persist_quote_enquiry", {
      p_slug: form.slug, p_version: 2, p_submission_key: first.submissionKey, p_request_hash: digest,
      p_customer_name: first.name, p_customer_email: first.email, p_snapshot: null,
    })).error);
    const manual = acct.base + "/quotations/" + randomUUID();
    const draft = { title: "Manual service", customerName: "Fictional Consultant", customerEmail: "",
      terms: "", validUntil: quotationInput.validUntil, currency: "GBP", items: [{ label: "Work", unitCents: 100, quantity: 1 }],
      taxCents: 0, discountCents: 0 };
    assert.equal((await acct.actor.tab.save(manual, "PUT", { version: 0, draft })).status, 201);
    const results = await Promise.all([
      acct.actor.tab.save(manual, "POST", { version: 1 }),
      ...Array.from({ length: 5 }, () => submit(payload(2))),
    ]);
    assert.ok([201, 409].includes(results[0].status));
    assert.ok(results.slice(1).every(({ status }) => status === 201));
    const automaticReceipts = await Promise.all(results.slice(1).map((response) => response.json()));
    const autoCount = automaticReceipts.filter(({ receipt }) => receipt.formalQuotationUrl).length;
    assert.equal(autoCount + Number(results[0].status === 201), 4);
    assert.equal((await (await acct.actor.tab.request(acct.base + "/quotations")).json()).usage.used, 5);
    assert.equal((await (await acct.actor.tab.request(acct.base + "/enquiries")).json()).enquiries.length, 7);
    assert.equal(localSql(`select count(*) from public.workspace_quote_enquiry_outbox where workspace_id = '${acct.id}';`), "0");

    const issuedShare = `${acct.base}/quotations/${issued.quotation.id}/share`;
    const settings = await (await acct.actor.tab.request(issuedShare)).json();
    assert.equal((await acct.actor.tab.save(issuedShare, "POST", { action: "revoke", generation: settings.generation })).status, 200);
    assert.equal((await openQuotation(token)).status, 404);
    const retried = await (await submit(first)).json();
    assert.equal(retried.receipt.reference, a.receipt.reference);
    assert.equal(retried.receipt.formalQuotationUrl, undefined);
  });

});

test("quotation email templates", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  const captures = new Set();
  t.after(async () => {
    if (captures.size) {
      const removed = await fetch(`${mail}/api/v1/messages`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ IDs: [...captures] }),
      });
      assert.equal(removed.status, 200);
    }
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of users) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  async function manager(label, workspace) {
    const email = `template-${label}-${nonce}@example.com`;
    const password = `Q-${randomUUID()}`;
    const created = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(created.error, null);
    users.push(created.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const user = await userClient(email, password);
    if (!workspace) return { ...user, tab, email };
    const response = await tab.save("/api/workspaces", "POST", { ...businessA, contactEmail: "workspace-contact@example.com" });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    workspaces.push(id);
    return { ...user, tab, email, id, path: `/api/workspaces/${id}/quotation-email-template` };
  }

  const owner = await manager("owner", true);
  const outsider = await manager("outsider", true);
  const member = await manager("member", false);
  const guest = browser();
  localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
    values ('${owner.id}','${member.userId}','member');`);

  await t.test("TC-M15-R03-01 persists validated email templates and rejects stale edits and tenant access", async () => {
    const defaults = await owner.tab.request(owner.path);
    assert.equal(defaults.status, 200);
    assert.equal(defaults.headers.get("cache-control"), "private, no-store");
    const original = await defaults.json();
    assert.equal(original.version, 0);
    assert.equal(original.email, owner.email);
    assert.match(original.body, /\{\{quotation_link\}\}/);
    const input = { subject: "Quotation from {{business_name}}", body: "Hi {{customer_name}}. <b>Your quotation</b>\n{{quotation_link}}", version: 0 };

    assert.equal((await guest.request(owner.path)).status, 401);
    assert.equal((await outsider.tab.request(owner.path)).status, 404);
    assert.equal((await outsider.tab.save(owner.path, "PUT", input)).status, 404);
    assert.equal((await member.tab.save(owner.path, "PUT", input)).status, 403);
    assert.equal((await owner.tab.request(owner.path, { method: "PUT", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.tab.save(owner.path, "PUT", { ...input, subject: "A\r\nBcc: private@example.com" })).status, 400);
    assert.equal((await owner.tab.save(owner.path, "PUT", { ...input, body: "{{secret}}" })).status, 400);
    assert.equal((await owner.tab.save(owner.path, "PUT", { ...input, sender: "private@example.com" })).status, 400);
    const created = await owner.tab.save(owner.path, "PUT", input);
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { ...input, version: 1, email: owner.email });
    assert.equal((await owner.tab.save(owner.path, "PUT", { ...input, subject: "Stale edit" })).status, 409);
    assert.deepEqual(await (await owner.tab.request(owner.path)).json(), { ...input, version: 1, email: owner.email });
    assert.equal((await (await outsider.tab.request(outsider.path)).json()).version, 0);

    const read = (client) => client.from("workspace_quotation_email_templates").select("subject").eq("workspace_id", owner.id);
    assert.equal((await read(owner.client)).data.length, 1);
    assert.deepEqual((await read(outsider.client)).data, []);
    assert.deepEqual((await read(member.client)).data, []);
    assert.ok((await read(anonymousClient())).error);
    assert.ok((await owner.client.from("workspace_quotation_email_templates").select("last_preview_id")).error);
    assert.ok((await owner.client.from("workspace_quotation_email_templates").update({ subject: "Override" })
      .eq("workspace_id", owner.id)).error);
    assert.ok((await owner.client.rpc("save_quotation_email_template", {
      p_workspace_id: owner.id, p_actor_id: owner.userId, p_version: 1, p_subject: "Override", p_body: "Unexpected",
    })).error);
  });

  await t.test("TC-M15-R03-02 delivers one branded preview with plain text to the verified account in local Mailpit", async () => {
    const input = { version: 1, requestId: randomUUID() };
    assert.equal((await guest.save(owner.path, "POST", input)).status, 401);
    assert.equal((await member.tab.save(owner.path, "POST", input)).status, 403);
    assert.equal((await outsider.tab.save(owner.path, "POST", input)).status, 404);
    assert.equal((await owner.tab.request(owner.path, { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal((await owner.tab.save(owner.path, "POST", input)).status, 403);
    const paidPolicy = "template-email-test-" + nonce;
    localSql(`insert into public.pricing_capability_policies (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${paidPolicy}','starter',1,true,array[]::text[],'Synthetic preview entitlement');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${owner.id}','${paidPolicy}','starter','Synthetic paid workspace');`);
    t.after(() => localSql(`delete from public.pricing_capability_policies where industry_key='${paidPolicy}';`));
    assert.equal((await owner.tab.save(owner.path, "POST", { ...input, to: "arbitrary@example.com" })).status, 400);
    assert.equal((await owner.tab.save(owner.path, "POST", { ...input, version: 3 })).status, 409);
    assert.ok((await owner.client.rpc("reserve_quotation_email_preview", {
      p_workspace_id: owner.id, p_actor_id: owner.userId, p_version: 1, p_preview_id: input.requestId,
    })).error);

    const [first, concurrent] = await Promise.all([owner.tab.save(owner.path, "POST", input), owner.tab.save(owner.path, "POST", input)]);
    const codes = [first.status, concurrent.status].sort();
    assert.ok([200, 409].includes(codes.find((code) => code !== 201)), `Unexpected statuses: ${codes}`);
    assert.equal(codes.filter((code) => code === 201).length, 1);
    assert.equal((await owner.tab.save(owner.path, "POST", input)).status, 200);
    assert.equal((await owner.tab.save(owner.path, "POST", { ...input, requestId: randomUUID() })).status, 429);

    const digest = createHash("sha256").update(`quotation-email-preview:${owner.id}:${owner.userId}:${input.version}:${input.requestId}`).digest("hex");
    const query = new URLSearchParams({ query: `message-id:${digest}@notifications.instantquote.local` });
    const { messages } = await fetch(`${mail}/api/v1/search?${query}`).then((response) => response.json());
    for (const item of messages) captures.add(item.ID);
    assert.equal(messages.length, 1);
    const capture = await fetch(`${mail}/api/v1/message/${messages[0].ID}`).then((response) => response.json());
    assert.deepEqual(capture.To.map(({ Address }) => Address), [owner.email]);
    assert.equal(capture.From.Address, "notifications@instantquote.local");
    assert.equal(capture.Subject, `[Test] Quotation from ${businessA.name}`);
    assert.match(capture.Text, /Hi Alex Taylor[.] <b>Your quotation<\/b>/);
    assert.ok(capture.HTML.includes("#214e75") && capture.HTML.includes("&lt;b&gt;Your quotation&lt;/b&gt;"));
    assert.match(capture.Text, /127[.]0[.]0[.]1:3014\/quotation/);
  });
});

test("F26-01/F26-02/F26-04/F26-05 revoked workspace sessions", async (t) => {
  const fixtures = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `revoked-session-${nonce}@example.com`;
  const password = `S-${randomUUID()}`;
  const created = await fixtures.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(created.error, null);
  const actor = created.data.user.id;
  const tab = browser();
  let workspaceId, logoPath;
  t.after(async () => {
    if (logoPath) assert.equal((await fixtures.storage.from(bucket).remove([logoPath])).error, null);
    if (workspaceId) localSql(`delete from public.workspaces where id = '${workspaceId}';`);
    assert.equal((await fixtures.auth.admin.deleteUser(actor)).error, null);
  });
  assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
  const workspace = await tab.save("/api/workspaces", "POST", { ...businessA, contactEmail: "" });
  assert.equal(workspace.status, 200);
  workspaceId = (await workspace.json()).id;
  assert.match(workspaceId, /^[a-f0-9-]{36}$/);
  const base = `/api/workspaces/${workspaceId}`;
  const image = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#225642" } }).png().toBuffer();
  const uploaded = await tab.request(base + "/logo", { method: "POST", body: logoBody(image) });
  assert.equal(uploaded.status, 200);
  const { logoUrl } = await uploaded.json();
  logoPath = `${workspaceId}/${new URL(logoUrl, app).searchParams.get("v")}`;
  assert.equal((await tab.request(base + "/active", { method: "POST" })).status, 200);

  const client = anonymousClient();
  const { data: { session }, error } = await client.auth.signInWithPassword({ email, password });
  assert.equal(error, null);
  const sessionClient = createClient(api, publishable, { accessToken: async () => session.access_token });
  const list = (connection) => connection.from("workspaces").select("id").eq("id", workspaceId);
  assert.deepEqual((await list(sessionClient)).data, [{ id: workspaceId }]);
  assert.ok((await sessionClient.rpc("workspace_team", { p_workspace_id: workspaceId })).data);
  assert.equal((await sessionClient.storage.from(bucket).download(logoPath)).error, null);

  assert.equal((await client.auth.signOut({ scope: "local" })).error, null);
  const result = await list(sessionClient);
  assert.equal(result.error, null);
  assert.deepEqual(result.data, []);
  assert.deepEqual((await sessionClient.from("workspace_memberships").select("workspace_id")).data, []);
  assert.deepEqual((await sessionClient.from("workspace_preferences").select("workspace_id")).data, []);
  assert.ok((await sessionClient.storage.from(bucket).download(logoPath)).error);
  assert.equal((await sessionClient.rpc("workspace_team", { p_workspace_id: workspaceId })).data, null);
  assert.equal((await sessionClient.rpc("change_workspace_membership", {
    p_workspace_id: workspaceId, p_action: "leave", p_target_id: null,
  })).data, "not-found");
  assert.equal((await sessionClient.rpc("create_initial_workspace", {
    p_name: businessA.name, p_contact_email: "", p_locale: businessA.locale, p_time_zone: businessA.timeZone,
    p_currency: businessA.currency, p_brand_color: businessA.color,
  })).error?.code, "42501");

  const live = await tab.request(base);
  assert.equal(live.status, 200);
  assert.equal(live.headers.get("cache-control"), "private, no-store");
  const oldBrowser = tab.copy();
  assert.equal(location(await tab.auth("logout")).searchParams.get("notice"), "logged-out");
  assert.equal((await oldBrowser.request(logoUrl)).status, 401);
  assert.equal((await oldBrowser.save(base + "/team", "POST", { action: "revoke", id: randomUUID() })).status, 401);
  assert.equal(location(await oldBrowser.request("/app")).pathname, "/login");
});

test("F27 workspace branding and immutable customer outputs", async (t) => {
  const admin = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const accounts = [];
  const workspaces = [];
  const covers = admin.storage.from("workspace-covers");
  const files = [];
  const logos = admin.storage.from("workspace-logos");
  let logoFile;
  t.after(async () => {
    if (files.length) assert.equal((await covers.remove(files)).error, null);
    if (logoFile) assert.equal((await logos.remove([logoFile])).error, null);
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of accounts) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  });
  async function actor(label, values) {
    const email = `brand-${label}-${nonce}@example.com`;
    const password = `B-${randomUUID()}`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(created.error, null);
    accounts.push(created.data.user.id);
    const tab = browser();
    await tab.auth("login", { email, password });
    const workspace = await tab.save("/api/workspaces", "POST", { ...values, contactEmail: "" });
    assert.equal(workspace.status, 200);
    const { id } = await workspace.json();
    workspaces.push(id);
    return { tab, id, email, password, base: `/api/workspaces/${id}`, ...(await userClient(email, password)) };
  }
  const owner = await actor("owner", businessA);
  const other = await actor("other", businessB);
  const anonymous = browser();
  const branding = { secondary: "#e3e9f0", background: "#fffaf4", text: "#343231", font: "serif", button: "pill", cta: "Book an estimate" };
  const info = { phone: "+44 20 5555 0100", address: "123 Example Road", description: "Fictional workshop for testing.",
    taxRegistration: "FICTIONAL-123", validityDays: 21, terms: "Payment after service." };
  const settings = { ...businessA, contactEmail: "", website: "https://brand.example.com", info, branding };
  const cover = owner.base + "/cover";
  const forms = owner.base + "/forms";
  let inherited, customized, issued, token;
  const postImage = (data) => {
    const body = new FormData();
    body.set("cover", new File([data], "cover.png", { type: "image/png" }));
    return owner.tab.request(cover, { method: "POST", body });
  };
  async function upload(colour) {
    const response = await postImage(await sharp({ create: { width: 520, height: 220, channels: 3, background: colour } }).png().toBuffer());
    assert.equal(response.status, 200);
    const { coverUrl } = await response.json();
    files.push(owner.id + "/" + new URL(coverUrl, app).searchParams.get("v"));
    return coverUrl;
  }
  async function form(template) {
    const response = await owner.tab.save(forms, "POST", { action: "create", template });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    return (await (await owner.tab.request(forms)).json()).find((item) => item.id === id);
  }
  const publish = (form, lastVersion, publishedVersion, revision) => owner.tab.save(forms, "POST",
    { action: "publish", form: form.id, lastVersion, publishedVersion, revision, pricingChecked: true });
  const publicAsset = (value, action) => anonymous.save("/api/public-quotations/access", "POST", { token: value, action });

  await t.test("F27-01/F27-02/F27-05 saves profile and themes and enforces safe private image access", async () => {
    assert.equal((await owner.tab.save(owner.base, "PATCH", { ...settings, branding: { font: "custom-css" } })).status, 400);
    assert.equal((await other.tab.save(owner.base, "PATCH", settings)).status, 404);
    assert.equal((await owner.tab.save(owner.base, "PATCH", settings)).status, 200);
    assert.ok((await owner.client.from("workspaces").update({ branding: { secondary: "external-css" } }).eq("id", owner.id)).error);
    const url = await upload("#214e75");
    assert.equal((await anonymous.request(url)).status, 401);
    assert.equal((await other.tab.request(url)).status, 404);
    assert.ok((await other.client.storage.from("workspace-covers").download(files[0])).error);
    assert.equal((await owner.client.storage.from("workspace-covers").download(files[0])).error, null);
    assert.equal((await postImage(Buffer.from("not an image"))).status, 422);
    assert.equal((await postImage(Buffer.alloc(1_020_000))).status, 413);
    const fresh = browser();
    await fresh.auth("login", { email: owner.email, password: owner.password });
    const profile = await (await fresh.request(owner.base)).json();
    assert.deepEqual(profile.branding, { primary: settings.color, ...branding });
    assert.deepEqual(profile.info, info);
    assert.equal(profile.coverUrl, url);
    assert.equal((await (await other.tab.request(other.base)).json()).coverUrl, "");
  });

  await t.test("F27-03/F27-06 resolves inherited and custom themes and preserves historical publications and documents", async () => {
    inherited = await form("detailing");
    customized = await form("cleaning");
    const draft = owner.base + "/draft?form=" + customized.id;
    const initial = await (await owner.tab.request(draft)).json();
    assert.equal((await owner.tab.save(draft, "PUT", { revision: initial.revision,
      configuration: { ...initial.configuration, appearance: { primary: "#883a33", cta: "Request cleaning" } } })).status, 200);
    const logoPayload = new FormData();
    const logo = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#214e75" } }).png().toBuffer();
    logoPayload.set("logo", new File([logo], "logo.png", { type: "image/png" }));
    const uploaded = await owner.tab.request(owner.base + "/logo", { method: "POST", body: logoPayload });
    assert.equal(uploaded.status, 200);
    logoFile = owner.id + "/" + new URL((await uploaded.json()).logoUrl, app).searchParams.get("v");
    assert.equal((await publish(inherited, 0, null, 1)).status, 200);
    assert.equal((await publish(customized, 0, null, 2)).status, 200);
    const markup = async (root, slug = customized.slug) => (await anonymous.request(`/${root}/${slug}`)).text();
    for (const root of ["quote", "embed"]) {
      const html = await markup(root);
      assert.ok(html.includes("Request cleaning") && html.includes("--brand-color:#883a33") && html.includes("--brand-secondary:#e3e9f0"));
      assert.ok(html.includes(info.description) && !html.includes(info.taxRegistration));
    }
    assert.ok((await markup("quote", inherited.slug)).includes(branding.cta));
    const image = `/api/public-quotes/${customized.slug}/cover`;
    const first = await anonymous.request(image + "?v=1");
    assert.equal(first.headers.get("content-type"), "image/webp");
    assert.equal(first.headers.get("cache-control"), "public, no-cache, must-revalidate");
    const validator = first.headers.get("etag");
    assert.ok(validator);
    const cached = await anonymous.request(image + "?v=1", { headers: { "If-None-Match": `"unrelated", W/${validator}` } });
    assert.equal(cached.status, 304);
    assert.equal(cached.headers.get("etag"), validator);
    assert.equal(await cached.text(), "");
    const secondForm = await anonymous.request(`/api/public-quotes/${inherited.slug}/cover?v=1`, { headers: { "If-None-Match": validator } });
    assert.equal(secondForm.status, 200);
    assert.notEqual(secondForm.headers.get("etag"), validator);
    const originalCover = Buffer.from(await first.arrayBuffer());
    assert.equal((await anonymous.request(image + "?v=2")).status, 404);
    const enquiry = await anonymous.save(`/api/public-quotes/${customized.slug}/enquiries`, "POST", {
      version: 1, submissionKey: randomUUID(), name: "Fictional Branding Customer", email: "brand-customer@example.com",
      answers: { rooms: "2", service: "deep", oven: true }, consent: true,
    });
    assert.equal(enquiry.status, 201);
    issued = owner.base + "/enquiries/" + (await enquiry.json()).receipt.reference + "/quotation";
    const quote = await owner.tab.save(issued, "POST", { validUntil: "2099-12-31", terms: info.terms });
    assert.equal(quote.status, 201);
    assert.equal((await quote.json()).quotation.branding.primary, "#883a33");
    const share = await owner.tab.save(issued + "/share", "POST", { action: "create", generation: null });
    assert.equal(share.status, 200);
    token = (await share.json()).token;
    const { quotation } = await (await publicAsset(token, "view")).json();
    assert.equal(quotation.branding.primary, "#883a33");
    assert.equal(quotation.businessDetails.taxRegistration, info.taxRegistration);
    assert.ok(!("coverPath" in quotation) && !("customerEmail" in quotation));
    assert.equal((await publicAsset("A".repeat(43), "cover")).status, 404);
    const pdf = await publicAsset(token, "pdf");
    assert.equal(pdf.status, 200);
    const renderedPdf = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
    assert.match(renderedPdf, /^%PDF-/);
    assert.match(renderedPdf, /\/Subtype \/Image/);

    assert.equal((await owner.tab.save(owner.base, "PATCH", { ...settings, branding: { ...branding, cta: "New workspace estimate" } })).status, 200);
    await upload("#883a33");
    const current = await (await owner.tab.request(draft)).json();
    const { appearance: _appearance, ...reset } = current.configuration;
    assert.equal((await owner.tab.save(draft, "PUT", { revision: current.revision, configuration: reset })).status, 200);
    assert.ok((await markup("quote")).includes("Request cleaning"));
    assert.deepEqual(Buffer.from(await (await anonymous.request(image + "?v=1")).arrayBuffer()), originalCover);
    assert.equal((await publish(customized, 1, 1, 3)).status, 200);
    assert.ok((await markup("quote")).includes("New workspace estimate"));
    const outdated = await anonymous.request(image + "?v=1", { headers: { "If-None-Match": validator } });
    assert.equal(outdated.status, 404);
    assert.equal(outdated.headers.get("cache-control"), "no-store");
    assert.notDeepEqual(Buffer.from(await (await anonymous.request(image + "?v=2")).arrayBuffer()), originalCover);
    assert.equal((await owner.tab.request(cover, { method: "DELETE" })).status, 200);
    assert.equal((await owner.tab.request(cover)).status, 404);
    assert.deepEqual(Buffer.from(await (await publicAsset(token, "cover")).arrayBuffer()), originalCover);
    const restored = await owner.tab.save(forms, "POST", {
      action: "restore", form: customized.id, lastVersion: 2, publishedVersion: 2, restoreVersion: 1, revision: 3, confirmed: true,
    });
    assert.equal(restored.status, 200);
    assert.ok((await markup("embed")).includes("New workspace estimate"));
    const past = await (await owner.tab.request(owner.base + "/quote-preview?form=" + customized.id + "&version=1")).json();
    assert.deepEqual(Buffer.from(await (await owner.tab.request(past.quote.cover)).arrayBuffer()), originalCover);
    assert.equal((await anonymous.request(past.quote.cover)).status, 401);
    assert.equal((await publish(customized, 2, 2, 4)).status, 200);
    assert.ok((await markup("embed")).includes("Request cleaning"));
    assert.equal((await anonymous.request(image + "?v=3")).status, 404);
  });

  await t.test("HP03/10/11 · disabled images are omitted and cannot be revalidated after publication or pause", async () => {
    const draft = owner.base + "/draft?form=" + inherited.id;
    const current = await (await owner.tab.request(draft)).json();
    await upload("#163f30");
    const publicPath = `/quote/${inherited.slug}`;
    const paths = ["logo", "cover"].map((kind) => `/api/public-quotes/${inherited.slug}/${kind}`);
    const firstHtml = await (await anonymous.request(publicPath)).text();
    for (const path of paths) assert.ok(firstHtml.includes(path + "?v=1"));
    assert.equal((await owner.tab.save(draft, "PUT", { revision: current.revision,
      configuration: { ...current.configuration, experience: { showLogo: false, showCover: false,
        disclaimer: "Sample estimate only. The business confirms the final price.", formalTerms: "Private formal quotation terms for testing" } },
    })).status, 200);
    assert.ok((await (await anonymous.request(publicPath)).text()).includes(paths[0] + "?v=1"));
    assert.equal((await publish(inherited, 1, 1, current.revision + 1)).status, 200);
    const html = await (await anonymous.request(publicPath)).text();
    assert.match(html, /Sample estimate only[.] The business confirms the final price[.]/);
    assert.doesNotMatch(html, /Private formal quotation terms for testing/);
    for (const path of paths) {
      assert.ok(!html.includes(path));
      const denied = await anonymous.request(path + "?v=2", { headers: { "If-None-Match": "*" } });
      assert.equal(denied.status, 404);
      assert.equal(denied.headers.get("cache-control"), "no-store");
    }

    const previous = await (await owner.tab.request(draft)).json();
    assert.equal((await owner.tab.save(draft, "PUT", { revision: previous.revision,
      configuration: { ...previous.configuration, experience: { ...previous.configuration.experience, showCover: true } },
    })).status, 200);
    const revision = previous.revision + 1;
    assert.equal((await publish(inherited, 2, 2, revision)).status, 200);
    const coverUrl = paths[1] + "?v=3";
    const visible = await anonymous.request(coverUrl);
    assert.equal(visible.status, 200);
    const etag = visible.headers.get("etag");
    assert.ok(etag);

    const lifecycle = (action, publishedVersion, pausedVersion) => owner.tab.save(forms, "POST",
      { action, form: inherited.id, lastVersion: 3, publishedVersion, pausedVersion, revision });
    const conditionalCover = () => anonymous.request(coverUrl, { headers: { "If-None-Match": etag } });
    assert.equal((await lifecycle("pause", 3, null)).status, 200);
    assert.equal((await conditionalCover()).status, 404);
    assert.equal((await lifecycle("resume", null, 3)).status, 200);
    assert.equal((await conditionalCover()).status, 304);
    assert.equal((await lifecycle("archive", 3, null)).status, 200);
    assert.equal((await conditionalCover()).status, 404);
  });
});

test("account management and secure auth changes", async (t) => {
  const secret = process.env.SUPABASE_SECRET_KEY;
  assert.ok(secret);
  const fixtures = createClient(api, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const ownerEmail = `account-original-${nonce}@example.com`;
  const newEmail = `account-updated-${nonce}@example.com`;
  const otherEmail = `account-other-${nonce}@example.com`;
  const originalPassword = `P-${randomUUID()}`;
  const newPassword = `P-${randomUUID()}`;
  const recoveredPassword = `P-${randomUUID()}`;
  const a = browser();
  const b = browser();
  let ownerId, otherId, workspaceId;
  const post = (tab, intent, fields = {}) => tab.request("/auth/account", {
    method: "POST", body: new URLSearchParams({ intent, ...fields }),
  });
  const notice = (response) => location(response).searchParams.get("notice");
  const login = (tab, email, password) => tab.auth("login", { email, password, next: "/app/account" });
  const provider = async (id) => {
    const result = await fixtures.auth.admin.getUserById(id);
    assert.equal(result.error, null);
    return result.data.user;
  };
  t.after(async () => {
    if (workspaceId) localSql(`delete from public.workspaces where id = '${workspaceId}';`);
    for (const id of [ownerId, otherId].filter(Boolean)) assert.equal((await fixtures.auth.admin.deleteUser(id)).error, null);
  });

  await t.test("F23-01/F23-03 verifies registration, neutral duplicate response and a personal profile independent of business details", async () => {
    assert.equal(location(await a.request("/app/account")).searchParams.get("next"), "/app/account");
    assert.equal(location(await post(a, "name", { name: "Anonymous" })).pathname, "/login");
    await register(a, ownerEmail, originalPassword);
    ownerId = (await userClient(ownerEmail, originalPassword)).userId;
    const duplicate = await browser().auth("signup", { email: ownerEmail, password: newPassword });
    assert.equal(notice(duplicate), "check-email");
    assert.equal(notice(await login(browser(), ownerEmail, newPassword)), "login-failed");

    const second = await fixtures.auth.admin.createUser({ email: otherEmail, password: originalPassword, email_confirm: true });
    assert.equal(second.error, null);
    otherId = second.data.user.id;
    assert.equal(location(await login(b, otherEmail, originalPassword)).pathname, "/app/account");

    assert.equal((await a.request("/app/account")).status, 200);
    const workspace = await a.save("/api/workspaces", "POST", { ...businessA, contactEmail: ownerEmail });
    assert.equal(workspace.status, 200);
    workspaceId = (await workspace.json()).id;
    assert.equal((await a.request("/auth/account", { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
    assert.equal(notice(await post(a, "name", { name: "Invalid\nname" })), "invalid-name");
    const saved = await post(a, "name", { name: "  Casey Example  ", userId: otherId, role: "owner" });
    assert.equal(notice(saved), "name-saved");
    assert.equal(saved.headers.get("cache-control"), "private, no-store");
    const profile = await provider(ownerId);
    assert.equal(profile.user_metadata.display_name, "Casey Example");
    assert.equal(profile.user_metadata.role, undefined);
    assert.equal((await provider(otherId)).user_metadata.display_name, undefined);
    assert.match(await (await a.request("/app/account")).text(), /Casey Example/);
    const business = await (await a.request(`/api/workspaces/${workspaceId}`)).json();
    assert.equal(business.name, businessA.name);
    assert.equal(business.contactEmail, ownerEmail);
  });

  await t.test("F23-03 requires the current password and confirms both addresses without replacing the receiving browser's session", async () => {
    assert.equal(notice(await post(a, "email", { email: newEmail, currentPassword: newPassword })), "reauth-failed");
    assert.equal(notice(await post(a, "email", { email: ownerEmail, currentPassword: originalPassword })), "invalid-email");
    assert.equal(notice(await post(a, "email", { email: otherEmail, currentPassword: originalPassword })), "account-update-failed");
    assert.equal(notice(await post(a, "email", { email: newEmail, currentPassword: originalPassword })), "email-change-requested");
    const [current, updated] = await Promise.all([mailbox(ownerEmail, "email_change"), mailbox(newEmail, "email_change")]);
    assert.notEqual(current.href, updated.href);
    const first = await b.request(updated.href);
    assert.equal(notice(first), "email-change-pending");
    assert.equal(first.headers.get("referrer-policy"), "no-referrer");
    assert.equal(first.headers.getSetCookie().length, 0);
    assert.equal((await provider(ownerId)).email, ownerEmail);
    assert.equal(notice(await b.request(updated.href)), "invalid-link");
    const second = await b.request(current.href);
    assert.equal(notice(second), "email-changed");
    assert.equal(second.headers.getSetCookie().length, 0);
    assert.equal((await provider(ownerId)).email, newEmail);
    assert.equal(notice(await b.request(current.href)), "invalid-link");
    const otherAccount = await (await b.request("/app/account")).text();
    assert.ok(otherAccount.includes(otherEmail) && !otherAccount.includes(newEmail));
    assert.match(await (await a.request("/app/account")).text(), /Casey Example/);
    assert.equal(notice(await login(browser(), ownerEmail, originalPassword)), "login-failed");
    assert.equal(location(await login(a, newEmail, originalPassword)).pathname, "/app/account");
    assert.equal((await (await a.request(`/api/workspaces/${workspaceId}`)).json()).contactEmail, ownerEmail);
  });

  await t.test("F23-03 changes passwords with reauthentication and revokes earlier refresh sessions", async () => {
    const { client } = await userClient(newEmail, originalPassword);
    assert.equal((await client.auth.refreshSession()).error, null);
    const bypass = await client.auth.updateUser({ password: newPassword });
    assert.equal(bypass.error?.code, "current_password_required");
    const badPassword = await client.auth.updateUser({ password: newPassword, current_password: recoveredPassword });
    assert.match(badPassword.error?.code ?? "", /^current_password_(invalid|mismatch)$/);
    assert.equal(notice(await post(a, "password", {
      currentPassword: originalPassword, password: newPassword, confirm: recoveredPassword,
    })), "invalid-password");
    assert.equal(notice(await post(a, "password", {
      currentPassword: recoveredPassword, password: newPassword, confirm: newPassword,
    })), "reauth-failed");
    localSql(`update auth.sessions set created_at = now() - interval '25 hours' where user_id = '${ownerId}';`);
    assert.equal(notice(await post(a, "password", {
      currentPassword: originalPassword, password: newPassword, confirm: newPassword,
    })), "password-updated");
    assert.equal(location(await a.request("/app/account")).pathname, "/login");
    assert.ok((await client.auth.refreshSession()).error);
    assert.equal(notice(await login(a, newEmail, originalPassword)), "login-failed");
    assert.equal(location(await login(a, newEmail, newPassword)).pathname, "/app/account");
  });

  await t.test("F23-02/F23-04 keeps recovery one-use, typed, expiry-bound and generic while protecting session routes", async () => {
    const external = await a.auth("login", { email: newEmail, password: newPassword, next: "https://example.com" });
    assert.equal(location(external).origin, app);
    assert.equal(location(external).pathname, "/app");
    assert.equal(location(await a.auth("reset-password", { password: recoveredPassword, confirm: recoveredPassword })).pathname, "/forgot-password");
    assert.equal(notice(await a.auth("logout")), "logged-out");
    assert.equal(location(await a.request("/app/account")).pathname, "/login");
    const missing = await a.auth("forgot-password", { email: `absent-${nonce}@example.com` });
    const requested = await a.auth("forgot-password", { email: newEmail });
    assert.equal(notice(missing), "check-reset");
    assert.equal(notice(requested), "check-reset");
    assert.equal(notice(await a.auth("forgot-password", { email: newEmail })), "check-reset");
    const recovery = await mailbox(newEmail, "recovery");
    const captured = await fetch(`${mail}/api/v1/messages`).then((response) => response.json());
    assert.equal(captured.messages.filter((message) => message.Subject === "Reset your InstantQuote password"
      && message.To.some(({ Address }) => Address === newEmail)).length, 1);
    const wrongType = new URL(recovery);
    wrongType.searchParams.set("type", "email");
    assert.equal(notice(await a.request(wrongType.href)), "invalid-link");
    assert.equal(location(await a.request(recovery.href)).pathname, "/reset-password");
    assert.equal(notice(await a.auth("reset-password", { password: recoveredPassword, confirm: recoveredPassword })), "password-updated");
    assert.equal(notice(await a.request(recovery.href)), "invalid-link");
    assert.equal(notice(await login(a, newEmail, newPassword)), "login-failed");
    assert.equal(location(await login(a, newEmail, recoveredPassword)).pathname, "/app/account");

    assert.equal(notice(await b.auth("forgot-password", { email: otherEmail })), "check-reset");
    const expired = await mailbox(otherEmail, "recovery");
    localSql(`update auth.users set recovery_sent_at = now() - interval '16 minutes' where id = '${otherId}';
      update auth.one_time_tokens set created_at = now() - interval '16 minutes' where user_id = '${otherId}' and token_type = 'recovery_token';`);
    assert.equal(notice(await b.request(expired.href)), "invalid-link");
    assert.equal(notice(await b.auth("reset-password", { password: newPassword, confirm: newPassword })), "invalid-link");
  });
});

test("Phase 3.1 trusted, versioned pricing on published forms", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const synthetic = [];
  const industry = "pricing-agency-" + nonce;
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of synthetic) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function owner(tag, currency) {
    const email = `pricing-${tag}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    synthetic.push(account.data.user.id);
    const tab = browser();
    await tab.auth("login", { email, password });
    const created = await tab.save("/api/workspaces", "POST", { ...businessA, name: "Fictional Pricing " + tag, contactEmail: "", currency });
    assert.equal(created.status, 200);
    const { id } = await created.json();
    workspaces.push(id);
    return { tab, id, client: (await userClient(email, password)).client };
  }
  const a = await owner("primary", "USD");
  const b = await owner("secondary", "JPY");
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  localSql(`insert into public.pricing_capability_policies
    (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
    values ('${industry}','agency',1,true,array[${capabilities}],'Synthetic Phase 3.1 condition fixture');
    insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
    values ('${a.id}','${industry}','agency','Synthetic Phase 3.1 condition fixture');`);
  const base = "/api/workspaces/" + a.id;
  const forms = base + "/forms";
  const created = await a.tab.save(forms, "POST", { action: "create", template: "cleaning" });
  assert.equal(created.status, 201);
  const { id: form } = await created.json();
  const draftPath = base + "/draft?form=" + form;
  const { slug } = (await (await a.tab.request(forms)).json())[0];
  const path = "/api/public-quotes/" + slug + "/enquiries";
  const publicTab = browser();
  const publish = (lastVersion, revision) => a.tab.save(forms, "POST", {
    action: "publish", form, lastVersion, publishedVersion: lastVersion || null, revision, pricingChecked: true,
  });
  const payload = (version, answers) => ({
    version, answers, submissionKey: randomUUID(), name: "Fictional Phase 3.1 Customer",
    email: "pricing-customer@example.com", consent: true,
  });
  const issuePath = (reference) => base + "/enquiries/" + reference + "/quotation";
  const terms = { validUntil: "2099-01-01", terms: "Fictional test terms" };
  const model = {
    version: 2, outcome: "exact", rangeAllowance: 0, deposit: 2500,
    rules: [{ id: "travel-fee", name: "Travel charge", direction: "charge", mode: "units", value: 2000, taxable: false, quantityField: "distance" }],
    taxes: [{ id: "vat", name: "Included tax", mode: "inclusive", value: 2000 },
      { id: "sales", name: "Sales tax", mode: "exclusive", value: 500 }, { id: "levy", name: "Local levy", mode: "fixed", value: 1000 }],
    tip: { fixed: [5000], percentages: [1000], customMaximum: 20000 },
  };
  const config = {
    schemaVersion: 1, industry: "cleaning", title: "Fictional configured estimate", currencyOverride: "KWD",
    pricing: { base: 120000, minimum: 0, surcharge: 0, discount: 0 }, pricingModel: model,
    fields: [
      { id: "distance", label: "Distance", kind: "quantity", required: true, rate: 0, options: [], measure: { unit: "miles", step: 500 } },
      { id: "available", label: "Add a service", kind: "checkbox", required: false, rate: 0, options: [] },
      { id: "hidden", label: "Extra service", kind: "checkbox", required: true, rate: 100000,
        options: [], when: { field: "available", equals: true } },
    ],
    automaticIssuance: { terms: "Fictional automatic terms", validityDays: 30, acceptanceEnabled: false, maxTotalCents: null },
  };

  let legacyIssued;
  let legacyEnquiry;
  let currentRequest;
  let configuredReceipt;
  await t.test("F31-12–18 legacy equivalence, recalculation, idempotency and tenant isolation", async () => {
    assert.equal((await publish(0, 1)).status, 200);
    const old = await publicTab.save(path, "POST", payload(1, { rooms: "2", service: "deep", oven: true }));
    assert.equal(old.status, 201);
    const legacyReceipt = (await old.json()).receipt;
    assert.equal(legacyReceipt.totalCents, 17500);
    assert.equal(legacyReceipt.estimate, undefined);
    legacyEnquiry = legacyReceipt.reference;
    const issued = await a.tab.save(issuePath(legacyEnquiry), "POST", terms);
    assert.equal(issued.status, 201);
    legacyIssued = (await issued.json()).quotation;
    assert.equal((await b.tab.save(draftPath, "PUT", { revision: 1, configuration: config })).status, 404);
    assert.equal((await a.tab.save(draftPath, "PUT", { revision: 1, configuration: {
      ...config, pricingModel: { ...model, privateMargin: 3000 },
    } })).status, 400);
    assert.equal((await a.tab.save(draftPath, "PUT", { revision: 1, configuration: config })).status, 200);
    const unpublished = await (await publicTab.request("/quote/" + slug)).text();
    assert.doesNotMatch(unpublished, /Fictional configured estimate/);
    assert.equal((await publish(1, 2)).status, 200);
    const page = await publicTab.request("/quote/" + slug);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Fictional configured estimate/);

    const answers = { distance: "12", available: false, __tip: "percent:1000" };
    currentRequest = payload(2, answers);
    assert.equal((await publicTab.save(path, "POST", { ...currentRequest, totalCents: 1 })).status, 400);
    assert.equal((await publicTab.save(path, "POST", payload(2, { ...answers, distance: "1.1" }))).status, 422);
    assert.equal((await publicTab.save(path, "POST", payload(2, { ...answers, __tip: "custom:20001" }))).status, 422);
    assert.equal((await publicTab.save(path, "POST", payload(2, { ...answers, madeUp: "free" }))).status, 422);

    const hiddenAnswerRequest = payload(2, { ...answers, hidden: true });
    assert.equal((await publicTab.save(path, "POST", hiddenAnswerRequest)).status, 422);
    const rejected = await service.from("workspace_quote_enquiries").select("id")
      .eq("workspace_id", a.id).eq("form_id", form).eq("submission_key", hiddenAnswerRequest.submissionKey);
    assert.equal(rejected.error, null);
    assert.deepEqual(rejected.data, []);

    const submit = await publicTab.save(path, "POST", currentRequest);
    assert.equal(submit.status, 201);
    configuredReceipt = (await submit.json()).receipt;
    assert.equal(configuredReceipt.totalCents, 162400);
    assert.equal(configuredReceipt.currency, "KWD");
    assert.deepEqual(configuredReceipt.estimate, { outcome: "exact", depositCents: 37500, tipCents: 12400 });
    assert.match(configuredReceipt.formalQuotationUrl, /^\/quotation#/);
    assert.deepEqual((await (await publicTab.save(path, "POST", currentRequest)).json()).receipt, configuredReceipt);
    const row = await a.client.from("workspace_quote_enquiries").select("answers,line_items,estimate_details,pricing_engine_version")
      .eq("workspace_id", a.id).eq("id", configuredReceipt.reference).single();
    assert.equal(row.error, null);
    assert.equal(row.data.pricing_engine_version, 2);
    assert.equal(row.data.answers.some(({ fieldId }) => fieldId === "hidden"), false);
    assert.equal(row.data.line_items.reduce((sum, { cents }) => sum + cents, 0), 162400);
    assert.deepEqual((await b.client.from("workspace_quote_enquiries").select("estimate_details")
      .eq("workspace_id", a.id)).data, []);
    assert.equal((await b.tab.request(issuePath(configuredReceipt.reference))).status, 404);
    assert.equal((await a.tab.request(base + "/enquiries")).status, 200);
    const issuedQuote = (await (await a.tab.request(issuePath(configuredReceipt.reference))).json()).quotation;
    assert.deepEqual(issuedQuote.estimateDetails, configuredReceipt.estimate);
    assert.equal(issuedQuote.pricingEngineVersion, 2);
    assert.equal((await a.tab.request(issuePath(configuredReceipt.reference) + "/pdf")).status, 200);
  });

  await t.test("F31-09 precision guard rejects a legacy issuance limit even at the publication transaction", async () => {
    const bForms = "/api/workspaces/" + b.id + "/forms";
    const response = await b.tab.save(bForms, "POST", { action: "create", template: "detailing" });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    const uri = "/api/workspaces/" + b.id + "/draft?form=" + id;
    const { configuration: original } = await (await b.tab.request(uri)).json();
    const automaticIssuance = { terms: "Fictional terms", validityDays: 30, acceptanceEnabled: false, maxTotalCents: 20000 };
    assert.equal((await b.tab.save(uri, "PUT", { revision: 1, configuration: { ...original, automaticIssuance } })).status, 200);
    const publish = { action: "publish", form: id, lastVersion: 0, publishedVersion: null, revision: 2, pricingChecked: true };
    assert.equal((await b.tab.save(bForms, "POST", publish)).status, 422);
    const direct = await service.rpc("change_quote_publication", {
      p_workspace_id: b.id, p_actor_id: synthetic[1], p_form_id: id, p_action: "publish", p_last_version: 0,
      p_published_version: null, p_revision: 2, p_restore_version: null,
    });
    assert.equal(direct.error?.code, "23514");
    assert.equal((await (await b.tab.request(bForms)).json())[0].publishedVersion, null);
  });

  await t.test("F31-08/F31-13 outcomes and stale versions protect issued history", async () => {
    const next = { ...config, pricingModel: { ...model, outcome: "range", rangeAllowance: 50000, deposit: 0, tip: null } };
    assert.equal((await a.tab.save(draftPath, "PUT", { revision: 2, configuration: next })).status, 200);
    assert.equal((await publish(2, 3)).status, 422);
    delete next.automaticIssuance;
    assert.equal((await a.tab.save(draftPath, "PUT", { revision: 3, configuration: next })).status, 200);
    assert.equal((await publish(2, 4)).status, 200);
    const stale = await publicTab.save(path, "POST", payload(2, { distance: "12" }));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).publication.quote.pricingModel.outcome, "range");
    assert.deepEqual((await (await publicTab.save(path, "POST", currentRequest)).json()).receipt, configuredReceipt);

    const range = await publicTab.save(path, "POST", payload(3, { distance: "12" }));
    assert.equal(range.status, 201);
    const estimate = (await range.json()).receipt;
    assert.equal(estimate.formalQuotationUrl, undefined);
    assert.equal(estimate.estimate.outcome, "range");
    assert.ok(estimate.estimate.upperCents > estimate.totalCents);
    assert.equal((await a.tab.save(issuePath(estimate.reference), "POST", terms)).status, 422);

    next.pricingModel = { ...next.pricingModel, outcome: "manual", rangeAllowance: 0 };
    assert.equal((await a.tab.save(draftPath, "PUT", { revision: 4, configuration: next })).status, 200);
    assert.equal((await publish(3, 5)).status, 200);
    const manual = await publicTab.save(path, "POST", payload(4, { distance: "12" }));
    assert.equal(manual.status, 201);
    const manualReceipt = (await manual.json()).receipt;
    assert.deepEqual(manualReceipt.estimate, { outcome: "manual" });
    assert.equal(manualReceipt.totalCents, null);
    assert.equal((await a.tab.save(issuePath(manualReceipt.reference), "POST", terms)).status, 422);
    const historical = (await (await a.tab.request(issuePath(legacyEnquiry))).json()).quotation;
    assert.deepEqual(historical, legacyIssued);
  });
});

test("Phase 3.2 pricing library policies and restricted data", async (t) => {
  const admin = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  const industry = "pricing-fixture-" + nonce;
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of users) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  });
  async function createOwner(label) {
    const email = `library-${label}-${nonce}@example.com`;
    const password = "Q-" + randomUUID();
    const created = await admin.auth.admin.createUser({ email,password,email_confirm:true });
    assert.equal(created.error,null);
    users.push(created.data.user.id);
    const tab = browser();
    await tab.auth("login",{ email,password });
    const setup = await tab.save("/api/workspaces","POST",{ ...businessA,name:"Fictional pricing " + label,contactEmail:"" });
    assert.equal(setup.status,200);
    const { id } = await setup.json();
    workspaces.push(id);
    return { id,tab,...await userClient(email,password) };
  }
  const owner = await createOwner("owner");
  const other = await createOwner("other");
  const path = `/api/workspaces/${owner.id}`;
  const forms = path + "/forms";
  const projection = path + "/pricing-projection";
  const usage = path + "/pricing-usage";
  const customer = browser();
  const assign = (plan) => localSql(`insert into public.workspace_pricing_assignments
    (workspace_id,industry_key,plan_key,decision_reference) values ('${owner.id}','${industry}','${plan}','Local synthetic policy');`);
  const form = await owner.tab.save(forms,"POST",{ action:"create",template:"cleaning" });
  assert.equal(form.status,201);
  const first = (await form.json()).id;
  const created = await owner.tab.save(forms,"POST",{ action:"create",template:"detailing" });
  assert.equal(created.status,201);
  const otherOrigin = (await created.json()).id;
  const draft = (id) => path + "/draft?form=" + id;
  const publicForm = (await (await owner.tab.request(forms)).json()).find((entry) => entry.id === first);
  const publicPath = `/api/public-quotes/${publicForm.slug}/enquiries`;
  const baseRule = { revision:1,enabled:true,taxable:true };
  const rules = [
    { ...baseRule,id:"derived",capability:"PC25",name:"Derived selling charge",sellingRate:13000 },
    { ...baseRule,id:"rooms",capability:"PC28",name:"Measured rooms",inputUnit:"ft",rateUnit:"ft",rate:200,min:1,max:3 },
    { ...baseRule,id:"setup",capability:"PC32",name:"Setup fee",field:"",price:5000 },
    { ...baseRule,id:"disabled",capability:"PC26",name:"Fictional disabled private label",sellingRate:8888,enabled:false },
  ];
  const configuration = {
    schemaVersion:1,industry:"cleaning",title:"Fictional policy estimate",currencyOverride:"GBP",
    pricing:{base:10000,minimum:0,surcharge:0,discount:0}, fields:[],
    pricingModel:{version:2,outcome:"exact",rangeAllowance:0,rules:[],taxes:[],deposit:0,tip:null,
      library:{version:1,rules,composition:{name:"Fictional internal composition"}}},
  };
  const publish = (id,active,revision,more = {}) => owner.tab.save(forms,"POST",{
    action:"publish", form:id, lastVersion:active,publishedVersion:active || null,revision,pricingChecked:true,...more,
  });
  const input = {
    version:1,submissionKey:randomUUID(),name:"Fictional estimate request",email:"pricing-library-customer@example.com",consent:true,
    answers:{"__group-rooms": JSON.stringify([{id:"first",length:"15",width:"12"},{id:"second",length:"12",width:"10"}])},
  };
  let original;
  let priorToken;

  await t.test("F32-09/F32-15/F32-19 unconfigured previews save without a live commercial grant", async () => {
    assert.equal((await customer.save(projection,"POST",{capability:"PC25",cost:10000,rate:3000})).status,401);
    assert.equal((await other.tab.save(projection,"POST",{capability:"PC25",cost:10000,rate:3000})).status,404);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${owner.id}','${other.userId}','member');`);
    assert.equal((await other.tab.save(projection,"POST",{capability:"PC25",cost:10000,rate:3000})).status,403);
    assert.equal((await other.tab.request(usage)).status,403);
    localSql(`update public.workspace_memberships set role = 'admin'
      where workspace_id = '${owner.id}' and user_id = '${other.userId}';`);
    assert.equal((await other.tab.save(projection,"POST",{capability:"PC25",cost:10000,rate:3000})).status,200);
    localSql(`delete from public.workspace_memberships
      where workspace_id = '${owner.id}' and user_id = '${other.userId}';`);
    const projected = await owner.tab.save(projection,"POST",{capability:"PC25",cost:10000,rate:3000});
    assert.equal(projected.status,200);
    assert.deepEqual(await projected.json(),{ sellingRate:13000 });
    assert.equal((await owner.tab.save(projection,"POST",{capability:"PC26",cost:10000,rate:10000})).status,422);
    const bad = structuredClone(configuration);
    bad.pricingModel.library.rules[0].privateCost = 10000;
    assert.equal((await owner.tab.save(draft(first),"PUT",{revision:1,configuration:bad})).status,400);
    assert.equal((await owner.tab.save(draft(first),"PUT",{revision:1,configuration})).status,200);
    assert.equal((await publish(first,0,2,{tier:"premium"})).status,400);
    assert.equal((await publish(first,0,2)).status,403);
    assert.equal((await (await owner.tab.request(draft(first))).json()).configuration.pricingModel.library.composition.name,
      "Fictional internal composition");
    assert.match(await (await customer.request("/quote/" + publicForm.slug)).text(), /Quote unavailable/);
    assert.ok((await owner.client.from("pricing_capability_policies").select("id")).error);
    assert.ok((await owner.client.rpc("workspace_pricing_policy",{p_workspace_id:owner.id})).error);
    assert.ok((await admin.from("workspace_pricing_assignments").insert({
      workspace_id:owner.id,industry_key:industry,plan_key:"premium-test",decision_reference:"Denied fixture",
    })).error);
    assert.equal((await owner.tab.request(usage)).status,200);
    assert.equal((await other.tab.request(usage)).status,404);
  });

  await t.test("F32-25/F32-28 approved policy publishes exact customer pricing and verifies template provenance", async () => {
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allow_compositions,allowed_capabilities,allowed_templates,decision_reference)
      values ('${industry}','free-test',1,false,false,array['PC01','PC22'],array['cleaning'],'Fictional free fixture'),
             ('${industry}','premium-test',1,true,true,array['PC01','PC25','PC28','PC32'],array['cleaning'],'Fictional premium fixture');`);
    assign("premium-test");
    priorToken = (await admin.rpc("workspace_pricing_policy",{p_workspace_id:owner.id})).data.token;
    const legacyBypass = await admin.rpc("change_quote_publication", {
      p_workspace_id:owner.id,p_actor_id:owner.userId,p_form_id:first,p_action:"publish",p_last_version:0,
      p_published_version:null,p_revision:2,p_restore_version:null,
    });
    assert.equal(legacyBypass.error?.code,"42501");
    assert.equal((await owner.tab.save(draft(otherOrigin),"PUT",{revision:1,configuration})).status,200);
    const renamed = await publish(otherOrigin,0,2);
    assert.equal(renamed.status,403);
    assert.match((await renamed.json()).error,/template/);
    assert.equal((await publish(first,0,2)).status,200);
    const page = await customer.request("/quote/" + publicForm.slug);
    assert.equal(page.status,200);
    const html = await page.text();
    assert.match(html,/Measured rooms/);
    assert.doesNotMatch(html,/Fictional internal composition|Fictional disabled private label|privateCost|premium-test/);
    assert.equal((await customer.save(publicPath,"POST",{...input,cost:10000})).status,400);
    const duplicates = '[{"id":"repeat","length":"9","width":"9"},{"id":"repeat","length":"1","width":"1"}]';
    assert.equal((await customer.save(publicPath,"POST",{...input,answers:{"__group-rooms":duplicates}})).status,422);
    const enquiry = await customer.save(publicPath,"POST",input);
    assert.equal(enquiry.status,201);
    original = (await enquiry.json()).receipt;
    assert.equal(original.totalCents,88000);
    assert.equal(original.estimate.libraryVersion,1);
    const aggregated = (await (await owner.tab.request(usage)).json()).capabilities;
    assert.deepEqual(aggregated.map(({capability}) => capability).sort(),["PC25","PC28","PC32"]);
    assert.ok(aggregated.every(({published_forms}) => published_forms === 1));
    assert.equal((await other.tab.request(draft(first))).status,404);
    assert.deepEqual((await other.client.from("workspace_quote_drafts").select("configuration").eq("workspace_id",owner.id)).data,[]);
  });

  await t.test("F32-14/F32-18/F32-30 downgrade, stale policy and restore preserve drafts and issued history", async () => {
    const quotation = path + "/enquiries/" + original.reference + "/quotation";
    const issue = await owner.tab.save(quotation,"POST",{validUntil:"2099-05-01",terms:"Fictional issued terms"});
    assert.equal(issue.status,201);
    const issued = (await issue.json()).quotation;
    assert.equal(issued.totalCents,88000);
    assert.equal(issued.estimateDetails.libraryVersion,1);
    assign("free-test");
    const mismatched = await admin.rpc("change_entitled_quote_publication",{
      p_workspace_id:owner.id,p_actor_id:owner.userId,p_form_id:first,p_action:"publish",p_last_version:1,
      p_published_version:1,p_revision:2,p_restore_version:null,p_policy_token:priorToken,
    });
    assert.equal(mismatched.data,"policy-conflict");
    assert.equal((await publish(first,1,2)).status,403);
    const retry = await customer.save(publicPath,"POST",input);
    assert.equal(retry.status,200);
    assert.deepEqual((await retry.json()).receipt,original);
    assert.deepEqual((await (await owner.tab.request(quotation)).json()).quotation,issued);
    const restore = await owner.tab.save(forms,"POST",{ action:"restore",form:first,lastVersion:1,publishedVersion:1,restoreVersion:1,revision:2,confirmed:true });
    assert.equal(restore.status,403);
    const retained = (await (await owner.tab.request(draft(first))).json()).configuration;
    assert.deepEqual(retained.pricingModel.library,configuration.pricingModel.library);

    const unavailable = await owner.tab.save(draft(first),"PUT",{revision:2,configuration:{...configuration,industry:"detailing"}});
    assert.equal(unavailable.status,200);
    assert.equal((await publish(first,1,3)).status,403);
    const approvedFree = {...configuration, pricingModel:{...configuration.pricingModel,library:{version:1,rules:[
      {...baseRule,id:"cap",capability:"PC22",name:"Maximum",cap:10000},
    ]}}};
    assert.equal((await owner.tab.save(draft(first),"PUT",{revision:3,configuration:approvedFree})).status,200);
    assert.equal((await publish(first,1,4)).status,200);
    assert.deepEqual((await (await owner.tab.request(quotation)).json()).quotation,issued);
  });
});

test("IQ-FLD-0083 rejects an invalid ZIP before saving, notifying or using an allowance", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `postal-${nonce}@example.test`;
  const password = "Q-" + randomUUID();
  const account = await service.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(account.error, null);
  const workspace = randomUUID();
  t.after(async () => {
    localSql(`delete from public.workspaces where id = '${workspace}';`);
    assert.equal((await service.auth.admin.deleteUser(account.data.user.id)).error, null);
  });
  const owner = browser();
  await owner.auth("login", { email, password });
  assert.equal((await owner.save("/api/workspaces", "POST", { ...businessB, contactEmail: email,
    requestId: workspace, countryCode: "US", industry: "Services" })).status, 201);
  const base = "/api/workspaces/" + workspace;
  const forms = base + "/forms";
  const created = await owner.save(forms, "POST", { action: "create", template: "blank" });
  assert.equal(created.status, 201);
  const { id: form } = await created.json();
  const draft = base + "/draft?form=" + form;
  const { configuration, revision } = await (await owner.request(draft)).json();
  configuration.fields = [{ id: "postal", label: "Service ZIP", kind: "text", required: true,
    rate: 0, options: [], settings: { preset: "postal" } }];
  configuration.pricing.base = 10000;
  configuration.automaticIssuance = { terms: "Fictional service terms.", validityDays: 7, maxTotalCents: null, acceptanceEnabled: true };
  const saved = await owner.save(draft, "PUT", { revision, configuration });
  assert.equal(saved.status, 200);
  const published = await owner.save(forms, "POST", { action: "publish", form, revision: (await saved.json()).revision,
    lastVersion: 0, publishedVersion: null, pricingChecked: true });
  assert.equal(published.status, 200);
  const { slug, version } = await published.json();
  const visitor = browser();
  const submissionKey = randomUUID();
  const submit = (postal, key = submissionKey) => visitor.save(`/api/public-quotes/${slug}/enquiries`, "POST", { version, submissionKey: key,
    name: "Fictional Customer", email: "postal-customer@example.test", answers: { postal }, consent: true });
  const effects = () => localSql(`select
    (select count(*) from public.workspace_quote_enquiries where workspace_id = '${workspace}'),
    (select count(*) from public.workspace_quote_enquiry_outbox where workspace_id = '${workspace}'),
    (select used from public.workspace_quotation_usage('${workspace}'));`);
  const invalid = await submit("INVALID!");
  assert.equal(invalid.status, 422);
  const problem = await invalid.json();
  assert.equal(problem.fieldId, "postal");
  assert.match(problem.error, /ZIP/i);
  assert.equal(effects(), "0|0|0");

  const valid = await submit("02108-1234");
  assert.equal(valid.status, 201);
  assert.equal(effects(), "1|0|1");
  for (const zip of ["90210", "90210-1234"]) {
    assert.equal((await submit(zip, randomUUID())).status, 201, zip);
  }
  assert.equal(effects(), "3|0|3");
  const { enquiries } = await (await owner.request(base + "/enquiries")).json();
  assert.deepEqual(enquiries.map(({ answers }) => answers[0].value).sort(), ["02108-1234", "90210", "90210-1234"]);
});

test("Phase 3.3 no-code fields and launch markets", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  const industry = "field-fixture-" + nonce;
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function newActor(label) {
    const email = `fields-${label}-${nonce}@example.com`;
    const password = "Q-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    users.push(account.data.user.id);
    const tab = browser();
    await tab.auth("login", { email, password });
    return { email, password, tab, ...await userClient(email, password) };
  }
  const owner = await newActor("owner");
  const outsider = await newActor("outsider");
  const guest = browser();
  async function create(actor, overrides = {}) {
    const requestId = randomUUID();
    const result = await actor.tab.save("/api/workspaces", "POST", {
      ...businessB, contactEmail: "", requestId, industry: "Home cleaning", countryCode: "US", ...overrides,
    });
    if (result.status === 201) workspaces.push(requestId);
    return result;
  }

  let id, otherId;
  await t.test("F33-31–39 validates the new-workspace market and country-specific time zone at API and database boundaries", async () => {
    assert.equal((await create(owner, { countryCode: "DE", locale: "de-DE", timeZone: "Europe/Berlin", currency: "EUR" })).status, 400);
    assert.equal((await create(owner, { countryCode: "EU" })).status, 400);
    assert.equal((await create(owner, { countryCode: "AU" })).status, 400);
    const denied = await owner.client.rpc("create_workspace", {
      p_id: randomUUID(), p_name: "Fictional market", p_contact_email: "", p_locale: "fr-FR", p_time_zone: "Europe/Paris",
      p_currency: "EUR", p_brand_color: "#225642", p_industry: "Cleaning", p_country_code: "FR", p_website_url: "",
    });
    assert.equal(denied.error?.code, "23514");
    const legacyDenied = await owner.client.rpc("create_initial_workspace", {
      p_name: "Fictional market", p_contact_email: "", p_locale: "fr-FR", p_time_zone: "Europe/Paris",
      p_currency: "EUR", p_brand_color: "#225642",
    });
    assert.equal(legacyDenied.error?.code, "23514");
    const approved = await create(owner);
    assert.equal(approved.status, 201);
    id = (await approved.json()).id;
    const australia = await create(outsider, { countryCode: "AU", locale: "en-AU", timeZone: "Australia/Adelaide", currency: "AUD" });
    assert.equal(australia.status, 201);
    otherId = (await australia.json()).id;
    assert.equal((await owner.client.from("workspaces").update({ country_code: "FR", time_zone: "Europe/Paris" }).eq("id", id)).error?.code, "23514");
    assert.equal((await outsider.tab.request(`/api/workspaces/${id}`)).status, 404);
    // Reproduce a grandfathered row in the isolated test database.
    localSql(`begin; set local session_replication_role = replica;
      update public.workspaces set country_code = 'FR', time_zone = 'Europe/Paris' where id = '${otherId}'; commit;`);
    const preserved = await outsider.tab.save(`/api/workspaces/${otherId}`, "PATCH", {
      ...businessB, name: "Fictional existing European business", contactEmail: "", countryCode: "FR",
      timeZone: "Europe/Paris", currency: "EUR", locale: "fr-FR",
    });
    assert.equal(preserved.status, 200);
    assert.equal((await preserved.json()).countryCode, "FR");
  });

  const path = `/api/workspaces/${id}`;
  const forms = path + "/forms";
  const created = await owner.tab.save(forms, "POST", { action: "create", template: "cleaning" });
  assert.equal(created.status, 201);
  const { id: form } = await created.json();
  const draft = path + "/draft?form=" + form;
  const { slug } = (await (await owner.tab.request(forms)).json()).find((entry) => entry.id === form);
  const url = `/api/public-quotes/${slug}/enquiries`;
  // This legacy custom fixture replaces the template fields and their linked presets.
  const { configuration: { conditions: _templateConditions, ...original } } = await (await owner.tab.request(draft)).json();
  const configuration = { ...original, fields: [
    { id: "bedrooms", kind: "quantity", label: "Bedrooms", required: true, rate: 2500, options: [],
      settings: { preset: "quantity", minimum: 0, maximum: 10000, defaultValue: "1" } },
    { id: "additions", kind: "multi", label: "Additional services", required: false, rate: 0, settings: { preset: "services", maximumChoices: 2, presentation: "cards" },
      options: [{ id: "oven", label: "Oven care", cents: 3000 }, { id: "historic", label: "Hidden extra", cents: 85000, disabled: true }] },
    { id: "instructions", kind: "content", label: "<img src=x onerror=alert(1)>", required: false, rate: 0, options: [], settings: { preset: "instructions" } },
    { id: "request", kind: "text", label: "Preferred appointment", required: true, rate: 0, options: [], settings: { preset: "dateTime" } },
    { id: "notes", kind: "text", label: "Additional notes", required: false, rate: 0, options: [], settings: { preset: "longText", textLimit: 550 } },
    { id: "blocked", kind: "checkbox", label: "Withheld service", required: false, rate: 84000, options: [], settings: { preset: "checkbox", disabled: true } },
  ], pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 } };
  configuration.fields[1].settings.maximumChoices = 1;
  const save = (revision, next = configuration) => owner.tab.save(draft, "PUT", { revision, configuration: next });
  const publish = (lastVersion, revision) => owner.tab.save(forms, "POST", {
    action: "publish", form, lastVersion, publishedVersion: lastVersion || null, revision, pricingChecked: true,
  });
  const answers = { bedrooms: "3", additions: '["oven"]', request: "2026-11-01T03:15", notes: "Fictional\n" + "x".repeat(420) };
  const submission = (version, values = answers) => ({
    version, submissionKey: randomUUID(), name: "Fictional Customer", email: "field-enquiry@example.com", answers: values, consent: true, website: "",
  });
  let historicalReceipt;

  await t.test("F33-24–29 persists ordered fields with tenant and Member protection and public safe rendering", async () => {
    const unsafe = structuredClone(configuration);
    unsafe.fields[1].options[0].image = "https://example.com/tracker.png";
    assert.equal((await save(1, unsafe)).status, 400);
    assert.equal((await save(1)).status, 200);
    assert.equal((await outsider.tab.request(draft)).status, 404);
    assert.equal((await outsider.tab.request(`/api/workspaces/${otherId}/draft?form=${form}`)).status, 404);
    assert.deepEqual((await outsider.client.from("workspace_quote_drafts").select("configuration").eq("workspace_id", id)).data, []);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${id}','${outsider.userId}','member');`);
    assert.equal((await outsider.tab.save(draft, "PUT", { revision: 2, configuration })).status, 403);
    await owner.tab.auth("login", { email: owner.email, password: owner.password });
    assert.deepEqual((await (await owner.tab.request(draft)).json()).configuration, configuration);
    assert.equal((await publish(0, 2)).status, 200);
    for (const path of ["/quote/", "/embed/"]) {
      const publicPage = await guest.request(path + slug);
      assert.equal(publicPage.status, 200);
      const html = await publicPage.text();
      assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
      assert.doesNotMatch(html, /<img src=x onerror|Withheld service|Hidden extra/);
    }
  });

  await t.test("F33-06–15 submits independently verified amounts, answers and dates while rejecting forged values", async () => {
    for (const overrides of [
      { bedrooms: "0.125" }, { additions: '["historic"]' }, { additions: '["oven","oven"]' },
      { request: "2026-03-08T02:30" }, { request: "2026-11-01T01:30" }, { invented: true }, { blocked: true },
    ]) assert.equal((await guest.save(url, "POST", submission(1, { ...answers, ...overrides }))).status, 422);
    const sent = await guest.save(url, "POST", submission(1));
    assert.equal(sent.status, 201);
    historicalReceipt = (await sent.json()).receipt;
    assert.equal(historicalReceipt.totalCents, 10500);
    const stored = (await (await owner.tab.request(path + "/enquiries")).json()).enquiries.find(({ reference }) => reference === historicalReceipt.reference);
    assert.deepEqual(stored.answers.map(({ fieldId }) => fieldId), ["bedrooms", "additions", "request", "notes"]);
    assert.equal(stored.answers[1].displayValue, "Oven care");
    assert.equal(stored.answers[2].value, "2026-11-01T08:15:00.000Z");
    assert.equal(stored.answers[3].value, answers.notes);

    const changed = structuredClone(configuration);
    changed.fields[1].options[0].label = "Updated oven service";
    changed.fields[1].options[0].cents = 5000;
    assert.equal((await save(2, changed)).status, 200);
    assert.match(await (await guest.request("/quote/" + slug)).text(), /Oven care/);
    assert.equal((await owner.tab.save(path, "PATCH", { ...businessB, contactEmail: "", countryCode: "IN", timeZone: "Asia/Kolkata", locale: "en-IN", currency: "INR" })).status, 200);
    assert.equal((await publish(1, 3)).status, 200);
    assert.equal((await guest.save(url, "POST", submission(1))).status, 409);
    const current = await guest.save(url, "POST", submission(2));
    assert.equal(current.status, 201);
    assert.equal((await current.json()).receipt.totalCents, 12500);
    const saved = (await (await owner.tab.request(path + "/enquiries")).json()).enquiries;
    assert.equal(saved.find(({ reference }) => reference === historicalReceipt.reference).answers[1].displayValue, "Oven care");
    assert.ok(saved.every((entry) => entry.currency === "USD" && entry.answers[2].value === "2026-11-01T08:15:00.000Z"));
  });

  await t.test("F33-21–23 persists PC28 previews and requires an approved premium policy on publication", async () => {
    const current = (await (await owner.tab.request(draft)).json()).configuration;
    const rule = { id: "rooms", name: "Measured rooms", capability: "PC28", revision: 1, enabled: true,
      taxable: true, min: 1, max: 2, inputUnit: "ft", rateUnit: "ft", rate: 200 };
    const premiumDraft = { ...current, pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0,
      rules: [], taxes: [], deposit: 0, tip: null, library: { version: 1, rules: [rule] } } };
    assert.equal((await save(3, premiumDraft)).status, 200);
    const policy = (version, premium) => localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${industry}','test',${version},${premium},array['PC02','PC06','PC28'],'Synthetic test policy');`);
    policy(1, false);
    localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${id}','${industry}','test','Synthetic test only');`);
    const denied = await publish(2, 4);
    assert.equal(denied.status, 403);
    assert.match((await denied.json()).error, /premium policy/);
    assert.deepEqual((await (await owner.tab.request(draft)).json()).configuration.pricingModel.library.rules, [rule]);
    policy(2, true);
    assert.equal((await publish(2, 4)).status, 200);
    const row = { id: "one", length: "10", width: "12" };
    const badGroup = { ...answers, "__group-rooms": JSON.stringify([row, row]) };
    assert.equal((await guest.save(url, "POST", submission(3, badGroup))).status, 422);
    const result = await guest.save(url, "POST", submission(3, { ...answers, "__group-rooms": JSON.stringify([row]) }));
    assert.equal(result.status, 201);
    assert.equal((await result.json()).receipt.totalCents, 36500);
  });
});

test("Phase 3.4 dynamic builder, sample handoff and Agency access", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  const industry = "builder-fixture-" + nonce;
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  const count = (event) => Number(localSql(`select coalesce((select event_count from public.product_funnel_counts
    where day = (current_timestamp at time zone 'UTC')::date and event = '${event}'),0);`));
  const owner = browser();
  const outsider = browser();
  const email = `builder-owner-${nonce}@example.com`;
  const password = "P-" + randomUUID();
  const guestEmail = `builder-outsider-${nonce}@example.com`;
  const guestPassword = "P-" + randomUUID();
  let id, form, draft, guestWorkspace, replay, ownerId;

  await t.test("F34-41–53 anonymous preview is bounded and transfers through verified signup only", async () => {
    assert.equal((await owner.request("/sample")).status, 200);
    const priorSamples = count("sample");
    const priorLeads = count("enquiry");
    assert.equal((await owner.save("/api/sample", "POST", { event: "sample" })).status, 204);
    assert.equal((await owner.save("/api/sample", "POST", { event: "sample" })).status, 204);
    assert.equal(count("sample"), priorSamples + 1);
    assert.equal(count("enquiry"), priorLeads);
    const preserved = { template: "cleaning", country: "GB", timeZone: "Europe/London", business: "Fictional Builder Workshop", base: 7000, colour: "#305341" };
    assert.equal((await owner.save("/api/sample", "POST", { ...preserved, plan: "agency" })).status, 400);
    const response = await owner.save("/api/sample", "POST", preserved);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).next, "/signup?next=%2Fapp%2Fsample");
    assert.match(response.headers.getSetCookie().join(","), /HttpOnly/i);
    assert.equal(location(await owner.request("/app/sample")).pathname, "/login");
    const beforeSignup = count("signup");
    const registration = await owner.auth("signup", { email, password, next: "/app/sample" });
    assert.equal(location(registration).searchParams.get("notice"), "check-email");
    const sealed = registration.headers.getSetCookie().map((cookie) => cookie.split(";")[0])
      .find((cookie) => cookie.startsWith("instantquote-sample="))?.split("=")[1];
    assert.ok(sealed);
    const other = await service.auth.admin.createUser({ email: guestEmail, password: guestPassword, email_confirm: true,
      user_metadata: { instantquote_founder: true, plan: "agency" } });
    assert.equal(other.error, null);
    users.push(other.data.user.id);
    const wrong = owner.copy();
    await wrong.auth("login", { email: guestEmail, password: guestPassword, next: "/app/sample" });
    assert.doesNotMatch(await (await wrong.request("/app/sample")).text(), /Fictional Builder Workshop/);
    const link = await mailbox(email, "email");
    assert.equal(location(await owner.request(link.href)).pathname, "/app/sample");
    assert.equal(count("signup"), beforeSignup + 1);
    ownerId = (await userClient(email, password)).userId;
    users.push(ownerId);
    assert.match(await (await owner.request("/app/sample")).text(), /Fictional Builder Workshop/);
    const tampered = (sealed[0] === "A" ? "B" : "A") + sealed.slice(1);
    const forged = browser([["instantquote-sample", tampered]]);
    await forged.auth("login", { email, password, next: "/app/sample" });
    assert.match(await (await forged.request("/app/sample")).text(), /No saved sample/);

    async function createWorkspace(tab, values) {
      const requestId = randomUUID();
      const response = await tab.save("/api/workspaces", "POST", { ...businessA, ...values, requestId, industry: "Home cleaning", countryCode: "GB" });
      assert.equal(response.status, 201);
      workspaces.push(requestId);
      return requestId;
    }
    id = await createWorkspace(owner, { name: preserved.business, contactEmail: "" });
    await outsider.auth("login", { email: guestEmail, password: guestPassword });
    guestWorkspace = await createWorkspace(outsider, { name: "Fictional other workspace", contactEmail: "" });
    assert.equal((await owner.save(`/api/workspaces/${guestWorkspace}/sample`, "POST", {})).status, 404);
    assert.equal((await wrong.save(`/api/workspaces/${guestWorkspace}/sample`, "POST", {})).status, 404);
    const samplePath = `/api/workspaces/${id}/sample`;
    replay = owner.copy();
    const imported = await owner.save(samplePath, "POST", {});
    assert.equal(imported.status, 201);
    form = (await imported.json()).id;
    assert.equal((await owner.save(samplePath, "POST", {})).status, 404);
    assert.equal((await (await replay.save(samplePath, "POST", {})).json()).id, form);
    draft = `/api/workspaces/${id}/draft?form=${form}`;
    const saved = (await (await owner.request(draft)).json()).configuration;
    assert.equal(saved.pricing.base, 7000);
    assert.equal(saved.currencyOverride, "GBP");
    assert.equal(saved.appearance.primary, "#305341");
    assert.equal(saved.fieldRegion.timeZone, "Europe/London");
    assert.equal(count("enquiry"), priorLeads);
  });

  const base = `/api/workspaces/${id}`;
  const forms = base + "/forms";
  const original = (await (await owner.request(draft)).json()).configuration;
  const conditional = { ...original, fields: [...original.fields,
    { id: "follow-up", label: "Special instructions", kind: "text", rate: 0, required: false, options: [], when: { field: "oven", equals: true } }],
    experience: { layout: "steps", confirmation: "Thanks for your request.", marketingOptIn: true, validityDays: 30, formalTerms: "Fictional private terms" },
    pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, deposit: 0, tip: null, rules: [], taxes: [] } };
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  function assign(plan, premium) {
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${industry}','${plan}',1,${premium},array[${capabilities}],'Synthetic test only');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${id}','${industry}','${plan}','Synthetic test only');`);
  }
  let policyToken;
  await t.test("F34-01–11/F34-27–38 supports independent drafts and enforces Agency authoring on the server", async () => {
    const blank = await owner.save(forms, "POST", { action: "create", template: "blank" });
    assert.equal(blank.status, 201);
    const copied = await owner.save(forms, "POST", { action: "duplicate", form });
    assert.equal(copied.status, 201);
    assert.notEqual((await copied.json()).id, form);
    assert.equal((await outsider.save(`/api/workspaces/${guestWorkspace}/forms`, "POST", { action: "duplicate", form })).status, 404);
    for (const plan of ["free", "starter", "growth"]) {
      assign(plan, plan !== "free");
      assert.equal((await owner.save(draft, "PUT", { revision: 1, configuration: conditional })).status, 403);
    }
    const founder = await service.auth.admin.updateUserById(ownerId, { app_metadata: { instantquote_founder: true } });
    assert.equal(founder.error, null);
    assert.equal((await owner.save(draft, "PUT", { revision: 1, configuration: conditional })).status, 403, "Founder authoring requires a verified MFA session");
    assign("agency", true);
    assert.equal((await owner.save(draft, "PUT", { revision: 1, configuration: conditional })).status, 200);
    policyToken = (await service.rpc("workspace_pricing_policy", { p_workspace_id: id })).data.token;
    assert.equal((await outsider.save(draft, "PUT", { revision: 2, configuration: conditional })).status, 404);
    const claimant = await userClient(guestEmail, guestPassword);
    assert.ok((await claimant.client.rpc("save_condition_quote_draft", {
      p_workspace_id: id, p_actor_id: ownerId, p_form_id: form, p_revision: 2, p_configuration: conditional, p_policy_token: policyToken,
    })).error);
  });

  await t.test("F34-16–26/F34-32/F34-52 verifies isolated pricing tests, real publishing and privacy-safe funnel events", async () => {
    const answers = { rooms: "3", service: "regular", oven: false };
    const before = count("enquiry");
    const check = await owner.save(base + "/quote-setup", "POST", { action: "pricing", form, version: 2, answers });
    assert.equal(check.status, 200);
    assert.equal((await check.json()).estimate.totalCents, 14500);
    assert.equal(count("enquiry"), before);
    const priorPublications = count("publish");
    assert.equal((await owner.save(forms, "POST", {
      action: "publish", form, lastVersion: 0, publishedVersion: null, revision: 2, pricingChecked: true,
    })).status, 200);
    assert.equal(count("publish"), priorPublications + 1);
    const { slug } = (await (await owner.request(forms)).json()).find((entry) => entry.id === form);
    const guest = browser();
    const published = await (await guest.request("/quote/" + slug)).text();
    assert.match(published, /aria-current="step"[^>]*>[^]*?Your quotation[^]*?Your details[^]*?Confirmation/);
    assert.doesNotMatch(published, /Fictional private terms/);
    const enquiry = await guest.save(`/api/public-quotes/${slug}/enquiries`, "POST", {
      version: 1, submissionKey: randomUUID(), answers, name: "Fictional Visitor", email: "builder-visitor@example.com", consent: true, marketingConsent: true,
    });
    assert.equal(enquiry.status, 201);
    const receipt = (await enquiry.json()).receipt;
    assert.equal(receipt.totalCents, 14500);
    assert.equal(count("enquiry"), before + 1);
    const stored = (await (await owner.request(base + "/enquiries")).json()).enquiries[0];
    assert.equal(stored.answers.find(({ fieldId }) => fieldId === "__marketing").value, true);
    const terms = (await (await owner.request(base + "/enquiries/" + receipt.reference + "/quotation")).json()).defaults;
    assert.equal(terms.terms, "Fictional private terms");
    const priorIntegration = count("integration");
    assert.equal((await owner.save(base + "/quote-setup", "POST", { action: "share", form, version: 1 })).status, 200);
    assert.equal(count("integration"), priorIntegration);
    const visit = { version: 1, visitId: randomUUID(), estimated: false, embedded: true };
    const traffic = () => guest.request(`/api/public-quotes/${slug}/traffic`, {
      method: "POST", headers: { "Content-Type": "application/json", Referer: app + "/embed/" + slug }, body: JSON.stringify(visit),
    });
    assert.equal((await traffic()).status, 204);
    assert.equal((await traffic()).status, 204);
    assert.equal(count("integration"), priorIntegration + 1);
    assert.ok((await anonymousClient().from("product_funnel_counts").select("event_count")).error);

    localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${id}','${industry}','growth','Synthetic downgrade');`);
    const stale = await service.rpc("save_condition_quote_draft", {
      p_workspace_id: id, p_actor_id: ownerId, p_form_id: form, p_revision: 2, p_configuration: conditional, p_policy_token: policyToken,
    });
    assert.equal(stale.data, "policy-conflict");
    assert.equal((await owner.save(draft, "PUT", { revision: 2, configuration: { ...conditional, title: "Fictional edit retaining condition" } })).status, 200);
    assert.equal((await guest.request("/quote/" + slug)).status, 200);
  });
});

test("Phase 3.5 conditions, plans and immutable outcomes", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const usedUsers = [];
  const usedWorkspaces = [];
  const industry = "condition-fixture-" + nonce;
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  t.after(async () => {
    for (const id of usedWorkspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of usedUsers) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  function assign(workspace, plan) {
    localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${workspace}','${industry}','${plan}','Synthetic condition assignment');`);
  }
  for (const plan of ["free", "starter", "growth", "agency"]) {
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${industry}','${plan}',1,${plan !== "free"},array[${capabilities}],'Synthetic Phase 3.5 test');`);
  }

  async function actor(tag, plan, founder = false) {
    const email = `conditions-${tag}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true,
      ...(founder ? { app_metadata: { instantquote_founder: true } } : { user_metadata: { plan: "agency", instantquote_founder: true } }),
    });
    assert.equal(account.error, null);
    const userId = account.data.user.id;
    usedUsers.push(userId);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const id = randomUUID();
    const workspace = await tab.save("/api/workspaces", "POST", {
      ...businessB, requestId: id, countryCode: "US", industry: "Home cleaning", name: "Fictional Conditions " + tag, contactEmail: "",
    });
    assert.equal(workspace.status, 201);
    usedWorkspaces.push(id);
    assign(id, plan);
    return { userId, id, tab, email, password, path: `/api/workspaces/${id}` };
  }
  async function create(owner, template) {
    const response = await owner.tab.save(owner.path + "/forms", "POST", { action: "create", template });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    const draft = owner.path + "/draft?form=" + id;
    return { id, draft, ...(await (await owner.tab.request(draft)).json()) };
  }

  const free = await actor("free", "free");
  const starter = await actor("starter", "starter");
  const growth = await actor("growth", "growth");
  const agency = await actor("agency", "agency");
  const founder = await actor("founder", "free", true);
  const secondClient = await actor("second-client", "agency");
  const regular = await create(free, "cleaning");
  const form = await create(agency, "blank");
  const otherForm = await create(secondClient, "blank");

  const customRule = (id, when, then) => ({ id, name: id, when, then });
  const eq = (field, value) => ({ field, operator: "eq", value });
  const inputField = (id, label, kind, options = []) => ({ id, label, kind, required: false, rate: 0,
    options: options.map((id) => ({ id, label: id, cents: 0 })) });
  const delivery = eq("method", "delivery");
  const configuration = {
    ...form.configuration, title: "Fictional delivery estimate",
    fields: [inputField("method", "Fulfilment", "select", ["pickup","delivery"]),
      inputField("size", "Area", "quantity"), inputField("mode", "Handling", "select", ["standard","review","range"]),
      { ...inputField("details", "Delivery details", "content"), settings: { preset: "heading" } },
      { ...inputField("address", "Delivery address", "text"), settings: { preset: "address", informationOnly: true } },
      { ...inputField("finish", "Delivery option", "select", ["standard","priority"]), required: false }],
    pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
    pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, taxes: [], tip: null, deposit: 0,
      rules: [{ id: "transport", name: "Delivery fee", mode: "fixed", direction: "charge", value: 3000, taxable: true }] },
    conditions: { version: 1, rules: [
      customRule("show-details", delivery, { action: "show", target: "details" }),
      customRule("require-address", delivery, { action: "require", target: "address" }),
      customRule("priority-only", eq("mode","review"), { action: "filter", target: "finish", options: ["priority"] }),
      { ...customRule("delivery-charge", delivery, { action: "enable", target: "transport" }), name: "Fictional private staff rule title" },
      customRule("apply-once", { match: "all", terms: [delivery, eq("mode","standard")] }, { action: "enable", target: "transport" }),
      customRule("manual-scope", { match: "all", terms: [eq("mode","review"), { match: "any", terms: [
        { field: "size", operator: "gte", value: "50" }, delivery,
      ] }] }, { action: "outcome", outcome: "manual" }),
      customRule("range", eq("mode","range"), { action: "outcome", outcome: "range", allowance: 5000 }),
      customRule("customer-notice", eq("mode","review"), { action: "message", text: "We will check the service area first." }),
    ] },
    automaticIssuance: { validityDays: 30, terms: "Fictional conditional quotation terms", acceptanceEnabled: false, maxTotalCents: 20000 },
  };
  const save = (owner, record, next, revision = record.revision) => owner.tab.save(record.draft, "PUT", { configuration: next, revision });
  const publish = (owner, record, previous, revision) => owner.tab.save(owner.path + "/forms", "POST", {
    action: "publish", form: record.id, lastVersion: previous, publishedVersion: previous || null, revision, pricingChecked: true,
  });
  const slug = async (owner, record) => (await (await owner.tab.request(owner.path + "/forms")).json()).find(({ id }) => id === record.id).slug;
  const guest = browser();

  await t.test("F35-02/F35-17–20/F35-39–47 · Free, Starter and Growth use templates and cannot author compound rules", async () => {
    assert.equal(regular.configuration.conditions.template.followUps, true);
    const preset = { ...regular.configuration, conditions: { ...regular.configuration.conditions,
      template: { ...regular.configuration.conditions.template, reviewAbove: 4000 } } };
    assert.equal((await save(free, regular, preset)).status, 200);
    assert.equal((await publish(free, regular, 0, 2)).status, 200);
    const freeSlug = await slug(free, regular);
    const reviewing = await guest.save(`/api/public-quotes/${freeSlug}/enquiries`, "POST", {
      version: 1, name: "Fictional Free customer", email: "conditions-free-visitor@example.com", submissionKey: randomUUID(),
      consent: true, answers: { rooms: "5", service: "regular", oven: false },
    });
    assert.equal(reviewing.status, 201);
    assert.equal((await reviewing.json()).receipt.estimate.outcome, "manual");
    for (const owner of [free,starter,growth]) {
      const blank = await create(owner, "blank");
      assert.equal((await save(owner, blank, configuration)).status, 403);
      const page = await owner.tab.request("/app/builder?form=" + blank.id);
      assert.equal(page.status, 200);
      assert.doesNotMatch(await page.text(), />Conditions<\/button>/);
    }
  });

  await t.test("F35-03/F35-24–31/F35-42–46 · Agency and founders need workspace roles and verified policy", async () => {
    assert.equal((await agency.tab.request(otherForm.draft)).status, 404);
    assert.equal((await agency.tab.save(secondClient.path + "/active", "POST", {})).status, 404);
    assert.equal((await save(secondClient, form, configuration)).status, 404);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${agency.id}','${growth.userId}','member'), ('${secondClient.id}','${agency.userId}','admin');`);
    assert.equal((await save(growth, form, configuration)).status, 403);
    assert.equal((await agency.tab.save(secondClient.path + "/active", "POST", {})).status, 200);
    assert.equal((await agency.tab.request("/app/builder?form=" + form.id)).status, 404);
    assert.equal((await save(agency, otherForm, { ...configuration, title: "Second client estimate" })).status, 200);
    assert.equal((await agency.tab.save(agency.path + "/active", "POST", {})).status, 200);
    const invalid = { ...configuration, conditions: { version: 1, rules: [
      customRule("self-loop", eq("method","pickup"), { action: "hide", target: "method" }),
    ] } };
    const rejected = await save(agency, form, invalid);
    assert.equal(rejected.status, 422);
    assert.match((await rejected.json()).error, /form a loop/);
    assert.equal((await save(agency, form, configuration)).status, 200);

    const own = await create(founder, "blank");
    assert.equal((await save(founder, own, configuration)).status, 403);
    const jar = new Map();
    const authenticatedFounder = createServerClient(api, publishable, {
      cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (entries) => entries.forEach(({ name, value }) => jar.set(name, value)) },
    });
    assert.equal((await authenticatedFounder.auth.signInWithPassword({ email: founder.email, password: founder.password })).error, null);
    const factor = await authenticatedFounder.auth.mfa.enroll({ factorType: "totp", friendlyName: "Fictional test authenticator" });
    assert.equal(factor.error?.code, undefined);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...factor.data.totp.secret].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const hash = createHmac("sha1", key).update(counter).digest();
    const code = ((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
    const challenged = await authenticatedFounder.auth.mfa.challengeAndVerify({ factorId: factor.data.id, code });
    assert.equal(challenged.error?.code, undefined);
    assert.equal((await authenticatedFounder.auth.getClaims()).data.claims.aal, "aal2");
    const founderTab = browser([...jar]);
    assert.equal((await save({ ...founder, tab: founderTab }, own, configuration)).status, 200);
    assert.equal((await save({ ...founder, tab: founderTab }, form, configuration)).status, 404);
  });

  await t.test("F35-09–14/F35-21–33/F35-48 · scoped pricing, persistence, review and history agree", async () => {
    const published = await publish(agency, form, 0, 2);
    assert.equal(published.status, 200);
    const formSlug = await slug(agency, form);
    const endpoint = `/api/public-quotes/${formSlug}/enquiries`;
    const page = await (await guest.request("/quote/" + formSlug)).text();
    assert.doesNotMatch(page, /Fictional private staff rule title/);
    const submit = (answers, version = 1) => guest.save(endpoint, "POST", {
      version, name: "Fictional conditions enquiry", email: "conditions-customer@example.com",
      submissionKey: randomUUID(), consent: true, answers,
    });
    assert.equal((await submit({ method: "pickup", size: "2", mode: "standard", address: "Hidden fiction" })).status, 422);
    assert.equal((await submit({ method: "delivery", size: "2", mode: "standard" })).status, 422);
    assert.equal((await submit({ method: "delivery", size: "52", mode: "review", address: "123 Fictional Lane", finish: "standard" })).status, 422);
    const delivery = await submit({ method: "delivery", size: "2", mode: "standard", address: "123 Fictional Lane" });
    assert.equal(delivery.status, 201);
    const exact = (await delivery.json()).receipt;
    assert.equal(exact.totalCents, 13000);
    assert.ok(exact.formalQuotationUrl);
    const exactPath = agency.path + "/enquiries/" + exact.reference + "/quotation";
    const issued = (await (await agency.tab.request(exactPath)).json()).quotation;
    assert.equal(issued.totalCents, 13000);
    const manual = await submit({ method: "pickup", size: "50", mode: "review" });
    assert.equal(manual.status, 201);
    assert.deepEqual((await manual.json()).receipt.estimate, { outcome: "manual", conditionVersion: 1 });
    const range = await submit({ method: "pickup", size: "2", mode: "range" });
    assert.equal(range.status, 201);
    const ranged = (await range.json()).receipt;
    assert.equal(ranged.totalCents, 10000);
    assert.equal(ranged.estimate.upperCents, 15000);
    assert.equal(ranged.formalQuotationUrl, undefined);
    const list = (await (await agency.tab.request(agency.path + "/enquiries")).json()).enquiries;
    assert.ok(!list.find((row) => row.reference === ranged.reference).answers.some(({ fieldId }) => fieldId === "address"));
    const changed = { ...configuration, conditions: { ...configuration.conditions, rules: configuration.conditions.rules.map((rule) =>
      rule.id === "range" ? { ...rule, then: { ...rule.then, allowance: 6000 } } : rule) } };
    assign(agency.id, "growth");
    assert.equal((await save(agency, form, changed, 2)).status, 403);
    assert.equal((await save(agency, form, { ...configuration, conditions: { version: 1, rules: [] } }, 2)).status, 403);
    assert.deepEqual((await (await agency.tab.request(form.draft)).json()).configuration.conditions, configuration.conditions);
    assert.equal((await guest.request("/quote/" + formSlug)).status, 200);
    assign(agency.id, "agency");
    assert.equal((await save(agency, form, changed, 2)).status, 200);
    assert.equal((await publish(agency, form, 1, 3)).status, 200);
    assert.equal((await submit({ method: "pickup", size: "2", mode: "standard" })).status, 409);
    assert.deepEqual((await (await agency.tab.request(exactPath)).json()).quotation, issued);
  });
});

test("Phase 3.6 Home Cleaning template", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const accounts = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of accounts) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function owner(tag) {
    const email = `home-cleaning-${tag}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    accounts.push(account.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const workspace = randomUUID();
    const created = await tab.save("/api/workspaces", "POST", {
      ...businessB, requestId: workspace, countryCode: "US", industry: "Home cleaning", contactEmail: "",
      name: "Fictional Cleaning " + tag,
    });
    assert.equal(created.status, 201);
    workspaces.push(workspace);
    return { tab, path: "/api/workspaces/" + workspace };
  }

  const { tab, path } = await owner("studio");
  const outsider = await owner("other-studio");
  const create = (template) => tab.save(path + "/forms", "POST", { action: "create", template });
  const template = "TPL-CLN-001";
  assert.equal((await create("TPL-CLN-002")).status, 201);
  const created = await create(template);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const draftPath = path + "/draft?form=" + id;
  const saved = await (await tab.request(draftPath)).json();
  assert.equal(saved.configuration.industry, template);
  assert.equal(saved.configuration.pricingModel.outcome, "exact");
  assert.equal(saved.configuration.pricingModel.rules[0].value, 1500);
  assert.equal((await outsider.tab.request(draftPath)).status, 404);
  assert.equal((await tab.save(path + "/forms", "POST", { action: "duplicate", form: id })).status, 201);
  const legacy = await create("cleaning");
  assert.equal(legacy.status, 201);
  assert.equal((await (await tab.request(path + "/draft?form=" + (await legacy.json()).id)).json()).configuration.fields[0].id, "rooms");

  const publish = { action: "publish", form: id, lastVersion: 0, publishedVersion: null, revision: saved.revision };
  assert.equal((await tab.save(path + "/forms", "POST", publish)).status, 400);
  assert.equal((await tab.save(path + "/forms", "POST", { ...publish, pricingChecked: true })).status, 200);
  const { slug } = (await (await tab.request(path + "/forms")).json()).find((entry) => entry.id === id);
  const guest = browser();
  const answers = { bedrooms: "3", bathrooms: "2", cleaning_type: "deep", frequency: "weekly", window_cleaning: true };
  const send = (answers) => guest.save(`/api/public-quotes/${slug}/enquiries`, "POST", {
    version: 1, submissionKey: randomUUID(), name: "Fictional Cleaning Customer", email: "home-cleaning-customer@example.com",
    answers, consent: true,
  });
  assert.equal((await send({ ...answers, oven_details: "Fictional hidden note" })).status, 422);
  assert.equal((await send({ ...answers, frequency: "forged" })).status, 422);
  const accepted = await send(answers);
  assert.equal(accepted.status, 201);
  assert.equal((await accepted.json()).receipt.totalCents, 21250);

  const draft = { ...saved.configuration, pricing: { ...saved.configuration.pricing, base: 6500 } };
  assert.equal((await tab.save(draftPath, "PUT", { revision: saved.revision, configuration: draft })).status, 200);
  const unchanged = await send({ ...answers, frequency: "one_time" });
  assert.equal(unchanged.status, 201);
  assert.equal((await unchanged.json()).receipt.totalCents, 25000);
});

test("Phase 3.6 catalogue defaults and reset", async (t) => {
  const admin = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  const industry = "catalogue-fixture-" + nonce;
  const allowed = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of users) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  });

  const scenarios = [
    { plan: "free", template: "TPL-EVT-001", price: 199900, outcome: "exact",
      answers: { package: "wedding", "wedding-hours": "2", "wedding-album": true } },
    { plan: "starter", template: "TPL-MOVC-001", price: 23000, upper: 31000, outcome: "range",
      answers: { rooms: "3", condition: "empty", area: "950" } },
    { plan: "growth", template: "TPL-DEL-001", price: 4500, outcome: "exact",
      answers: { distance: "10", weight: "5", stops: "0" } },
    { plan: "agency", template: "TPL-PEST-001", price: null, outcome: "manual",
      answers: { pest: "insects", area: "900", frequency: "once" } },
  ];
  const owners = [];
  for (const scenario of scenarios) {
    const { plan, template } = scenario;
    const email = `catalogue-${plan}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    users.push(account.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const workspace = randomUUID();
    const created = await tab.save("/api/workspaces", "POST", {
      ...businessB, requestId: workspace, name: "Fictional Catalogue " + plan, countryCode: "US", industry: "Services", contactEmail: "",
    });
    assert.equal(created.status, 201);
    workspaces.push(workspace);
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,allowed_templates,decision_reference)
      values ('${industry}','${plan}',1,${plan !== "free"},array[${allowed}],array['${template}'],'Synthetic catalogue test');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${workspace}','${industry}','${plan}','Synthetic catalogue test');`);
    owners.push({ tab, workspace, userId: account.data.user.id, path: "/api/workspaces/" + workspace, scenario });
  }
  async function form(owner, template) {
    const { tab, path } = owner;
    const forms = path + "/forms";
    const result = await tab.save(forms, "POST", { action: "create", template });
    assert.equal(result.status, 201);
    const { id } = await result.json();
    const draftPath = path + "/draft?form=" + id;
    return { id, draftPath, forms, saved: await (await tab.request(draftPath)).json(),
      slug: (await (await tab.request(forms)).json()).find((entry) => entry.id === id).slug };
  }
  function publish(owner, selected, revision = selected.saved.revision) {
    return owner.tab.save(selected.forms, "POST", {
      action: "publish", form: selected.id, revision, lastVersion: 0, publishedVersion: null, pricingChecked: true,
    });
  }
  const send = (slug, answers) => browser().save(`/api/public-quotes/${slug}/enquiries`, "POST", {
    version: 1, submissionKey: randomUUID(), name: "Fictional Catalogue Customer",
    email: "catalogue-enquiry@example.com", consent: true, answers,
  });

  const checked = [];
  for (const owner of owners) {
    const selected = await form(owner, owner.scenario.template);
    checked.push(selected);
    await t.test("F36-06/F36-27 · `" + owner.scenario.plan + "` shares the catalogue with authoritative prices", async () => {
      const published = await publish(owner, selected);
      assert.equal(published.status, 200, JSON.stringify(await published.json()));
      const request = await send(selected.slug, owner.scenario.answers);
      assert.equal(request.status, 201, JSON.stringify(await request.clone().json()));
      const { receipt } = await request.json();
      assert.equal(receipt.totalCents, owner.scenario.price);
      assert.equal(receipt.estimate.outcome, owner.scenario.outcome);
      assert.equal(receipt.estimate.upperCents, owner.scenario.upper);
    });
  }

  await t.test("F36-18/F36-19/F36-24/F36-34 · reset requires consent, uses template origin and preserves the live version", async () => {
    const [free, starter] = owners;
    const selected = checked[0];
    const request = (actor, body) => actor.tab.save(selected.forms, "POST", { action: "reset-defaults", form: selected.id, ...body });
    assert.equal((await request(starter, { revision: 1, confirmed: true })).status, 404);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${free.workspace}','${starter.userId}','member');`);
    assert.equal((await request(starter, { revision: 1, confirmed: true })).status, 403);
    assert.equal((await request(free, { revision: 1 })).status, 400);
    assert.equal((await send(selected.slug, { ...free.scenario.answers, hours: "2" })).status, 422);
    const edited = structuredClone(selected.saved.configuration);
    edited.pricing.base += 1000;
    edited.fields = edited.fields.filter(({ id }) => id !== "album-details");
    edited.fields.push({ id: "cross-industry-option", label: "On-site setup", kind: "checkbox", required: false, rate: 4800, options: [] });
    const forged = structuredClone(edited);
    forged.conditions.rules.push({
      id: "custom-package-review", name: "Review essential coverage",
      when: { field: "package", operator: "eq", value: "essential" },
      then: { action: "outcome", outcome: "manual" },
    });
    assert.equal((await free.tab.save(selected.draftPath, "PUT", { revision: 1, configuration: forged })).status, 403);
    assert.equal((await free.tab.save(selected.draftPath, "PUT", { revision: 1, configuration: edited })).status, 200);
    assert.equal((await request(free, { revision: 1, confirmed: true })).status, 409);
    assert.equal((await request(free, { revision: 2, confirmed: true })).status, 200);
    const restored = await (await free.tab.request(selected.draftPath)).json();
    assert.equal(restored.revision, 3);
    assert.deepEqual(restored.configuration, selected.saved.configuration);
    assert.equal((await (await send(selected.slug, free.scenario.answers)).json()).receipt.totalCents, 199900);

    const restricted = await form(free, "TPL-DEL-001");
    const relabelled = { ...restricted.saved.configuration, industry: free.scenario.template };
    assert.equal((await free.tab.save(restricted.draftPath, "PUT", { revision: 1, configuration: relabelled })).status, 200);
    assert.equal((await publish(free, restricted, 2)).status, 403);
  });
});

test("Phase 3.7 configurable pricing lifecycle", async (t) => {
  const admin = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  const fixture = "lifecycle-fixture-" + nonce;
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${fixture}';`);
    for (const id of users) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  });
  async function action(tag) {
    const email = `lifecycle-${tag}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    users.push(account.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { tab, id: account.data.user.id, email, password };
  }
  const owner = await action("owner");
  const other = await action("other");
  const workspace = randomUUID();
  const created = await owner.tab.save("/api/workspaces", "POST", {
    ...businessB, requestId: workspace, name: "Fictional Lifecycle Workshop", industry: "Delivery",
    countryCode: "US", contactEmail: "",
  });
  assert.equal(created.status, 201);
  workspaces.push(workspace);
  const prefix = "/api/workspaces/" + workspace;
  const forms = prefix + "/forms";
  const createdForm = await owner.tab.save(forms, "POST", { action: "create", template: "blank" });
  assert.equal(createdForm.status, 201);
  const { id } = await createdForm.json();
  const path = prefix + "/draft?form=" + id;
  const { configuration } = await (await owner.tab.request(path)).json();
  const { slug } = (await (await owner.tab.request(forms)).json()).find((form) => form.id === id);
  const active = {
    ...configuration, pricing: { base: 10000, minimum: 0, surcharge: 0, discount: 0 },
    fields: [{ id: "delivery", label: "Local delivery", kind: "checkbox", required: false, rate: 2500, options: [] },
      { id: "address", label: "Service address", kind: "text", required: true, rate: 0, options: [],
        settings: { preset: "address", informationOnly: true, serviceAddressFor: "delivery" } }],
    pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0,
      rules: [{ id: "inspection", name: "Fictional inspection fee", mode: "fixed", direction: "charge", value: 1000, taxable: true }],
      taxes: [{ id: "tax", name: "Fictional tax", mode: "exclusive", value: 500 }], tip: null, deposit: 2500,
      library: { version: 1, rules: [{ id: "setup", capability: "PC32", revision: 1, enabled: false,
        name: "Fictional private setup", taxable: true, field: "", price: 1200 }] },
    },
    automaticIssuance: { validityDays: 30, terms: "Fictional service terms", acceptanceEnabled: false, maxTotalCents: 30000 },
  };
  const save = (data, revision, actor = owner) => actor.tab.save(path, "PUT", { revision, configuration: data });
  const publish = (revision, last) => owner.tab.save(forms, "POST", {
    action: "publish", form: id, lastVersion: last, publishedVersion: last || null, revision, pricingChecked: true,
  });
  const submit = (version, answers) => browser().save(`/api/public-quotes/${slug}/enquiries`, "POST", {
    version, submissionKey: randomUUID(), name: "Fictional Customer", email: "pricing-lifecycle@example.com", consent: true, answers,
  });

  await t.test("F37-01/F37-08/F37-17/F37-21/F37-26 · scoped services persist and reject malformed links", async () => {
    const malformed = structuredClone(active);
    malformed.fields[1].settings.serviceAddressFor = "outside-service";
    assert.equal((await save(malformed, 1)).status, 422);
    assert.equal((await save(active, 1, other)).status, 404);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role) values ('${workspace}','${other.id}','member');`);
    assert.equal((await save(active, 1, other)).status, 403);
    assert.equal((await save(active, 1)).status, 200);
    assert.equal((await publish(2, 0)).status, 200);
    assert.equal((await submit(1, { delivery: true })).status, 422);
    const page = await browser().request("/quote/" + slug);
    assert.doesNotMatch(await page.text(), /Fictional private setup/);
  });

  const paused = structuredClone(active);
  paused.fields[0].settings = { preset: "checkbox", disabled: true };
  paused.pricingModel.rules[0].enabled = false;
  paused.pricingModel.taxes[0].enabled = false;
  paused.pricingModel.depositEnabled = false;
  await t.test("F37-03/F37-18/F37-20–23 · pausing is persistent and leaves published and issued prices intact", async () => {
    const customer = { delivery: true, address: "123 Fictional Road" };
    const sent = await submit(1, customer);
    assert.equal(sent.status, 201);
    const original = (await sent.json()).receipt;
    assert.equal(original.totalCents, 14175);
    assert.equal(original.estimate.depositCents, 3544);
    assert.ok(original.formalQuotationUrl);
    const quotationPath = prefix + "/enquiries/" + original.reference + "/quotation";
    const issued = (await (await owner.tab.request(quotationPath)).json()).quotation;
    assert.equal(issued.totalCents, 14175);
    assert.equal((await save(paused, 2)).status, 200);
    assert.equal(location(await owner.tab.auth("login", { email: owner.email, password: owner.password })).pathname, "/app");
    const stored = await (await owner.tab.request(path)).json();
    assert.equal(stored.configuration.fields[0].rate, 2500);
    assert.equal(stored.configuration.fields[0].settings.disabled, true);
    assert.equal((await (await submit(1, customer)).json()).receipt.totalCents, 14175);
    assert.equal((await publish(3, 1)).status, 200);
    assert.equal((await submit(2, customer)).status, 422);
    const current = (await (await submit(2, {})).json()).receipt;
    assert.equal(current.totalCents, 10000);
    assert.equal(current.estimate.depositCents, undefined);
    const page = await (await browser().request("/quote/" + slug)).text();
    assert.doesNotMatch(page, /Local delivery|Service address|Fictional inspection fee|Fictional tax|Fictional private setup/);
    assert.deepEqual((await (await owner.tab.request(quotationPath)).json()).quotation, issued);
  });

  await t.test("F37-04–06/F37-14–16/F37-28 · premium changes remain preview-only and invalid resumes fail", async () => {
    const premium = structuredClone(paused);
    premium.pricingModel.library.rules[0].enabled = true;
    assert.equal((await save(premium, 3)).status, 200);
    const attempt = await publish(4, 2);
    assert.equal(attempt.status, 403);
    assert.match((await attempt.json()).error, /setup fee/);
    const duplicate = structuredClone(premium);
    duplicate.pricingModel.library.rules.push({ ...duplicate.pricingModel.library.rules[0], id: "second-setup", enabled: false });
    assert.equal((await save(duplicate, 4)).status, 200);
    duplicate.pricingModel.library.rules[1].enabled = true;
    assert.equal((await save(duplicate, 5)).status, 422);
    assert.equal((await save(active, 5)).status, 200);
    assert.equal((await publish(6, 2)).status, 200);
    const resumed = await submit(3, { delivery: true, address: "123 Fictional Road" });
    assert.equal(resumed.status, 201);
    assert.equal((await resumed.json()).receipt.totalCents, 14175);
  });

  await t.test("F37-04/F37-14/F37-28 · an approved synthetic workspace can publish the re-enabled option", async () => {
    const allowed = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
    localSql(`insert into public.pricing_capability_policies (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${fixture}','agency',1,true,array[${allowed},'PC32'],'Synthetic lifecycle test');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${workspace}','${fixture}','agency','Synthetic lifecycle test');`);
    const authorized = structuredClone(paused);
    authorized.pricingModel.library.rules[0].enabled = true;
    assert.equal((await save(authorized, 6)).status, 200);
    assert.equal((await publish(7, 3)).status, 200);
    const result = await submit(4, {});
    assert.equal(result.status, 201);
    assert.equal((await result.json()).receipt.totalCents, 11200);
  });
});

test("Phase 3.8 public template catalogue and eligibility", async (t) => {
  const { officialTemplates, templateFor } = await import("../src/domain/templates.ts");
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const accounts = [];
  const workspaces = [];
  const fixture = "template-catalogue-" + nonce;
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${fixture}';`);
    for (const id of accounts) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function actor(plan) {
    const email = `templates-${plan}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { plan: "agency" } });
    assert.equal(account.error, null);
    accounts.push(account.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const workspace = randomUUID();
    const result = await tab.save("/api/workspaces", "POST", {
      ...businessB, requestId: workspace, name: "Fictional Template Studio " + plan, industry: "Services",
      countryCode: "US", contactEmail: "",
    });
    assert.equal(result.status, 201);
    workspaces.push(workspace);
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${fixture}','${plan}',1,${plan !== "free"},array[${capabilities}],'Synthetic template tier verification');
      insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${workspace}','${fixture}','${plan}','Synthetic template tier verification');`);
    return { tab, workspace, userId: account.data.user.id, path: "/api/workspaces/" + workspace };
  }
  const [free, starter, growth, agency] = await Promise.all(["free", "starter", "growth", "agency"].map(actor));
  async function form(owner, template) {
    const forms = owner.path + "/forms";
    const created = await owner.tab.save(forms, "POST", { action: "create", template });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const draft = owner.path + "/draft?form=" + id;
    const { slug } = (await (await owner.tab.request(forms)).json()).find((record) => record.id === id);
    return { id, forms, draft, slug, ...(await (await owner.tab.request(draft)).json()) };
  }
  function publish(owner, record, revision = record.revision, last = 0, checked = true) {
    return owner.tab.save(record.forms, "POST", {
      action: "publish", form: record.id, lastVersion: last, publishedVersion: last || null, revision, pricingChecked: checked,
    });
  }
  const guest = browser();
  const send = (record, version, answers) => guest.save(`/api/public-quotes/${record.slug}/enquiries`, "POST", {
    version, submissionKey: randomUUID(), name: "Fictional Template Customer",
    email: "template-customer@example.com", consent: true, answers,
  });

  await t.test("F38-04/F38-07–08/F38-21/F38-28/F38-34 · samples are open and tiered publication is enforced", async () => {
    const wedding = templateFor("TPL-EVT-002");
    const preview = await guest.request("/templates/" + wedding.slug);
    assert.equal(preview.status, 200);
    const html = await preview.text();
    assert.match(html, /Sample quotation/);
    assert.match(html, /Wedding photography/);
    assert.match(html, /data-template-frame="portfolio"/);
    assert.match(html, /wedding-colonnade-small.webp/);
    assert.doesNotMatch(html, /name="email"|name="website"/);
    const clearstone = templateFor("TPL-PW-002");
    const clearstonePreview = await guest.request("/templates/" + clearstone.slug);
    assert.equal(clearstonePreview.status, 200);
    assert.match(await clearstonePreview.text(), /data-template-frame="portfolio"[\s\S]*clearstone-patio-small.webp/);
    const onboarding = await growth.tab.request("/app/onboarding?industry=" + clearstone.id);
    const picker = await onboarding.text();
    assert.equal(onboarding.status, 200);
    assert.doesNotMatch(picker, /class="template-spotlight"/);
    assert.match(picker, /data-industry="PW"/);
    assert.match(picker, /exterior-and-patio-washing-bundle-pw-002\?workspace=1/);
    const growthDraft = await form(growth, clearstone.id);
    assert.equal((await publish(growth, growthDraft)).status, 200);
    const exteriorQuote = await send(growthDraft, 1, {
      area: "350", surface: "paver", treatment: true, "template-scope": "extended", "template-extra": true,
    });
    assert.equal(exteriorQuote.status, 201);
    assert.equal((await exteriorQuote.json()).receipt.totalCents, 41050);
    const starterDraft = await form(free, "TPL-CER-001");
    const deniedStarter = await publish(free, starterDraft);
    assert.equal(deniedStarter.status, 403);
    assert.match((await deniedStarter.json()).error, /Starter/);
    const restricted = await form(free, "TPL-WEB-002");
    const unavailable = await guest.request("/quote/" + restricted.slug);
    assert.match(await unavailable.text(), /Quote unavailable/);
    assert.equal((await send(restricted, 1, {})).status, 404);
    const forged = { ...restricted.configuration, industry: "TPL-WEB-001", design: templateFor("TPL-WEB-001").design };
    assert.equal((await free.tab.save(restricted.draft, "PUT", { revision: restricted.revision, configuration: forged })).status, 200);
    const deniedGrowth = await publish(free, restricted, 2);
    assert.equal(deniedGrowth.status, 403);
    assert.match((await deniedGrowth.json()).error, /Growth/);
    const standard = await form(starter, "TPL-DEL-001");
    assert.equal((await publish(starter, standard, 1, 0, false)).status, 400);
    assert.equal((await publish(starter, standard)).status, 200);
    const starterGrowth = await form(starter, "TPL-EVT-002");
    assert.equal((await publish(starter, starterGrowth)).status, 403);
    const storefront = await form(growth, "TPL-WEB-002");
    assert.equal((await publish(growth, storefront)).status, 200);
    const sent = await send(storefront, 1, { pages: "4", design: "existing", revisions: "0", "template-scope": "standard" });
    assert.equal(sent.status, 201);
    const { receipt } = await sent.json();
    assert.equal(receipt.totalCents, 82000);
    assert.equal(receipt.estimate.upperCents, 107000);
    const signature = await form(agency, "TPL-EVT-002");
    assert.equal((await publish(agency, signature)).status, 200);
    const photographed = await send(signature, 1, { package: "wedding", "wedding-hours": "2", "wedding-album": true });
    assert.equal(photographed.status, 201);
    const prepared = (await photographed.json()).receipt;
    assert.equal(prepared.totalCents, 199900);
    assert.equal(prepared.estimate.depositCents, 49975);
  });

  await t.test("F38-07/F38-15/F38-16/F38-35 · six photo-led designs use ordinary cards and the workspace sample flow", async () => {
    const { templateDesignBatches } = await import("../src/domain/industry-configs/portfolio-designs.ts");
    const response = await growth.tab.request("/app/templates");
    assert.equal(response.status, 200);
    const gallery = await response.text();
    assert.doesNotMatch(gallery, /class="template-spotlight"|Artwork credits|href="\/template-artwork-license\.txt"/);
    const firstCards = [...gallery.matchAll(/class="template-gallery-card" data-template-id="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(firstCards, templateDesignBatches[0]);
    for (const id of firstCards) {
      const template = templateFor(id);
      const sample = await growth.tab.request("/templates/" + template.slug + "?workspace=1");
      assert.equal(sample.status, 200);
      const html = await sample.text();
      assert.match(html, /data-template-frame="portfolio"/);
      assert.ok(html.includes(template.design.artwork + "-small.webp"));
      assert.match(html, /href="\/app\/templates">Browse templates/);
      assert.ok(html.includes('/app/onboarding?industry=' + id));
      assert.match(html, /Use this template/);
      assert.doesNotMatch(html, /name="email"|name="website"|Artwork credits|href="\/template-artwork-license\.txt"/);
    }
    assert.equal(officialTemplates.length,70);
    for (let index = 0; index < officialTemplates.length; index += 5) {
      await Promise.all(officialTemplates.slice(index,index+5).map(async ({ slug, design }) => {
        const preview = await guest.request("/templates/" + slug);
        assert.equal(preview.status,200,slug);
        const page = await preview.text();
        assert.ok(page.includes('data-template-artwork="' + design.artwork + '"'),slug);
        for (const path of [design.artwork + "-small",design.artwork]) {
          const asset = await guest.request("/templates/" + path + ".webp");
          assert.equal(asset.status,200,path);
          assert.equal(asset.headers.get("content-type"),"image/webp",path);
          assert.ok((await asset.arrayBuffer()).byteLength > 0,path);
        }
      }));
    }
    const notice = await guest.request("/template-artwork-license.txt");
    assert.equal(notice.status, 200);
    const credits = await notice.text();
    assert.match(credits, /Lucide Icons and Contributors/);
    assert.match(credits, /Feather project/);
    assert.match(credits, /OpenAI image generation/);
  });

  await t.test("F38-22/F38-24–28/F38-34 · appearance-only changes preserve prices, history and tenant boundaries", async () => {
    const selected = await form(free, "TPL-CLN-001");
    assert.equal((await publish(free, selected)).status, 200);
    assert.equal((await starter.tab.request(selected.draft)).status, 404);
    assert.equal((await starter.tab.save(selected.draft, "PUT", { configuration: selected.configuration, revision: 1 })).status, 404);
    const appearance = templateFor("TPL-AUT-001").design;
    const edited = { ...selected.configuration, design: appearance };
    assert.equal((await free.tab.save(selected.draft, "PUT", { revision: 1, configuration: { ...edited, design: { ...appearance, accent: "#000000" } } })).status, 422);
    assert.equal((await free.tab.save(selected.draft, "PUT", { revision: 1, configuration: edited })).status, 200);
    assert.deepEqual((await (await free.tab.request(selected.draft)).json()).configuration, edited);
    const before = await (await guest.request("/quote/" + selected.slug)).text();
    assert.ok(before.includes('data-artwork="' + selected.configuration.design.artwork + '"'));
    assert.ok(!before.includes('data-artwork="' + appearance.artwork + '"'));
    assert.equal((await publish(free, selected, 2, 1)).status, 200);
    const embed = await (await guest.request("/embed/" + selected.slug)).text();
    assert.ok(embed.includes('data-artwork="' + appearance.artwork + '"'));
    const quote = await send(selected, 2, { bedrooms: "2", bathrooms: "1", cleaning_type: "standard", frequency: "one_time" });
    assert.equal(quote.status, 201);
    assert.equal((await quote.json()).receipt.totalCents, 12000);
    const original = await service.from("workspace_quote_versions").select("configuration")
      .eq("workspace_id", free.workspace).eq("form_id", selected.id).eq("version", 1).single();
    assert.equal(original.error, null);
    assert.deepEqual(original.data.configuration, selected.configuration);
  });

  await t.test("F381 · ten official trade samples and authoritative pricing", async () => {
    const { tradeFixtures } = await import("../src/domain/template-pricing-fixtures.ts");
    const { defaultAnswers } = await import("../src/domain/quote.ts");
    const { resolveQuoteConditions } = await import("../src/domain/quote-conditions.ts");
    function customerAnswers(configuration, changes = {}) {
      const input = { ...defaultAnswers(configuration.fields), ...changes };
      return Object.fromEntries(resolveQuoteConditions(configuration, input).fields
        .filter(({ kind }) => kind !== "content").map(({ id }) => [id, input[id]]));
    }
    const created = new Map();
    for (const fixture of tradeFixtures) {
      const template = templateFor(fixture.id);
      const growthOnly = template.plannedTier === "Growth";
      const owner = growthOnly ? growth : free;
      const preview = await guest.request("/templates/" + template.slug);
      assert.equal(preview.status, 200, fixture.id);
      const html = await preview.text();
      assert.ok(html.includes(`data-template-artwork="${template.design.artwork}"`));
      assert.doesNotMatch(html, /name="email"|name="website"/);
      if (!growthOnly) {
        const onboarding = await owner.tab.request("/app/onboarding?industry=" + fixture.id);
        assert.equal(onboarding.status, 200);
        assert.ok((await onboarding.text()).includes(template.slug + "?workspace=1"));
      }
      const record = await form(owner, fixture.id);
      created.set(fixture.id, record);
      assert.equal((await publish(owner, record, record.revision, 0, false)).status, 400);
      const published = await publish(owner, record);
      assert.equal(published.status, 200, fixture.id + " " + await published.text());
      const answers = customerAnswers(record.configuration, fixture.answer);
      const response = await send(record, 1, answers);
      assert.equal(response.status, 201, fixture.id + " " + await response.clone().text());
      const { receipt } = await response.json();
      assert.equal(receipt.totalCents, fixture.expected, fixture.id);
      const publicForm = await guest.request("/quote/" + record.slug);
      assert.match(await publicForm.text(), /data-template-frame="portfolio"/);
    }

    const premium = await form(free, "TPL-HVAC-002");
    assert.equal((await publish(free, premium)).status, 403);
    assert.equal((await publish(starter, await form(starter, "TPL-ELEC-002"))).status, 403);
    const electrical = created.get("TPL-ELEC-002");
    assert.equal((await free.tab.request(electrical.draft)).status, 404);
    assert.equal((await free.tab.save(electrical.draft, "PUT", { revision: 1, configuration: electrical.configuration })).status, 404);
    const hvac = created.get("TPL-HVAC-001");
    const prepared = await free.tab.save("/api/sample", "POST", {
      template: "TPL-HVAC-002", country: "GB", timeZone: "Europe/London", business: "Fictional Trade Sample",
    });
    assert.equal(prepared.status, 200);
    assert.equal((await free.tab.save(growth.path + "/sample", "POST", {})).status, 404);
    const imported = await free.tab.save(free.path + "/sample", "POST", {});
    assert.equal(imported.status, 201);
    const transferred = await imported.json();
    assert.match(transferred.notice, /Growth/);
    const saved = await (await free.tab.request(free.path + "/draft?form=" + transferred.id)).json();
    assert.equal(saved.configuration.currencyOverride, "GBP");
    assert.equal(saved.configuration.design.templateId, "TPL-HVAC-002");
    assert.match((await (await free.tab.request("/app/templates")).text()), /70 redesigned/);
    const valid = customerAnswers(hvac.configuration);
    assert.equal((await send(hvac, 1, { ...valid, units: "999" })).status, 422);
    const tampered = await guest.save(`/api/public-quotes/${hvac.slug}/enquiries`, "POST", {
      version: 1, submissionKey: randomUUID(), name: "Fictional Customer", email: "fixture@example.com",
      consent: true, answers: valid, totalCents: 1,
    });
    assert.equal(tampered.status, 400);
    assert.equal((await send(hvac, 7, valid)).status, 409);
    const review = customerAnswers(hvac.configuration, { scope: "unknown" });
    assert.equal((await send(hvac, 1, { ...review, units: "999", filter: true })).status, 422);
    const manual = await send(hvac, 1, review);
    assert.equal(manual.status, 201);
    assert.equal((await manual.json()).receipt.totalCents, null);
    const edit = { ...hvac.configuration,
      experience: { ...hvac.configuration.experience, formalTerms: "Fictional internal terms for issued quotations" },
      fields: hvac.configuration.fields.map((field) => field.id === "units" ? { ...field, rate: 9000 } : field) };
    const custom = { ...edit, conditions: { ...edit.conditions, rules: [...edit.conditions.rules, {
      id: "custom-unit-review", name: "Review larger jobs", when: { field: "units", operator: "gt", value: "10" },
      then: { action: "outcome", outcome: "manual" },
    }] } };
    assert.equal((await free.tab.save(hvac.draft, "PUT", { revision: 1, configuration: custom })).status, 403);
    assert.equal((await free.tab.save(hvac.draft, "PUT", { revision: 1, configuration: edit })).status, 200);
    const original = await service.from("workspace_quote_versions").select("configuration")
      .eq("workspace_id", free.workspace).eq("form_id", hvac.id).eq("version", 1).single();
    assert.deepEqual(original.data?.configuration, hvac.configuration);
    assert.equal((await publish(free, hvac, 2, 1)).status, 200);
    const current = await guest.request("/quote/" + hvac.slug);
    assert.doesNotMatch(await current.text(), /Fictional internal terms for issued quotations/);
    assert.equal((await send(hvac, 1, valid)).status, 409);
    assert.equal((await (await send(hvac, 2, valid)).json()).receipt.totalCents, 18000);
  });
});

test("Phase 3.9 private reusable templates, quotas and tenant isolation", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const actors = [];
  const workspaces = [];
  const fixture = "private-templates-" + nonce;
  const workspacePool = randomUUID();
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${fixture}';`);
    for (const id of actors) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  localSql(`insert into public.pricing_capability_policies
    (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
    values ${["free", "starter", "growth", "agency"].map((plan) =>
      `('${fixture}','${plan}',1,${plan !== "free"},array[${capabilities}],'Local 3.9 entitlement fixture')`).join(",")};`);
  function assign(w, plan, pool = null) {
    localSql(`insert into public.workspace_pricing_assignments(workspace_id,industry_key,plan_key,decision_reference,template_pool_key)
      values ('${w.id}','${fixture}','${plan}','Local 3.9 entitlement fixture',${pool ? `'${pool}'` : "null"});`);
  }
  async function actor(label, workspace = false) {
    const email = `private-template-${label}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const added = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(added.error, null);
    actors.push(added.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const account = await userClient(email, password);
    if (!workspace) return { ...account, tab };
    const id = randomUUID();
    const result = await tab.save("/api/workspaces", "POST", { ...businessB, name: `Private Template ${label}`,
      requestId: id, countryCode: "US", industry: "Services", contactEmail: "",
    });
    assert.equal(result.status, 201);
    workspaces.push(id);
    const path = "/api/workspaces/" + id;
    return { ...account, tab, id, path, templates: path + "/templates" };
  }
  const [owner, client, member, outsider] = await Promise.all([
    actor("owner", true), actor("client", true), actor("member"), actor("outsider", true),
  ]);
  assign(owner, "free");
  assign(client, "agency", workspacePool);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values
    ('${owner.id}','${member.userId}','member'), ('${client.id}','${owner.userId}','admin');`);

  const verb = (context, action, body) => context.tab.save(context.templates, "POST", { action, ...body });
  const checked = async (response, expected) => {
    const body = await response.json();
    assert.equal(response.status, expected, JSON.stringify(body));
    return body;
  };
  const list = (context, tab = context.tab) => tab.request(context.templates).then((r) => checked(r, 200));
  const read = (context, id, tab = context.tab) => tab.request(context.templates + "?template=" + id).then((r) => checked(r, 200));
  const formId = (await checked(await owner.tab.save(owner.path + "/forms", "POST", { action: "create", template: "cleaning" }), 201)).id;
  const draftUrl = (id) => owner.path + "/draft?form=" + id;
  const draft = await checked(await owner.tab.request(draftUrl(formId)), 200);
  const terms = "Deposit due at booking.";
  const settings = { preset: "shortText", defaultValue: "Fictional actual contact" };
  const initialDraft = {
    ...draft.configuration, currencyOverride: "USD",
    title: "Seasonal home service", experience: { confirmation: "Thank you for your request." },
    appearance: { primary: "#162144" },
    automaticIssuance: { terms, validityDays: 21, maxTotalCents: null, acceptanceEnabled: true },
    fields: [...draft.configuration.fields, { id: "fixture_contact", label: "Contact", kind: "text", required: false, rate: 0, options: [], settings }],
  };
  const saved = await checked(await owner.tab.save(draftUrl(formId), "PUT", { revision: draft.revision, configuration: initialDraft }), 200);
  const source = { id: formId, revision: saved.revision };
  const save = (name) => verb(owner, "save", { ...source, details: { name, category: "Residential" } });
  let templateId;
  let independentFormId;

  await t.test("Serializes quota, persists safe configuration and isolates tenants and roles", async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, (_, index) => save(`Seasonal service ${index + 1}`)));
    assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 201, 201, 409], JSON.stringify(await Promise.all(responses.map((r) => r.clone().json()))));
    templateId = (await responses.find((r) => r.status === 201).json()).id;
    const { configuration } = await read(owner, templateId);
    assert.equal(configuration.title, initialDraft.title);
    assert.equal(configuration.automaticIssuance, undefined);
    assert.equal(configuration.experience.formalTerms, terms);
    assert.equal(configuration.experience.validityDays, 21);
    assert.equal(configuration.experience.confirmation, initialDraft.experience.confirmation);
    assert.deepEqual(configuration.appearance, initialDraft.appearance);
    assert.equal(configuration.fields.at(-1).settings.defaultValue, undefined);
    assert.match(JSON.stringify((await checked(await owner.tab.request(draftUrl(formId)), 200)).configuration), /Fictional actual contact/);
    const library = await list(owner);
    assert.deepEqual(library.allowance, { plan: "free", limit: 3, used: 3 });
    assert.equal(library.templates.find(({ id }) => id === templateId).industry, "cleaning");
    assert.equal((await browser().request(owner.templates)).status, 401);
    assert.equal((await outsider.tab.request(owner.templates)).status, 404);
    assert.equal((await member.tab.request(owner.templates)).status, 403);
    assert.equal((await owner.tab.request(client.templates + "?template=" + templateId)).status, 404);
    assert.equal((await outsider.tab.request(`/app/builder?template=${templateId}`)).status, 404);
    assert.equal((await outsider.client.from("workspace_quote_templates").select("*").eq("workspace_id", owner.id)).data.length, 0);
    assert.equal((await member.client.from("workspace_quote_templates").select("*").eq("workspace_id", owner.id)).data.length, 0);
    assert.equal((await owner.client.from("workspace_quote_templates").delete().eq("id", templateId)).error.code, "42501");
    assert.equal((await owner.client.rpc("quote_template_allowance", { p_workspace_id: owner.id, p_actor_id: owner.userId })).error.code, "42501");
    assert.equal((await owner.tab.request(owner.templates, { method: "POST", headers: { Origin: "https://example.org" } })).status, 403);
    assert.equal((await verb(owner, "copy", { id: templateId, revision: 1, destination: client.id, confirmed: true })).status, 403);
  });

  await t.test("Reuses independently, manages favourites, edits, archives and restores with revision checks", async () => {
    const editor = await owner.tab.request(`/app/builder?template=${templateId}`);
    assert.equal(editor.status, 200);
    assert.match(await editor.text(), /Edit private template/);
    const libraryPage = await owner.tab.request("/app/private-templates");
    assert.equal(libraryPage.status, 200);
    assert.match(await libraryPage.text(), /Search private templates|Private templates/);
    const formSummary = (await checked(await owner.tab.request(owner.path + "/forms"), 200)).find(({ id }) => id === formId);
    await checked(await owner.tab.save(owner.path + "/forms", "POST", {
      action: "publish", form: formId, revision: saved.revision, lastVersion: 0, publishedVersion: null, pricingChecked: true,
    }), 200);
    const published = (await service.from("workspace_quote_versions").select("configuration").eq("workspace_id", owner.id)
      .eq("form_id", formId).single()).data.configuration;
    assert.ok(formSummary.slug);
    const before = await read(owner, templateId);
    await checked(await verb(owner, "favourite", { id: templateId, favourite: true }), 200);
    assert.equal((await list(owner)).templates.find(({ id }) => id === templateId).favourite, true);
    localSql(`update public.workspace_memberships set role = 'admin' where workspace_id = '${owner.id}' and user_id = '${member.userId}';`);
    assert.equal((await list(owner, member.tab)).templates.find(({ id }) => id === templateId).favourite, false);
    const generated = await checked(await verb(owner, "use", { id: templateId, revision: 1 }), 201);
    independentFormId = generated.id;
    assert.notEqual(independentFormId, formId);
    assert.deepEqual((await checked(await owner.tab.request(draftUrl(independentFormId)), 200)).configuration, before.configuration);
    await checked(await verb(owner, "details", { id: templateId, revision: 1, details: { name: "Quarterly home care", category: "Recurring" } }), 200);
    const changed = { ...before.configuration, title: "Quarterly home care" };
    const payload = { id: templateId, revision: 2, configuration: changed };
    assert.equal((await checked(await verb(owner, "edit", payload), 200)).revision, 3);
    assert.equal((await checked(await verb(owner, "edit", payload), 200)).revision, 3);
    await checked(await verb(owner, "edit", { ...payload, configuration: { ...changed, title: "Stale edit" } }), 409);
    assert.equal((await read(owner, templateId)).configuration.title, "Quarterly home care");
    assert.equal((await checked(await owner.tab.request(draftUrl(independentFormId)), 200)).configuration.title, "Seasonal home service");
    await checked(await verb(owner, "archive", { id: templateId, revision: 3 }), 200);
    assert.equal((await list(owner)).allowance.used, 3);
    assert.equal((await read(owner, templateId)).archived, true);
    assert.match(await (await owner.tab.request(`/app/builder?template=${templateId}`)).text(), /View private template/);
    await checked(await save("Cannot bypass with archive"), 409);
    await checked(await verb(owner, "use", { id: templateId, revision: 4 }), 409);
    await checked(await verb(owner, "restore", { id: templateId, revision: 4 }), 200);
    assert.deepEqual((await service.from("workspace_quote_versions").select("configuration").eq("workspace_id", owner.id)
      .eq("form_id", formId).single()).data.configuration, published);
    localSql(`update public.workspace_memberships set role = 'member' where workspace_id = '${owner.id}' and user_id = '${member.userId}';`);
    assert.equal((await member.tab.request(owner.templates)).status, 403);
  });

  await t.test("Enforces Starter, Growth and pooled Agency allowances, explicit copying and downgrade behavior", async () => {
    assign(owner, "starter");
    assert.deepEqual((await list(owner)).allowance, { plan: "starter", limit: 25, used: 3 });
    assign(owner, "growth");
    assert.deepEqual((await list(owner)).allowance, { plan: "growth", limit: 50, used: 3 });
    const duplicate = await checked(await verb(owner, "duplicate", { id: templateId, revision: 5 }), 201);
    assert.notEqual(duplicate.id, templateId);
    assert.match((await read(owner, duplicate.id)).name, / copy$/);
    assign(owner, "agency", workspacePool);
    assert.deepEqual((await list(client)).allowance, { plan: "agency", limit: 100, used: 4 });
    const copy = (destination, confirmed) => verb(owner, "copy", { id: templateId, revision: 5, destination, confirmed });
    await checked(await copy(client.id, false), 400);
    await checked(await copy(outsider.id, true), 404);
    const copied = await checked(await copy(client.id, true), 201);
    assert.notEqual(copied.id, templateId);
    const clientCopy = await read(client, copied.id);
    assert.deepEqual(clientCopy.configuration, (await read(owner, templateId)).configuration);
    assert.deepEqual((await list(client)).allowance, { plan: "agency", limit: 100, used: 5 });
    assert.equal((await client.tab.request(owner.templates + "?template=" + templateId)).status, 404);
    await checked(await verb(owner, "archive", { id: templateId, revision: 5 }), 200);
    assign(owner, "free");
    assert.deepEqual((await list(owner)).allowance, { plan: "free", limit: 3, used: 4 });
    await checked(await save("Downgrade cannot create"), 409);
    await checked(await verb(owner, "restore", { id: templateId, revision: 6 }), 409);
    await checked(await verb(owner, "delete", { id: duplicate.id, revision: 1, confirmed: true }), 200);
    await checked(await verb(owner, "restore", { id: templateId, revision: 6 }), 200);
    await checked(await verb(owner, "delete", { id: templateId, revision: 7, confirmed: true }), 200);
    assert.equal((await read(client, copied.id)).configuration.title, "Quarterly home care");
    assert.equal((await checked(await owner.tab.request(draftUrl(independentFormId)), 200)).configuration.title, "Seasonal home service");
  });

  await t.test("Preserves downgraded premium configurations and checks destination eligibility", async () => {
    assign(owner, "agency");
    assign(client, "starter");
    const premium = (await checked(await owner.tab.save(owner.path + "/forms", "POST", { action: "create", template: "TPL-PW-002" }), 201)).id;
    const premiumDraft = await checked(await owner.tab.request(draftUrl(premium)), 200);
    const entry = (await checked(await verb(owner, "save", { id: premium, revision: premiumDraft.revision,
      details: { name: "Patio services bundle" } }), 201)).id;
    await checked(await verb(owner, "copy", { id: entry, revision: 1, destination: client.id, confirmed: true }), 403);
    assign(owner, "free");
    assert.equal((await read(owner, entry)).configuration.design.templateId, "TPL-PW-002");
    await checked(await verb(owner, "use", { id: entry, revision: 1 }), 403);
    await checked(await verb(owner, "delete", { id: entry, revision: 1, confirmed: true }), 200);
    localSql(`insert into public.pricing_capability_policies
      (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
      values ('${fixture}','agency',2,false,array[${capabilities}],'Inactive Agency verification');`);
    assign(owner, "agency");
    assert.equal((await list(owner)).allowance.plan, "free");
  });
  await t.test("F316-11 · private template boundaries for every plan, including concurrent duplication", async () => {
    const configuration = {schemaVersion:1,industry:"custom",title:"Boundary draft",currencyOverride:null,
      fields:[],pricing:{base:1000,minimum:0,surcharge:0,discount:0}};
    const escaped = JSON.stringify(configuration);
    // Keep case setup fast. The final slot and rejected request use the normal APIs.
    for (const [plan,limit] of Object.entries({free:3,starter:25,growth:50,agency:100})) {
      if (plan === "agency") localSql(`insert into public.pricing_capability_policies
        (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
        values ('${fixture}','agency',3,true,array[${capabilities}],'Boundary fixture');`);
      assign(outsider,plan);
      localSql(`delete from public.workspace_quote_templates where workspace_id='${outsider.id}';
        insert into public.workspace_quote_templates(workspace_id,id,name,configuration,pricing_origin)
        select '${outsider.id}',gen_random_uuid(),'Boundary ' || n,$fixture$${escaped}$fixture$,'custom'
        from generate_series(1,${limit-1}) n;`);
      const before = await list(outsider);
      assert.deepEqual(before.allowance,{plan,limit,used:limit-1});
      const source = before.templates[0];
      const requests = await Promise.all([1,2].map(() => verb(outsider,"duplicate",{id:source.id,revision:1})));
      assert.deepEqual(requests.map(({status}) => status).sort(),[201,409],plan);
      assert.deepEqual((await list(outsider)).allowance,{plan,limit,used:limit});
    }
  });

});

test("Phase 3.10 reusable services, packages and additional capacity", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  const policy = "reusable-services-" + nonce;
  const agencyPool = randomUUID();
  t.after(async () => {
    localSql(`delete from template_library.package_capacity_entitlements where pool in (${[...workspaces, agencyPool].map((id) => "'"+id+"'").join(",")});`);
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${policy}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  const capabilities = Array.from({ length: 32 }, (_, index) => "PC" + String(index + 1).padStart(2, "0"));
  localSql(`insert into public.pricing_capability_policies
    (industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
    values ${["free","starter","growth","agency"].map((plan) => `('${policy}','${plan}',1,${plan !== "free"},
      array[${capabilities.slice(0, plan === "free" ? 20 : undefined).map((id) => "'"+id+"'").join(",")}],'Local 3.10 fixture')`).join(",")};`);
  function assign(owner, plan, pool = null) {
    localSql(`insert into public.workspace_pricing_assignments(workspace_id,industry_key,plan_key,decision_reference,template_pool_key)
      values ('${owner.id}','${policy}','${plan}','Local 3.10 entitlement fixture',${pool ? `'${pool}'` : "null"});`);
  }
  async function account(label, workspace = false, settings = businessB) {
    const email = `service-library-${label}-${nonce}@example.com`;
    const password = "Q-" + randomUUID();
    const added = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(added.error, null);
    users.push(added.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const identity = await userClient(email, password);
    if (!workspace) return { ...identity, tab };
    const id = randomUUID();
    const result = await tab.save("/api/workspaces", "POST", { ...settings, name: `Reusable library ${label}`,
      requestId: id, countryCode: settings.currency === "GBP" ? "GB" : "US", industry: "Photography", contactEmail: "",
    });
    assert.equal(result.status, 201);
    workspaces.push(id);
    return { ...identity, id, tab, path: "/api/workspaces/" + id, library: `/api/workspaces/${id}/service-library` };
  }
  const [owner, agencyClient, stranger, member] = await Promise.all([
    account("studio", true), account("client", true, businessA), account("stranger", true), account("member"),
  ]);
  assign(owner,"free");
  assign(agencyClient,"agency",agencyPool);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values
    ('${agencyClient.id}','${owner.userId}','admin'),('${owner.id}','${member.userId}','member');`);
  async function checked(response, expected) {
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  const action = (workspace, action, data) => workspace.tab.save(workspace.library,"POST", { action, ...data });
  const execute = (workspace, verb, data, status = 200) => action(workspace, verb, data).then((r) => checked(r, status));
  const list = (workspace) => workspace.tab.request(workspace.library).then((r) => checked(r, 200));
  const createItem = (definition, workspace = owner) => execute(workspace, "create", { definition }, 201);
  const createDraft = (workspace, template = "blank") =>
    workspace.tab.save(workspace.path+"/forms","POST",{ action:"create",template }).then((r) => checked(r,201));
  const draftUri = (workspace, form) => workspace.path + "/draft?form=" + form;
  const readDraft = (workspace, form) => workspace.tab.request(draftUri(workspace,form)).then((r) => checked(r,200));
  const hours = { kind: "service", name: "Coverage", description: "", category: "Events", currency: "USD",
    rate: { method:"hourly", amount:15000, measure:{ unit:"hours",step:250 }, taxable:true } };
  let coverage;
  let packageId;
  let workingForm;
  let version;
  let offer;
  let sourceAfterUpdate;

  await t.test("Protects workspace access and rate data, and enforces concurrent Free service limits", async () => {
    coverage = (await createItem(hours)).id;
    const attempts = await Promise.all(Array.from({length:10}, (_, index) => action(owner, "create", {
      definition: { ...hours, name:"Coverage option " + index },
    })));
    assert.equal(attempts.filter(({ status }) => status === 201).length, 9);
    assert.equal(attempts.filter(({ status }) => status === 409).length, 1);
    assert.deepEqual((await list(owner)).allowance.services,{ used:10,limit:10 });
    assert.equal((await member.tab.request(owner.library)).status,403);
    assert.equal((await stranger.tab.request(owner.library)).status,404);
    assert.equal((await browser().request(owner.library)).status,401);
    assert.equal((await member.client.from("workspace_reusable_items").select("*").eq("workspace_id",owner.id)).data.length,0);
    assert.equal((await stranger.client.from("workspace_reusable_items").select("*").eq("workspace_id",owner.id)).data.length,0);
    assert.equal((await owner.client.from("workspace_reusable_items").delete().eq("workspace_id",owner.id)).error.code,"42501");
    assert.equal((await owner.client.rpc("reusable_allowance",{p_workspace_id:owner.id,p_actor_id:owner.userId})).error.code,"42501");
    await execute(owner,"create",{ definition:{...hours, rate:{...hours.rate,cost:1}} },400);
    await execute(owner,"create",{ definition:{...hours, rate:{...hours.rate,measure:{unit:"kg",step:250}}} },400);
    await execute(owner,"request-capacity",{ blocks:1 },403);
    const blank = await createDraft(owner);
    assert.equal((await readDraft(owner,blank.id)).revision,1);
  });

  await t.test("Applies fixed package once, protects linked services and independently verifies extra-hour quotes", async () => {
    offer = { kind:"package", name:"Photography package", description:"Complete coverage", category:"Events", currency:"USD",
      price:{ mode:"fixed",amount:149900,taxable:true }, discount:null,
      components: [
        { id:randomUUID(),serviceId:coverage,name:"Coverage",rate:hours.rate,included:8000,extra:true },
        { id:randomUUID(),name:"Album",rate:{method:"fixed",amount:25000,taxable:true},included:1000,extra:false },
        { id:randomUUID(),name:"Drone",rate:{method:"fixed",amount:35000,taxable:true},included:1000,extra:false },
      ],
    };
    await execute(owner,"create",{ definition:{...offer,components:[...offer.components,{...offer.components[0],id:randomUUID()}]} },400);
    await execute(owner,"create",{ definition:{...offer,components:[{...offer.components[0],serviceId:randomUUID()}]} },422);
    packageId = (await createItem(offer)).id;
    const second = await createItem({...offer,name:"Premium package"});
    await execute(owner,"duplicate",{id:packageId,revision:1},409);
    await execute(owner,"delete",{id:coverage,revision:1,confirmed:true},409);
    await execute(owner,"archive",{id:second.id,revision:1});
    await execute(owner,"duplicate",{id:packageId,revision:1},409);
    await execute(owner,"restore",{id:second.id,revision:2});
    await execute(owner,"delete",{id:second.id,revision:3,confirmed:true});
    workingForm = (await createDraft(owner)).id;
    const placement = { id:packageId,revision:1,form:workingForm,draftRevision:1,replaceOverrides:false,confirmed:true };
    assert.deepEqual((await execute(owner,"preview",placement)).changes.map(({after})=>after),[149900,15000]);
    assert.equal((await readDraft(owner,workingForm)).revision,1);
    await execute(owner,"apply",placement);
    await execute(owner,"apply",placement,409);
    const updated = await readDraft(owner,workingForm);
    assert.equal(updated.revision,2);
    await execute(owner,"preview",{...placement,draftRevision:2,id:coverage,revision:1},422);
    await checked(await owner.tab.save(owner.path+"/forms","POST",{action:"publish",form:workingForm,lastVersion:0,
      publishedVersion:null,revision:2,pricingChecked:true}),200);
    const { slug } = (await (await owner.tab.request(owner.path+"/forms")).json()).find(({id})=>id===workingForm);
    const publicQuote = await browser().request("/quote/"+slug);
    assert.equal(publicQuote.status,200);
    const html = await publicQuote.text();
    assert.match(html,/Photography package/);
    assert.doesNotMatch(html,/reusableCopies|"serviceId"|Service library/);
    const answers = Object.fromEntries(updated.configuration.fields.map((field)=>[field.id,field.kind==="select"?"included":"2"]));
    const receipt = await checked(await browser().save(`/api/public-quotes/${slug}/enquiries`,"POST",{
      version:1, submissionKey:randomUUID(), name:"Synthetic Package Enquiry", email:"package@example.com", consent:true, answers,
    }),201);
    assert.equal(receipt.receipt.totalCents,179900);
    version = (await service.from("workspace_quote_versions").select("configuration").eq("workspace_id",owner.id)
      .eq("form_id",workingForm).single()).data.configuration;
  });

  await t.test("Updates only a selected draft and preserves overrides, price snapshots and library lifecycle", async () => {
    const saved = await readDraft(owner,workingForm);
    const adjusted = await checked(await owner.tab.save(draftUri(owner,workingForm),"PUT",{ revision:saved.revision,
      configuration:{...saved.configuration,fields:saved.configuration.fields.map((f)=>f.kind==="quantity"?{...f,rate:18000}:f)},
    }),200);
    sourceAfterUpdate = {...offer,price:{...offer.price,amount:159900}};
    await execute(owner,"edit",{id:packageId,revision:1,definition:sourceAfterUpdate});
    const updated = { id:packageId,revision:2,form:workingForm,draftRevision:adjusted.revision,replaceOverrides:false,confirmed:true };
    const review = await execute(owner,"preview",updated);
    assert.deepEqual(review.changes.map(({after,kept})=>[after,kept]),[[159900,false],[18000,true]]);
    await execute(owner,"apply",updated);
    const repriced = await readDraft(owner,workingForm);
    assert.equal(repriced.configuration.fields[1].rate,18000);
    assert.equal(repriced.configuration.fields[0].options[0].cents,159900);
    assert.deepEqual((await service.from("workspace_quote_versions").select("configuration").eq("workspace_id",owner.id)
      .eq("form_id",workingForm).single()).data.configuration,version);
    await execute(owner,"disable",{id:packageId,revision:2});
    await execute(owner,"preview",{...updated,revision:3,draftRevision:repriced.revision},422);
    await execute(owner,"enable",{id:packageId,revision:3});
    await execute(owner,"archive",{id:packageId,revision:4});
    await execute(owner,"restore",{id:packageId,revision:5});
    const dup = await execute(owner,"duplicate",{id:packageId,revision:6},201);
    assert.notEqual(dup.id,packageId);
    await execute(owner,"delete",{id:dup.id,revision:1,confirmed:true});
    const snapshot = await execute(owner,"save-from-draft",{ form:workingForm,draftRevision:repriced.revision,
      field:repriced.configuration.fields[0].id,option:"included" },201);
    const savedPackage = (await list(owner)).items.find(({id})=>id===snapshot.id).definition;
    assert.equal(savedPackage.components.length,3);
    assert.equal(savedPackage.components[0].rate.amount,18000);
    assert.equal(savedPackage.price.amount,159900);
    await execute(owner,"delete",{id:snapshot.id,revision:1,confirmed:true});
    const nativeForm = (await createDraft(owner,"cleaning")).id;
    const source = (await readDraft(owner,nativeForm)).configuration.fields.find(({kind})=>kind==="quantity");
    await execute(owner,"save-from-draft",{form:nativeForm,draftRevision:1,field:source.id},409);
    const spare = (await list(owner)).items.find(({definition})=>definition.name==="Coverage option 0")
      ?? (await list(owner)).items.find(({definition})=>definition.name.startsWith("Coverage option"));
    await execute(owner,"delete",{id:spare.id,revision:1,confirmed:true});
    await execute(owner,"save-from-draft",{form:nativeForm,draftRevision:1,field:source.id},201);
    await execute(owner,"save-from-draft",{form:nativeForm,draftRevision:1,field:source.id},409);
    await execute(owner,"save-from-draft",{form:nativeForm,draftRevision:2,field:source.id},409);
  });

  await t.test("Requests, grants and cancels add-ons independently of billing and preserves work after downgrade", async () => {
    assign(owner,"starter");
    assert.equal((await list(owner)).allowance.services.limit,30);
    assert.equal((await list(owner)).allowance.packages.limit,10);
    await execute(owner,"request-capacity",{blocks:1},403);
    assign(owner,"growth");
    assert.equal((await list(owner)).allowance.services.limit,100);
    assert.equal((await list(owner)).allowance.packages.limit,30);
    const withoutLinks = {...offer,components:offer.components.map(({serviceId,...component})=>component)};
    localSql(`insert into public.workspace_reusable_items(workspace_id,id,kind,definition)
      select '${owner.id}',gen_random_uuid(),'package',$definition$${JSON.stringify(withoutLinks)}$definition$::jsonb from generate_series(1,29);`);
    await execute(owner,"request-capacity",{blocks:1});
    assert.deepEqual((await list(owner)).allowance.capacity,{blockSize:10,blockPrice:200,currency:"USD",activeBlocks:0,requestedBlocks:1});
    await execute(owner,"create",{definition:withoutLinks},409);
    localSql(`insert into template_library.package_capacity_entitlements(scope,pool,blocks) values ('workspace','${owner.id}',1);`);
    assert.deepEqual((await list(owner)).allowance.packages,{used:30,limit:40});
    const overflow = await createItem({...withoutLinks,name:"Extra-capacity package"});
    localSql(`update template_library.package_capacity_entitlements set blocks=0 where scope='workspace' and pool='${owner.id}';`);
    assert.deepEqual((await list(owner)).allowance.packages,{used:31,limit:30});
    assert.equal((await list(owner)).allowance.capacity.requestedBlocks,0);
    await execute(owner,"create",{ definition:withoutLinks },409);
    await execute(owner,"delete",{id:overflow.id,revision:1,confirmed:true});
    assign(owner,"free");
    assert.deepEqual((await list(owner)).allowance.packages,{used:30,limit:2});
    assert.ok((await list(owner)).items.some(({id})=>id===packageId));
    await createDraft(owner);
  });

  await t.test("Enforces pooled Agency limits, copies independently and requires explicitly repriced currency", async () => {
    assign(owner,"agency",agencyPool);
    const bundleForm = (await createDraft(owner)).id;
    const bundleDraft = await readDraft(owner,bundleForm);
    await checked(await owner.tab.save(draftUri(owner,bundleForm),"PUT",{revision:1,configuration:{
      ...bundleDraft.configuration,
      fields:[{id:"camera",label:"Camera package",kind:"checkbox",required:false,rate:0,options:[]},
        {id:"album",label:"Album",kind:"checkbox",required:false,rate:10000,options:[]}],
      pricingModel:{version:2,outcome:"exact",rangeAllowance:0,rules:[],taxes:[],deposit:0,tip:null,
        library:{version:1,rules:[{id:"photo-bundle",name:"Optional photo bundle",capability:"PC24",revision:1,
          enabled:true,taxable:true,field:"camera",components:["album"],price:25000}]}},
    }}),200);
    const savedBundle = await execute(owner,"save-from-draft",{form:bundleForm,draftRevision:2,field:"photo-bundle",option:"bundle"},201);
    const bundle = (await list(owner)).items.find(({id})=>id===savedBundle.id).definition;
    assert.deepEqual(bundle.price,{mode:"fixed",amount:25000,taxable:true,optional:true});
    assert.equal(bundle.components[0].name,"Album");
    await execute(owner,"delete",{id:savedBundle.id,revision:1,confirmed:true});
    const pooled = (await list(agencyClient)).allowance;
    assert.equal(pooled.services.limit,300);
    assert.deepEqual(pooled.packages,{used:30,limit:75});
    await execute(owner,"request-capacity",{blocks:2});
    assert.equal((await list(agencyClient)).allowance.capacity.requestedBlocks,2);
    localSql(`insert into template_library.package_capacity_entitlements(scope,pool,blocks) values ('agency_pool','${agencyPool}',2);`);
    assert.equal((await list(agencyClient)).allowance.packages.limit,95);
    await execute(owner,"copy",{id:packageId,revision:6,destination:stranger.id,confirmed:true},404);
    await execute(owner,"copy",{id:packageId,revision:6,destination:agencyClient.id,confirmed:false},400);
    const copy = await execute(owner,"copy",{id:packageId,revision:6,destination:agencyClient.id,confirmed:true},201);
    const imported = (await list(agencyClient)).items.find(({id})=>id===copy.id);
    assert.notEqual(imported.id,packageId);
    assert.equal(imported.definition.currency,"USD");
    assert.ok(imported.definition.components.every(({serviceId})=>serviceId===undefined));
    assert.equal((await list(agencyClient)).allowance.packages.used,31);
    const foreignForm = (await createDraft(agencyClient)).id;
    await execute(agencyClient,"preview",{id:copy.id,revision:1,form:foreignForm,draftRevision:1,replaceOverrides:false,confirmed:true},422);
    await execute(agencyClient,"edit",{id:copy.id,revision:1,definition:{...imported.definition,name:"Client package"}});
    assert.equal((await list(owner)).items.find(({id})=>id===packageId).definition.name,sourceAfterUpdate.name);
    await execute(owner,"delete",{id:packageId,revision:6,confirmed:true});
    assert.equal((await list(agencyClient)).items.find(({id})=>id===copy.id).definition.name,"Client package");
    assert.equal((await readDraft(owner,workingForm)).configuration.fields[0].options[0].cents,159900);
  });
  await t.test("F316-11 · every service and package boundary rejects a concurrent extra item", async () => {
    const independent = {...offer,components:offer.components.map(({serviceId,...item}) => item)};
    for (const [plan,limits] of Object.entries({free:[10,2],starter:[30,10],growth:[100,30],agency:[300,75]})) {
      assign(stranger,plan);
      localSql(`delete from public.workspace_reusable_items where workspace_id='${stranger.id}';`);
      for (const [position,kind] of ["service","package"].entries()) {
        const limit = limits[position];
        const item = kind === "service" ? hours : independent;
        localSql(`insert into public.workspace_reusable_items(workspace_id,id,kind,definition)
          select '${stranger.id}',gen_random_uuid(),'${kind}',$fixture$${JSON.stringify(item)}$fixture$::jsonb
          from generate_series(1,${limit-1});`);
        assert.deepEqual((await list(stranger)).allowance[kind === "service" ? "services" : "packages"],{limit,used:limit-1});
        const results = await Promise.all([1,2].map((number) => action(stranger,"create",{
          definition:{...item,name:"Boundary " + plan + " " + number},
        })));
        assert.deepEqual(results.map(({status}) => status).sort(),[201,409],plan+" "+kind);
        const created = await results.find(({status}) => status === 201).json();
        await execute(stranger,"duplicate",{id:created.id,revision:1},409);
      }
      if (plan === "growth" || plan === "agency") {
        const scope = plan === "growth" ? "workspace" : "agency_owner";
        const pool = plan === "growth" ? stranger.id : stranger.userId;
        const limit = limits[1]+10;
        await execute(stranger,"request-capacity",{blocks:1});
        assert.equal((await list(stranger)).allowance.packages.limit,limits[1]);
        const where = `scope='${scope}' and pool='${pool}'`;
        try {
          localSql(`insert into template_library.package_capacity_entitlements(scope,pool,blocks) values ('${scope}','${pool}',1);
            insert into public.workspace_reusable_items(workspace_id,id,kind,definition)
            select '${stranger.id}',gen_random_uuid(),'package',$fixture$${JSON.stringify(independent)}$fixture$::jsonb from generate_series(1,9);`);
          assert.deepEqual((await list(stranger)).allowance.packages,{limit,used:limit-1});
          const last = await Promise.all([1,2].map((number) => action(stranger,"create",{
            definition:{...independent,name:"Extra capacity " + number},
          })));
          assert.deepEqual(last.map(({status}) => status).sort(),[201,409]);
          assert.deepEqual((await list(stranger)).allowance.packages,{limit,used:limit});
          localSql(`delete from template_library.package_capacity_entitlements where ${where};`);
          assert.deepEqual((await list(stranger)).allowance.packages,{limit:limits[1],used:limit});
          await execute(stranger,"create",{definition:independent},409);
        } finally {
          localSql(`delete from template_library.package_capacity_entitlements where ${where};`);
        }
      }
    }
  });

});

test("Phase 3.11 preview parity and side-effect isolation", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function account(label, makeWorkspace) {
    const email = `preview-${label}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const added = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(added.error, null);
    users.push(added.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    if (!makeWorkspace) return { tab, user: added.data.user.id };
    const id = randomUUID();
    const response = await tab.save("/api/workspaces", "POST", { ...businessB, name: "Preview " + label,
      requestId: id, countryCode: "US", industry: "Home cleaning", contactEmail: "",
    });
    assert.equal(response.status, 201);
    workspaces.push(id);
    return { tab, id, path: "/api/workspaces/" + id, user: added.data.user.id };
  }
  const [owner, unrelated, teammate] = await Promise.all([
    account("studio", true), account("other", true), account("member", false),
  ]);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values ('${owner.id}','${teammate.user}','member');`);
  const draftRequest = await owner.tab.save(owner.path + "/forms", "POST", { action: "create", template: "cleaning" });
  assert.equal(draftRequest.status, 201);
  const { id: form } = await draftRequest.json();
  const draftUrl = owner.path + "/draft?form=" + form;
  const { configuration } = await (await owner.tab.request(draftUrl)).json();
  const published = await owner.tab.save(owner.path + "/forms", "POST", {
    action: "publish", form, revision: 1, lastVersion: 0, publishedVersion: null, pricingChecked: true,
  });
  assert.equal(published.status, 200);
  const { slug } = (await (await owner.tab.request(owner.path + "/forms")).json()).find(({ id }) => id === form);
  const previewUrl = owner.path + "/quote-preview";
  const publicationPreview = previewUrl + "?form=" + form;
  const answers = { rooms: "3", service: "regular", oven: false };
  const draftSample = { ...configuration, title: "Unpublished preview title", pricing: { ...configuration.pricing, base: 8000 } };
  const output = (body, tab = owner.tab, path = previewUrl) => tab.save(path, "POST", body);
  const raw = (name) => localSql(`select count(*) from public.${name} where workspace_id = '${owner.id}';`);
  const tracked = ["workspace_quote_enquiries", "workspace_quote_enquiry_outbox", "workspace_quotation_versions",
    "workspace_quote_form_visits", "workspace_quotation_share_links", "workspace_quotation_acceptances", "workspace_quote_setup_checks"];
  const counters = () => tracked.map(raw);
  const funnel = () => localSql("select event,event_count from public.product_funnel_counts order by day,event;");
  const captures = () => fetch(mail + "/api/v1/messages").then((response) => response.json()).then(({ messages }) => messages.map(({ ID }) => ID).sort());
  const usage = () => localSql(`select used,allowance from public.workspace_quotation_usage('${owner.id}');`);
  const before = { counts: counters(), events: funnel(), mail: await captures(), usage: usage(), draft: await (await owner.tab.request(draftUrl)).json() };

  await t.test("Uses the published snapshot and server-calculates the unsaved draft separately", async () => {
    const response = await owner.tab.request(publicationPreview);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const snapshot = await response.json();
    assert.equal(snapshot.version, 1);
    assert.equal(snapshot.quote.title, configuration.title);
    assert.equal(snapshot.quote.pricing.base, 5000);
    assert.doesNotMatch(JSON.stringify(snapshot), /reusableCopies|formalTerms|automaticIssuance/);
    for (const body of [
      { kind: "email", configuration: draftSample, answers },
      { kind: "email", form, version: 1, answers },
    ]) {
      const result = await output(body);
      assert.equal(result.status, 200);
      const { subject, body: message } = await result.json();
      assert.match(subject, /^\[Sample\]/);
      assert.match(message, /Alex Taylor/);
      assert.match(message, body.configuration ? /155\.00/ : /125\.00/);
      assert.match(message, /example\.test\/quotation/);
      assert.doesNotMatch(message, new RegExp(owner.id));
    }
    assert.equal((await output({ kind: "email", form, version: 2, answers })).status, 409);
    const page = await (await owner.tab.request("/app/builder?form=" + form)).text();
    assert.match(page, /Customer preview/);
    assert.match(page, /Test as customer/);
    assert.match(page, /Published v/);
    assert.equal((await browser().request("/templates/roof-repair-enquiry-roof-001")).status, 200);
  });

  await t.test("Renders labelled PDFs for all three outcomes and rejects missing or forged inputs", async () => {
    for (const outcome of ["exact", "range", "manual"]) {
      const fixed = { ...draftSample, pricingModel: { version: 2, outcome, rangeAllowance: outcome === "range" ? 5000 : 0,
        rules: [], taxes: [], deposit: 0, tip: null } };
      const result = await output({ kind: "pdf", configuration: fixed, answers });
      assert.equal(result.status, 200, `${outcome}: ${result.ok ? "" : await result.clone().text()}`);
      assert.equal(result.headers.get("content-type"), "application/pdf");
      assert.match(result.headers.get("content-disposition"), /sample-quotation\.pdf/);
      assert.match(Buffer.from(await result.arrayBuffer()).toString("ascii", 0, 8), /^%PDF-/);
      if (outcome !== "exact") assert.equal((await output({ kind: "email", configuration: fixed, answers })).status, 422);
    }
    const input = { kind: "email", configuration: draftSample, answers: { ...answers, rooms: "" } };
    assert.equal((await output(input)).status, 422);
    assert.equal((await output({ ...input, answers, total: 1 })).status, 400);
    assert.equal((await output({ ...input, answers, customerEmail: "person@example.test" })).status, 400);
  });

  await t.test("Enforces workspace scopes and creates no live records, usage, analytics or deliveries", async () => {
    assert.equal((await browser().request(publicationPreview)).status, 401);
    assert.equal((await unrelated.tab.request(publicationPreview)).status, 404);
    assert.equal((await unrelated.tab.request(unrelated.path + "/quote-preview?form=" + form)).status, 404);
    assert.equal((await teammate.tab.request(publicationPreview)).status, 200);
    assert.equal((await output({ kind: "email", form, version: 1, answers }, teammate.tab)).status, 403);
    assert.equal((await output({ kind: "pdf", form, version: 1, answers }, unrelated.tab, unrelated.path + "/quote-preview")).status, 404);
    assert.equal((await owner.tab.request(previewUrl, { method: "POST", headers: { Origin: "https://example.test" } })).status, 403);
    assert.deepEqual(counters(), before.counts);
    assert.equal(funnel(), before.events);
    assert.deepEqual(await captures(), before.mail);
    assert.equal(usage(), before.usage);
    assert.deepEqual(await (await owner.tab.request(draftUrl)).json(), before.draft);
    const quote = await (await browser().request("/quote/" + slug)).text();
    assert.doesNotMatch(quote, /Unpublished preview title|Test enquiry complete|alex@example.test/);
  });
});

test("Phase 3.12 pricing studio validation, permissions and isolation", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  const industry = "pricing-studio-" + nonce;
  const plans = ["free", "starter", "growth", "agency"];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id = '${id}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${industry}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  const capabilities = Array.from({ length: 32 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  for (const plan of plans) localSql(`insert into public.pricing_capability_policies
    (industry_key,plan_key,version,premium,allow_compositions,allowed_capabilities,decision_reference)
    values ('${industry}','${plan}',1,${plan !== "free"},${plan !== "free"},array[${capabilities}],'Synthetic pricing studio policy');`);
  function assign(workspace, plan) {
    localSql(`insert into public.workspace_pricing_assignments (workspace_id,industry_key,plan_key,decision_reference)
      values ('${workspace}','${industry}','${plan}','Synthetic pricing studio assignment');`);
  }
  async function actor(label, plan, founder = false) {
    const email = `studio-check-${label}-${nonce}@example.com`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true,
      ...(founder ? { app_metadata: { instantquote_founder: true } } : { user_metadata: { instantquote_founder: true, plan: "agency" } }),
    });
    assert.equal(account.error, null);
    const user = account.data.user.id;
    users.push(user);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    if (!plan) return { user, tab };
    const id = randomUUID();
    const request = await tab.save("/api/workspaces", "POST", { ...businessB, name: "Pricing check " + label,
      requestId: id, countryCode: "US", industry: "Services", contactEmail: "",
    });
    assert.equal(request.status, 201);
    workspaces.push(id);
    assign(id, plan);
    const path = "/api/workspaces/" + id;
    return { user, id, tab, path, studio: path + "/pricing-studio", email, password };
  }
  const [agency, free, starter, growth, member, founder] = await Promise.all([
    actor("agency", "agency"), actor("free", "free"), actor("starter", "starter"),
    actor("growth", "growth"), actor("member"), actor("founder", "free", true),
  ]);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role)
    values ('${agency.id}','${member.user}','member');`);
  const checked = async (response, status) => {
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  };
  const form = (await checked(await agency.tab.save(agency.path + "/forms", "POST", { action: "create", template: "cleaning" }), 201)).id;
  const draftUrl = agency.path + "/draft?form=" + form;
  let draft = await checked(await agency.tab.request(draftUrl), 200);
  const source = { kind: "form", source: form };
  const read = (owner, { kind, source } = { kind: "form", source: form }) =>
    owner.tab.request(owner.studio + "?" + new URLSearchParams({ kind, source }));
  const act = (data, owner = agency) => owner.tab.save(owner.studio, "POST", { ...source, sourceRevision: draft.revision, ...data });
  const answers = { rooms: "3", service: "regular", oven: false };
  const save = (details) => act({ action: "save", name: "Required minimum case", answers, required: true,
    expected: { outcome: "exact", total: 12500 }, ...details });
  const publish = (lastVersion) => agency.tab.save(agency.path + "/forms", "POST", { action: "publish", form, revision: draft.revision,
    lastVersion, publishedVersion: lastVersion || null, pricingChecked: true });
  const run = (scenarios) => act({ action: "run", cases: scenarios.map(({ id, revision }) => ({ id, revision })) });

  await t.test("F312-03/04/21/34 · Agency and MFA Founder authorized, other plans, forged metadata and tenants denied", async () => {
    for (const actor of [free, starter, growth, founder]) {
      assert.equal((await actor.tab.request(actor.studio)).status, 403);
      assert.equal((await act({ action: "simulate", answers, expected: { outcome: "exact", total: 12500 } }, actor)).status, 403);
      assert.equal((await actor.tab.request("/app/pricing-studio")).status, 404);
    }
    assert.equal((await browser().request(agency.studio)).status, 401);
    assert.equal((await free.tab.request(agency.studio)).status, 404);
    assert.equal((await member.tab.request(agency.studio)).status, 403);
    assert.equal((await founder.tab.request(agency.studio)).status, 404);
    const agencyData = await checked(await agency.tab.request(agency.studio), 200);
    assert.equal(agencyData.sources.filter(({ kind }) => kind === "official").length, 70);
    assert.match(await (await agency.tab.request("/app/builder?form=" + form)).text(), /Pricing Testing Studio/);
    assert.equal((await agency.tab.request("/app/pricing-studio?form=" + form)).status, 200);
    const raw = await userClient(agency.email, agency.password);
    assert.ok((await raw.client.from("workspace_pricing_scenarios").select("id")).error);
    assert.ok((await raw.client.rpc("change_pricing_scenarios", { p_workspace_id: agency.id })).error);

    const jar = new Map();
    const session = createServerClient(api, publishable, { cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (entries) => entries.forEach(({ name, value }) => jar.set(name, value)),
    } });
    assert.equal((await session.auth.signInWithPassword({ email: founder.email, password: founder.password })).error, null);
    const factor = await session.auth.mfa.enroll({ factorType: "totp", friendlyName: "Fictional pricing authenticator" });
    assert.equal(factor.error, null);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...factor.data.totp.secret].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const hash = createHmac("sha1", key).update(counter).digest();
    const code = ((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
    assert.equal((await session.auth.mfa.challengeAndVerify({ factorId: factor.data.id, code })).error, null);
    const identity = { ...founder, tab: browser([...jar]) };
    const official = { kind: "official", source: "TPL-EVT-002" };
    const view = await checked(await read(identity, official), 200);
    const preset = view.presets[0];
    const simulated = await checked(await act({ ...official, sourceRevision: view.revision, action: "simulate",
      answers: preset.answers, expected: preset.expected }, identity), 200);
    assert.equal(simulated.result.actual.total, 149900);
    assert.equal(simulated.result.passed, true);
    assert.equal((await read(identity)).status, 404);
  });

  await t.test("F312-07/19/22–28/36 · mandatory tests use server results; appearance changes preserve them", async () => {
    draft = await checked(await agency.tab.save(draftUrl, "PUT", { ...draft, configuration: {
      ...draft.configuration, pricing: { ...draft.configuration.pricing, minimum: 0, discount: 7000 },
    } }), 200);
    const html = await (await agency.tab.request("/app/builder?tab=pricing&form=" + form)).text();
    assert.match(html, /Your discount is unusually high/);
    let view = await checked(await save(), 200);
    assert.equal(view.scenarios.length, 1);
    assert.equal((await publish(0)).status, 422);
    const first = view.scenarios[0];
    view = await checked(await run([first]), 200);
    assert.equal(view.scenarios[0].result.passed, false);
    assert.equal(view.scenarios[0].result.actual.total, 3750);
    assert.equal((await publish(0)).status, 422);
    assert.equal((await act({ action: "run", cases: [{ id: first.id, revision: first.revision, result: { passed: true } }] })).status, 400);
    view = await checked(await save({ id: first.id, scenarioRevision: first.revision, expected: { outcome: "exact", total: 3750 } }), 200);
    assert.equal(view.scenarios[0].result, null);
    const second = view.scenarios[0];
    assert.equal((await save({ id: first.id, scenarioRevision: first.revision })).status, 409);
    assert.equal((await checked(await run([second]), 200)).scenarios[0].result.passed, true);

    draft = await checked(await agency.tab.save(draftUrl, "PUT", { ...draft, configuration: {
      ...draft.configuration, appearance: { primary: "#233344" },
    } }), 200);
    assert.equal((await checked(await read(agency), 200)).scenarios[0].stale, false);
    assert.equal((await publish(0)).status, 200);
    const { slug } = (await checked(await agency.tab.request(agency.path + "/forms"), 200)).find(({ id }) => id === form);
    for (const path of ["/quote/", "/embed/"]) {
      const page = await browser().request(path + slug);
      assert.equal(page.status, 200);
      assert.doesNotMatch(await page.text(), /Your discount is unusually high|Required minimum case|Pricing Testing Studio/);
    }
    draft = await checked(await agency.tab.save(draftUrl, "PUT", { ...draft, configuration: {
      ...draft.configuration, pricing: { ...draft.configuration.pricing, base: 9000 },
    } }), 200);
    view = await checked(await read(agency), 200);
    assert.equal(view.scenarios[0].stale, true);
    assert.equal((await publish(1)).status, 422);
    const snapshot = await checked(await agency.tab.request(agency.path + "/quote-preview?form=" + form), 200);
    assert.equal(snapshot.version, 1);
    assert.equal(snapshot.quote.pricing.base, 5000);
    const official = await checked(await read(agency, { kind: "official", source: "TPL-CLN-001" }), 200);
    assert.equal(official.scenarios.length, 0);
  });

  await t.test("F312-23/24/29–37 · saved/private/reusable checks and batches have no live side effects", async () => {
    const tracked = ["workspace_quote_enquiries", "workspace_quote_enquiry_outbox", "workspace_quotation_versions",
      "workspace_quote_form_visits", "workspace_quotation_acceptances", "workspace_quote_setup_checks"];
    const counters = () => tracked.map((table) => localSql(`select count(*) from public.${table} where workspace_id = '${agency.id}';`));
    const funnel = () => localSql("select event,event_count from public.product_funnel_counts order by day,event;");
    const capture = () => fetch(mail + "/api/v1/messages").then((res) => res.json()).then(({ messages }) => messages.map(({ ID }) => ID).sort());
    const usage = () => localSql(`select used,allowance from public.workspace_quotation_usage('${agency.id}');`);
    const previous = { counts: counters(), events: funnel(), mail: await capture(), usage: usage() };

    const { id: template } = await checked(await agency.tab.save(agency.path + "/templates", "POST", {
      action: "save", id: form, revision: draft.revision, details: { name: "Fictional private configuration" },
    }), 201);
    const { id: reusable } = await checked(await agency.tab.save(agency.path + "/service-library", "POST", {
      action: "create", definition: { kind: "service", name: "Fictional hourly labour", description: "", category: "", currency: "USD",
        rate: { method: "hourly", amount: 2500, measure: { unit: "hours", step: 500 }, taxable: true } },
    }), 201);
    const { id: packageId } = await checked(await agency.tab.save(agency.path + "/service-library", "POST", {
      action: "create", definition: { kind: "package", name: "Fictional service package", description: "", category: "", currency: "USD",
        price: { mode: "fixed", amount: 9900, taxable: true }, discount: null,
        components: [{ id: randomUUID(), name: "Included labour", included: 1000, extra: false,
          rate: { method: "fixed", amount: 5500, taxable: true } }] },
    }), 201);
    for (const [sourceKind, id, amount] of [["private", template, 4950], ["reusable", reusable, 2500], ["reusable", packageId, 9900]]) {
      const location = { kind: sourceKind, source: id };
      const config = await checked(await read(agency, location), 200);
      const sample = await checked(await act({ ...location, sourceRevision: config.revision,
        action: "simulate", answers: sourceKind === "private" ? answers : config.presets[0].answers, expected: { outcome: "exact", total: amount },
      }), 200);
      assert.equal(sample.result.passed, true, JSON.stringify(sample));
    }
    const extra = await checked(await save({ name: "Fictional alternate case", required: false,
      expected: { outcome: "exact", total: 4950 } }), 200);
    const oversized = Array.from({ length: 11 }, () => ({ id: randomUUID(), revision: 1 }));
    assert.equal((await act({ action: "run", cases: oversized })).status, 400);
    const rerun = await checked(await run(extra.scenarios), 200);
    assert.equal(rerun.scenarios.filter(({ result }) => result?.passed).length, 1);
    const optional = rerun.scenarios.find(({ required }) => !required);
    assert.equal((await act({ action: "delete", id: optional.id, scenarioRevision: optional.revision })).status, 200);
    assert.deepEqual({ counts: counters(), events: funnel(), mail: await capture(), usage: usage() }, previous);
  });
});

test("Phase 3.13 draft conflict recovery and authorization", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const workspace of workspaces) localSql(`delete from public.workspaces where id = '${workspace}';`);
    for (const user of users) assert.equal((await service.auth.admin.deleteUser(user)).error, null);
  });
  async function actor(label, createWorkspace = false) {
    const email = `recovery-${label}-${nonce}@example.test`;
    const password = "P-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(account.error, null);
    const actor = account.data.user.id;
    users.push(actor);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    if (!createWorkspace) return { actor, tab };
    const workspace = randomUUID();
    assert.equal((await tab.save("/api/workspaces", "POST", { ...businessB, name: "Recovery sample workspace",
      requestId: workspace, countryCode: "US", industry: "Home cleaning", contactEmail: "",
    })).status, 201);
    workspaces.push(workspace);
    return { actor, tab, workspace, base: "/api/workspaces/" + workspace };
  }
  const [owner, manager, outside] = await Promise.all([actor("owner", true), actor("manager"), actor("outside", true)]);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values ('${owner.workspace}','${manager.actor}','admin');`);
  async function body(response, status) {
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const newForm = async (workspace) => (await body(await workspace.tab.save(workspace.base + "/forms", "POST",
    { action: "create", template: "cleaning" }), 201)).id;
  const form = await newForm(owner);
  const foreign = await newForm(outside);
  const draftUrl = owner.base + "/draft?form=" + form;
  const initial = await body(await owner.tab.request(draftUrl), 200);
  const published = await owner.tab.save(owner.base + "/forms", "POST", {
    action: "publish", form, revision: initial.revision, lastVersion: 0, publishedVersion: null, pricingChecked: true,
  });
  assert.equal(published.status, 200);
  const recover = (who, payload, as = who.actor, base = owner.base, origin = app) => who.tab.request(base + "/draft/recover", {
    method: "POST", headers: { "Content-Type": "application/json", "X-InstantQuote-Editor-Account": as, Origin: origin }, body: JSON.stringify(payload),
  });
  const local = { kind: "form", source: form, id: randomUUID(), revision: initial.revision,
    configuration: { ...initial.configuration, title: "Offline option", pricing: { ...initial.configuration.pricing, base: 8000 } } };

  await t.test("keeps concurrent edits separate and never overwrites the source or its publication", async () => {
    assert.equal((await recover(owner, local)).status, 409);
    const results = await Promise.all([
      owner.tab.save(draftUrl, "PUT", { ...initial, configuration: { ...initial.configuration, title: "Owner title" } }),
      manager.tab.save(draftUrl, "PUT", { ...initial, configuration: { ...initial.configuration, title: "Manager title" } }),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    const current = await body(await owner.tab.request(draftUrl), 200);
    assert.equal(current.revision, 2);
    assert.equal((await owner.tab.save(draftUrl, "PUT", { ...current, revision: 1 })).status, 409);

    assert.deepEqual(await body(await recover(owner, local), 201), { id: local.id });
    assert.deepEqual(await body(await recover(owner, local), 201), { id: local.id });
    const copy = await body(await owner.tab.request(owner.base + "/draft?form=" + local.id), 200);
    assert.equal(copy.revision, 1);
    assert.equal(copy.configuration.title, "Offline option (recovered)");
    assert.equal(copy.configuration.pricing.base, 8000);
    assert.deepEqual(await body(await owner.tab.request(draftUrl), 200), current);
    const snapshots = await body(await owner.tab.request(owner.base + "/forms"), 200);
    assert.equal(snapshots.find(({ id }) => id === local.id).publishedVersion, null);
    assert.equal(snapshots.find(({ id }) => id === form).publishedVersion, 1);
    assert.equal((await body(await owner.tab.request(owner.base + "/quote-preview?form=" + form), 200)).quote.title, initial.configuration.title);
  });

  await t.test("rejects switched sessions, foreign sources, revoked roles, and direct writes", async () => {
    const header = { "X-InstantQuote-Editor-Account": owner.actor, "Content-Type": "application/json" };
    assert.equal((await manager.tab.request(draftUrl, { headers: header })).status, 401);
    assert.equal((await manager.tab.request(draftUrl, { method: "PUT", headers: header, body: JSON.stringify(initial) })).status, 401);
    assert.equal((await recover(manager, { ...local, id: randomUUID() }, owner.actor)).status, 401);
    assert.equal((await recover(owner, { ...local, source: foreign, id: randomUUID() })).status, 404);
    assert.equal((await recover(outside, local)).status, 404);
    assert.equal((await recover(owner, local, owner.actor, owner.base, "https://example.test")).status, 403);
    localSql(`update public.workspace_memberships set role = 'member' where workspace_id = '${owner.workspace}' and user_id = '${manager.actor}';`);
    assert.equal((await recover(manager, { ...local, id: randomUUID() })).status, 403);
    assert.equal((await manager.tab.save(draftUrl, "PUT", initial)).status, 403);
    const direct = await anonymousClient().rpc("recover_quote_draft", {
      p_workspace_id: owner.workspace, p_actor_id: owner.actor, p_kind: "form", p_source: form,
      p_source_revision: 2, p_form_id: randomUUID(), p_configuration: local.configuration, p_policy_token: "legacy",
    });
    assert.ok(direct.error);
  });

  await t.test("recovers a private template conflict into an unpublished quotation draft", async () => {
    const templateUrl = owner.base + "/templates";
    const { id } = await body(await owner.tab.save(templateUrl, "POST", { action: "save", id: form, revision: 2,
      details: { name: "Private recovery test" },
    }), 201);
    const template = await body(await owner.tab.request(templateUrl + "?template=" + id), 200);
    const updated = { ...template.configuration, title: "New private template title" };
    assert.equal((await owner.tab.save(templateUrl, "POST", { action: "edit", id, revision: template.revision, configuration: updated })).status, 200);
    const separate = { kind: "template", source: id, id: randomUUID(), revision: template.revision, configuration: template.configuration };
    assert.equal((await recover(owner, separate)).status, 201);
    assert.equal((await body(await owner.tab.request(owner.base + "/draft?form=" + separate.id), 200)).revision, 1);
    assert.equal((await body(await owner.tab.request(templateUrl + "?template=" + id), 200)).configuration.title, updated.title);
  });
});

test("Phase 3.14 generator lifecycle and restoration allowance", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const policy = "publication-" + nonce;
  const plans = { free: 5, starter: 15, growth: 30, agency: 50 };
  const capabilities = Array.from({ length: 20 }, (_, index) => "'PC" + String(index + 1).padStart(2, "0") + "'").join(",");
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const workspace of workspaces) localSql(`delete from public.workspaces where id = '${workspace}';`);
    localSql(`delete from public.pricing_capability_policies where industry_key = '${policy}';`);
    for (const user of users) assert.equal((await service.auth.admin.deleteUser(user)).error, null);
  });
  async function identity(label, workspace = false) {
    const email = `generator-${label}-${nonce}@example.test`;
    const password = "G-" + randomUUID();
    const account = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: "Fictional " + label } });
    assert.equal(account.error, null);
    const id = account.data.user.id;
    users.push(id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    if (!workspace) return { tab, id };
    const scope = randomUUID();
    assert.equal((await tab.save("/api/workspaces", "POST", { ...businessB, requestId: scope, countryCode: "US",
      industry: "Home cleaning", name: "Fictional publication workspace " + label, contactEmail: "",
    })).status, 201);
    workspaces.push(scope);
    return { tab, id, scope, base: "/api/workspaces/" + scope };
  }
  const [owner, manager, guest] = await Promise.all([identity("owner", true), identity("manager"), identity("other", true)]);
  localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values ('${owner.scope}','${manager.id}','admin');`);
  const check = async (res, status) => {
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  };
  const post = (data, actor = owner) => actor.tab.save(owner.base + "/forms", "POST", data);
  const { id: form } = await check(await post({ action: "create", template: "cleaning" }), 201);
  const get = () => owner.tab.request(owner.base + "/forms").then((res) => check(res, 200)).then((forms) => forms.find(({ id }) => id === form));
  let state = await get();
  const slug = state.slug;
  const draft = owner.base + "/draft?form=" + form;
  let saved = await check(await owner.tab.request(draft), 200);
  let restoredFrom;
  const edit = async (configuration) => {
    saved = await check(await owner.tab.save(draft, "PUT", { revision: saved.revision, configuration: { ...saved.configuration, ...configuration } }), 200);
  };
  const action = (action, extra = {}) => ({ action, form, lastVersion: state.lastVersion, publishedVersion: state.publishedVersion,
    pausedVersion: state.pausedVersion, revision: saved.revision, ...extra });
  const publish = async () => {
    await check(await post(action("publish", { pricingChecked: true })), 200);
    state = await get();
    assert.equal(state.slug, slug);
  };
  const enquiry = (version) => ({ version, submissionKey: randomUUID(), name: "Fictional lead", email: "example@example.test",
    answers: { rooms: "2", service: "regular", oven: false }, consent: true });
  const history = () => owner.tab.request(owner.base + "/forms?form=" + form).then((res) => check(res, 200));
  const publicPath = "/api/public-quotes/" + slug + "/enquiries";
  const guestBrowser = browser();

  await t.test("HP02/09/10 · unavailable hosted links reveal no draft or workspace details", async () => {
    for (const path of ["/quote/example", "/quote/q-" + "a".repeat(32), "/quote/" + slug]) {
      const response = await guestBrowser.request(path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      const html = await response.text();
      assert.match(html, /Quote unavailable/);
      for (const detail of [saved.configuration.title, owner.scope, "Publish a local quote", "Open quote builder"]) {
        assert.ok(!html.includes(detail), `Unavailable page included ${detail}`);
      }
    }
    assert.equal((await guestBrowser.save(publicPath, "POST", enquiry(1))).status, 404);
  });

  await t.test("F314-01–12/17–18/30–33 · concurrent publish, stable link, failed update and stale enquiry", async () => {
    const required = randomUUID();
    localSql(`insert into public.workspace_pricing_scenarios(workspace_id,id,source_kind,source_id,name,answers,expected,required)
      values ('${owner.scope}','${required}','form','${form}','Independently calculated standard clean',
        '{"rooms":"2","service":"regular","oven":false}','{"outcome":"exact","total":10001}',true);`);
    assert.equal((await post(action("publish", { pricingChecked: true }))).status, 422);
    assert.equal((await get()).publishedVersion, null);
    assert.equal(localSql(`select result->>'passed' from public.workspace_pricing_scenarios where id='${required}';`), "false");
    localSql(`update public.workspace_pricing_scenarios set expected='{"outcome":"exact","total":10000}',result=null,
      revision=revision+1 where id='${required}';`);
    await publish();
    assert.equal(localSql(`select result->>'passed' from public.workspace_pricing_scenarios where id='${required}';`), "true");
    localSql(`delete from public.workspace_pricing_scenarios where id='${required}';`);
    const first = saved.configuration;
    const sharePath = `/app/integration?form=${form}&share=1`;
    const signIn = location(await guestBrowser.request(sharePath));
    assert.equal(signIn.searchParams.get("next"), sharePath);
    assert.equal((await guest.tab.request(sharePath)).status, 404);
    const initialPage = await (await guestBrowser.request("/quote/" + slug)).text();
    assert.ok(initialPage.includes(`property="og:url" content="${app}/quote/${slug}"`));
    assert.match(initialPage, /property="og:title" content="[^"]+Fictional publication workspace owner"/);
    assert.doesNotMatch(initialPage, new RegExp(owner.scope));
    assert.equal((await check(await post(action("publish")), 200)).outcome, "unchanged");
    const initialHistory = await history();
    assert.equal(initialHistory.length, 1);
    assert.deepEqual(initialHistory[0].changes, ["First publication"]);
    await edit({ title: "", pricing: { ...first.pricing, base: 9000 } });
    assert.equal((await post(action("publish"))).status, 422);
    assert.match(await (await guestBrowser.request("/quote/" + slug)).text(), new RegExp(first.title));
    await edit({ title: "Updated service estimate" });
    const draftPage = await (await guestBrowser.request("/quote/" + slug)).text();
    assert.doesNotMatch(draftPage, /Updated service estimate/);
    const request = action("publish");
    const responses = await Promise.all([post(request), post(request, manager)]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    state = await get();
    assert.equal(state.publishedVersion, 2);
    assert.equal(state.slug, slug);

    assert.deepEqual((await history())[0].changes, ["Pricing", "Form settings"]);

    const stale = await check(await guestBrowser.save(publicPath, "POST", enquiry(1)), 409);
    assert.equal(stale.code, "stale");
    assert.equal(stale.publication.version, 2);
    assert.equal(stale.publication.quote.pricing.base, 9000);
    assert.doesNotMatch(JSON.stringify(stale), /automaticIssuance|publication_intent|publisher_label|reusableCopies/);
    assert.equal(localSql(`select count(*) from public.workspace_quote_enquiries where workspace_id = '${owner.scope}'`), "0");
    assert.equal((await guestBrowser.save(publicPath, "POST", enquiry(2))).status, 201);
    const updatedPage = await (await guestBrowser.request("/quote/" + slug)).text();
    assert.ok(updatedPage.includes(`property="og:url" content="${app}/quote/${slug}"`));
    assert.match(updatedPage, /property="og:title" content="Updated service estimate/);
    const dashboard = await (await owner.tab.request("/app")).text();
    assert.match(dashboard, new RegExp("/quote/" + slug));
    assert.match(dashboard, /Copy public link for Updated service estimate/);
    assert.ok(dashboard.includes(sharePath.replace("&","&amp;")));
    assert.doesNotMatch(await (await guest.tab.request("/app")).text(), new RegExp("/quote/" + slug));
  });

  await t.test("F314-13–16 · authorized snapshot preview and independent draft restoration with displaced edits kept", async () => {
    const preview = owner.base + "/quote-preview?form=" + form + "&version=1";
    const previous = await check(await owner.tab.request(preview), 200);
    assert.equal(previous.quote.pricing.base, 5000);
    assert.equal((await guest.tab.request(preview)).status, 404);
    assert.equal((await guestBrowser.request(preview)).status, 401);
    await edit({ title: "Pending edits to keep" });
    assert.equal((await post(action("restore", { restoreVersion: 1 }))).status, 400);
    const { backup } = await check(await post(action("restore", { restoreVersion: 1, confirmed: true })), 200);
    assert.ok(backup);
    const displaced = await check(await owner.tab.request(owner.base + "/draft?form=" + backup), 200);
    assert.equal(displaced.configuration.title, "Pending edits to keep (before restore)");
    assert.equal((await get()).publishedVersion, 2);
    assert.match(await (await guestBrowser.request("/embed/" + slug)).text(), /Updated service estimate/);
    saved = await check(await owner.tab.request(draft), 200);
    assert.equal(saved.configuration.pricing.base, 5000);
    await publish();
    const latest = (await history())[0];
    restoredFrom = latest.restoredFrom;
    assert.equal(restoredFrom, 1);
    assert.equal(latest.changes[0], "Restored draft");
    const restored = await (await guestBrowser.request("/quote/" + slug)).text();
    assert.ok(restored.includes(`property="og:url" content="${app}/quote/${slug}"`));
    assert.doesNotMatch(restored, /property="og:title" content="Updated service estimate/);
  });

  await t.test("F314-20–23/26/28 · paused and archived links render the safe message and resume uses the same snapshot", async () => {
    assert.equal((await post(action("availability", { unavailable: { message: "Closed for the season", contact: { kind: "email", value: "a@test.example?subject=Injected" } } }))).status, 400);
    await check(await post(action("availability", { unavailable: { message: "Closed for the season", contact: { kind: "phone", value: "+1 (202) 555-0123" } } })), 200);
    await check(await post(action("pause")), 200);
    state = await get();
    assert.equal(state.publishedVersion, null);
    assert.equal(state.pausedVersion, 3);
    for (const prefix of ["/quote/", "/embed/"]) {
      const html = await (await guestBrowser.request(prefix + slug)).text();
      assert.match(html, /Closed for the season/);
      assert.match(html, /tel:\+12025550123/);
    }
    const pausedPage = await (await guestBrowser.request("/quote/" + slug)).text();
    assert.doesNotMatch(pausedPage, /property="og:(title|url)"/);
    const unavailable = await check(await guestBrowser.save(publicPath, "POST", enquiry(3)), 404);
    assert.equal(unavailable.code, "unavailable");
    assert.equal(unavailable.unavailable.message, "Closed for the season");
    localSql(`update public.workspaces set quote_form_publish_limit=0 where id='${owner.scope}';`);
    assert.equal((await post(action("resume"))).status, 409);
    localSql(`update public.workspaces set quote_form_publish_limit=null where id='${owner.scope}';`);
    assert.equal((await post(action("resume"), guest)).status, 404);
    await check(await post(action("resume")), 200);
    state = await get();
    assert.equal(state.publishedVersion, 3);
    assert.equal(state.slug, slug);
    assert.doesNotMatch(await (await guestBrowser.request("/quote/" + slug)).text(), /Closed for the season/);
    await check(await post(action("archive")), 200);
    state = await get();
    assert.match(await (await guestBrowser.request("/quote/" + slug)).text(), /Closed for the season/);
    assert.equal((await post(action("resume"))).status, 400);
    assert.equal(localSql(`select count(*) from public.workspace_quote_enquiries where workspace_id = '${owner.scope}'`), "1");
    await publish();
  });

  await t.test("F314-24–29/35 · limits exclude current and downgrade retains all protected records", async () => {
    for (const [plan] of Object.entries(plans)) {
      localSql(`insert into public.pricing_capability_policies(industry_key,plan_key,version,premium,allowed_capabilities,decision_reference)
        values ('${policy}','${plan}',1,${plan !== "free"},array[${capabilities}],'Synthetic retention policy');`);
    }
    for (let index = state.lastVersion + 1; index <= 7; index++) {
      await edit({ title: "Retention version " + index });
      await publish();
    }
    const assign = (plan) => localSql(`insert into public.workspace_pricing_assignments(workspace_id,industry_key,plan_key,decision_reference)
      values ('${owner.scope}','${policy}','${plan}','Synthetic retention assignment');`);
    for (const [plan, allowance] of Object.entries(plans)) {
      assign(plan);
      const result = await service.rpc("quote_restore_limit", { p_workspace_id: owner.scope });
      assert.equal(result.data, allowance);
    }
    assert.equal((await history()).filter(({ restorable }) => restorable).length, 6);
    assign("free");
    const versions = await history();
    assert.equal(versions.length, 7);
    assert.equal(versions.filter(({ restorable }) => restorable).length, 5);
    assert.equal(versions.find(({ version }) => version === 7).restorable, false);
    assert.equal(versions.find(({ version }) => version === 2).restorable, true);
    assert.equal(versions.find(({ version }) => version === 1).restorable, false);
    assert.equal((await post(action("restore", { restoreVersion: 1, confirmed: true }))).status, 409);
    await check(await post(action("restore", { restoreVersion: 2, confirmed: true })), 200);
    assert.equal((await get()).publishedVersion, 7);
  });
  await t.test("F316-11 · all restoration windows enforce the older boundary",async () => {
    // Seed immutable prior snapshots to test the real server boundary without
    // publishing 45 unrelated templates via the browser.
    localSql(`begin;
      select set_config('instantquote.pricing_policy_token',public.workspace_pricing_policy('${owner.scope}')->>'token',true);
      insert into public.workspace_quote_versions(workspace_id,form_id,version,draft_revision,configuration,business_name,brand_color,currency,published_by)
        select workspace_id,form_id,i,draft_revision,jsonb_set(configuration,'{title}',to_jsonb('Boundary version '||i)),
          business_name,brand_color,currency,published_by
        from public.workspace_quote_versions cross join generate_series(8,52) i
        where workspace_id='${owner.scope}' and form_id='${form}' and version=7;
      update public.workspace_quote_forms set last_version=52,published_version=52
        where workspace_id='${owner.scope}' and id='${form}';
      commit;`);
    state = await get();
    saved = await check(await owner.tab.request(draft),200);
    for (const [plan,limit] of Object.entries(plans)) {
      localSql(`insert into public.workspace_pricing_assignments(workspace_id,industry_key,plan_key,decision_reference)
        values ('${owner.scope}','${policy}','${plan}','Synthetic retention boundary');`);
      const oldest = 52-limit;
      const restore = (target) => post(action("restore",{restoreVersion:target,confirmed:true}));
      await check(await restore(oldest-1),409);
      const simultaneous = await Promise.all([restore(oldest),restore(oldest+1)]);
      assert.deepEqual(simultaneous.map(({status})=>status).sort(),[200,409],plan);
      saved = await check(await owner.tab.request(draft),200);
      await check(await restore(oldest),200);
      saved = await check(await owner.tab.request(draft),200);
      assert.equal(saved.configuration.title,oldest === 2 ? "Updated service estimate" : "Boundary version "+oldest);
      assert.equal((await get()).publishedVersion,52);
    }
    assert.equal(localSql(`select count(*) from public.workspace_quote_versions where workspace_id='${owner.scope}' and form_id='${form}';`),"52");
  });

});

test("Phase 3.15 Founder Studio authorization and configuration lifecycle", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const founderId = randomUUID();
  const industry = "founder-fixture-" + nonce;
  const template = "TPL-QA" + nonce.slice(0,8).toUpperCase() + "-001";
  const keys = "'"+industry+"','"+template+"'";
  const people = [];
  let artworkId;
  const workspace = randomUUID();
  const policy = "agency-studio-" + nonce;
  const url = "/api/founder/product";
  t.after(async () => {
    if (artworkId) {
      await service.storage.from("product-artwork").remove(["small","cover"].map((size) => `sandbox/${artworkId.replaceAll("-","")}/${size}.webp`));
      localSql(`delete from public.product_artwork where id='${artworkId}';`);
    }
    localSql(`delete from public.workspaces where id='${workspace}';
      delete from public.pricing_capability_policies where industry_key='${policy}';
      update public.product_configurations set active_version=null where key in (${keys});
      delete from public.product_configuration_versions where key in (${keys});
      delete from public.product_configurations where key in (${keys});
      delete from public.product_configuration_audit where key in (${keys});`);
    for (const person of people) assert.equal((await service.auth.admin.deleteUser(person)).error,null);
  });
  async function actor(name,founder = false) {
    const email = `product-${name}-${nonce}@example.test`;
    const password = "QA-" + randomUUID();
    const account = await service.auth.admin.createUser({email,password,email_confirm:true,
      app_metadata:founder ? {instantquote_founder:true} : {},user_metadata:founder ? {} : {instantquote_founder:true}});
    assert.equal(account.error,null);
    people.push(account.data.user.id);
    const tab = browser();
    assert.equal(location(await tab.auth("login",{email,password})).pathname,"/app");
    return {tab,email,password,id:account.data.user.id};
  }
  const [founder, agency] = await Promise.all([actor("founder",true), actor("agency")]);
  assert.equal((await agency.tab.save("/api/workspaces","POST",{...businessB,contactEmail:"",countryCode:"US",industry:"Home cleaning",requestId:workspace})).status,201);
  localSql(`insert into public.pricing_capability_policies(industry_key,plan_key,version,premium,allow_compositions,
  allowed_capabilities,decision_reference) values ('${policy}','agency',1,true,true,array['PC01','PC02','PC05','PC06','PC11','PC12'],'Synthetic test');
  insert into public.workspace_pricing_assignments(workspace_id,industry_key,plan_key,decision_reference)
    values ('${workspace}','${policy}','agency','Synthetic test');`);
  const base = "/api/workspaces/" + workspace;
  const checked = async (response,status) => {
    const data = await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  };
  const list = (tab = founder.tab) => tab.request(url+"?environment=sandbox");
  const catalog = () => browser().request("/templates");
  const change = (kind,key,revision,action,extra={},tab=founder.tab) =>
    tab.save(url,"POST",{environment:"sandbox",kind,key,revision,action,...extra});

  await t.test("F315-01/23–27 · Founder requires live MFA and Agency and direct database access are denied", async () => {
    assert.equal((await list(browser())).status,401);
    assert.equal((await list(agency.tab)).status,403);
    assert.equal((await agency.tab.request("/app/founder")).status,404);
    assert.equal((await list()).status,403);
    assert.match(await (await founder.tab.request("/app/founder")).text(),/Verify your identity/);
    assert.equal((await agency.tab.save("/api/founder/mfa","POST",{action:"prepare"})).status,403);
    const raw = await userClient(agency.email,agency.password);
    assert.ok((await raw.client.from("product_configurations").select("draft")).error);
    assert.ok((await raw.client.from("product_configuration_versions").select("snapshot")).error);
    assert.ok((await raw.client.from("product_configuration_audit").select("actor")).error);
    assert.ok((await raw.client.rpc("change_product_configuration", {p_environment:"sandbox",p_kind:"industry",p_key:industry,
      p_revision:0,p_action:"save",p_snapshot:{},p_actor:founderId,p_restore_version:null,p_catalogue_epoch:0})).error);

    const enrollment = await checked(await founder.tab.save("/api/founder/mfa","POST",{action:"prepare"}),200);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...enrollment.setup].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5,"0")).join("");
    const secret = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte,2)));
    const totp = () => {
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
      const hash = createHmac("sha1",secret).update(counter).digest();
      return ((hash.readUInt32BE(hash.at(-1)&15)&0x7fffffff)%1_000_000).toString().padStart(6,"0");
    };
    await checked(await founder.tab.save("/api/founder/mfa","POST",{action:"verify",factor:enrollment.factors[0].id,code:totp()}),200);
    await checked(await list(),200);
    assert.equal((await founder.tab.request("/app/founder")).status,200);
    assert.equal((await founder.tab.request(url,{method:"POST",headers:{Origin:"https://example.test"}})).status,403);
  });

  let sandboxArtwork;
  await t.test("F315-14/23/25 · Founder artwork is optimized, scoped and private until release",async () => {
    const endpoint = "/api/founder/artwork?environment=sandbox";
    const formData = (buffer,type,rights) => {
      const form = new FormData();
      form.set("image",new File([buffer],"artwork-test.png",{type}));
      form.set("title","Fictional image asset");
      form.set("provenance","Synthetic colour fixture");
      if (rights) form.set("rights","confirmed");
      return form;
    };
    const png = await sharp({create:{width:1100,height:700,channels:3,background:"#255480"}}).png().toBuffer();
    const send = (tab,body) => tab.request(endpoint,{method:"POST",body});
    assert.equal((await send(agency.tab,formData(png,"image/png",true))).status,403);
    assert.equal((await send(founder.tab,formData(png,"image/png",false))).status,422);
    assert.equal((await send(founder.tab,formData(Buffer.from("not an image"),"image/png",true))).status,422);
    const artwork = await checked(await send(founder.tab,formData(png,"image/png",true)),201);
    sandboxArtwork = artwork.key;
    const id = artwork.key.split("-")[2];
    artworkId = id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,"$1-$2-$3-$4-$5");
    assert.equal((await browser().request("/api/catalogue-artwork/"+artwork.key+"/cover")).status,404);
    assert.equal((await agency.tab.request("/api/catalogue-artwork/"+artwork.key+"/cover")).status,404);
    for (const [size,width] of [["small",640],["cover",1100]]) {
      const response = await founder.tab.request("/api/catalogue-artwork/"+artwork.key+"/"+size);
      assert.equal(response.status,200);
      assert.equal(response.headers.get("content-type"),"image/webp");
      assert.match(response.headers.get("cache-control"),/no-store/);
      assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width,width);
    }
    assert.equal((await checked(await founder.tab.request(endpoint),200)).find(({key}) => key === artwork.key).provenance,"Synthetic colour fixture");
  });

  await t.test("F315-02–04/16–20/25–26/29 · private release, revision checks, validation, activation and history", async () => {
    const name = "Synthetic Textile Restoration " + nonce;
    const industryData = {name:"Synthetic textile services",description:"Fictional services for verification",category:"Fabric care",
      defaults:"",essentials:["PC01","PC02"],recommendations:["PC10"]};
    await checked(await change("industry",industry,0,"save",{configuration:industryData}),200);
    await checked(await change("industry",industry,0,"save",{configuration:industryData}),409);
    await checked(await change("industry",industry,1,"activate"),200);
    const {id:form} = await checked(await agency.tab.save(base+"/forms","POST",{action:"create",template:"cleaning"}),201);
    const draft = await checked(await agency.tab.request(base + "/draft?form="+form),200);
    const configuration = {schemaVersion:1,industry:template,title:name,currencyOverride:"USD",
      pricing:{base:2000,minimum:0,surcharge:0,discount:0},
      fields:[{id:"items",label:"Garments",kind:"quantity",rate:5000,required:true,options:[]}],
      design:{templateId:template,revision:1,artwork:sandboxArtwork,frame:"panel",layout:"single",accent:"#225642"}};
    const definition = {industry,name,description:"Fictional stain and fabric restoration",business:"Sample Textile Workshop",tier:"Free",theme:"",
      aliases:["mending service"],services:["garment restoration"],related:[],configuration,visualReview:true,
      fixtures:[{name:"Two garments",answers:{items:"2"},expected:{outcome:"exact",total:12345},plan:"free"}]};
    await checked(await change("template",template,0,"save",{environment:"live",configuration:definition}),422);
    await checked(await change("template",template,0,"save",{configuration:definition}),200);
    await checked(await change("template",template,1,"activate"),422);
    const valid = {...definition,fixtures:[{...definition.fixtures[0],expected:{outcome:"exact",total:12000}}]};
    await checked(await change("template",template,1,"save",{configuration:valid}),200);
    const scenario = await checked(await change("template",template,2,"test"),200);
    assert.equal(scenario.results[0].passed,true);
    assert.equal(scenario.results[0].actual.total,12000);
    await checked(await change("template",template,2,"activate"),200);
    await checked(await change("template",template,3,"retire"),200);
    await checked(await change("template",template,4,"restore",{version:1}),200);
    await checked(await change("template",template,5,"activate"),200);
    const history = await checked(await founder.tab.request(`${url}?environment=sandbox&kind=template&key=${template}`),200);
    assert.deepEqual(history.history.map(({action}) => action),["activate","retire","activate"]);
    assert.equal(history.audit.filter(({action}) => action === "restore").length,1);
    assert.ok(history.audit.every(({actor}) => actor === founder.id));
    assert.doesNotMatch(await (await catalog()).text(),new RegExp(name));
    assert.equal((await browser().request("/templates/"+template.toLowerCase())).status,404);
    assert.equal((await agency.tab.save(base+"/forms","POST",{action:"create",template})).status,400);
    assert.deepEqual(await checked(await agency.tab.request(base+"/draft?form="+form),200),draft);
  });
  await t.test("F315-09–10/35–39 · transactional allowance, add-on and entitlement updates and rollback", () => {
    const steps = [
      ["limits","agency",'{"privateTemplates":99,"services":299,"packages":74,"versions":49}'],
      ["feature","package-capacity",'{"enabled":true,"blockSize":10,"monthlyPrice":250}'],
      ["entitlement",policy+"-agency",JSON.stringify({industryKey:policy,plan:"agency",premium:true,allowCompositions:true,
        allowed:["PC01","PC02","PC10"],templates:[],decision:"Synthetic rollback fixture"})],
    ];
    const result = localSql(`begin; set local role service_role;
      ${steps.map(([kind,key,settings]) => `
        select public.change_product_configuration('live','${kind}','${key}',0,'save','${settings}','${founder.id}',null,0)->>'status';
        select public.change_product_configuration('live','${kind}','${key}',1,'activate','${settings}','${founder.id}',null,
          (select coalesce(max(id),0) from public.product_configuration_audit where environment='live' and action in ('activate','retire')))->>'status';
      `).join("")}
      select allowance from template_library.quote_template_limits where plan='agency';
      select service_limit||'/'||package_limit from template_library.reusable_limits where plan='agency';
      select public.quote_restore_limit('${workspace}');
      select block_size||'/'||monthly_price from template_library.package_capacity_settings;
      select public.workspace_pricing_policy('${workspace}') #> '{policy,allowed}';
      rollback;`);
    assert.equal(result,"saved\nsaved\nsaved\nsaved\nsaved\nsaved\n99\n299/74\n49\n10/250\n[\"PC01\", \"PC02\", \"PC10\"]");
    assert.equal(localSql("select service_limit||'/'||package_limit from template_library.reusable_limits where plan='agency';"),"300/75");
    assert.equal(localSql("select block_size||'/'||monthly_price from template_library.package_capacity_settings;"),"10/200");
  });

});

test("Phase 4.3 public website integration and scoped WordPress connections", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const workspace of workspaces) localSql(`delete from public.workspaces where id = '${workspace}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function account(label) {
    const email = `website-${label}-${nonce}@example.test`;
    const password = "Fictional-" + randomUUID();
    const result = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(result.error, null);
    const actor = result.data.user.id;
    users.push(actor);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    const id = randomUUID();
    assert.equal((await tab.save("/api/workspaces", "POST", { ...businessB, requestId: id,
      name: "Fictional website fixture " + label, industry: "Home cleaning", contactEmail: "", countryCode: "US" })).status, 201);
    workspaces.push(id);
    return { tab, id, actor, email, password, base: "/api/workspaces/" + id };
  }
  const [owner, other] = await Promise.all([account("owner"), account("other")]);
  const guest = browser();
  const create = await owner.tab.save(owner.base + "/forms", "POST", { action: "create", template: "cleaning" });
  assert.equal(create.status, 201);
  const { id: form } = await create.json();
  const { slug } = (await (await owner.tab.request(owner.base + "/forms")).json()).find(({ id }) => id === form);
  const publish = (revision, prior = 0) => owner.tab.save(owner.base + "/forms", "POST", {
    action: "publish", form, lastVersion: prior, publishedVersion: prior || null, revision, pricingChecked: true,
  });
  assert.equal((await publish(1)).status, 200);
  const endpoint = owner.base + "/website-integrations";
  const hosted = "/quote/" + slug;
  const wizard = "/app/integration?form=" + form;
  const website = `https://iq-${nonce}.example.org/`;
  const save = (action, parameters = {}, tab = owner.tab) => tab.save(endpoint, "POST", { action, form, ...parameters });
  async function response(result, status) {
    const value = await result.json();
    assert.equal(result.status, status, JSON.stringify(value));
    return value;
  }

  let item;
  await t.test("IE23/37/44/50/65/68 · discovery, no-code entry, saved setup and tenant permissions", async () => {
    const html = await (await owner.tab.request(wizard)).text();
    assert.match(html, /Your quotation is live!/);
    assert.match(html, /Connect my website/);
    assert.match(html, /Share my quotation directly/);
    assert.doesNotMatch(html, /Example iframe markup/);
    assert.equal((await owner.tab.request(wizard)).headers.get("x-frame-options"), "DENY");
    assert.equal((await guest.request("/embed/" + slug)).headers.get("x-frame-options"), null);
    assert.equal((await save("detect", { website: "https://127.0.0.1/" })).status, 400);
    assert.equal((await save("detect", { website }, other.tab)).status, 404);
    assert.equal((await save("detect", { website }, guest)).status, 401);
    assert.equal((await owner.tab.request(endpoint, { method: "POST", headers: { Origin: "https://other.example.org", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "detect", form, website }) })).status, 403);
    const detected = await response(await save("detect", { website }), 200);
    assert.equal(detected.platform, "unknown");
    item = await response(await save("save", { method: "inline", website, platform: "wordpress", step: "install" }), 201);
    assert.equal(item.website, website);
    assert.deepEqual(await response(await owner.tab.request(endpoint + "?form=" + form), 200), [item]);

    localSql(`insert into public.workspace_memberships(workspace_id,user_id,role) values ('${owner.id}','${other.actor}','member');`);
    assert.equal((await save("save", { method: "inline", website, platform: "wordpress", step: "install" }, other.tab)).status, 403);
    const { client } = await userClient(owner.email, owner.password);
    assert.ok((await client.from("workspace_website_integrations").select("*")).error);
    assert.ok((await anonymousClient().rpc("take_website_scan", { p_workspace_id: owner.id })).error);
    const firstScans = await Promise.all(Array.from({ length: 5 }, () => save("detect", { website })));
    assert.deepEqual(firstScans.map(({ status }) => status), [200, 200, 200, 200, 200]);
    assert.equal((await save("detect", { website })).status, 429);
    localSql(`delete from public.workspace_website_scan_budget where workspace_id = '${owner.id}';`);
  });

  await t.test("IE10/IE17/IE25/IE31/IE40, PW12/PW13/PW18/PW21/PW22 · scoped proof, popup mode, republish and revocation", async () => {
    const verifier = createHash("sha256").update(randomUUID()).digest("hex");
    const challenge = createHash("sha256").update(verifier).digest("hex");
    const connect = (proof = verifier, site = website) => guest.save("/api/website-integrations/connection", "POST", { verifier: proof, website: site });
    const frame = `/embed/${slug}?installation=${item.id}`;
    assert.match(await (await guest.request(frame)).text(), /Quote unavailable/);
    assert.equal((await connect()).status, 404);
    assert.equal((await save("authorize", { id: item.id, challenge, website }, other.tab)).status, 403);
    assert.equal((await save("authorize", { id: item.id, challenge, website: "https://other.example.org/" })).status, 400);
    assert.equal((await save("authorize", { id: item.id, challenge, website })).status, 200);
    localSql(`update public.workspace_website_integrations set connection_expires_at = now() - interval '1 second' where id = '${item.id}';`);
    assert.equal((await connect()).status, 404);
    assert.equal((await save("authorize", { id: item.id, challenge, website })).status, 200);
    assert.equal((await connect("a".repeat(64))).status, 404);
    assert.equal((await connect(verifier, "https://other.example.org/")).status, 404);
    const results = await Promise.all([connect(), connect()]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 404]);
    const granted = await results.find(({ status }) => status === 200).json();
    assert.equal(granted.slug, slug);
    assert.equal(granted.installation, item.id);
    assert.ok(granted.title);
    assert.doesNotMatch(JSON.stringify(granted), /workspace_id|connection_hash|draft|verifier/);
    let autoChecked;
    for (let attempt = 0; attempt < 35; attempt++) {
      autoChecked = (await response(await owner.tab.request(endpoint + "?form=" + form), 200)).find(({ id }) => id === item.id);
      if (autoChecked?.checked_at) break;
      await setTimeout(200);
    }
    assert.ok(autoChecked?.checked_at, "The approved WordPress connection triggers a scoped check.");
    assert.equal(autoChecked.checks.website, "unverified");

    const sizing = "&parent=" + encodeURIComponent(new URL(website).origin) + "&instance=" + randomUUID();
    const publicFrame = await (await guest.request(frame + sizing)).text();
    assert.match(publicFrame, /data-published-version="1"/);
    assert.doesNotMatch(publicFrame, /connection_hash|connection_expires_at|workspace_id/);
    assert.match(await (await guest.request(frame + "&parent=https%3A%2F%2Fother.example.org")).text(), /Quote unavailable/);
    const origin = new URL(website).origin;
    const manifest = "/api/website-integrations/widget/" + item.id;
    const manifestRequest = (origin) => guest.request(manifest, { headers: origin ? { Origin: origin } : {} });
    const options = { label: "Plan my quote", color: "#806344", position: "left", style: "both", floating: true };
    const changeMode = (mode, settings = options, tab = owner.tab) => save("widget", { id: item.id, mode, settings }, tab);
    const inline = await response(await manifestRequest(origin), 200);
    assert.equal(inline.mode, "inline");
    assert.equal((await manifestRequest()).status, 404);
    assert.equal((await manifestRequest("https://other.example.org")).headers.get("access-control-allow-origin"), null);
    assert.equal((await changeMode("popup", options, other.tab)).status, 403);
    assert.equal((await changeMode("popup", options, guest)).status, 401);
    assert.equal((await changeMode("popup", { ...options, color: "url(unsafe)" })).status, 400);
    assert.equal((await changeMode("popup", { ...options, position: "top" })).status, 400);
    const popup = await response(await changeMode("popup"), 200);
    assert.equal(popup.id, item.id);
    assert.equal(popup.widget_mode, "popup");
    assert.ok(popup.checked_at && popup.checked_at >= autoChecked.checked_at);
    assert.equal(popup.checks.rendering, "unverified");
    const publishedWidget = await manifestRequest(origin);
    assert.equal(publishedWidget.headers.get("access-control-allow-origin"), origin);
    assert.equal(publishedWidget.headers.get("cache-control"), "no-store");
    const descriptor = await response(publishedWidget, 200);
    assert.deepEqual(descriptor, { ...inline, mode: "popup", popup: { ...options, ink: "#ffffff" } });
    assert.match(await (await guest.request(frame + sizing + "&display=popup")).text(), /data-published-version="1"/);
    assert.match(await (await guest.request(frame + "&display=popup")).text(), /Quote unavailable/);
    const draft = owner.base + "/draft?form=" + form;
    const saved = await (await owner.tab.request(draft)).json();
    assert.equal((await owner.tab.save(draft, "PUT", { revision: saved.revision,
      configuration: { ...saved.configuration, title: "Updated website estimate" } })).status, 200);
    assert.equal((await publish(saved.revision + 1, 1)).status, 200);
    assert.match(await (await guest.request(frame + sizing)).text(), /data-published-version="2"/);
    assert.match(await (await guest.request(hosted)).text(), /Updated website estimate/);
    assert.equal((await response(await manifestRequest(origin), 200)).title, "Updated website estimate");
    assert.equal((await response(await changeMode("inline"), 200)).id, item.id);
    assert.equal((await response(await manifestRequest(origin), 200)).mode, "inline");
    assert.equal((await save("remove", { id: item.id }, other.tab)).status, 403);
    assert.equal((await save("remove", { id: item.id })).status, 200);
    assert.match(await (await guest.request(frame)).text(), /Quote unavailable/);
    assert.equal((await manifestRequest(origin)).status, 404);
    assert.match(await (await guest.request(hosted)).text(), /Updated website estimate/);
  });

  await t.test("IE29/IE43/IE70 · verification reports insufficient evidence without blocking direct sharing", async () => {
    const button = await response(await save("save", { method: "button", website, platform: "unknown", step: "verify" }), 201);
    assert.equal((await save("verify", { id: button.id, page: "https://unrelated.example.org/" })).status, 400);
    const checked = await response(await save("verify", { id: button.id, page: website }), 200);
    assert.equal(checked.checks.website, "unverified");
    assert.equal(checked.checks.placement, "unverified");
    assert.equal(checked.checks.publication, "pass");
    assert.equal(checked.checks.rendering, "pass");
    assert.equal(checked.checks.version, 2);
    assert.equal((await guest.request(hosted)).status, 200);
  });

  await t.test("HC03–04/14/19–28 · hosted and independent site checks use live evidence without diagnostic side effects", async () => {
    localSql(`delete from public.workspace_website_scan_budget where workspace_id = '${owner.id}';`);
    const badScope = randomUUID();
    const installed = await response(await save("save", { method: "button", website, platform: "unknown", step: "verify" }), 201);
    const another = await response(await save("save", { method: "button", website: "https://other.example.org/", platform: "unknown", step: "install" }), 201);
    assert.equal((await save("health", {}, guest)).status, 401);
    assert.equal((await save("health", {}, other.tab)).status, 403);
    assert.equal((await save("verify", { id: badScope })).status, 404);
    assert.equal((await save("verify", { id: installed.id, page: "https://127.0.0.1/" })).status, 400);
    const healthy = await response(await save("health"), 200);
    assert.equal(healthy.checks.qr, "pass");
    assert.equal(healthy.checks.hosted, "pass");
    assert.equal(healthy.checks.lastSuccessful, healthy.checked_at);
    assert.deepEqual(await response(await owner.tab.request(endpoint + "?scope=hosted&form=" + form), 200), healthy);
    assert.equal((await other.tab.request(endpoint + "?scope=hosted&form=" + form)).status, 403);
    const editedPath = owner.base + "/draft?form=" + form;
    const draft = await response(await owner.tab.request(editedPath), 200);
    await response(await owner.tab.save(editedPath, "PUT", { revision: draft.revision,
      configuration: { ...draft.configuration, title: "Rechecked estimate" } }), 200);
    assert.equal((await publish(draft.revision + 1, 2)).status, 200);
    let republished;
    for (let attempt = 0; attempt < 35; attempt++) {
      republished = await response(await owner.tab.request(endpoint + "?scope=hosted&form=" + form), 200);
      if (republished?.checks.version === 3) break;
      await setTimeout(150);
    }
    assert.equal(republished.checks.version, 3);
    assert.equal(republished.checks.lastSuccessful, republished.checked_at);
    const checked = await response(await save("verify", { id: installed.id }), 200);
    assert.equal(checked.checks.rendering, "pass");
    assert.equal(checked.checks.website, "unverified");
    const installations = await response(await owner.tab.request(endpoint + "?form=" + form), 200);
    assert.equal(installations.find(({ id }) => id === installed.id).checked_at, checked.checked_at);
    assert.equal(installations.find(({ id }) => id === another.id).checked_at, null);
    const retry = await response(await save("verify", { id: installed.id }), 200);
    assert.ok(retry.checked_at >= checked.checked_at);
    assert.equal((await owner.tab.save(owner.base + "/forms", "POST", { action: "pause", form, lastVersion: 3, publishedVersion: 3 })).status, 200);
    const paused = await response(await save("verify", { id: installed.id }), 200);
    assert.equal(paused.checks.hosted, "failed");
    assert.equal(paused.checks.publication, "failed");
    assert.ok(paused.checks.notes.hosted.includes("paused or archived"));
    const unavailableHosted = await response(await save("health"), 200);
    assert.equal(unavailableHosted.checks.qr, "failed");
    assert.equal(unavailableHosted.checks.lastSuccessful, republished.checked_at);
    assert.equal((await save("health")).status, 200);
    assert.equal((await save("health")).status, 429);
    for (const table of ["workspace_quote_enquiries", "workspace_quote_enquiry_outbox", "workspace_quotation_outcome_events"]) {
      assert.equal(localSql(`select count(*) from public.${table} where workspace_id = '${owner.id}';`), "0");
    }
  });
});

test("Phase 4.14 basic business analytics", async (t) => {
  const service = createClient(api, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  const workspaces = [];
  t.after(async () => {
    for (const id of workspaces) localSql(`delete from public.workspaces where id='${id}';`);
    for (const id of users) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  });
  async function account(label) {
    const email = `ba-${label}-${nonce}@example.test`;
    const password = `A-${randomUUID()}`;
    const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
    assert.equal(error, null);
    const id = data.user.id;
    users.push(id);
    const tab = browser();
    assert.equal(location(await tab.auth("login", { email, password })).pathname, "/app");
    return { id, tab, email };
  }
  async function workspace(owner) {
    const response = await owner.tab.save("/api/workspaces", "POST", { ...businessB, contactEmail: owner.email, timeZone: "America/Los_Angeles" });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    workspaces.push(id);
    return id;
  }
  const owner = await account("owner");
  const teammate = await account("teammate");
  const foreignOwner = await account("outside");
  const id = await workspace(owner);
  const other = await workspace(foreignOwner);
  const reportUrl = `/api/workspaces/${id}/conversion`;
  const formsUrl = `/api/workspaces/${id}/forms`;
  const guest = browser();
  async function read(filters = "", tab = owner.tab) {
    const response = await tab.request(reportUrl + filters);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  }
  const created = await owner.tab.save(formsUrl, "POST", { action: "create", template: "cleaning" });
  assert.equal(created.status, 201);
  const { id: primary } = await created.json();
  const live = await owner.tab.save(formsUrl, "POST", {
    action: "publish", form: primary, lastVersion: 0, publishedVersion: null, revision: 1, pricingChecked: true,
  });
  assert.equal(live.status, 200);
  const { slug } = await live.json();
  const secondary = randomUUID();
  const empty = randomUUID();
  seedBusinessPerformance(localSql, id, owner.id, { primary, secondary, empty });

  await t.test("BA01–10/14–16 · reconciles the approved fixture and timezone, period, historical and empty filters", async () => {
    const report = await read();
    assert.deepEqual([report.views, report.enquiries, report.accepted], [1350, 187, 74]);
    assert.deepEqual(report.sources, performanceFixture.map(({ source, views, enquiries }) => ({ source, views, enquiries })));
    assert.equal(report.timeZone, "America/Los_Angeles");
    assert.equal(report.lastDate, new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: report.timeZone }).format(new Date()));
    assert.equal((Date.parse(report.lastDate) - Date.parse(report.firstDate)) / 86400000, 29);
    assert.ok(report.generators.some(({ id, title }) => id === secondary && title === "Studio portraits"));
    const week = await read("?days=7");
    assert.deepEqual([week.views, week.enquiries, week.accepted], [1180, 166, 74]);
    const older = await read("?days=90");
    assert.deepEqual([older.views, older.enquiries, older.accepted], [1351, 188, 75]);
    const focused = await read("?days=7&form=" + secondary);
    assert.deepEqual([focused.views, focused.enquiries, focused.accepted], [100, 10, 5]);
    assert.equal(focused.sources.find(({ source }) => source === "shared").views, 100);
    const blank = await read("?form=" + empty);
    assert.deepEqual([blank.views, blank.enquiries, blank.accepted], [0, 0, 0]);
    assert.equal(blank.sources.length, 6);
    assert.ok(blank.sources.every(({ views, enquiries }) => views === 0 && enquiries === 0));
    assert.doesNotMatch(JSON.stringify(report), /@example[.]test|customerEmail|visitDigest|estimatedRevenue/);
    assert.equal(Number(localSql(`select count(*) from public.workspace_transactional_email_outbox where workspace_id='${id}';`)), 0);
  });

  await t.test("BA11–16 · serves only authorized aggregates on a Free workspace", async () => {
    assert.equal((await guest.request(reportUrl)).status, 401);
    assert.equal((await foreignOwner.tab.request(reportUrl)).status, 404);
    assert.equal((await owner.tab.request(reportUrl + "?days=2")).status, 400);
    assert.equal((await owner.tab.request(reportUrl + "?form=bogus")).status, 400);
    assert.equal((await owner.tab.request(`/api/workspaces/${other}/conversion?form=${primary}`)).status, 404);
    assert.equal((await foreignOwner.tab.request(`/api/workspaces/${other}/conversion?form=${primary}`)).status, 404);
    localSql(`insert into public.workspace_memberships (workspace_id,user_id,role)
      values ('${id}','${teammate.id}','admin');`);
    assert.equal((await read("", teammate.tab)).views, 1350);
    localSql(`update public.workspace_memberships set role='member' where workspace_id='${id}' and user_id='${teammate.id}';`);
    assert.equal((await teammate.tab.request(reportUrl)).status, 403);
    assert.ok((await anonymousClient().rpc("workspace_business_performance", {
      p_workspace_id: id, p_actor_id: owner.id, p_days: 30,
    })).error);
    assert.ok((await anonymousClient().from("workspace_quote_form_visits").select("visit_digest")).error);
  });
  await t.test("BA02/03/06/10–13 · attributes live traffic and durable enquiries, deduplicates and excludes internal activity", async () => {
    const quote = "/quote/" + slug;
    const traffic = "/api/public-quotes/" + slug + "/traffic";
    const enquiries = "/api/public-quotes/" + slug + "/enquiries";
    const evidence = async (path, source, headers) => {
      const response = await guest.request(path, { headers });
      assert.equal(response.status, 200);
      const token = (await response.text()).match(new RegExp(source + "[.][A-Za-z0-9_-]{43}"))?.[0];
      assert.ok(token, "Expected signed attribution for " + source);
      return token;
    };
    const shared = await evidence(quote + "?via=shared", "shared");
    const qr = await evidence(quote + "?via=qr", "qr");
    const button = await evidence(quote + "?via=button", "button");
    const inline = await evidence("/embed/" + slug, "inline", { "Sec-Fetch-Dest": "iframe" });
    const installation = randomUUID();
    localSql(`insert into public.workspace_website_integrations
      (id,workspace_id,form_id,method,website,platform,step,connected_at,widget_mode)
      values ('${installation}','${id}','${primary}','inline','https://studio.example.com','wordpress','verify',statement_timestamp(),'popup');`);
    const popup = await evidence("/embed/" + slug + "?" + new URLSearchParams({
      display: "popup", installation, parent: "https://studio.example.com", instance: randomUUID(),
    }), "popup", { "Sec-Fetch-Dest": "iframe" });
    const preview = await guest.request("/embed/" + slug + "?placement=preview", { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.doesNotMatch(await preview.text(), /inline[.][A-Za-z0-9_-]{43}/);
    const record = { version: 1, visitId: randomUUID(), estimated: false, attribution: shared };
    const events = await Promise.all([record, record, { ...record, estimated: true }].map((body) => guest.save(traffic, "POST", body)));
    assert.ok(events.every(({ status }) => status === 204));
    for (const attribution of [qr, button, inline, popup, "popup." + "x".repeat(43), undefined]) {
      assert.equal((await guest.save(traffic, "POST", { ...record, visitId: randomUUID(), attribution })).status, 204);
    }
    assert.equal((await owner.tab.save(traffic, "POST", { ...record, visitId: randomUUID() })).status, 204);
    for (const headers of [{ "User-Agent": "Googlebot" }, { Referer: app + "/embed/" + slug + "?placement=preview" }]) {
      const response = await guest.request(traffic, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ ...record, visitId: randomUUID() }) });
      assert.equal(response.status, 204);
    }

    const submission = { version: 1, name: "Synthetic submission", email: "synthetic-ba@example.test",
      answers: { rooms: "2", service: "deep", oven: true }, consent: true, submissionKey: randomUUID(), attribution: qr };
    const submissions = await Promise.all([submission, submission].map((body) => guest.save(enquiries, "POST", body)));
    assert.deepEqual(submissions.map(({ status }) => status).sort(), [200, 201]);
    assert.equal((await guest.save(enquiries, "POST", { ...submission, attribution: shared })).status, 200);
    assert.equal((await guest.save(enquiries, "POST", { ...submission, submissionKey: randomUUID(), attribution: "popup." + "x".repeat(43) })).status, 201);
    assert.equal((await owner.tab.save(enquiries, "POST", { ...submission, submissionKey: randomUUID() })).status, 201);
    const report = await read();
    assert.deepEqual([report.views, report.enquiries, report.accepted], [1357, 189, 74]);
    const expected = {
      shared: [451,60], inline: [361,51], popup: [241,37], qr: [131,19], button: [116,15], unknown: [57,7],
    };
    for (const { source, views, enquiries } of report.sources) assert.deepEqual([views, enquiries], expected[source]);
  });

  await t.test("BA05/08/11 · counts stand-alone acceptances only for all quotations and excludes internal acceptances", async () => {
    const allBefore = await read();
    const generatorBefore = await read("?form=" + primary);
    localSql(`with internal_enquiry as (
      insert into public.workspace_quote_enquiries
        (workspace_id,form_id,quote_version,submission_key,request_hash,customer_name,customer_email,
         quote_title,answers,line_items,total_cents,currency,pricing_engine_version,analytics_excluded)
      values ('${id}','${primary}',1,gen_random_uuid(),repeat('a',64),
        'Internal analytics fixture','internal@example.test','Review generator','[]','[]',25000,'USD',1,true)
      returning id
    ), issued as (
      insert into public.workspace_quotation_versions
        (workspace_id,enquiry_id,issued_by,issued_at,valid_until,terms,total_cents,currency,snapshot)
      select '${id}', enq.id, '${owner.id}', statement_timestamp() - interval '1 minute',
        current_date + 30, 'Synthetic review fixture', 25000, 'USD', '{"timeZone":"America/Los_Angeles"}'
      from (select id from internal_enquiry union all select null::uuid) enq
      returning workspace_id,id,revision,total_cents,currency
    )
    insert into public.workspace_quotation_acceptances
      (workspace_id,quotation_id,revision,accepted_at,total_cents,currency,terms_acknowledged)
    select workspace_id,id,revision,statement_timestamp() - interval '30 seconds',total_cents,currency,true
    from issued;`);
    const all = await read();
    const generator = await read("?form=" + primary);
    assert.equal(all.accepted, allBefore.accepted + 1);
    assert.equal(all.enquiries, allBefore.enquiries);
    assert.equal(generator.accepted, generatorBefore.accepted);
  });
});
