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
      const preferences = await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email, enquiries: true, acceptances: true, bookings: true, version: 0,
      });
      expect(preferences.status()).toBe(200);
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

        // All identical requests may succeed while recording only one acceptance and one set of intents.
        expect(issued.totalCents).toBe(249_900);
        const race = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const res = await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: issued.revision,
              totalCents: 249_900,
              currency: "USD",
              acknowledged: true,
            });
            expect(res.status()).toBe(200);
            return (await res.json()) as { acceptedAt: string };
          }),
        );

        const acceptances = harness.queryJsonRows<{ accepted_at: string }>(`
          select revision, total_cents, currency, terms_acknowledged, accepted_at
          from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}'
        `);
        expect(acceptances).toMatchObject([{
          revision: 1, total_cents: 249_900, currency: "USD", terms_acknowledged: true,
        }]);
        for (const result of race) {
          if (result.status === "rejected") throw result.reason;
          expect(Date.parse(result.value.acceptedAt)).toBe(Date.parse(acceptances[0].accepted_at));
        }

        const intents = harness.queryJsonRows(`
          select kind, state, revision from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${issued.quotationId}' order by kind
        `);
        expect(intents).toEqual([
          { kind: "acceptance-business", state: "queued", revision: 1 },
          { kind: "acceptance-customer", state: "queued", revision: 1 },
        ]);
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
        const fulfilled = bookRace.map((result) => {
          if (result.status === "rejected") throw result.reason;
          return result.value;
        });
        expect(fulfilled.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
        const bookingId = fulfilled[0].id!;
        expect(bookingId).toMatch(/^[a-f0-9-]{36}$/u);
        expect(fulfilled.map(({ id }) => id)).toEqual([bookingId, bookingId, bookingId]);

        const bookings = harness.queryJsonRows(`
          select id, revision, preferred_date, time_preference, location, notes, status, version
          from public.workspace_booking_requests
          where workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}'
        `);
        expect(bookings).toEqual([{
          id: bookingId, revision: 1, preferred_date: "2099-11-15", time_preference: preferredTime,
          location: "Harbor Loft", notes: "Seed-412 concurrent request", status: "pending", version: 1,
        }]);
        const different = await anon.api.postPublicQuotationBooking(buildBookingRequestInput({
          ...bookingInput.details, token: issued.token, date: "2099-11-16",
        }));
        expect(different.status()).toBe(409);
        expect(await different.json()).toMatchObject({ request: { id: bookingId } });

        const intents = harness.queryJsonRows(`
          select kind, state, revision from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${bookingId}' order by kind
        `);
        expect(intents).toEqual([
          { kind: "booking-business", state: "queued", revision: 1 },
          { kind: "booking-customer", state: "queued", revision: 1 },
        ]);

        // At pending, both proposed decisions are legal. Exactly one wins the optimistic version race.
        const decisionRace = await runSynchronizedRace([
          async () => (await owner.api.patchBooking(workspace.id, { booking: bookingId, version: 1, status: "confirmed" })).status(),
          async () => (await manager.api.patchBooking(workspace.id, { booking: bookingId, version: 1, status: "unavailable" })).status(),
        ]);
        const codes = decisionRace.map((result) => {
          if (result.status === "rejected") throw result.reason;
          return result.value;
        });
        expect([...codes].sort()).toEqual([200, 409]);
        const winner = codes[0] === 200 ? "confirmed" : "unavailable";
        expect(harness.queryJsonRows(`
          select version, status from public.workspace_booking_events
          where workspace_id = '${workspace.id}' and booking_id = '${bookingId}' order by version
        `)).toEqual([{ version: 1, status: "pending" }, { version: 2, status: winner }]);

        // 3) Private page transient 503 access recovery across multi-tab / reload
        const customerPage = new CustomerConversionPage(anon.page);
        const fault = await injectTransientNetworkFailure(anon.page, "**/api/public-quotations/access", {
          failCount: 1,
          status: 503,
        });
        await customerPage.gotoQuotation(issued.token);
        await expect(
          anon.page.getByRole("alert").filter({ hasText: "The quotation could not be loaded. Try again." }),
        ).toHaveText("The quotation could not be loaded. Try again.");
        await expect.poll(fault.interceptedCount).toBe(1);
        const steps = await executeSeededActions(DEFAULT_PHASE4_SEED, [
          {
            name: "recover-after-transient-503",
            run: async () => {
              await fault.restore();
              await anon.page.getByRole("button", { name: "Try again", exact: true }).click();
              await expect(anon.page.getByRole("region", { name: "Booking status" })).toHaveAttribute("data-booking-status", winner);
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
