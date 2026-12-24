import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Phase 2 Feasible Gap Automation @phase2 @regression", () => {
  test("TC-F28-06-01 TC-F29-08-02 conversion analytics definitions, date filters, and safe tenant aggregation", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "analytics",
      requirementId: "F28-06, F29-08",
      scenarioId: "TS-F28-06, TS-F29-08",
      testCaseId: "TC-F28-06-01, TC-F29-08-02",
      expectedResult: "Conversion report displays metric definitions, updates across 7/30/90 day filters, and isolates workspace counts.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Analytics QA Workspace" });
    const otherUser = await harness.createConfirmedUser();
    const otherWorkspace = await harness.createWorkspaceForOwner(otherUser, { name: "Foreign Analytics Workspace" });
    const owner = await signInActor(ownerUser);

    await owner.page.goto("/app/conversion", { waitUntil: "networkidle" });
    await expect(owner.page.getByRole("heading", { name: "Business performance" })).toBeVisible();
    const summary = owner.page.getByLabel("Performance summary");
    await expect(summary.locator("article > div > span:first-child")).toHaveText([
      "Quotation views", "Customer enquiries", "Enquiries per view", "Quotations accepted",
    ]);
    await expect(summary.getByText("Recorded views of your public generators.")).toBeVisible();
    await expect(summary.getByText("Enquiries customers submitted and we saved.")).toBeVisible();
    await expect(summary.getByText("Enquiries divided by views for this period.")).toBeVisible();

    const periodSelect = owner.page.getByLabel("Date range");
    await expect(periodSelect).toHaveValue("30");
    for (const days of ["7", "90"]) {
      const loaded = owner.page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === `/api/workspaces/${workspace.id}/conversion` && url.searchParams.get("days") === days;
      });
      await periodSelect.selectOption(days);
      expect((await loaded).status()).toBe(200);
      await expect(periodSelect).toHaveValue(days);
    }

    // Confirm another tenant's conversion API endpoint is denied
    const foreignRes = await owner.page.request.get(`/api/workspaces/${otherWorkspace.id}/conversion?days=30`);
    expect([403, 404]).toContain(foreignRes.status());
    expect(workspace.id).not.toBe(otherWorkspace.id);
  });

  test("TC-F28-05-02 failed analytics data load shows explicit alert rather than empty zero metrics", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "dashboard",
      requirementId: "F28-05",
      scenarioId: "TS-F28-05",
      testCaseId: "TC-F28-05-02",
      expectedResult: "Failed conversion/analytics API load renders an error alert with retry action rather than false empty zeroes.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Dashboard Error QA" });
    const owner = await signInActor(ownerUser);

    await owner.page.route(`**/api/workspaces/${workspace.id}/conversion**`, (route) => route.abort("failed"));
    await owner.page.goto("/app/conversion", { waitUntil: "domcontentloaded" });
    await expect(owner.page.getByRole("alert").filter({ hasText: "Business performance couldn’t be loaded." })).toBeVisible();
    await expect(owner.page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(owner.page.getByLabel("Performance summary")).toHaveCount(0);
    await owner.page.unroute(`**/api/workspaces/${workspace.id}/conversion**`);
    await owner.page.getByRole("button", { name: "Try again" }).click();
    await expect(owner.page.getByLabel("Performance summary")).toBeVisible();
    await expect(owner.page.getByRole("alert").filter({ hasText: "Business performance couldn’t be loaded." })).toHaveCount(0);
  });

  test("TC-F28-08-01 contextual self-service help and policy notices render on owner views", async ({
    harness,
    signInActor,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "onboarding",
      requirementId: "F28-08",
      scenarioId: "TS-F28-08",
      testCaseId: "TC-F28-08-01",
      expectedResult: "Contextual help descriptions and policy notices are visible and accessible on owner views.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Contextual Help QA" });
    const owner = await signInActor(ownerUser);

    const createRes = await owner.api.postFormAction(workspace.id, { action: "create", template: "cleaning" });
    expect(createRes.status()).toBe(201);
    const { id: formId } = (await createRes.json()) as { id: string };

    await owner.page.goto(`/app/builder?form=${formId}`, { waitUntil: "networkidle" });
    await owner.page.getByRole("button", { name: /^Pricing$/i }).click();
    await owner.page.locator("summary", { hasText: "Browse all pricing options" }).click();
    await expect(
      owner.page.getByText("Preview-only options can be saved in a draft. Publishing requires an approved workspace pricing policy."),
    ).toBeVisible();

    await owner.page.goto("/app/conversion", { waitUntil: "networkidle" });
    await expect(owner.page.getByText("Formal quotations customers accepted.")).toBeVisible();
  });
});
