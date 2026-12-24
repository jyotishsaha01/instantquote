import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { QaEnvironment } from "../config/env.ts";
import { buildBusinessProfile, syntheticEmail, syntheticPassword } from "../factories/test-data.ts";

import { workspacePlanFixture, type SyntheticPlanTier, type WorkspacePlanFixtureKind } from "../helpers/workspace-plan-fixture.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export type WorkspaceDbRole = "owner" | "admin" | "member";
export type { SyntheticPlanTier } from "../helpers/workspace-plan-fixture.ts";

export interface ProvisionedUser {
  id: string;
  email: string;
  password: string;
}

export interface ProvisionedWorkspace {
  id: string;
  name: string;
  currency: "USD" | "GBP" | "EUR" | "AUD";
}

export interface MailpitMessageSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

export interface MailpitMessageDetail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
  From?: { Name?: string; Address: string };
  ReplyTo?: { Address: string }[];
  MessageID?: string;
}

export class MailpitClient {
  constructor(
    private readonly mailpitUrl: string,
    private readonly appBaseUrl: string,
  ) {}

  async waitForLink(email: string, type: "email" | "recovery" | "email_change"): Promise<URL> {
    const subjectByType: Record<typeof type, string> = {
      email: "Verify your InstantQuote email",
      recovery: "Reset your InstantQuote password",
      email_change: "Confirm your InstantQuote email change",
    };
    const expectedSubject = subjectByType[type];
    const normalizedEmail = email.toLowerCase();

    const search = new URL("/api/v1/search", this.mailpitUrl);
    search.searchParams.set("query", `to:${JSON.stringify(normalizedEmail)} subject:${JSON.stringify(expectedSubject)}`);
    search.searchParams.set("limit", "20");

    for (let attempt = 0; attempt < 40; attempt += 1) {
      const response = await fetch(search, { signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        const { messages } = (await response.json()) as { messages?: MailpitMessageSummary[] };
        const hit = messages?.find((message) => message.Subject === expectedSubject &&
          message.To.some((recipient) => recipient.Address.toLowerCase() === normalizedEmail));
        if (hit) {
          const detail = await this.getMessageDetail(hit.ID);
          const rawHref = detail.HTML.match(/href="([^"]+)"/u)?.[1]?.replaceAll("&amp;", "&");
          if (!rawHref) {
            throw new Error(`Mailpit message for ${type} did not contain an anchor href.`);
          }
          const parsed = new URL(rawHref);
          return new URL(`${parsed.pathname}${parsed.search}`, this.appBaseUrl);
        }
      } else {
        await response.body?.cancel();
        throw new Error(`Mailpit auth email search failed: HTTP ${response.status}.`);
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    throw new Error(`Timed out waiting for the Mailpit ${type} email.`);
  }

  async listMessages(limit = 50): Promise<MailpitMessageSummary[]> {
    const response = await fetch(`${this.mailpitUrl}/api/v1/messages?limit=${limit}`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`Mailpit message listing failed: HTTP ${response.status}`);
    const payload = (await response.json()) as { messages?: MailpitMessageSummary[] };
    return payload.messages ?? [];
  }

  async getMessageDetail(id: string): Promise<MailpitMessageDetail> {
    const response = await fetch(`${this.mailpitUrl}/api/v1/message/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) {
      throw new Error(`Failed to fetch Mailpit message ${id}: status ${response.status}`);
    }
    return (await response.json()) as MailpitMessageDetail;
  }

  async findMessagesFor(recipient: string, subjectIncludes?: string): Promise<MailpitMessageDetail[]> {
    const target = recipient.toLowerCase();
    const list = await this.listMessages(100);
    const matching = list.filter(
      (msg) =>
        msg.To.some((to) => to.Address.toLowerCase() === target) &&
        (!subjectIncludes || msg.Subject.toLowerCase().includes(subjectIncludes.toLowerCase())),
    );
    return Promise.all(matching.map((msg) => this.getMessageDetail(msg.ID)));
  }

  async waitForTransactionalEmail(
    recipient: string,
    subjectIncludes: string,
    timeoutMs = 10_000,
  ): Promise<MailpitMessageDetail> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hits = await this.findMessagesFor(recipient, subjectIncludes);
      if (hits.length > 0) return hits[0];
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
    }
    throw new Error(`Timed out waiting for Mailpit message to ${recipient} matching "${subjectIncludes}".`);
  }

  async clearMessages(): Promise<void> {
    await fetch(`${this.mailpitUrl}/api/v1/messages`, { method: "DELETE" }).catch(() => {});
  }
}

export class SupabaseTestHarness {
  readonly admin: SupabaseClient;
  readonly mailpit: MailpitClient;
  private readonly createdUserIds = new Set<string>();
  private readonly createdWorkspaceIds = new Set<string>();
  private readonly fixturePolicyKeys = new Set<string>();

  constructor(private readonly env: QaEnvironment) {
    this.admin = createClient(env.supabaseUrl, env.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.mailpit = new MailpitClient(env.mailpitUrl, env.baseURL);
  }

  trackUser(userId: string): void {
    if (UUID_PATTERN.test(userId)) {
      this.createdUserIds.add(userId);
    }
  }

  trackWorkspace(workspaceId: string): void {
    if (UUID_PATTERN.test(workspaceId)) {
      this.createdWorkspaceIds.add(workspaceId);
    }
  }

  async createConfirmedUser(options?: {
    email?: string;
    password?: string;
    workspaceAllowance?: number;
  }): Promise<ProvisionedUser> {
    const email = (options?.email ?? syntheticEmail("user")).toLowerCase();
    const password = options?.password ?? syntheticPassword();
    const { data, error } = await this.admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      ...(options?.workspaceAllowance
        ? { app_metadata: { workspace_creation_allowance: options.workspaceAllowance } }
        : {}),
    });
    if (error || !data.user) {
      throw new Error(`Failed to create synthetic test user: ${error?.message ?? "unknown error"}`);
    }
    this.trackUser(data.user.id);
    return { id: data.user.id, email, password };
  }

  async registerUserIdByEmail(email: string): Promise<string | null> {
    const normalized = email.toLowerCase();
    const { data, error } = await this.admin.auth.admin.listUsers({ perPage: 200 });
    if (error) return null;
    const match = data.users.find((user) => user.email?.toLowerCase() === normalized);
    if (match) this.trackUser(match.id);
    return match?.id ?? null;
  }

  async createWorkspaceForOwner(
    owner: ProvisionedUser,
    overrides?: {
      name?: string;
      currency?: "USD" | "GBP" | "EUR" | "AUD";
      countryCode?: string;
      timeZone?: string;
      locale?: string;
      industry?: string;
    },
  ): Promise<ProvisionedWorkspace> {
    const profile = buildBusinessProfile({
      contactEmail: owner.email,
      ...overrides,
    });
    const workspaceId = randomUUID();
    const userClient = createClient(this.env.supabaseUrl, this.env.supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await userClient.auth.signInWithPassword({
      email: owner.email,
      password: owner.password,
    });
    if (signInError) {
      throw new Error(`Failed to sign in synthetic owner for workspace setup: ${signInError.message}`);
    }

    const { data, error } = await userClient.rpc("create_workspace", {
      p_id: workspaceId,
      p_name: profile.name,
      p_contact_email: profile.contactEmail,
      p_locale: profile.locale,
      p_time_zone: profile.timeZone,
      p_currency: profile.currency,
      p_brand_color: profile.color,
      p_industry: profile.industry,
      p_country_code: profile.countryCode,
      p_website_url: profile.website,
    });
    await userClient.auth.signOut({ scope: "local" });

    if (error || typeof data !== "string") {
      throw new Error(`Failed to provision workspace via RPC: ${error?.message ?? "missing id"}`);
    }
    this.trackWorkspace(data);
    return { id: data, name: profile.name, currency: profile.currency };
  }

  addMembership(workspaceId: string, userId: string, role: WorkspaceDbRole): void {
    if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(userId)) {
      throw new Error("Invalid workspace or user UUID for membership setup.");
    }
    this.execSql(
      `insert into public.workspace_memberships (workspace_id, user_id, role) values ('${workspaceId}', '${userId}', '${role}');`,
    );
  }

  setWorkspacePlan(workspaceId: string, plan: SyntheticPlanTier): void {
    this.assignFixturePlan(workspaceId, plan, "entitlement");
  }

  setWorkspaceFunctionalPricingPlan(workspaceId: string, plan: Exclude<SyntheticPlanTier, "free">): void {
    this.assignFixturePlan(workspaceId, plan, "functional");
  }

  private assignFixturePlan(workspaceId: string, plan: SyntheticPlanTier, kind: WorkspacePlanFixtureKind): void {
    if (!this.createdWorkspaceIds.has(workspaceId)) throw new Error("Plan fixtures require a tracked QA workspace.");
    const fixture = workspacePlanFixture(workspaceId, plan, kind);
    this.execSql(fixture.sql);
    this.fixturePolicyKeys.add(fixture.industryKey);
  }

  queryScalar(sql: string): string {
    return this.execSql(sql);
  }

  queryJsonRows<T = Record<string, unknown>>(selectSql: string): T[] {
    const trimmed = selectSql.trim().replace(/;+$/u, "");
    const raw = this.execSql(`select coalesce(json_agg(t), '[]'::json) from (${trimmed}) t;`);
    return raw ? (JSON.parse(raw) as T[]) : [];
  }

  runNotificationWorkerOnce(timeoutMs = 20_000): { status: number; stdout: string; stderr: string } {
    const script = resolve(this.env.repoRoot, "scripts/enquiry-notification-worker.mjs");
    const result = spawnSync(
      process.execPath,
      ["--conditions=react-server", "--env-file=.env.local", script, "--once"],
      { cwd: this.env.repoRoot, encoding: "utf8", timeout: timeoutMs, env: this.notificationWorkerEnv() },
    );
    return {
      status: result.status ?? 1,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
    };
  }

  async runWorkspaceNotificationBatch(workspaceId: string, mailpitUrl = this.env.mailpitUrl): Promise<void> {
    if (!this.createdWorkspaceIds.has(workspaceId) || !/^http:\/\/127\.0\.0\.1:\d+$/u.test(mailpitUrl)) {
      throw new Error("Scoped email batches require a tracked QA workspace and loopback delivery.");
    }
    const program = `
      import { privilegedSupabase } from "./src/server/supabase-config.ts";
      import { mailpitTransactionalTransport } from "./src/server/transactional-email-delivery.ts";
      import { processTransactionalEmailBatch } from "./src/server/transactional-email-jobs.ts";
      const [, workspace, inbox] = process.argv;
      await processTransactionalEmailBatch(privilegedSupabase(), mailpitTransactionalTransport(inbox), workspace);
    `;
    await new Promise<void>((resolvePromise, reject) => {
      const child = spawn(process.execPath, [
        "--conditions=react-server", "--env-file=.env.local", "--input-type=module", "-e", program, workspaceId, mailpitUrl,
      ], {
        cwd: this.env.repoRoot, env: this.notificationWorkerEnv(), stdio: "ignore", timeout: 20_000,
      });
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        if (code === 0) resolvePromise();
        else reject(new Error(`Scoped email worker failed (${code ?? signal}).`));
      });
    });
  }

  startNotificationWorker(): ChildProcess {
    const script = resolve(this.env.repoRoot, "scripts/enquiry-notification-worker.mjs");
    return spawn(
      process.execPath,
      ["--conditions=react-server", "--env-file=.env.local", script],
      { cwd: this.env.repoRoot, stdio: ["ignore", "ignore", "inherit"], env: this.notificationWorkerEnv() },
    );
  }

  private notificationWorkerEnv(): NodeJS.ProcessEnv {
    if (this.env.discoveryOnly) throw new Error("Notification workers cannot run during discovery.");
    return {
      ...process.env,
      INSTANTQUOTE_ENV: "local",
      INSTANTQUOTE_APP_ORIGIN: this.env.baseURL,
      INSTANTQUOTE_EMAIL_PROVIDER: "",
      INSTANTQUOTE_SES_SEND_ENABLED: "0",
      INSTANTQUOTE_MAILPIT_URL: this.env.mailpitUrl,
      SUPABASE_URL: this.env.supabaseUrl,
      SUPABASE_PUBLISHABLE_KEY: this.env.supabasePublishableKey,
      SUPABASE_SECRET_KEY: this.env.supabaseSecretKey,
    };
  }

  async stopNotificationWorker(worker: ChildProcess): Promise<void> {
    if (worker.exitCode !== null || worker.signalCode !== null) return;
    const exited = once(worker, "exit");
    const forceExit = setTimeout(() => worker.kill("SIGKILL"), 5_000);
    worker.kill("SIGTERM");
    try {
      const [code, signal] = await exited;
      if (code !== 0 && signal !== "SIGTERM") throw new Error(`Notification worker shutdown failed: ${code ?? signal}`);
    } finally {
      clearTimeout(forceExit);
    }
  }

  async cleanup(): Promise<void> {
    for (const workspaceId of this.createdWorkspaceIds) {
      for (const bucket of ["workspace-logos", "workspace-covers", "quotation-pdfs"]) {
        const { data } = await this.admin.storage.from(bucket).list(workspaceId);
        if (data?.length) {
          await this.admin.storage.from(bucket).remove(data.map((item) => `${workspaceId}/${item.name}`));
        }
      }
      this.execSql(`delete from public.workspaces where id = '${workspaceId}';`);
    }
    this.createdWorkspaceIds.clear();
    for (const industryKey of this.fixturePolicyKeys) {
      this.execSql(`delete from public.pricing_capability_policies
        where industry_key = '${industryKey}' and version = 1
          and decision_reference in ('QA Phase 4 entitlement fixture', 'QA Phase 4 functional fixture')
          and not exists (select 1 from public.workspace_pricing_assignments where industry_key = '${industryKey}');`);
    }
    this.fixturePolicyKeys.clear();

    for (const userId of this.createdUserIds) {
      await this.admin.auth.admin.deleteUser(userId);
    }
    this.createdUserIds.clear();
  }

  private execSql(sql: string): string {
    const db = new URL(this.env.testDbUrl);
    const result = spawnSync("psql", ["--no-psqlrc", "-Atq", "-v", "ON_ERROR_STOP=1"], {
      input: sql,
      encoding: "utf8",
      env: {
        ...process.env,
        PGHOST: db.hostname,
        PGPORT: db.port,
        PGDATABASE: db.pathname.slice(1),
        PGUSER: decodeURIComponent(db.username),
        PGPASSWORD: decodeURIComponent(db.password),
      },
    });
    if (result.error || result.status !== 0) {
      throw new Error(`Test database helper failed: ${result.error?.message || result.stderr}`);
    }
    return result.stdout.trim();
  }
}
