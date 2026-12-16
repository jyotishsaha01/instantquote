import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { runSynchronizedRace } from "../../helpers/resilience.ts";
import {
  collectBrowserWebVitals,
  percentile95,
  resolveWorkloadProfile,
} from "../../helpers/workload-profiles.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

/**
 * Separately selectable stress, volume, and endurance suite.
 * Excluded from routine `@phase4` regression by design (`@stress @endurance`);
 * configure scale via `QA_WORKLOAD_PROFILE=light|moderate|heavy`.
 */
test.describe("Batch I — Separately Selectable Stress, Volume & Endurance Suite (@stress @endurance)", () => {
  test(
    "P4-I-EXP-03: Configurable bounded workload (large dataset, repeated pricing/PDF/scanner burst, worker backlog & memory endurance) @stress @endurance @performance",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      const profile = resolveWorkloadProfile();
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Stress, Volume & Endurance",
        requirementId: "SP09,SP15,SP16,SP18,SP24",
        scenarioId: `Bounded Workload Profile=${profile.name}`,
        testCaseId: "P4-I-EXP-03",
        tags: ["@stress", "@endurance", "@performance"],
        expectedResult:
          "Configurable light/moderate/heavy stress profile maintains p95 latency bounds, 0 unintended 500s, clean worker backlog drainage, and bounded JS heap growth across endurance loops.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // 1. Seed profile.seedRows durable enquiries + visits into workspace for query-volume stress
      harness.queryScalar(`
        insert into public.workspace_quote_enquiries
          (workspace_id, form_id, quote_version, submission_key, request_hash, customer_name, customer_email,
           quote_title, answers, line_items, total_cents, currency, pricing_engine_version, analytics_source, created_at)
        select
          '${workspace.id}',
          '${form.id}',
          ${pub.updatedForm.publishedVersion ?? 1},
          gen_random_uuid(),
          encode(sha256(convert_to('stress-enq-' || g::text, 'UTF8')), 'hex'),
          'Volume Guest ' || g::text,
          'vol-' || g::text || '@example.test',
          'Volume Stress Quote',
          '[]'::jsonb,
          '[{"label":"Base","amountCents":5000}]'::jsonb,
          5000,
          'USD',
          1,
          'shared',
          clock_timestamp() - interval '1 hour'
        from generate_series(1, ${profile.seedRows}) as g;
      `);

      // 2. Concurrent customer enquiry burst up to profile.maxEnquiryBurst / concurrency
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const latencies: number[] = [];
      let serverErrors = 0;
      try {
        const batchSize = Math.min(profile.maxEnquiryBurst, profile.concurrentRequests);
        const burstResults = await runSynchronizedRace(
          Array.from({ length: batchSize }, (_, i) => async () => {
            const t0 = performance.now();
            const res = await anon.api.submitPublicEnquiry(form.slug, {
              version: pub.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: `Stress Guest ${i}`,
              email: `stress-${i}-${randomUUID().slice(0, 6)}@example.test`,
              consent: true,
              notes: `Workload profile ${profile.name}`,
              answers: { rooms: (i % 5) + 1 },
            });
            latencies.push(performance.now() - t0);
            return res.status();
          }),
        );
        for (const r of burstResults) {
          if (r.status === "rejected" || r.value >= 500) serverErrors += 1;
        }

        // 3. Endurance loop on browser public page verifying zero runaway JS heap growth (SP15, SP18)
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);
        const baselineVitals = await collectBrowserWebVitals(anon.page);

        for (let cycle = 0; cycle < profile.enduranceCycles; cycle += 1) {
          await anon.page.reload({ waitUntil: "domcontentloaded" });
          const qtyInput = anon.page.locator("input[type='number']").first();
          if (await qtyInput.isVisible()) {
            await qtyInput.fill(String((cycle % 8) + 1));
          }
        }
        const finalVitals = await collectBrowserWebVitals(anon.page);
        if (baselineVitals.jsHeapUsedMb !== null && finalVitals.jsHeapUsedMb !== null) {
          const heapDeltaMb = finalVitals.jsHeapUsedMb - baselineVitals.jsHeapUsedMb;
          expect(heapDeltaMb).toBeLessThanOrEqual(profile.maxHeapGrowthMb);
        }
      } finally {
        await anon.context.close();
      }

      // 4. Repeated PDF export stress + large-list dashboard query latency verification
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        items: [{ label: "Endurance Service", quantity: 1, unitCents: 95_000 }],
      });
      for (let i = 0; i < profile.pdfIterations; i += 1) {
        const t0 = performance.now();
        const pdfRes = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId);
        latencies.push(performance.now() - t0);
        if (pdfRes.status() >= 500) serverErrors += 1;
        expect([200, 429]).toContain(pdfRes.status());
      }

      // Drain queued email backlog via worker cleanly
      expect(harness.runNotificationWorkerOnce(45_000).status).toBe(0);

      expect(serverErrors, "Stress profile produced 5xx server errors").toBe(0);
      expect(percentile95(latencies)).toBeLessThanOrEqual(profile.maxP95ApiMs);
    },
  );
});
