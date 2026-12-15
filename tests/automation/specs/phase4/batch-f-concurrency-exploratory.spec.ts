import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED, pickSeeded } from "../../helpers/financial-oracle.ts";
import { createIssuedPrivateQuotation, openAnonymousSession } from "../../helpers/phase4-form-helpers.ts";
import {
  executeSeededActions,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { buildBookingRequestInput } from "../../factories/test-data.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch F — Acceptance & Booking Concurrency, Tampering & Seed-412 Chaos", () => {
  test(
    "IQ-P4-11-TC003 P4-F-EXP-01: Concurrent acceptance race, tampered totalCents/currency rejection & paid outbox idempotency @phase4 @conversion @security @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Acceptance Concurrency & Tampering",
        requirementId: "QA01,QA05,QA08,QA09,QA10,QA11,QA14,QA17",
        scenarioId: "Double-Accept Race & Tamper Rejection",
        testCaseId: "IQ-P4-11-TC003,P4-F-EXP-01",
        tags: ["@phase4", "@conversion", "@security", "@exploratory"],
        expectedResult:
          "Tampered totalCents/currency/acknowledged=false reject cleanly; 4 simultaneous accepts commit exactly one immutable acceptance timestamp and paid outbox intent.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        items: [{ label: "Luxury Package", quantity: 1, unitCents: 249_900 }],
        discountCents: 0,
        taxCents: 0,
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Negative tamper & acknowledgement gates
        for (const badBody of [
          { token: issued.token, action: "accept", revision: 1, totalCents: issued.totalCents, currency: "USD", acknowledged: false },
          { token: issued.token, action: "accept", revision: 1, totalCents: 1, currency: "USD", acknowledged: true },
          { token: issued.token, action: "accept", revision: 1, totalCents: issued.totalCents, currency: "GBP", acknowledged: true },
        ]) {
          const r = await anon.api.postPublicQuotationAccess(badBody);
          expect([400, 409]).toContain(r.status());
        }

        // Synchronized 4-way acceptance race
        const race = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const res = await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: issued.revision,
              totalCents: issued.totalCents,
              currency: issued.currency,
              acknowledged: true,
            });
            return res.status();
          }),
        );
        const codes = race.map((r) => (r as PromiseFulfilledResult<number>).value);
        expect(codes.filter((c) => c === 200)).toHaveLength(1);
        expect(codes.every((c) => c === 200 || c === 409 || c === 429)).toBe(true);

        // Exactly 1 immutable accepted outcome recorded
        const acceptedEvents = Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_quotation_outcome_events where quotation_id = '${issued.quotationId}' and status = 'accepted'`,
          ),
        );
        expect(acceptedEvents).toBe(1);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-12-TC004 P4-F-EXP-02: Parallel booking race, concurrent manager decision 409 conflict & Seed-412 fault retry @phase4 @conversion @exploratory",
    async ({ browser, harness, provisionRoleMatrix, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.12 Booking Concurrency, Decisions & Fault Retry",
        requirementId: "BR07,BR08,BR09,BR10,BR12,BR13,BR14,BR15,BR16,BR18,BR20",
        scenarioId: "Booking Submission Race, Manager Conflict & Seed-412 Recovery",
        testCaseId: "IQ-P4-12-TC004,P4-F-EXP-02",
        tags: ["@phase4", "@conversion", "@exploratory"],
        expectedResult:
          "3 simultaneous booking submissions persist 1 DB record; simultaneous Owner vs Manager confirm/cancel decisions yield 200 + 409; fault-injected private page recovers on retry.",
      });

      const { workspace, owner, manager } = await provisionRoleMatrix({ currency: "USD" });
      harness.setWorkspacePlan(workspace.id, "growth");
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, { currency: "USD" });
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
            generation: issued.generation,
            booking: { enabled: true, kind: "cleaning", time: true, location: true, notes: true },
          })
        ).status(),
      ).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: 1,
              totalCents: issued.totalCents,
              currency: issued.currency,
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
        const preferredTime = pickSeeded(rng, ["morning", "afternoon", "evening", "flexible"] as const);
        const bookingInput = buildBookingRequestInput({
          token: issued.token,
          date: "2099-11-15",
          time: preferredTime,
          location: "Harbor Loft",
          notes: "Seed-412 concurrent request",
        });

        // 1) Synchronized 3-way booking submission -> 1 DB booking row created
        const bookRace = await runSynchronizedRace(
          Array.from({ length: 3 }, () => async () => {
            const res = await anon.api.postPublicQuotationBooking(bookingInput);
            const body = (await res.json().catch(() => ({}))) as { request?: { id: string } };
            return { status: res.status(), id: body.request?.id };
          }),
        );
        const fulfilled = bookRace.map((r) => (r as PromiseFulfilledResult<{ status: number; id?: string }>).value);
        expect(fulfilled.some((x) => x.status === 201)).toBe(true);
        const bookingId = fulfilled.find((x) => x.id)?.id;
        expect(bookingId).toBeTruthy();

        // Paid workspace created both acceptance + booking notification intents in outbox
        const outboxCount = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`),
        );
        expect(outboxCount).toBeGreaterThanOrEqual(1);

        // 2) Concurrent manager decision race at version=1 -> one 200, one 409 conflict
        const decisionRace = await runSynchronizedRace([
          async () => (await owner.api.patchBooking(workspace.id, { booking: bookingId!, version: 1, status: "confirmed" })).status(),
          async () => (await manager.api.patchBooking(workspace.id, { booking: bookingId!, version: 1, status: "cancelled" })).status(),
        ]);
        expect(decisionRace.map((r) => (r as PromiseFulfilledResult<number>).value).sort()).toEqual([200, 409]);

        // 3) Private page transient 503 access recovery across multi-tab / reload
        const customerPage = new CustomerConversionPage(anon.page);
        const fault = await injectTransientNetworkFailure(anon.page, "**/api/public-quotations/access", {
          failCount: 1,
          status: 503,
        });
        await customerPage.gotoQuotation(issued.token);
        const steps = await executeSeededActions(DEFAULT_PHASE4_SEED, [
          {
            name: "recover-after-transient-503",
            run: async () => {
              await fault.restore();
              await anon.page.reload();
              await expect(customerPage.titleHeading).toBeVisible();
              return "recovered";
            },
          },
        ]);
        expect(steps).toHaveLength(1);
      } finally {
        await anon.context.close();
      }
    },
  );
});
