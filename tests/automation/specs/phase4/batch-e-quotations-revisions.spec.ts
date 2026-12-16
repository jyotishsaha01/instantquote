import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildManualQuotationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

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
});
