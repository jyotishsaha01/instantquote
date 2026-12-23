import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { buildManualQuotationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { BusinessSettingsPage } from "../../pages/business-settings.page.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { QuotationsPage } from "../../pages/quotations.page.ts";
import { TeamPage } from "../../pages/team.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Role Permissions and Team Administration @phase2 @smoke @workspace @security", () => {
  test("TC-F25-01-01 TC-F25-05-02 TC-F25-05-03 TC-F28-04-01 Owner, Manager, and Member enforce UI permissions", async ({
    provisionRoleMatrix,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "workspace-permissions",
      requirementId: "F25-01, F25-05, F28-04",
      scenarioId: "TS-F25-01, TS-F25-05, TS-F28-04",
      testCaseId: "TC-F25-01-01, TC-F25-05-02, TC-F25-05-03, TC-F28-04-01",
      expectedResult: "Owner, Manager, and Member sessions expose strictly authorized navigation and actions.",
    });

    const { workspace, owner, manager, member } = await provisionRoleMatrix();

    await test.step("Owner sees full workspace navigation including Team and editable settings", async () => {
      const ownerShell = new OwnerShellComponent(owner.page);
      await expect(ownerShell.navLink("Team")).toBeVisible();
      await expect(ownerShell.navLink("Templates")).toBeVisible();
      await expect(ownerShell.navLink("Quotations")).toBeVisible();
      await expect(ownerShell.navLink("Business performance")).toBeVisible();
      const ownerSettings = new BusinessSettingsPage(owner.page);
      await ownerSettings.goto();
      await expect(ownerSettings.saveButton).toBeEnabled();
    });

    await test.step("Manager can edit settings and issue quotations but cannot access Team", async () => {
      const managerShell = new OwnerShellComponent(manager.page);
      await expect(managerShell.navLink("Team")).toBeHidden();
      await expect(managerShell.navLink("Templates")).toBeVisible();
      await expect(managerShell.navLink("Quotations")).toBeVisible();
      const managerTeamResponse = await manager.page.goto("/app/team");
      expect(managerTeamResponse?.status()).toBe(404);

      const managerSettings = new BusinessSettingsPage(manager.page);
      await managerSettings.goto();
      await expect(managerSettings.saveButton).toBeEnabled();
      await managerSettings.businessNameInput.fill(`${workspace.name} Manager Edit`);
      await managerSettings.saveButton.click();
      await expect(managerSettings.savedNotice).toBeVisible();
    });

    await test.step("Member sees read-only settings, restricted nav, and draft-only quotations", async () => {
      const memberShell = new OwnerShellComponent(member.page);
      await expect(memberShell.navLink("Team")).toBeHidden();
      await expect(memberShell.navLink("Templates")).toBeVisible();
      await expect(memberShell.navLink("Business performance")).toBeHidden();
      await expect(memberShell.navLink("Quotations")).toBeVisible();
      await expect(member.page.getByRole("link", { name: "Guided setup" })).toBeHidden();

      await member.page.goto("/app/templates");
      await expect(
        member.page.getByText("Workspace owners and managers can set up forms from these templates."),
      ).toBeVisible();

      const onboardingResponse = await member.page.goto("/app/onboarding");
      expect(onboardingResponse?.status()).toBe(404);

      const memberSettings = new BusinessSettingsPage(member.page);
      await memberSettings.goto();
      await expect(member.page.getByText("Only workspace owners and managers can edit these details.")).toBeVisible();
      await expect(memberSettings.saveButton).toBeHidden();

      const quotations = new QuotationsPage(member.page);
      const draft = buildManualQuotationPayload(workspace.currency);
      await quotations.goto();
      await quotations.newQuotationButton.click();
      await quotations.titleInput.fill(draft.title);
      await quotations.customerNameInput.fill(draft.customerName);
      await quotations.itemDescriptionInput.fill(draft.items[0].label);
      await quotations.itemQuantityInput.fill(String(draft.items[0].quantity));
      await quotations.itemUnitPriceInput.fill("45.00");
      await expect(quotations.issueButton).toBeHidden();
      await quotations.saveDraftButton.click();
      await expect(quotations.autosaveStatus).toHaveText("Draft saved.");
    });
  });

  test("TC-F25-02-01 Owner invites teammate via Team UI and pending invite persists", async ({
    provisionRoleMatrix,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "workspace-permissions",
      requirementId: "F25-02",
      scenarioId: "TS-F25-02",
      testCaseId: "TC-F25-02-01",
      expectedResult: "Owner sends invitation via /app/team and pending invitation persists across reload.",
    });

    const { owner } = await provisionRoleMatrix();
    const inviteeEmail = syntheticEmail("invitee");
    const teamPage = new TeamPage(owner.page);

    await test.step("Open Team screen and send Manager invitation", async () => {
      await teamPage.goto();
      await expect(teamPage.heading).toBeVisible();
      await teamPage.invite(inviteeEmail, "admin");
      await expect(teamPage.statusNotice).toContainText(/Invitation sent|Invitation created/u);
    });

    await test.step("Reload Team screen and confirm pending invitation persists", async () => {
      await owner.page.reload();
      const pendingSection = owner.page.locator("section", { hasText: "Pending invitations" });
      await expect(pendingSection).toContainText(inviteeEmail);
      await expect(pendingSection).toContainText("Manager");
    });
  });
});
