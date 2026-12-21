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
test.describe("Batch I — Opt-in stress and browser endurance", () => {
  for (const mode of ["stress", "endurance"] as const) {
    test(
      `P4-I-EXP-03: Bounded ${mode} workload @${mode} @performance`,
      async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
        const profile = resolveWorkloadProfile();
        test.setTimeout(180_000);
        attachTraceability(testInfo, {
          phase: "4",
          batch: "I",
          module: "4.15 Stress, Volume & Endurance",
          requirementId: mode === "stress" ? "SP09,SP18" : "SP15,SP18",
          scenarioId: `Bounded Workload Profile=${profile.name}`,
          testCaseId: "P4-I-EXP-03",
          tags: [`@${mode}`, "@performance"],
          expectedResult: mode === "stress"
            ? "The analytics report reconciles seeded and submitted enquiries, and the bounded bursts stay within the API p95 budget."
            : "Every reload recalculates the correct local price and Chromium heap growth stays bounded when supported.",
        });

        const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });

        const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
        const draft = await readDraft(owner.api, workspace.id, form.id);
        const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
          ...draft.configuration,
          pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
          fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
        });
        const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
        expect(pub.status).toBe(200);

        const anon = await openAnonymousSession(browser, qaEnv.baseURL);
        if (mode === "endurance") {
          try {
            const publicPage = new PublicQuotePage(anon.page);
            await publicPage.gotoHosted(form.slug);
            const baseline = await collectBrowserWebVitals(anon.page);
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            for (let cycle = 0; cycle < profile.enduranceCycles; cycle += 1) {
              await anon.page.reload({ waitUntil: "domcontentloaded" });
              const rooms = (cycle % 8) + 1;
              await anon.page.getByRole("spinbutton", { name: /Rooms/iu }).fill(String(rooms));
              await expect(anon.page.locator(".estimate strong").first()).toHaveText(usd.format(rooms * 25));
            }
            const final = await collectBrowserWebVitals(anon.page);
            if (baseline.jsHeapUsedMb !== null && final.jsHeapUsedMb !== null) {
              expect(final.jsHeapUsedMb - baseline.jsHeapUsedMb).toBeLessThanOrEqual(profile.maxHeapGrowthMb);
            } else {
              testInfo.annotations.push({ type: "measurement-unavailable", description: "Browser does not expose used JS heap." });
            }
          } finally {
            await anon.context.close();
          }
          return;
        }

        // Seed a known enquiry population before measuring the filtered analytics query.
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

        const latencies: number[] = [];
        let successful = 0;
        try {
          for (let start = 0; start < profile.maxEnquiryBurst; start += profile.concurrentRequests) {
            const length = Math.min(profile.concurrentRequests, profile.maxEnquiryBurst - start);
            const group = Array.from({ length }, (_, i) => {
              const key = randomUUID();
              const rooms = ((start + i) % 5) + 1;
              return async () => {
                const t0 = performance.now();
                const response = await anon.api.submitPublicEnquiry(form.slug, {
                  version: pub.updatedForm.publishedVersion, submissionKey: key,
                  name: `Stress Guest ${start + i}`, email: `stress-${key}@example.test`,
                  consent: true, answers: { rooms },
                });
                latencies.push(performance.now() - t0);
                expect(response.status()).toBe(201);
                expect(await response.json()).toMatchObject({ receipt: { totalCents: rooms * 2500, currency: "USD" } });
              };
            });
            const results = await runSynchronizedRace(group);
            for (const result of results) {
              if (result.status === "rejected") throw result.reason;
              successful += 1;
            }
          }
        } finally {
          await anon.context.close();
        }
        expect(successful).toBe(profile.maxEnquiryBurst);
        const analysisStart = performance.now();
        const report = await owner.api.getConversionAnalytics(workspace.id, { days: 30, form: form.id });
        latencies.push(performance.now() - analysisStart);
        expect(report.status()).toBe(200);
        expect(await report.json()).toMatchObject({ enquiries: profile.seedRows + successful, accepted: 0 });

        // 4. Repeated PDF export stress + large-list dashboard query latency verification
        const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
          currency: "USD",
          items: [{ label: "Endurance Service", quantity: 1, unitCents: 95_000 }],
        });
        for (let i = 0; i < profile.pdfIterations; i += 1) {
          const t0 = performance.now();
          const pdfRes = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId);
          latencies.push(performance.now() - t0);
          expect(pdfRes.status()).toBe(200);
          expect(pdfRes.headers()["content-type"]).toContain("application/pdf");
        }

        expect(percentile95(latencies)).toBeLessThanOrEqual(profile.maxP95ApiMs);
      },
    );
  }
});
