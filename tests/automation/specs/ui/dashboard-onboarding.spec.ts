import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { DashboardPage } from "../../pages/dashboard.page.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Dashboard and Guided Onboarding @phase2 @smoke @regression", () => {
  test("TC-F28-01-01 TC-F28-05-01 TC-F21-03-01 real dashboard metrics, empty states, and responsive layout", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "dashboard",
      requirementId: "F28-01, F28-05, F21-03",
      scenarioId: "TS-F28-01, TS-F28-05, TS-F21-03",
      testCaseId: "TC-F28-01-01, TC-F28-05-01, TC-F21-03-01",
      expectedResult: "Dashboard displays real zero counts, empty states, and no horizontal overflow at 360px or 1180px.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Overview QA Studio" });
    const owner = await signInActor(ownerUser);
    const dashboard = new DashboardPage(owner.page);
    const shell = new OwnerShellComponent(owner.page);

    await test.step("Verify real empty counts and empty state notices at 1180px desktop", async () => {
      await owner.page.setViewportSize({ width: 1180, height: 800 });
      await dashboard.goto();
      await expect(dashboard.heading).toBeVisible();
      await expect(owner.page.getByText(`Manage ${workspace.name}.`)).toBeVisible();
      await expect(dashboard.metricValue("Published quote pages")).toHaveText("0");
      await expect(dashboard.metricValue("Draft forms")).toHaveText("0");
      await expect(dashboard.metricValue("Customer enquiries")).toHaveText("0");
      await expect(owner.page.getByText("No customer enquiries yet")).toBeVisible();
      await expect(owner.page.getByText("No publications yet")).toBeVisible();
      await expect(shell.navLink("Quote builder")).toBeVisible();

      const hasHorizontalOverflow = await owner.page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasHorizontalOverflow).toBe(false);
    });

    await test.step("Verify responsive layout at 360px mobile width without horizontal overflow", async () => {
      await owner.page.setViewportSize({ width: 360, height: 800 });
      await expect(dashboard.heading).toBeVisible();
      await expect(dashboard.quickActionsNav).toBeVisible();
      const hasMobileOverflow = await owner.page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasMobileOverflow).toBe(false);
    });
  });

  test("TC-F28-02-01 TC-F28-02-02 resumable guided onboarding persists progress and supports dismiss", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "onboarding",
      requirementId: "F28-02",
      scenarioId: "TS-F28-02",
      testCaseId: "TC-F28-02-01, TC-F28-02-02",
      expectedResult: "Onboarding checklist reflects persisted setup checks across reload and allows dismissing prompt.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Onboarding QA Studio" });
    const owner = await signInActor(ownerUser);
    const dashboard = new DashboardPage(owner.page);

    const createRes = await owner.api.postFormAction(workspace.id, { action: "create", template: "cleaning" });
    expect(createRes.status()).toBe(201);
    const { id: formId } = (await createRes.json()) as { id: string };

    await test.step("Open guided onboarding and verify initial 2 of 6 steps complete", async () => {
      await dashboard.gotoOnboarding(formId);
      await expect(owner.page.getByText("2 of 6 steps complete")).toBeVisible();
    });

    await test.step("Verify saved pricing check advances persisted onboarding progress", async () => {
      await owner.page.getByRole("link", { name: "Test saved pricing" }).click();
      await expect(owner.page).toHaveURL(/setup=pricing/u);
      await owner.page.getByRole("button", { name: "Verify estimate" }).click();
      await expect(owner.page.getByRole("status").filter({ hasText: "Pricing check passed." })).toContainText("Pricing check passed.");
      await owner.page.getByRole("link", { name: "Return to setup" }).click();
      await expect(owner.page.getByText("3 of 6 steps complete")).toBeVisible();
      await owner.page.reload();
      await expect(owner.page.getByText("3 of 6 steps complete")).toBeVisible();
    });

    await test.step("Dismiss setup prompt on dashboard and confirm preference persists", async () => {
      await dashboard.goto();
      await expect(dashboard.setupResumeLink).toBeVisible();
      await dashboard.setupDismissButton.click();
      await expect(dashboard.setupResumeLink).toBeHidden();
      await owner.page.reload();
      await expect(dashboard.setupResumeLink).toBeHidden();
    });
  });
});
