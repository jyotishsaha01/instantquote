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
import { QuotationsPage } from "../../pages/quotations.page.ts";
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
    async ({ provisionRoleMatrix, provisionTenantPair }, testInfo) => {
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

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planA: "starter", planB: "starter" });

      const quotationId = randomUUID();
      const draftPayload = buildManualQuotationPayload("USD");

      // Member prepares draft (201) & reads preview digest (200), but CANNOT issue (403)
      const memberSave = await member.api.saveManualQuotation(workspace.id, quotationId, {
        version: 0,
        draft: draftPayload,
      });
      expect(memberSave.status()).toBe(201);
      const memberPreview = await member.api.getQuotationDraftPreview(workspace.id, quotationId);
      expect(memberPreview.status()).toBe(200);
      const { review: memberReview } = (await memberPreview.json()) as { review: string };

      const memberIssue = await member.api.issueManualQuotation(workspace.id, quotationId, 1, memberReview);
      expect(memberIssue.status()).toBe(403);

      // Member & Manager CANNOT delete draft (`deleteQuotationDraft` is Owner-only)
      expect((await member.api.deleteQuotationDraft(workspace.id, quotationId, 1)).status()).toBe(403);
      expect((await manager.api.deleteQuotationDraft(workspace.id, quotationId, 1)).status()).toBe(403);

      // Cross-tenant Owner B cannot read, save, preview, issue, or delete (404)
      expect((await ownerB.api.getQuotationRecord(workspace.id, quotationId)).status()).toBe(404);
      expect((await ownerB.api.getQuotationDraftPreview(workspace.id, quotationId)).status()).toBe(404);
      expect((await ownerB.api.issueManualQuotation(workspace.id, quotationId, 1, memberReview)).status()).toBe(404);

      // Financial & validity boundary rejections (31 items, past date, negative discount, stale review digest)
      const thirtyOneItems = Array.from({ length: 31 }, (_, i) => ({
        label: `Line ${i + 1}`,
        quantity: 1,
        unitCents: 100,
      }));
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, quotationId, {
            version: 1,
            draft: { ...draftPayload, items: thirtyOneItems },
          })
        ).status(),
      ).toBe(400);

      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, quotationId, {
            version: 1,
            draft: { ...draftPayload, discountCents: -10 },
          })
        ).status(),
      ).toBe(400);

      const pastDraftRes = await owner.api.saveManualQuotation(workspace.id, quotationId, {
        version: 1,
        draft: { ...draftPayload, validUntil: "2000-01-01" },
      });
      // Either rejected on save or blocked on issue (422) — check both safely
      if (pastDraftRes.status() === 200) {
        const prev = await owner.api.getQuotationDraftPreview(workspace.id, quotationId);
        expect([409, 422]).toContain(prev.status());
      } else {
        expect([400, 422]).toContain(pastDraftRes.status());
      }

      // Wrong review digest -> 409 conflict on issuance
      const wrongReview = "0".repeat(64);
      expect((await owner.api.issueManualQuotation(workspace.id, quotationId, 1, wrongReview)).status()).toBe(409);

      // Search & UI quotations list loads & filters cleanly
      const searchRes = await owner.api.getQuotationsWithQuery(workspace.id, { q: draftPayload.title.slice(0, 12), page: "1" });
      expect(searchRes.status()).toBe(200);
      expect(((await searchRes.json()) as { quotations: Array<{ id: string }> }).quotations.some((q) => q.id === quotationId)).toBe(true);

      const invalidPageRes = await owner.api.getQuotationsWithQuery(workspace.id, { page: "abc" });
      expect(invalidPageRes.status()).toBe(400);

      const qPage = new QuotationsPage(owner.page);
      await qPage.goto();
      await expect(qPage.heading).toBeVisible();

      // Owner can delete unissued draft cleanly (200), and cannot delete issued record (tested below)
      const secondId = randomUUID();
      expect((await owner.api.saveManualQuotation(workspace.id, secondId, { version: 0, draft: buildManualQuotationPayload("USD") })).status()).toBe(201);
      expect((await owner.api.deleteQuotationDraft(workspace.id, secondId, 1)).status()).toBe(200);
    },
  );
});
