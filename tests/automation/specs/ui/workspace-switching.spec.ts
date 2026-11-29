import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { AuthPage } from "../../pages/auth.page.ts";
import { BusinessSettingsPage } from "../../pages/business-settings.page.ts";
import { DashboardPage } from "../../pages/dashboard.page.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Workspace Switching and Persistence @phase2 @smoke @workspace", () => {
  test("TC-F24-01-01 TC-F24-04-01 authorized multi-workspace switching persists across reload and fresh login", async ({
    browser,
    qaEnv,
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "workspace",
      requirementId: "F24-01, F24-04",
      scenarioId: "TS-F24-01, TS-F24-04",
      testCaseId: "TC-F24-01-01, TC-F24-04-01",
      expectedResult: "Multi-workspace user sees only authorized workspaces, switches without logout, and restores selection.",
    });

    const userX = await harness.createConfirmedUser({ workspaceAllowance: 2 });
    const otherOwner = await harness.createConfirmedUser({ workspaceAllowance: 2 });
    const workspaceA = await harness.createWorkspaceForOwner(userX, {
      name: "Evergreen QA Alpha",
      currency: "GBP",
      countryCode: "GB",
      timeZone: "Europe/London",
    });
    const workspaceB = await harness.createWorkspaceForOwner(otherOwner, {
      name: "Clearwater QA Beta",
      currency: "USD",
      countryCode: "US",
      timeZone: "America/New_York",
    });
    const unauthorizedC = await harness.createWorkspaceForOwner(otherOwner, {
      name: "Unauthorized Gamma",
      currency: "AUD",
      countryCode: "AU",
      timeZone: "Australia/Sydney",
    });
    harness.addMembership(workspaceB.id, userX.id, "admin");

    const session = await signInActor(userX);
    const shell = new OwnerShellComponent(session.page);
    const dashboard = new DashboardPage(session.page);
    const settings = new BusinessSettingsPage(session.page);

    await test.step("Verify workspace switcher lists only authorized workspaces and roles", async () => {
      const optionTexts = await shell.workspaceSelect.locator("option").allTextContents();
      expect(optionTexts).toContain(`${workspaceA.name} · Owner`);
      expect(optionTexts).toContain(`${workspaceB.name} · Manager`);
      expect(optionTexts.some((text) => text.includes(unauthorizedC.name))).toBe(false);
    });

    await test.step("Switch from Workspace A to Workspace B without logging out", async () => {
      await shell.switchWorkspace(workspaceB.id);
      await expect(dashboard.heading).toBeVisible();
      await expect(session.page.getByText(`Manage ${workspaceB.name}.`)).toBeVisible();
      await settings.goto();
      await expect(settings.businessNameInput).toHaveValue(workspaceB.name);
      await expect(session.page.getByLabel("Default currency")).toHaveValue("USD");
    });

    await test.step("Reload page and confirm Workspace B remains active", async () => {
      await session.page.reload();
      await expect(shell.workspaceSelect).toHaveValue(workspaceB.id);
      await expect(settings.businessNameInput).toHaveValue(workspaceB.name);
    });

    await test.step("Verify Workspace B persists in a fresh browser session for user X", async () => {
      const freshContext = await browser.newContext({ baseURL: qaEnv.baseURL });
      try {
        const freshPage = await freshContext.newPage();
        await new AuthPage(freshPage).login(userX.email, userX.password);
        await expect(freshPage).toHaveURL(/\/app$/u);
        await expect(freshPage.getByText(`Manage ${workspaceB.name}.`)).toBeVisible();
        await expect(new OwnerShellComponent(freshPage).workspaceSelect).toHaveValue(workspaceB.id);
      } finally {
        await freshContext.close();
      }
    });
  });
});
