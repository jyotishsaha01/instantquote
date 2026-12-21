import { createClient } from "@supabase/supabase-js";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { buildBusinessProfile, buildManualQuotationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Authentication and Role Enforcement API @phase2 @smoke @security @authentication @api", () => {
  test("TC-F23-02-04 TC-F23-04-02 TC-F25-05-01 TC-F25-05-02 API rejects unauthenticated access, metadata escalation, and unauthorized role mutations", async ({
    qaEnv,
    provisionRoleMatrix,
    request,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "auth-and-roles",
      requirementId: "F23-02, F23-04, F25-05",
      scenarioId: "TS-F23-02, TS-F23-04, TS-F25-05",
      testCaseId: "TC-F23-02-04, TC-F23-04-02, TC-F25-05-01, TC-F25-05-02",
      expectedResult: "Protected APIs reject unauthenticated callers, metadata role claims, and Member/Manager privilege escalations.",
    });

    const { workspace, owner, manager, member } = await provisionRoleMatrix();

    await test.step("Unauthenticated requests to protected endpoints return 401", async () => {
      expect((await request.get(`/api/workspaces/${workspace.id}`)).status()).toBe(401);
      expect((await request.get(`/api/workspaces/${workspace.id}/team`)).status()).toBe(401);
      expect((await request.get("/api/account/export")).status()).toBe(401);
    });

    await test.step("User-editable metadata cannot grant Owner privileges", async () => {
      const memberClient = createClient(qaEnv.supabaseUrl, qaEnv.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: signInError } = await memberClient.auth.signInWithPassword({
        email: member.user.email,
        password: member.user.password,
      });
      expect(signInError).toBeNull();
      const { error: updateError } = await memberClient.auth.updateUser({
        data: { role: "owner", workspace_id: workspace.id },
      });
      expect(updateError).toBeNull();
      await memberClient.auth.signOut({ scope: "local" });

      expect(
        (
          await member.api.patchWorkspace(
            workspace.id,
            buildBusinessProfile({ contactEmail: member.user.email, name: "Escalated Name" }),
          )
        ).status(),
      ).toBe(403);
    });

    await test.step("Team administration and exports are restricted by role", async () => {
      expect((await manager.api.getTeam(workspace.id)).status()).toBe(403);
      expect(
        (
          await manager.api.postTeamAction(workspace.id, {
            action: "invite",
            email: syntheticEmail("unauth"),
            role: "member",
          })
        ).status(),
      ).toBe(403);
      expect((await member.api.getTeam(workspace.id)).status()).toBe(403);
      expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(403);
      expect((await manager.api.exportData(workspace.id, "enquiries")).status()).toBe(200);
      expect((await owner.api.getTeam(workspace.id)).status()).toBe(200);
    });

    await test.step("Member can save manual quotation draft but cannot issue formal quotation", async () => {
      const quotationId = crypto.randomUUID();
      const draft = buildManualQuotationPayload(workspace.currency);
      const saveRes = await member.api.saveManualQuotation(workspace.id, quotationId, { draft, version: 0 });
      expect(saveRes.status()).toBe(201);

      const memberIssueRes = await member.api.issueManualQuotation(workspace.id, quotationId, 1);
      expect(memberIssueRes.status()).toBe(403);

      const managerIssueRes = await manager.api.issueManualQuotation(workspace.id, quotationId, 1);
      expect(managerIssueRes.status()).toBe(201);
    });
  });
});
