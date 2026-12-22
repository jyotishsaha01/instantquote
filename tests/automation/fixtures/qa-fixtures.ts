import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { loadQaEnvironment, type QaEnvironment } from "../config/env.ts";
import { WorkspaceApiClient } from "../clients/api-client.ts";
import {
  SupabaseTestHarness,
  type ProvisionedUser,
  type ProvisionedWorkspace,
  type SyntheticPlanTier,
  type WorkspaceDbRole,
} from "../clients/supabase-test-harness.ts";
import { AuthPage } from "../pages/auth.page.ts";

export interface ActorSession {
  user: ProvisionedUser;
  context: BrowserContext;
  page: Page;
  api: WorkspaceApiClient;
}

export interface RoleMatrixFixture {
  workspace: ProvisionedWorkspace;
  owner: ActorSession;
  manager: ActorSession;
  member: ActorSession;
}

export interface TenantPairFixture {
  workspaceA: ProvisionedWorkspace;
  workspaceB: ProvisionedWorkspace;
  ownerA: ActorSession;
  ownerB: ActorSession;
}

type QaFixtures = {
  qaEnv: QaEnvironment;
  harness: SupabaseTestHarness;
  signInActor: (user: ProvisionedUser) => Promise<ActorSession>;
  provisionRoleMatrix: (overrides?: {
    workspaceName?: string;
    workspaceAllowance?: number;
    market?: "US";
    currency?: "USD" | "GBP" | "EUR" | "AUD";
  }) => Promise<RoleMatrixFixture>;
  provisionWorkspaceWithPlan: (options?: {
    plan?: SyntheticPlanTier;
    industry?: string;
    market?: "US";
    currency?: "USD" | "GBP" | "EUR" | "AUD";
    workspaceName?: string;
  }) => Promise<{ workspace: ProvisionedWorkspace; owner: ActorSession }>;
  provisionTenantPair: (options?: {
    planA?: SyntheticPlanTier;
    planB?: SyntheticPlanTier;
  }) => Promise<TenantPairFixture>;
};

async function openAuthenticatedActor(
  browser: Browser,
  qaEnv: QaEnvironment,
  user: ProvisionedUser,
): Promise<ActorSession> {
  const context = await browser.newContext({ baseURL: qaEnv.baseURL });
  const page = await context.newPage();
  const auth = new AuthPage(page);
  await auth.login(user.email, user.password);
  await expect(page).toHaveURL(/\/app(?:\/|$)/u);
  return {
    user,
    context,
    page,
    api: new WorkspaceApiClient(context.request, qaEnv.baseURL),
  };
}

export const test = base.extend<QaFixtures>({
  qaEnv: async ({}, use) => {
    await use(loadQaEnvironment());
  },

  harness: async ({ qaEnv }, use) => {
    const testHarness = new SupabaseTestHarness(qaEnv);
    try {
      await use(testHarness);
    } finally {
      await testHarness.cleanup();
    }
  },

  signInActor: async ({ browser, qaEnv }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (user: ProvisionedUser) => {
      const session = await openAuthenticatedActor(browser, qaEnv, user);
      opened.push(session.context);
      return session;
    });
    await Promise.all(opened.map((context) => context.close()));
  },

  provisionRoleMatrix: async ({ harness, signInActor }, use) => {
    await use(async (overrides) => {
      const [ownerUser, managerUser, memberUser] = await Promise.all([
        harness.createConfirmedUser({ workspaceAllowance: overrides?.workspaceAllowance }),
        harness.createConfirmedUser(),
        harness.createConfirmedUser(),
      ]);
      const workspace = await harness.createWorkspaceForOwner(ownerUser, {
        ...(overrides?.market === "US" && { countryCode: "US", locale: "en-US" }),
        name: overrides?.workspaceName,
        currency: overrides?.currency,
      });
      const memberships: [ProvisionedUser, WorkspaceDbRole][] = [
        [managerUser, "admin"],
        [memberUser, "member"],
      ];
      for (const [account, role] of memberships) {
        harness.addMembership(workspace.id, account.id, role);
      }

      const [owner, manager, member] = await Promise.all([
        signInActor(ownerUser),
        signInActor(managerUser),
        signInActor(memberUser),
      ]);

      return { workspace, owner, manager, member };
    });
  },

  provisionWorkspaceWithPlan: async ({ harness, signInActor }, use) => {
    await use(async (options) => {
      const ownerUser = await harness.createConfirmedUser();
      const workspace = await harness.createWorkspaceForOwner(ownerUser, {
        ...(options?.market === "US" && { countryCode: "US", locale: "en-US" }),
        name: options?.workspaceName,
        currency: options?.currency ?? "USD",
        industry: options?.industry ?? "Wedding photography",
      });
      if (options?.plan) {
        harness.setWorkspacePlan(workspace.id, options.plan);
      }
      const owner = await signInActor(ownerUser);
      return { workspace, owner };
    });
  },

  provisionTenantPair: async ({ harness, signInActor }, use) => {
    await use(async (options) => {
      const [userA, userB] = await Promise.all([
        harness.createConfirmedUser(),
        harness.createConfirmedUser(),
      ]);
      const [workspaceA, workspaceB] = await Promise.all([
        harness.createWorkspaceForOwner(userA, {
          name: "Eleanor & Lucas Studio (QA A)",
          currency: "USD",
          industry: "Wedding photography",
        }),
        harness.createWorkspaceForOwner(userB, {
          name: "Harbor Crest Studio (QA B)",
          currency: "USD",
          industry: "Wedding photography",
        }),
      ]);
      if (options?.planA) harness.setWorkspacePlan(workspaceA.id, options.planA);
      if (options?.planB) harness.setWorkspacePlan(workspaceB.id, options.planB);
      const [ownerA, ownerB] = await Promise.all([signInActor(userA), signInActor(userB)]);
      return { workspaceA, workspaceB, ownerA, ownerB };
    });
  },
});

export { expect };
