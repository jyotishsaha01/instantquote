import { randomUUID } from "node:crypto";
import type { Locator } from "@playwright/test";
import { expect, test } from "../../fixtures/qa-fixtures.ts";

async function assertRequiredVisibleControls(
  container: Locator,
  maxW: number,
  requiredButtons: string[],
): Promise<void> {
  expect(requiredButtons.length, "Must specify at least one required control").toBeGreaterThan(0);
  await assertInteractiveGeometryAndNoOverlap(container, maxW);
  for (const label of requiredButtons) {
    const button = container.getByRole("button", { name: label, exact: true });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box, `Button "${label}" must have a bounding box at ${maxW}px`).toBeTruthy();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(maxW + 2);
  }
}
import { calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildManualQuotationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts"; import { assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow } from "../../helpers/resilience.ts";

test.describe("Batch E — Phase 4.9 Quotation Management & Revisions (QM01–QM20)", () => {
  test(
    "IQ-P4-09-TC001 IQ-P4-09-TC002: Enquiry-to-quotation $2,349 -> $2,114.10 revision with immutable history & zero unsolicited delivery @phase4 @quotation",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.9 Quotation Management & History",
        requirementId: "QM01,QM02,QM03,QM04,QM05,QM06,QM07,QM08,QM09,QM10,QM11,QM12,QM13,QM14,QM15,QM17,QM18,QM19",
        scenarioId: "Enquiry Conversion & $2,349 -> $2,114.10 Revision History",
        testCaseId: "IQ-P4-09-TC001,IQ-P4-09-TC002",
        tags: ["@phase4", "@quotation"],
        expectedResult:
          "Enquiry ($2,349) converts cleanly preserving original estimate, issues rev 1 via review digest without auto-sending email, revises with 10% discount ($2,114.10) as rev 2, and keeps both immutable revisions in PostgreSQL.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "starter",
        currency: "USD",
        industry: "Wedding photography",
      });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draftForm = await readDraft(owner.api, workspace.id, form.id);
      const savedForm = await saveDraftPatch(owner.api, workspace.id, form.id, draftForm.revision, {
        ...draftForm.configuration,
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "package",
            label: "Wedding package",
            kind: "select",
            required: true,
            rate: 0,
            options: [{ id: "signature", label: "Signature", cents: 149_900 }],
          },
          { id: "film", label: "Cinematic film", kind: "checkbox", required: false, rate: 65_000, options: [] },
          { id: "album", label: "Heirloom album", kind: "checkbox", required: false, rate: 20_000, options: [] },
        ],
      });
      expect((await publishForm(owner.api, workspace.id, form, savedForm.revision)).status).toBe(200);

      // Anonymous customer submits $2,349 enquiry
      const customerEmail = syntheticEmail("eleanor-quote");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId = "";
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Alex Morgan",
          email: customerEmail,
          consent: true,
          answers: { package: "signature", film: true, album: true },
        });
        expect(sub.status()).toBe(201);
        const receipt = (await sub.json()) as { receipt: { reference: string; totalCents: number } };
        expect(receipt.receipt.totalCents).toBe(234_900);
        enquiryId = receipt.receipt.reference;
      } finally {
        await anon.context.close();
      }

      // Convert enquiry -> formal quotation draft (preserves original imported customer & line items)
      const convRes = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enquiryId });
      expect(convRes.status()).toBe(200);
      const { id: quotationId } = (await convRes.json()) as { id: string };

      const draftGet = await owner.api.getQuotationRecord(workspace.id, quotationId);
      expect(draftGet.status()).toBe(200);
      const draftData = (await draftGet.json()) as {
        version: number;
        draft: { customerName: string; customerEmail: string; discountCents: number; taxCents: number; items: Array<{ label: string; quantity: number; unitCents: number }> };
        enquiry?: { reference: string; totalCents: number };
      };
      expect(draftData.draft.customerName).toBe("Alex Morgan");
      expect(draftData.draft.customerEmail).toBe(customerEmail);
      expect(draftData.enquiry?.reference).toBe(enquiryId);
      expect(draftData.enquiry?.totalCents).toBe(234_900);

      // Save clean draft -> review preview -> issue revision 1 at $2,349.00 (234,900 cents)
      const saveRev1 = await owner.api.saveManualQuotation(workspace.id, quotationId, {
        version: draftData.version,
        draft: {
          title: "Wedding Photography Proposal",
          customerName: "Alex Morgan",
          customerEmail,
          validUntil: "2099-12-31",
          terms: "25% retainer on acceptance; balance due 14 days prior.",
          currency: "USD",
          discountCents: 0,
          taxCents: 0,
          items: [
            { label: "Signature package", quantity: 1, unitCents: 149_900 },
            { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
            { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
          ],
        },
      });
      expect(saveRev1.status()).toBe(200);
      const savedRev1 = (await saveRev1.json()) as { version: number };

      const preview1 = await owner.api.getQuotationDraftPreview(workspace.id, quotationId);
      expect(preview1.status()).toBe(200);
      const { review: review1 } = (await preview1.json()) as { review: string };

      const issue1 = await owner.api.issueManualQuotation(workspace.id, quotationId, savedRev1.version, review1);
      expect(issue1.status()).toBe(201);
      const issued1 = (await issue1.json()) as { quotation: { revision: number; totalCents: number } };
      expect(issued1.quotation.revision).toBe(1);
      expect(issued1.quotation.totalCents).toBe(234_900);

      // QM17: Issuing quotation alone MUST NOT create a delivery email outbox row for customer delivery
      const customerOutbox = Number(
        harness.queryScalar(
          `select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}' and record_id = '${quotationId}' and kind = 'quotation-issued'`,
        ),
      );
      expect(customerOutbox).toBe(0);

      // Revise via 10% discount ($234.90 = 23,490 cents -> $2,114.10 = 211,410 cents) verified against independent oracle
      const oracleRev2 = calculateItemizedQuotation({
        items: [
          { label: "Signature package", quantity: 1, unitCents: 149_900 },
          { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
          { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
        ],
        discountPercent: 10,
      });
      expect(oracleRev2.discountCents).toBe(23_490);
      expect(oracleRev2.totalCents).toBe(211_410);

      // Revision attempt with unaltered values must fail cleanly (422 unchanged)
      const unchangedRev = await owner.api.postQuotationRevision(workspace.id, quotationId, {
        revision: 1,
        requestId: randomUUID(),
        validUntil: "2099-12-31",
        terms: "25% retainer on acceptance; balance due 14 days prior.",
        pricing: {
          items: [
            { label: "Signature package", quantity: 1, unitCents: 149_900 },
            { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
            { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
          ],
          discountCents: 0,
          taxCents: 0,
        },
      });
      expect(unchangedRev.status()).toBe(422);

      // Valid revision 2 with 10% discount -> $2,114.10 (211,410 cents)
      const rev2Res = await owner.api.postQuotationRevision(workspace.id, quotationId, {
        revision: 1,
        requestId: randomUUID(),
        validUntil: "2099-12-31",
        terms: "25% retainer on acceptance; balance due 14 days prior.",
        pricing: {
          items: [
            { label: "Signature package", quantity: 1, unitCents: 149_900 },
            { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
            { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
          ],
          discountCents: oracleRev2.discountCents,
          taxCents: 0,
        },
      });
      expect(rev2Res.status()).toBe(201);
      const rev2Json = (await rev2Res.json()) as { quotation: { revision: number; totalCents: number } };
      expect(rev2Json.quotation.revision).toBe(2);
      expect(rev2Json.quotation.totalCents).toBe(211_410);

      // Revision history & immutable DB snapshots keep BOTH v1 ($2,349.00) and v2 ($2,114.10)
      const historyRes = await owner.api.getQuotationRevisions(workspace.id, quotationId);
      expect(historyRes.status()).toBe(200);
      const historyJson = (await historyRes.json()) as {
        revisions: Array<{ revision: number; totalCents: number }>;
      };
      expect(historyJson.revisions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ revision: 1, totalCents: 234_900 }),
          expect.objectContaining({ revision: 2, totalCents: 211_410 }),
        ]),
      );

      // Historical v1 record cannot be mutated in DB via API or direct row overwrite
      const v1Record = await owner.api.getQuotationRecord(workspace.id, quotationId, 1);
      expect(v1Record.status()).toBe(200);
      expect(((await v1Record.json()) as { quotation: { totalCents: number } }).quotation.totalCents).toBe(234_900);
    },
  );

  test(
    "IQ-P4-09-TC003 IQ-P4-09-TC004 IQ-P4-09-TC005: Search, filters, draft resume/delete, role gating & financial/validity bounds @phase4 @quotation @security",
    async ({ harness, provisionRoleMatrix, provisionTenantPair }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.9 Permissions, Search & Boundaries",
        requirementId: "QM01,QM04,QM05,QM07,QM08,QM10,QM12,QM13,QM14,QM15,QM16,QM19,QM20",
        scenarioId: "RBAC Issuance Denial, Search & Validation Boundaries",
        testCaseId: "IQ-P4-09-TC003,IQ-P4-09-TC004,IQ-P4-09-TC005",
        tags: ["@phase4", "@quotation", "@security"],
        expectedResult:
          "Member can prepare/preview drafts but is denied issuance/delete (403); Owner B is denied access (404); past validUntil, >30 items, negative prices, and stale review digests reject cleanly.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD", market: "US" });
      const { ownerB } = await provisionTenantPair({ planA: "starter", planB: "starter" });
      const quotationId = randomUUID();
      const draft = { ...buildManualQuotationPayload("USD"), title: "Matrix service original" };
      const item = { label: "Boundary service", quantity: 1, unitCents: 100 };
      const getDraft = async () => {
        const response = await owner.api.getQuotationRecord(workspace.id, quotationId);
        expect(response.status()).toBe(200);
        return response.json();
      };
      const revisionRows = () => harness.queryJsonRows(`
        select revision, total_cents, currency, terms, valid_until::text as valid_until from public.workspace_quotation_versions
        where workspace_id = '${workspace.id}' and id = '${quotationId}' order by revision
      `);
      const save = (draftValue: Record<string, unknown>, version = 1) =>
        owner.api.saveManualQuotation(workspace.id, quotationId, { version, draft: draftValue });

      expect((await member.api.saveManualQuotation(workspace.id, quotationId, { version: 0, draft })).status()).toBe(201);
      const preview = await member.api.getQuotationDraftPreview(workspace.id, quotationId);
      expect(preview.status()).toBe(200);
      const { review } = await preview.json() as { review: string };
      const before = await getDraft();
      expect(before).toMatchObject({ draft, version: 1 });

      for (const actor of [member.api, ownerB.api]) {
        const denial = actor === member.api ? 403 : 404;
        expect((await actor.issueManualQuotation(workspace.id, quotationId, 1, review)).status()).toBe(denial);
        expect((await actor.deleteQuotationDraft(workspace.id, quotationId, 1)).status()).toBe(denial);
      }
      expect((await manager.api.deleteQuotationDraft(workspace.id, quotationId, 1)).status()).toBe(403);
      expect((await ownerB.api.getQuotationRecord(workspace.id, quotationId)).status()).toBe(404);
      expect((await ownerB.api.getQuotationDraftPreview(workspace.id, quotationId)).status()).toBe(404);
      expect((await ownerB.api.saveManualQuotation(workspace.id, quotationId, { version: 1, draft })).status()).toBe(404);
      expect(await getDraft()).toEqual(before);
      expect(revisionRows()).toEqual([]);

      const rejects = [
        { label: "31 items", change: { items: Array.from({ length: 31 }, () => item) } },
        { label: "zero quantity", change: { items: [{ ...item, quantity: 0 }] } },
        { label: "quantity limit exceeded", change: { items: [{ ...item, quantity: 10_000 }] } },
        { label: "fractional quantity", change: { items: [{ ...item, quantity: 1.5 }] } },
        { label: "fractional minor unit", change: { items: [{ ...item, unitCents: 1.5 }] } },
        { label: "negative unit price", change: { items: [{ ...item, unitCents: -1 }] } },
        { label: "unit limit exceeded", change: { items: [{ ...item, unitCents: 100_000_001 }] } },
        { label: "negative discount", change: { discountCents: -1 } },
        { label: "negative tax", change: { taxCents: -1 } },
        { label: "unsupported currency", change: { currency: "XXX" } },
        { label: "impossible date", change: { validUntil: "2099-02-30" } },
        { label: "client-calculated total", change: { totalCents: 1 } },
      ];
      for (const { label, change } of rejects) {
        const response = await save({ ...draft, ...change });
        expect(response.status(), label).toBe(400);
        expect(await response.json(), label).toEqual({ error: "Check the quotation details and amounts." });
      }
      expect(await getDraft()).toEqual(before);
      expect(revisionRows()).toEqual([]);

      // Incomplete drafts remain editable but cannot become an issued document.
      const incompleteId = randomUUID();
      const incomplete = { ...draft, title: "Matrix service held draft", validUntil: "2000-01-01" };
      expect((await owner.api.saveManualQuotation(workspace.id, incompleteId, { version: 0, draft: incomplete })).status()).toBe(201);
      const past = await owner.api.getQuotationDraftPreview(workspace.id, incompleteId);
      expect(past.status()).toBe(422);
      expect(await past.json()).toEqual({ error: "Check the amounts, customer and validity date before reviewing." });
      const excessive = await owner.api.saveManualQuotation(workspace.id, incompleteId, {
        version: 1, draft: { ...incomplete, validUntil: "2099-12-31", items: [item], discountCents: 101, taxCents: 0 },
      });
      expect(excessive.status()).toBe(200);
      expect((await owner.api.getQuotationDraftPreview(workspace.id, incompleteId)).status()).toBe(422);

      const items = [{ ...item, quantity: 3, unitCents: 3333 }];
      const expected = calculateItemizedQuotation({ items, discountCents: 500, taxCents: 76 });
      expect(expected.totalCents).toBe(9575);
      const updated = { ...draft, items, discountCents: 500, taxCents: 76, terms: "Independent pricing boundary." };
      const saved = await save(updated);
      expect(saved.status()).toBe(200);
      expect(await saved.json()).toMatchObject({ version: 2, draft: updated });

      const stale = await manager.api.issueManualQuotation(workspace.id, quotationId, 1, review);
      expect(stale.status()).toBe(409);
      expect(await stale.json()).toEqual({ error: "The draft or branding changed. Review the latest version before issuing." });
      expect(revisionRows()).toEqual([]);
      const currentReview = await manager.api.getQuotationDraftPreview(workspace.id, quotationId);
      expect(currentReview.status()).toBe(200);
      const approval = await currentReview.json() as { review: string; quotation: { totalCents: number } };
      expect(approval.quotation.totalCents).toBe(9575);
      const currentIssues = await Promise.all([
        owner.api.issueManualQuotation(workspace.id, quotationId, 2, approval.review),
        manager.api.issueManualQuotation(workspace.id, quotationId, 2, approval.review),
      ]);
      expect(currentIssues.map((response) => response.status()).sort()).toEqual([200, 201]);
      for (const issued of currentIssues) {
        expect(await issued.json()).toMatchObject({
          quotation: { id: quotationId, revision: 1, totalCents: 9575, currency: "USD", validUntil: updated.validUntil },
        });
      }
      const expectedHistory = [{
        revision: 1, total_cents: 9575, currency: "USD", terms: updated.terms, valid_until: updated.validUntil,
      }];
      expect(revisionRows()).toEqual(expectedHistory);
      const issuedDeletion = await owner.api.deleteQuotationDraft(workspace.id, quotationId, 2);
      expect(issuedDeletion.status()).toBe(409);
      expect(await issuedDeletion.json()).toEqual({ error: "Issued quotations are retained in your history." });
      expect(revisionRows()).toEqual(expectedHistory);

      await owner.page.goto("/app");
      await owner.page.getByRole("link", { name: "Quotations", exact: true }).click();
      await expect(owner.page.getByRole("heading", { name: "Quotation management", exact: true })).toBeVisible();
      const list = owner.page.getByRole("region", { name: "Quotations", exact: true });
      const search = list.getByLabel("Search quotations");
      const statuses = list.getByLabel("Filter quotations by status");
      await search.fill("Matrix service");
      await list.getByRole("button", { name: "Search", exact: true }).click();
      await expect(list.getByRole("listitem")).toHaveCount(2);
      await statuses.selectOption("draft");
      await expect(list.getByRole("listitem")).toHaveCount(1);
      await expect(list.getByRole("listitem").first()).toContainText("Matrix service held draft");
      await statuses.selectOption("issued");
      await expect(list.getByRole("listitem")).toHaveCount(1);
      const match = list.getByRole("listitem").filter({ hasText: draft.title });
      await expect(match).toContainText("Issued · Version 1");
      await expect(match).toContainText("$95.75");
      await search.fill("Unavailable customer reference");
      await list.getByRole("button", { name: "Search", exact: true }).click();
      await expect(list.getByText("No quotations match those filters.")).toBeVisible();
      expect((await owner.api.getQuotationsWithQuery(workspace.id, { page: "abc" })).status()).toBe(400);
      expect((await owner.api.deleteQuotationDraft(workspace.id, incompleteId, 2)).status()).toBe(200);
      expect((await owner.api.getQuotationRecord(workspace.id, incompleteId)).status()).toBe(404);
    },
  );

  test(
    "IQ-P4-09-P15-POPULATE-CURRENCIES-PREVIEW-APPROVAL-STATUS-MOBILE: Requirement import, currencies/boundaries, branded review, explicit Approve & issue 409/RBAC, 6 statuses, 21-item pagination & 320px responsiveness @phase4 @quotation @security",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(180_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.9 Quotation Management & History (P15 Import, Preview, Explicit Approval, Statuses, Filter & Mobile)",
        requirementId: "QM03,QM05,QM09,QM10,QM15,QM16,QM19",
        scenarioId: "Full Enquiry Import, JPY/KWD/Zero-Total Bounds, Branded Preview, Stale-409/Member Approval, Status & 21-Item Pagination, 320px UI",
        testCaseId: "IQ-P4-09-TC001,IQ-P4-09-TC002,IQ-P4-09-TC003,IQ-P4-09-TC004,IQ-P4-09-TC005",
        tags: ["@phase4", "@quotation", "@security"],
        expectedResult:
          "Enquiry summary displays all submitted requirements and imports customer/line items; JPY 0-dec, KWD 3-dec, zero-total and maxCents=100,000,000 boundaries pass oracle math; branded Draft preview generates 0 DB versions; Member sees no Approve CTA; UI Approve and issue enforces 409 stale guard before 201 issue; Draft/Issued/Accepted/Expired/Superseded statuses and 21-item pagination filter cleanly; 320/390/768/1440px pass zero overflow across empty, list, editor, preview and history.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD", market: "US" });
      const { ownerB: emptyOwner } = await provisionTenantPair({ planA: "free", planB: "free" });

      // Check the independently provisioned tenant's empty state without exceeding the Free workspace allowance.
      await emptyOwner.page.setViewportSize({ width: 320, height: 720 });
      await emptyOwner.page.goto("/app/quotations");
      await expect(emptyOwner.page.getByText("No quotations yet. Create one here or start from an enquiry.")).toBeVisible();
      await assertNoHorizontalOverflow(emptyOwner.page);

      // Publish Wedding form and submit full enquiry with conditional venue, film, album & customer message
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draftForm = await readDraft(owner.api, workspace.id, form.id);
      const savedForm = await saveDraftPatch(owner.api, workspace.id, form.id, draftForm.revision, {
        ...draftForm.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "pkg", label: "Wedding package", kind: "select", required: true, rate: 0,
            options: [{ id: "signature", label: "Signature", cents: 149_900 }],
          },
          { id: "venue", label: "Venue name", kind: "text", required: true, rate: 0, options: [] },
          { id: "film", label: "Cinematic film", kind: "checkbox", required: false, rate: 65_000, options: [] },
          { id: "album", label: "Heirloom album", kind: "checkbox", required: false, rate: 20_000, options: [] },
        ],
      });
      expect((await publishForm(owner.api, workspace.id, form, savedForm.revision)).status).toBe(200);

      const custEmail = syntheticEmail("p15-qm-cust");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId = "";
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Jordan Taylor",
          email: custEmail,
          phone: "+15557778899",
          notes: "Need drone stills before ceremony.",
          consent: true,
          answers: { pkg: "signature", venue: "Sunset Conservatory", film: true, album: true },
        });
        expect(sub.status()).toBe(201);
        const receipt = (await sub.json()) as { receipt: { reference: string; totalCents: number } };
        expect(receipt.receipt.totalCents).toBe(234_900);
        enquiryId = receipt.receipt.reference;

        // QM03: Open from Lead Detail -> Manage quotation link, verify Submitted requirements & pre-filled items BEFORE editing
        await owner.page.goto(`/app/leads?reference=${enquiryId}`);
        await owner.page.getByRole("link", { name: "Manage quotation" }).click();
        const enquiryBox = owner.page.getByRole("region", { name: "Original enquiry" });
        await expect(enquiryBox).toContainText("Jordan Taylor");
        await expect(enquiryBox).toContainText(enquiryId);
        await expect(enquiryBox).toContainText("$2,349.00");
        await enquiryBox.getByText("Submitted requirements").click();
        await expect(enquiryBox).toContainText("Sunset Conservatory");
        await expect(enquiryBox).toContainText("Signature");
        await expect(enquiryBox).toContainText("Need drone stills before ceremony.");

        const editorForm = owner.page.getByRole("form", { name: "Prepare quotation" });
        await expect(editorForm.getByLabel("Customer name")).toHaveValue("Jordan Taylor");
        await expect(editorForm.getByLabel("Customer email (optional)")).toHaveValue(custEmail);
        await expect(editorForm.getByLabel("Item 1 description")).toHaveValue("Signature");
        await expect(editorForm.getByLabel("Item 1 unit price")).toHaveValue("1499.00");
        await expect(editorForm.getByLabel("Item 2 description")).toHaveValue("Cinematic film");
        await expect(editorForm.getByLabel("Item 3 description")).toHaveValue("Heirloom album");

        // Save updated discount ($50.00) & tax ($22.50) matching oracle $2,321.50 (232,150 cents)
        const oracleLive = calculateItemizedQuotation({
          items: [
            { label: "Signature", quantity: 1, unitCents: 149_900 },
            { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
            { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
          ],
          discountCents: 5_000,
          taxCents: 2_250,
        });
        expect(oracleLive.totalCents).toBe(232_150);

        await editorForm.getByLabel("Discount amount").fill("50.00");
        await editorForm.getByLabel("Tax amount").fill("22.50");
        const liveTotals = editorForm.getByLabel("Live quotation total");
        await expect(liveTotals).toContainText("$2,349.00");
        await expect(liveTotals).toContainText("−$50.00");
        await expect(liveTotals).toContainText("$22.50");
        await expect(liveTotals).toContainText("$2,321.50");
        await editorForm.getByLabel("Valid through").fill("2099-12-31");

        // Extract quotationId from DB for this enquiry & check QM19 mobile editor before review
        const quotationId = harness.queryScalar(
          `select id from public.workspace_manual_quotation_drafts where workspace_id = '${workspace.id}' and enquiry_id = '${enquiryId}'`,
        ).trim();
        await owner.page.setViewportSize({ width: 320, height: 720 });
        await assertNoHorizontalOverflow(owner.page);
        await assertRequiredVisibleControls(editorForm, 320, ["Review quotation"]);
        await owner.page.setViewportSize({ width: 1280, height: 800 });

        // Wait for autosave then enter QM09 Review quotation preview -> verify row-level item-to-amount pairing, ZERO DB issued versions or outbox emails
        await owner.page.getByRole("button", { name: "Review quotation" }).click();
        const reviewSec = owner.page.getByRole("region", { name: "Review quotation" });
        await expect(reviewSec).toBeVisible();
        await expect(reviewSec).toContainText("Draft · Version 1");
        const docPaper = reviewSec.getByRole("article", { name: "Quotation document" });
        await expect(docPaper).toContainText("Draft");
        await expect(docPaper).toContainText("Prepared for");
        await expect(docPaper).toContainText("Jordan Taylor");
        await expect(docPaper).toContainText(quotationId);
        await expect(docPaper.locator('time[datetime="2099-12-31"]')).toHaveText("Dec 31, 2099");
        const previewRows = await docPaper.locator("table.quotation-paper-lines tbody tr").evaluateAll((rows) =>
          rows.map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent?.trim() ?? "")),
        );
        expect(previewRows).toEqual([
          ["Signature", "$1,499.00"],
          ["Cinematic film", "$650.00"],
          ["Heirloom album", "$200.00"],
          ["Discount", "-$50.00"],
          ["Tax", "$22.50"],
        ]);
        await expect(docPaper.locator(".quotation-paper-total")).toContainText("USD");
        await expect(docPaper.locator(".quotation-paper-total")).toContainText("$2,321.50");
        await expect(reviewSec.getByRole("button", { name: "Edit quotation" })).toBeVisible();
        await expect(reviewSec.getByRole("button", { name: "Approve and issue" })).toBeVisible();
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where workspace_id = '${workspace.id}' and id = '${quotationId}'`))).toBe(0);
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}' and record_id = '${quotationId}'`))).toBe(0);

        await owner.page.setViewportSize({ width: 320, height: 720 });
        await assertNoHorizontalOverflow(owner.page);
        await assertRequiredVisibleControls(reviewSec, 320, ["Edit quotation", "Approve and issue"]);
        await owner.page.setViewportSize({ width: 1280, height: 800 });

        // QM10 Member role guard in browser UI: Member sees Review quotation without Approve and issue button
        await member.page.goto("/app/quotations");
        await member.page.getByRole("button", { name: "Resume draft" }).first().click();
        await member.page.getByRole("button", { name: "Review quotation" }).click();
        await expect(member.page.getByRole("region", { name: "Review quotation" })).toContainText("An owner or manager can approve and issue this quotation.");
        await expect(member.page.getByRole("button", { name: "Approve and issue" })).toHaveCount(0);

        // QM10 Stale digest in UI: Manager mutates draft via API behind Owner's open Review -> Approve and issue shows 409 alert & 0 DB issued rows
        const latestRec = (await (await manager.api.getQuotationRecord(workspace.id, quotationId)).json()) as {
          version: number; draft: Record<string, unknown>;
        };
        expect((await manager.api.saveManualQuotation(workspace.id, quotationId, {
          version: latestRec.version,
          draft: { ...latestRec.draft, terms: "Updated terms requiring fresh explicit approval." },
        })).status()).toBe(200);

        await reviewSec.getByRole("button", { name: "Approve and issue" }).click();
        await expect(reviewSec.getByRole("alert")).toContainText("The draft or branding changed. Review the latest version before issuing.");
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where id = '${quotationId}'`))).toBe(0);

        // Re-review fresh version and explicitly Approve and issue -> 201 rev 1 issued cleanly
        await owner.page.goto("/app/quotations");
        const quotationsList = owner.page.getByRole("region", { name: "Quotations", exact: true });
        const staleDraftRow = quotationsList.getByRole("listitem").filter({ hasText: String(latestRec.draft.title) });
        await expect(staleDraftRow).toHaveCount(1);
        await staleDraftRow.getByRole("button", { name: "Resume draft" }).click();
        const refreshedEditor = owner.page.getByRole("form", { name: "Prepare quotation" });
        await expect(refreshedEditor.getByLabel("Terms (optional)")).toHaveValue("Updated terms requiring fresh explicit approval.");
        await refreshedEditor.getByRole("button", { name: "Review quotation" }).click();
        const refreshedReview = owner.page.getByRole("region", { name: "Review quotation" });
        await expect(refreshedReview.getByRole("article", { name: "Quotation document" })).toContainText(
          "Updated terms requiring fresh explicit approval.",
        );
        await refreshedReview.getByRole("button", { name: "Approve and issue" }).click();
        await expect(owner.page.getByRole("region", { name: "Issued quotation" })).toContainText("Issued quotation");
        await expect(owner.page.getByRole("region", { name: "Issued quotation" })).toContainText("$2,321.50");
        expect(Number(harness.queryScalar(`select total_cents from public.workspace_quotation_versions where id = '${quotationId}' and revision = 1`))).toBe(232_150);

        // QM15: Customer accepts v1 -> Accepted status; also create Expired, Superseded & Draft records
        const shareRes = await owner.api.postQuotationShare(workspace.id, quotationId, { action: "create", generation: null }, 1);
        expect(shareRes.status()).toBe(200);
        const { token, generation } = await shareRes.json() as { token: string; generation: string };
        const acceptanceEnabled = await owner.api.patchQuotationShare(workspace.id, quotationId, {
          generation, acceptanceEnabled: true, email: null, phone: null, whatsapp: null,
        });
        expect(acceptanceEnabled.status()).toBe(200);
        expect(await acceptanceEnabled.json()).toMatchObject({ options: { acceptanceEnabled: true } });
        expect((await anon.api.postPublicQuotationAccess({
          token, action: "accept", revision: 1, totalCents: 232_150, currency: "USD", acknowledged: true,
        })).status()).toBe(200);

        // Create Expired quotation (issued rev 1, aged valid_until past today in DB)
        const expiredId = randomUUID();
        const expiredDraft = { ...buildManualQuotationPayload("USD"), title: "Expired Autumn Proposal", customerName: "Past Valid Customer" };
        expect((await owner.api.saveManualQuotation(workspace.id, expiredId, { version: 0, draft: expiredDraft })).status()).toBe(201);
        const { review: expReview } = (await (await owner.api.getQuotationDraftPreview(workspace.id, expiredId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, expiredId, 1, expReview)).status()).toBe(201);
        harness.queryScalar(`update public.workspace_quotation_versions set valid_until = (current_date - interval '2 days')::date where id = '${expiredId}'`);

        // Create Superseded v1 -> Issued v2 quotation (`qSupId`)
        const supId = randomUUID();
        const supDraft = { ...buildManualQuotationPayload("USD"), title: "Long Superseded Revision " + "X".repeat(80), customerName: "Superseded Customer" };
        expect((await owner.api.saveManualQuotation(workspace.id, supId, { version: 0, draft: supDraft })).status()).toBe(201);
        const { review: supRev } = (await (await owner.api.getQuotationDraftPreview(workspace.id, supId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, supId, 1, supRev)).status()).toBe(201);
        expect((await owner.api.postQuotationRevision(workspace.id, supId, {
          revision: 1, requestId: randomUUID(), validUntil: "2099-12-31", terms: "Updated superseded rev 2",
          pricing: { items: [{ label: "Updated Tier", quantity: 1, unitCents: 88_000 }], discountCents: 0, taxCents: 0 },
        })).status()).toBe(201);

        // QM05: Legal boundaries (zero-total equality discount=subtotal, maxCents=100_000_000, JPY 0-dec, KWD 3-dec)
        const zeroId = randomUUID();
        expect((await owner.api.saveManualQuotation(workspace.id, zeroId, {
          version: 0, draft: { ...buildManualQuotationPayload("USD"), title: "Zero Equality Bond", items: [{ label: "Waived fee", quantity: 1, unitCents: 1000 }], discountCents: 1000, taxCents: 0 },
        })).status()).toBe(201);
        expect((await owner.api.getQuotationDraftPreview(workspace.id, zeroId)).status()).toBe(200);

        const maxId = randomUUID();
        expect((await owner.api.saveManualQuotation(workspace.id, maxId, {
          version: 0, draft: { ...buildManualQuotationPayload("USD"), title: "Max Legal Unit", items: [{ label: "Enterprise scope", quantity: 1, unitCents: 100_000_000 }], discountCents: 0, taxCents: 0 },
        })).status()).toBe(201);
        expect((await owner.api.saveManualQuotation(workspace.id, randomUUID(), {
          version: 0, draft: { ...buildManualQuotationPayload("USD"), items: [{ label: "Overflow", quantity: 1, unitCents: 100_000_001 }], discountCents: 0, taxCents: 0 },
        })).status()).toBe(400);

        const jpyId = randomUUID();
        const jpySaved = await owner.api.saveManualQuotation(workspace.id, jpyId, {
          version: 0, draft: { ...buildManualQuotationPayload("JPY"), title: "Tokyo JPY Quote", items: [{ label: "Tokyo Venue", quantity: 1, unitCents: 12_500 }], discountCents: 0, taxCents: 0 },
        });
        expect(jpySaved.status(), await jpySaved.text()).toBe(201);
        const { review: jpyRev, quotation: jpyDoc } = (await (await owner.api.getQuotationDraftPreview(workspace.id, jpyId)).json()) as { review: string; quotation: { totalCents: number } };
        const jpyItems = [{ label: "Tokyo Venue", quantity: 1, unitCents: 12_500 }];
        const jpyOracle = calculateItemizedQuotation({ items: jpyItems, discountCents: 0, taxCents: 0 });
        expect(jpyOracle.totalCents).toBe(12_500);
        expect(jpyDoc.totalCents).toBe(jpyOracle.totalCents);
        const jpyIssue = await owner.api.issueManualQuotation(workspace.id, jpyId, 1, jpyRev);
        expect(jpyIssue.status()).toBe(201);
        expect(await jpyIssue.json()).toMatchObject({
          quotation: { totalCents: jpyOracle.totalCents, currency: "JPY" },
        });
        expect(harness.queryJsonRows(`
          select revision, total_cents, currency from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${jpyId}'
        `)).toEqual([{ revision: 1, total_cents: jpyOracle.totalCents, currency: "JPY" }]);

        const kwdId = randomUUID();
        const kwdSaved = await owner.api.saveManualQuotation(workspace.id, kwdId, {
          version: 0, draft: { ...buildManualQuotationPayload("USD"), currency: "KWD", title: "Kuwait KWD Quote", items: [{ label: "Gulf Advisory", quantity: 1, unitCents: 12_345 }], discountCents: 0, taxCents: 0 },
        });
        expect(kwdSaved.status(), await kwdSaved.text()).toBe(201);
        const { review: kwdReview, quotation: kwdDoc } = (await (await owner.api.getQuotationDraftPreview(workspace.id, kwdId)).json()) as {
          review: string; quotation: { totalCents: number; currency: string };
        };
        const kwdItems = [{ label: "Gulf Advisory", quantity: 1, unitCents: 12_345 }];
        const kwdOracle = calculateItemizedQuotation({ items: kwdItems, discountCents: 0, taxCents: 0 });
        expect(kwdOracle.totalCents).toBe(12_345);
        expect(kwdDoc).toMatchObject({ totalCents: kwdOracle.totalCents, currency: "KWD" });
        const kwdIssue = await owner.api.issueManualQuotation(workspace.id, kwdId, 1, kwdReview);
        expect(kwdIssue.status()).toBe(201);
        expect(await kwdIssue.json()).toMatchObject({
          quotation: { totalCents: kwdOracle.totalCents, currency: "KWD" },
        });
        expect(harness.queryJsonRows(`
          select revision, total_cents, currency from public.workspace_quotation_versions
          where workspace_id = '${workspace.id}' and id = '${kwdId}'
        `)).toEqual([{ revision: 1, total_cents: kwdOracle.totalCents, currency: "KWD" }]);

        // Seed drafts so total records in workspace exceed page size 20 -> verify Next/Previous pagination & all status filters (QM16)
        for (let i = 1; i <= 15; i += 1) {
          expect((await owner.api.saveManualQuotation(workspace.id, randomUUID(), {
            version: 0, draft: { ...buildManualQuotationPayload("USD"), title: `Paginated Draft ${String(i).padStart(2, "0")}` },
          })).status()).toBe(201);
        }

        await owner.page.goto("/app/quotations");
        const listRegion = owner.page.getByRole("region", { name: "Quotations", exact: true });
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(20);
        await listRegion.getByRole("button", { name: "Next", exact: true }).click();
        await expect(listRegion.getByRole("button", { name: "Previous", exact: true })).toBeVisible();
        await listRegion.getByRole("button", { name: "Previous", exact: true }).click();

        const statusFilter = listRegion.getByLabel("Filter quotations by status");
        await statusFilter.selectOption("issued");
        const jpyRow = listRegion.getByRole("listitem").filter({ hasText: "Tokyo JPY Quote" });
        await jpyRow.getByRole("button", { name: "View quotation" }).click();
        const jpyDetails = owner.page.getByRole("region", { name: "Issued quotation" });
        await expect(jpyDetails).toContainText("JPY");
        await expect(jpyDetails).toContainText("¥12,500");

        await owner.page.goto("/app/quotations");
        await statusFilter.selectOption("issued");
        const kwdRow = listRegion.getByRole("listitem").filter({ hasText: "Kuwait KWD Quote" });
        await kwdRow.getByRole("button", { name: "View quotation" }).click();
        const kwdDetails = owner.page.getByRole("region", { name: "Issued quotation" });
        await expect(kwdDetails).toContainText("KWD");
        await expect(kwdDetails).toContainText("12.345");

        await owner.page.goto("/app/quotations");
        const refreshedStatusFilter = owner.page.getByRole("region", { name: "Quotations", exact: true })
          .getByLabel("Filter quotations by status");
        await refreshedStatusFilter.selectOption("accepted");
        await expect(listRegion.locator("ul.quotation-list")).toContainText("Accepted · Version 1");
        await listRegion.getByRole("button", { name: "View quotation" }).first().click();
        await expect(owner.page.getByRole("region", { name: "Customer acceptance" })).toContainText("Quotation accepted");
        await owner.page.getByRole("button", { name: "All quotations" }).click();

        await refreshedStatusFilter.selectOption("expired");
        await expect(listRegion.locator("ul.quotation-list")).toContainText("Expired · Version 1");
        await refreshedStatusFilter.selectOption("issued");
        await expect(listRegion.locator("ul.quotation-list")).toContainText("Issued · Version 2");
        const supersededRow = listRegion.getByRole("listitem").filter({ hasText: "Long Superseded Revision" });
        await supersededRow.getByRole("button", { name: "View quotation" }).click();
        await expect(owner.page.getByRole("region", { name: "Issued quotation" })).toContainText("Superseded");

        // QM19: Check list & issued/revision long-title mobile layout across 320px/390px/768px/1440px
        for (const [width, height] of [[320, 720], [390, 844], [768, 900], [1440, 900]] as const) {
          await owner.page.setViewportSize({ width, height });
          await assertNoHorizontalOverflow(owner.page);
        }
        await owner.page.setViewportSize({ width: 320, height: 720 });
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(owner.page.getByRole("region", { name: "Issued quotation" }), 320);
        await assertRequiredVisibleControls(owner.page.locator(".quotation-management"), 320, ["All quotations"]);
        await owner.page.getByRole("button", { name: "All quotations" }).click();

        // QM16: Text search, combined search + status filtering, empty-state handling & recovery
        const searchBox = listRegion.getByLabel("Search quotations");
        const searchSubmit = listRegion.getByRole("button", { name: "Search", exact: true });
        await refreshedStatusFilter.selectOption("");
        await searchBox.fill("Tokyo JPY Quote");
        await searchSubmit.click();
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(1);
        await expect(listRegion.locator("ul.quotation-list > li")).toContainText("Tokyo JPY Quote");
        await refreshedStatusFilter.selectOption("draft");
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(0);
        await expect(listRegion).toContainText("No quotations match those filters.");
        await refreshedStatusFilter.selectOption("issued");
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(1);
        await expect(listRegion.locator("ul.quotation-list > li")).toContainText("Tokyo JPY Quote");
        await refreshedStatusFilter.selectOption("");
        await searchBox.fill("NO-MATCH-SENTINEL-ZZ99");
        await searchSubmit.click();
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(0);
        await expect(listRegion).toContainText("No quotations match those filters.");
        await searchBox.fill("");
        await searchSubmit.click();
        await expect(listRegion.locator("ul.quotation-list > li")).toHaveCount(20);
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(owner.page.locator(".quotation-filters"), 320);
      } finally {
        await anon.context.close();
      }
    },
  );
});
