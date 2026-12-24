import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";

export function phase3Artifact(name) {
  return resolve(process.env.QA_PHASE3_ARTIFACTS || "reports/phase3", name);
}

export function phase3BrowserOptions(env = process.env, args = process.argv) {
  const headless = !(env.QA_HEADED === "1" || args.includes("--headed"));
  const slowMoOption = args.find((arg) => arg.startsWith("--slow-mo="));
  const slowMo = Number(slowMoOption?.slice("--slow-mo=".length) ?? env.QA_SLOW_MO ?? 0);
  if (!Number.isInteger(slowMo) || slowMo < 0 || slowMo > 5000) {
    throw new Error("Phase 3 slow motion must be an integer between 0 and 5000 milliseconds.");
  }
  return { headless, ...(slowMo ? { slowMo } : {}) };
}

export async function launchPhase3Browser(engineOverride) {
  const target = (engineOverride || process.env.QA_BROWSER || "chromium").toLowerCase();
  const launcher = { chromium, firefox, webkit }[target];
  if (!launcher) throw new Error(`Unsupported Phase 3 browser: ${target}`);
  return launcher.launch(phase3BrowserOptions());
}

export function resolveAppCommit(repoRoot = resolve(import.meta.dirname, "../../../..")) {
  if (process.env.QA_APP_COMMIT) return process.env.QA_APP_COMMIT;
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || "unknown";
  } catch {
    return "unknown";
  }
}

export function resolveEnvLabel(baseURL, suffix = "") {
  const host = `${process.platform} ${process.arch} · Node ${process.version}`;
  return suffix ? `${host} · ${baseURL} · ${suffix}` : `${host} · ${baseURL}`;
}

export function loadEnv() {
  const repoRoot = resolve(import.meta.dirname, "../../../..");
  const envPath = resolve(repoRoot, ".env.local");
  const fileEnv = {};
  if (existsSync(envPath)) {
    for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/u, "$2");
      fileEnv[key] = val;
    }
  }
  const merged = { ...fileEnv, ...process.env };
  return {
    repoRoot,
    baseURL: merged.PW_BASE_URL || merged.PLAYWRIGHT_BASE_URL || merged.INSTANTQUOTE_APP_ORIGIN || merged.BASE_URL || "http://127.0.0.1:3014",
    supabaseUrl: merged.NEXT_PUBLIC_SUPABASE_URL || merged.SUPABASE_URL,
    supabaseAnonKey: merged.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || merged.SUPABASE_PUBLISHABLE_KEY || merged.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    supabaseSecretKey: merged.SUPABASE_SECRET_KEY || merged.SUPABASE_SERVICE_ROLE_KEY,
    mailpitUrl: merged.MAILPIT_URL || merged.INSTANTQUOTE_MAILPIT_URL || "http://127.0.0.1:27273",
    dbUrl: merged.INSTANTQUOTE_TEST_DB_URL,
  };
}

export class CookieSession {
  constructor(baseURL) {
    this.baseURL = baseURL;
    this.cookies = new Map();
  }

  _storeCookies(headers) {
    const setCookies = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const first = raw.split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) {
        const name = first.slice(0, eq).trim();
        const val = first.slice(eq + 1).trim();
        if (val === "" || val === "deleted") this.cookies.delete(name);
        else this.cookies.set(name, val);
      }
    }
  }

  _cookieHeader() {
    if (this.cookies.size === 0) return "";
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async request(path, init = {}) {
    const url = path.startsWith("http") ? path : `${this.baseURL}${path}`;
    const headers = new Headers(init.headers || {});
    if (!headers.has("Origin")) headers.set("Origin", this.baseURL);
    const cookie = this._cookieHeader();
    if (cookie) headers.set("Cookie", cookie);
    const res = await fetch(url, { ...init, headers, redirect: "manual" });
    this._storeCookies(res.headers);
    return res;
  }

  async json(path, method = "GET", body = undefined, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    let payload;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await this.request(path, { method, headers, body: payload });
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, headers: res.headers, data };
  }

  async login(email, password) {
    const res = await this.request("/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: this.baseURL },
      body: new URLSearchParams({ intent: "login", email, password }),
    });
    return res.status;
  }
}

