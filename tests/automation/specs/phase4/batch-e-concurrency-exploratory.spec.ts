import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  calculateItemizedQuotation,
  createSeededPrng,
  DEFAULT_PHASE4_SEED,
  pickSeeded,
} from "../../helpers/financial-oracle.ts";
import {
  executeSeededActions,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { buildManualQuotationPayload } from "../../factories/test-data.ts";
import { QuotationsPage } from "../../pages/quotations.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch E — Quotation Concurrency, Plan Limits, Fault Recovery & Seed-412 Chaos", () => {
  test(
    "P4-E-EXP-01: Concurrent multi-tab draft race, duplicate issuance idempotency & Free monthly quotation cap @phase4 @quotation @exploratory",
    async ({ harness, provisionRoleMatrix, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.9 Concurrency & Plan Enforcement",
        requirementId: "QM08,QM10,QM12,QM13,QM18,QM20",
        scenarioId: "Concurrent Review/Issuance Race & Free Cap",
        testCaseId: "P4-E-EXP-01",
        tags: ["@phase4", "@quotation", "@exploratory"],
        expectedResult:
          "Concurrent draft saves resolve with one winner and one 409 conflict; concurrent duplicate issuance creates 1 immutable revision; Free plan enforces 5 quotations per UTC month without deleting drafts.",
      });

      const { workspace, owner, manager } = await provisionRoleMatrix({ currency: "USD" });
      const quotationId = randomUUID();
      const baseDraft = buildManualQuotationPayload("USD");
      expect((await owner.api.saveManualQuotation(workspace.id, quotationId, { version: 0, draft: baseDraft })).status()).toBe(201);

      // 1) Synchronized multi-tab save race at version=1 -> one 200 save, one 409 conflict
      const saveRace = await runSynchronizedRace([
        async () =>
          (
            await owner.api.saveManualQuotation(workspace.id, quotationId, {
              version: 1,
              draft: { ...baseDraft, title: "Owner Race Winner" },
            })
          ).status(),
        async () =>
          (
            await manager.api.saveManualQuotation(workspace.id, quotationId, {
              version: 1,
              draft: { ...baseDraft, title: "Manager Race Stale" },
            })
          ).status(),
      ]);
      expect(saveRace.map((r) => (r as PromiseFulfilledResult<number>).value).sort()).toEqual([200, 409]);

      // 2) Synchronized duplicate issuance at same review digest -> one 201 issued + one 200 duplicate (1 DB row)
      const prevRes = await owner.api.getQuotationDraftPreview(workspace.id, quotationId);
      expect(prevRes.status()).toBe(200);
      const { version, review } = (await prevRes.json()) as { version: number; review: string };

      const issueRace = await runSynchronizedRace([
        async () => (await owner.api.issueManualQuotation(workspace.id, quotationId, version, review)).status(),
        async () => (await owner.api.issueManualQuotation(workspace.id, quotationId, version, review)).status(),
      ]);
      expect(issueRace.map((r) => (r as PromiseFulfilledResult<number>).value).sort()).toEqual([200, 201]);
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where id = '${quotationId}'`)),
      ).toBe(1);

      // 3) Free monthly quotation limit (5 issued per UTC month; 6th rejected while draft stays saved!)
      const freeCtx = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      for (let i = 1; i <= 6; i += 1) {
        const qId = randomUUID();
        const payload = { ...buildManualQuotationPayload("USD"), title: `Free Quota ${i}` };
        expect((await freeCtx.owner.api.saveManualQuotation(freeCtx.workspace.id, qId, { version: 0, draft: payload })).status()).toBe(201);
        const { review: rDigest } = (await (await freeCtx.owner.api.getQuotationDraftPreview(freeCtx.workspace.id, qId)).json()) as {
          review: string;
        };
        const res = await freeCtx.owner.api.issueManualQuotation(freeCtx.workspace.id, qId, 1, rDigest);
        if (i <= 5) {
          expect(res.status()).toBe(201);
        } else {
          expect([409, 429]).toContain(res.status());
          // 6th unissued draft remains saved safely in DB
          expect((await freeCtx.owner.api.getQuotationRecord(freeCtx.workspace.id, qId)).status()).toBe(200);
        }
      }
    },
  );

  test(
    "P4-E-EXP-01-SEED412: Seed-412 randomized revision math oracle & transient UI 503 fault retry @phase4 @quotation @exploratory",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.9 Seeded Revision Chaos & Fault Recovery",
        requirementId: "QM05,QM08,QM12,QM15,QM18",
        scenarioId: "Seed-412 Revision Calculations & Fault Retry",
        testCaseId: "P4-E-EXP-01-SEED412",
        tags: ["@phase4", "@quotation", "@exploratory"],
        expectedResult:
          "Seed-412 randomized line items, discounts, and taxes match independent calculateItemizedQuotation across multiple immutable revisions; transient 503 list/save recovers cleanly.",
      });

      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      const quotationId = randomUUID();
      const baseDraft = {
        ...buildManualQuotationPayload("USD"),
        discountCents: 0,
        taxCents: 0,
        items: [{ label: "Baseline package", quantity: 1, unitCents: 100_000 }],
      };
      expect((await owner.api.saveManualQuotation(workspace.id, quotationId, { version: 0, draft: baseDraft })).status()).toBe(201);
      const { review: initReview } = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as {
        review: string;
      };
      expect((await owner.api.issueManualQuotation(workspace.id, quotationId, 1, initReview)).status()).toBe(201);

      let latestRevision = 1;
      const steps = await executeSeededActions(
        DEFAULT_PHASE4_SEED,
        Array.from({ length: 4 }, (_, idx) => ({
          name: `seeded-revision-${idx + 1}`,
          run: async () => {
            const unitCents = pickSeeded(rng, [45_000, 79_900, 149_900, 210_000]);
            const qty = pickSeeded(rng, [1, 2, 3]);
            const discountCents = pickSeeded(rng, [0, 5000, 12_500]);
            const taxCents = pickSeeded(rng, [0, 4200, 8800]);
            const items = [{ label: `Seeded Tier ${idx + 1}`, quantity: qty, unitCents }];
            const oracle = calculateItemizedQuotation({ items, discountCents, taxCents });

            const reqId = randomUUID();
            const res = await owner.api.postQuotationRevision(workspace.id, quotationId, {
              revision: latestRevision,
              requestId: reqId,
              validUntil: baseDraft.validUntil,
              terms: `Seed-412 rev ${idx + 2} terms`,
              pricing: { items, discountCents, taxCents },
            });
            expect(res.status()).toBe(201);
            const json = (await res.json()) as { quotation: { revision: number; totalCents: number } };
            expect(json.quotation.totalCents).toBe(oracle.totalCents);

            // Duplicate requestId replay must return 200 duplicate without bumping revision
            const dup = await owner.api.postQuotationRevision(workspace.id, quotationId, {
              revision: latestRevision,
              requestId: reqId,
              validUntil: baseDraft.validUntil,
              terms: `Seed-412 rev ${idx + 2} terms`,
              pricing: { items, discountCents, taxCents },
            });
            expect(dup.status()).toBe(200);
            latestRevision = json.quotation.revision;
            return `rev=${latestRevision},total=${oracle.totalCents}`;
          },
        })),
      );
      expect(steps).toHaveLength(4);
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where id = '${quotationId}'`)),
      ).toBe(5);

      // Fault-injected /app/quotations UI load failure recovers cleanly on retry
      const qPage = new QuotationsPage(owner.page);
      const fault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/quotations*`, {
        failCount: 1,
        status: 503,
      });
      await qPage.goto();
      await expect.poll(fault.interceptedCount).toBe(1);
      await fault.restore();
      await owner.page.reload();
      await expect(qPage.heading).toBeVisible();
    },
  );
});
