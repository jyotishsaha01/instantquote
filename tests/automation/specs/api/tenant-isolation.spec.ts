import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  buildBusinessProfile,
  buildManualQuotationPayload,
  buildQuotationDraftConfig,
  uniqueNonce,
} from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Cross-Workspace Data Isolation API @phase2 @smoke @security @api", () => {
  test("TC-F26-01-01 TC-F24-05-02 cross-tenant reads, mutations, exports, and activation are denied", async ({
    harness,
    signInActor,
    request,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "tenant-isolation",
      requirementId: "F26-01, F24-05",
      scenarioId: "TS-F26-01, TS-F24-05",
      testCaseId: "TC-F26-01-01, TC-F24-05-02",
      expectedResult: "Owner A cannot access, mutate, export, or activate Workspace B resources; anonymous requests return 401.",
    });

    const [ownerAUser, ownerBUser] = await Promise.all([
      harness.createConfirmedUser(),
      harness.createConfirmedUser(),
    ]);
    const [workspaceA, workspaceB] = await Promise.all([
      harness.createWorkspaceForOwner(ownerAUser, { name: "Tenant A Isolation" }),
      harness.createWorkspaceForOwner(ownerBUser, { name: "Tenant B Isolation" }),
    ]);

    const [ownerA, ownerB] = await Promise.all([signInActor(ownerAUser), signInActor(ownerBUser)]);
    const quoteId = crypto.randomUUID();

    await test.step("Seed private manual quotation draft inside Workspace B", async () => {
      const seedRes = await ownerB.api.saveManualQuotation(workspaceB.id, quoteId, {
        draft: buildManualQuotationPayload(workspaceB.currency),
        version: 0,
      });
      expect(seedRes.status()).toBe(201);
    });

    await test.step("Verify Owner A is denied across all Workspace B endpoints", async () => {
      expect((await ownerA.api.getWorkspace(workspaceB.id)).status()).toBe(404);
      expect(
        (
          await ownerA.api.patchWorkspace(
            workspaceB.id,
            buildBusinessProfile({ contactEmail: ownerAUser.email, name: "Tampered B" }),
          )
        ).status(),
      ).toBe(404);
      expect((await ownerA.api.activateWorkspace(workspaceB.id)).status()).toBe(404);
      expect((await ownerA.api.getEnquiries(workspaceB.id)).status()).toBe(404);
      expect((await ownerA.api.exportData(workspaceB.id, "enquiries")).status()).toBe(404);
      expect((await ownerA.api.exportData(workspaceB.id, "quotations")).status()).toBe(404);
      expect((await ownerA.api.getDraft(workspaceB.id)).status()).toBe(404);
      expect((await ownerA.api.getTeam(workspaceB.id)).status()).toBe(404);
      expect((await ownerA.api.getQuotations(workspaceB.id)).status()).toBe(404);
      expect((await request.get(`/api/workspaces/${workspaceB.id}`)).status()).toBe(401);
    });

    await test.step("Confirm positive control: Owner A and Owner B access their own workspaces", async () => {
      expect((await ownerA.api.getWorkspace(workspaceA.id)).status()).toBe(200);
      const bResponse = await ownerB.api.getWorkspace(workspaceB.id);
      expect(bResponse.status()).toBe(200);
      expect(((await bResponse.json()) as { name: string }).name).toBe("Tenant B Isolation");
    });
  });

  test("TC-F26-06-01 public hosted and embed pages expose only published config without unpublished drafts", async ({
    harness,
    signInActor,
    request,
  }, testInfo) => {
    attachTraceability(testInfo, {
      module: "tenant-isolation",
      requirementId: "F26-06",
      scenarioId: "TS-F26-06",
      testCaseId: "TC-F26-06-01",
      expectedResult: "Unpublished draft edits do not leak onto public /quote or /embed routes.",
    });

    const ownerUser = await harness.createConfirmedUser();
    const workspace = await harness.createWorkspaceForOwner(ownerUser, { name: "Allowlist QA Studio" });
    const owner = await signInActor(ownerUser);

    const createRes = await owner.api.postFormAction(workspace.id, { action: "create", template: "cleaning" });
    expect(createRes.status()).toBe(201);
    const { id: formId } = (await createRes.json()) as { id: string };
    const forms = (await (await owner.api.listForms(workspace.id)).json()) as { id: string; slug: string }[];
    const slug = forms.find((item) => item.id === formId)!.slug;

    const publishedTitle = `Published ${uniqueNonce("pub")}`;
    const unpublishedSecretTitle = `SecretDraft ${uniqueNonce("sec")}`;

    expect(
      (
        await owner.api.saveDraft(
          workspace.id,
          { revision: 1, configuration: buildQuotationDraftConfig(publishedTitle) },
          formId,
        )
      ).status(),
    ).toBe(200);
    expect(
      (
        await owner.api.postFormAction(workspace.id, {
          action: "publish",
          form: formId,
          lastVersion: 0,
          publishedVersion: null,
          revision: 2,
          pricingChecked: true,
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await owner.api.saveDraft(
          workspace.id,
          { revision: 2, configuration: buildQuotationDraftConfig(unpublishedSecretTitle) },
          formId,
        )
      ).status(),
    ).toBe(200);

    await test.step("Verify hosted and embed responses exclude unpublished draft marker", async () => {
      for (const path of [`/quote/${slug}`, `/embed/${slug}`]) {
        const res = await request.get(path);
        expect(res.status()).toBe(200);
        const html = await res.text();
        expect(html).toContain(publishedTitle);
        expect(html).not.toContain(unpublishedSecretTitle);
      }
    });
  });
});