export class Phase3LiveHarness {
  constructor() {
    this.env = loadEnv();
    this.admin = createClient(this.env.supabaseUrl, this.env.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.createdUsers = [];
    this.createdWorkspaces = [];
  }

  runSql(sql) {
    if (!this.env.dbUrl) throw new Error("INSTANTQUOTE_TEST_DB_URL is required for runSql");
    return execFileSync("psql", [this.env.dbUrl, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql], { encoding: "utf8" }).trim();
  }

  async createSyntheticActor(label, plan = "agency", createWorkspace = true) {
    const nonce = randomUUID().slice(0, 8);
    const email = `p3qa-${label}-${nonce}@example.test`;
    const password = `QaP3-${randomUUID()}!`;
    const { data, error } = await this.admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: `QA ${label}` },
    });
    if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
    const userId = data.user.id;
    this.createdUsers.push(userId);

    const session = new CookieSession(this.env.baseURL);
    const loginStatus = await session.login(email, password);
    if (loginStatus !== 302 && loginStatus !== 303 && loginStatus !== 200) {
      throw new Error(`Login failed with status ${loginStatus}`);
    }

    let workspaceId = null;
    if (createWorkspace) {
      workspaceId = randomUUID();
      const wsRes = await session.json("/api/workspaces", "POST", {
        requestId: workspaceId,
        name: `QA ${label} Workspace ${nonce}`,
        contactEmail: email,
        locale: "en-US",
        timeZone: "America/New_York",
        currency: "USD",
        color: "#225642",
        countryCode: "US",
        industry: "Home cleaning",
        website: "",
      });
      if (wsRes.status !== 201 && wsRes.status !== 200) {
        throw new Error(`Workspace creation failed (${wsRes.status}): ${JSON.stringify(wsRes.data)}`);
      }
      this.createdWorkspaces.push(workspaceId);
      if (plan) {
        const industryKey = "home-cleaning";
        const capsSql = Array.from({ length: 32 }, (_, i) => `'PC${String(i + 1).padStart(2, "0")}'`).join(",");
        const premium = plan !== "free";
        const allowComp = plan === "agency";
        this.runSql(`
          insert into public.pricing_capability_policies
            (industry_key, plan_key, version, premium, allow_compositions, allowed_capabilities, decision_reference)
          values ('${industryKey}', '${plan}', 1, ${premium}, ${allowComp}, array[${capsSql}], 'QA synthetic policy')
          on conflict (industry_key, plan_key, version) do update
            set allowed_capabilities = excluded.allowed_capabilities,
                allow_compositions = excluded.allow_compositions,
                premium = excluded.premium;
          insert into public.workspace_pricing_assignments
            (workspace_id, industry_key, plan_key, decision_reference)
          values ('${workspaceId}', '${industryKey}', '${plan}', 'QA synthetic assignment');
        `);
      }
    }

    return { userId, email, password, session, workspaceId };
  }

  async createForm(actor, template = "cleaning") {
    const res = await actor.session.json(`/api/workspaces/${actor.workspaceId}/forms`, "POST", {
      action: "create",
      template,
    });
    if (res.status !== 201 && res.status !== 200) {
      throw new Error(`createForm failed (${res.status}): ${JSON.stringify(res.data)}`);
    }
    const formsRes = await actor.session.json(`/api/workspaces/${actor.workspaceId}/forms`, "GET");
    const form = formsRes.data.find((f) => f.id === res.data.id);
    const draftRes = await actor.session.json(`/api/workspaces/${actor.workspaceId}/draft?form=${form.id}`, "GET");
    return {
      formId: form.id,
      slug: form.slug,
      revision: draftRes.data?.revision ?? 0,
      lastVersion: form.lastVersion,
      publishedVersion: form.publishedVersion,
      pausedVersion: form.pausedVersion,
    };
  }

  async saveDraft(actor, formState, configuration) {
    const res = await actor.session.json(`/api/workspaces/${actor.workspaceId}/draft?form=${formState.formId}`, "PUT", {
      revision: formState.revision,
      configuration,
    });
    if (res.status === 200 && res.data?.revision !== undefined) {
      formState.revision = res.data.revision;
    }
    return res;
  }

  async publishForm(actor, formState) {
    const res = await actor.session.json(`/api/workspaces/${actor.workspaceId}/forms`, "POST", {
      action: "publish",
      form: formState.formId,
      lastVersion: formState.lastVersion,
      publishedVersion: formState.publishedVersion,
      pausedVersion: formState.pausedVersion,
      revision: formState.revision,
      pricingChecked: true,
    });
    if (res.status === 200) {
      const formsRes = await actor.session.json(`/api/workspaces/${actor.workspaceId}/forms`, "GET");
      const updated = formsRes.data.find((f) => f.id === formState.formId);
      if (updated) {
        formState.lastVersion = updated.lastVersion;
        formState.publishedVersion = updated.publishedVersion;
        formState.pausedVersion = updated.pausedVersion;
      }
    }
    return res;
  }

  async submitPublicEnquiry(slug, version, answers, extra = {}) {
    const anon = new CookieSession(this.env.baseURL);
    return anon.json(`/api/public-quotes/${slug}/enquiries`, "POST", {
      version,
      submissionKey: randomUUID(),
      name: "Fictional Customer",
      email: "customer@example.test",
      answers,
      consent: true,
      ...extra,
    });
  }

  async cleanup() {
    for (const wsId of this.createdWorkspaces) {
      await this.admin.from("workspaces").delete().eq("id", wsId);
    }
    for (const uid of this.createdUsers) {
      await this.admin.auth.admin.deleteUser(uid);
    }
  }
}
