import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  collectBrowserWebVitals,
  percentile95,
  resolveWorkloadProfile,
} from "../../helpers/workload-profiles.ts";
import { syntheticPngBuffer } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch I — Phase 4.15 Performance Profiling, Cache Invalidation & Latency Budgets (SP15–SP18, SP23)", () => {
  test(
    "IQ-P4-15-TC004 P4-AUTO-PERF-01: Cache invalidation (ETag 304 -> 200 on version bump), lab LCP/CLS proxies, 30-line PDF timing & p95 API latency @phase4 @performance",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Performance & Safe Caching",
        requirementId: "SP15,SP16,SP17,SP18,SP23,SP24",
        scenarioId: "ETag Cache Invalidation, Lab Web Vitals Proxies & p95 API Budget",
        testCaseId: "IQ-P4-15-TC004,P4-AUTO-PERF-01",
        tags: ["@phase4", "@performance"],
        expectedResult:
          "Public logo returns 304 for matching ETag and fresh version invalidates cache cleanly; laboratory Web Vitals stay within LCP/CLS bounds; 30-line multi-page PDF exports cleanly; API p95 latency meets bounded budget.",
      });

      const profile = resolveWorkloadProfile();
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });

      // Upload branded logo and publish generator v1 -> verify ETag + version invalidation (SP17)
      const logoV1 = await syntheticPngBuffer("#1e3a8a", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "logo-v1.png", "image/png", logoV1)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form.id);
      const pub1 = await publishForm(owner.api, workspace.id, form, draft1.revision);
      expect(pub1.status).toBe(200);
      const v1 = pub1.updatedForm.publishedVersion ?? 1;

      const logoRes1 = await owner.api.getPublicQuoteLogo(form.slug, v1);
      expect(logoRes1.status()).toBe(200);
      const etag1 = logoRes1.headers()["etag"];
      expect(etag1).toBeTruthy();
      const notModified = await owner.api.getPublicQuoteLogo(form.slug, v1, etag1);
      expect(notModified.status()).toBe(304);
      expect(await notModified.body()).toHaveLength(0);

      // Update logo and publish v2 -> new cache-busted URL returns fresh bytes cleanly (SP17)
      const logoV2 = await syntheticPngBuffer("#065f46", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "logo-v2.png", "image/png", logoV2)).status()).toBe(200);
      const draft2 = await readDraft(owner.api, workspace.id, form.id);
      const saved2 = await saveDraftPatch(owner.api, workspace.id, form.id, draft2.revision, {
        ...draft2.configuration,
        title: "Refreshed Branded Quote v2",
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", rate: 2500, required: true, options: [] }],
      });
      const pub2 = await publishForm(owner.api, workspace.id, pub1.updatedForm, saved2.revision);
      expect(pub2.status).toBe(200);
      const logoRes2 = await owner.api.getPublicQuoteLogo(form.slug, pub2.updatedForm.publishedVersion ?? v1 + 1);
      expect(logoRes2.status()).toBe(200);
      expect(logoRes2.headers()["etag"]).toBeTruthy();
      expect(logoRes2.headers()["etag"]).not.toBe(etag1);
      expect((await logoRes2.body()).equals(await logoRes1.body())).toBe(false);

      // Laboratory Web Vitals proxy measurement on hosted public quote (SP15, SP18, SP23)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.addInitScript(() => {
          const interaction = { supported: PerformanceObserver.supportedEntryTypes.includes("event"), durations: [] as number[] };
          Object.assign(window, { qaInteractionTiming: interaction });
          if (interaction.supported) {
            new PerformanceObserver((records) => {
              for (const entry of records.getEntries()) {
                const event = entry as PerformanceEventTiming;
                if (event.interactionId > 0) interaction.durations.push(event.duration);
              }
            }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
          }
        });
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);
        await expect(anon.page.getByRole("heading", { level: 1 })).toHaveText("Refreshed Branded Quote v2");
        const vitals = await collectBrowserWebVitals(anon.page);
        expect(vitals.isLabProxy).toBe(true);
        if (testInfo.project.name === "chromium") expect(vitals.lcpProxyMs).not.toBeNull();
        if (vitals.lcpProxyMs !== null) expect(vitals.lcpProxyMs).toBeLessThanOrEqual(2500);
        const tracksLayoutShifts = await anon.page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes("layout-shift"));
        if (tracksLayoutShifts) expect(vitals.cls).toBeLessThanOrEqual(0.1);

        const rooms = anon.page.getByRole("spinbutton", { name: /Rooms/u });
        await rooms.fill("3");
        await expect(anon.page.locator(".estimate strong").first()).toHaveText("$75.00");
        await publicPage.continueButton.click();
        await expect(anon.page.getByRole("heading", { name: "Where should we send your quotation?" })).toBeFocused();
        await anon.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const interaction = await anon.page.evaluate(() => (window as unknown as {
          qaInteractionTiming: { supported: boolean; durations: number[] };
        }).qaInteractionTiming);
        const longestObservedMs = interaction.durations.length ? Math.max(...interaction.durations) : null;
        if (longestObservedMs !== null) expect(longestObservedMs).toBeLessThanOrEqual(200);
        await testInfo.attach("local-browser-vitals", {
          contentType: "application/json",
          body: JSON.stringify({ ...vitals, tracksLayoutShifts, interactionTimingSupported: interaction.supported,
            interactionSamples: interaction.durations.length, longestObservedMs }),
        });
      } finally {
        await anon.context.close();
      }

      // 30-line itemized PDF generation latency & pagination sanity check
      const items30 = Array.from({ length: 30 }, (_, idx) => ({
        label: `Benchmarked Scope Item ${idx + 1}`,
        quantity: 1,
        unitCents: 2500,
      }));
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        title: "30-Line Benchmark Proposal",
        items: items30,
        discountCents: 0,
        taxCents: 0,
      });

      const pdfTimes: number[] = [];
      for (let i = 0; i < Math.min(3, profile.pdfIterations); i += 1) {
        const t0 = performance.now();
        const pdfRes = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId);
        expect(pdfRes.status()).toBe(200);
        const pdfBytes = await pdfRes.body();
        pdfTimes.push(performance.now() - t0);
        if (i === 0) {
          const parsed = inspectPdfBuffer(pdfBytes);
          expect(parsed.pageCount).toBeGreaterThanOrEqual(2);
          expect(parsed.fullText).toContain("$750.00");
        }
      }

      // API latency sampling across /conversion & /enquiries (SP16, SP18)
      const conversionSamples: number[] = [];
      const enquirySamples: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const t0 = performance.now();
        const report = await owner.api.getConversionAnalytics(workspace.id, { days: 30 });
        expect(report.status()).toBe(200);
        expect(await report.json()).toMatchObject({ enquiries: 0 });
        conversionSamples.push(performance.now() - t0);

        const t1 = performance.now();
        const enquiries = await owner.api.getEnquiries(workspace.id);
        expect(enquiries.status()).toBe(200);
        expect(await enquiries.json()).toMatchObject({ enquiries: [] });
        enquirySamples.push(performance.now() - t1);
      }
      const localP95 = {
        conversion: percentile95(conversionSamples), enquiries: percentile95(enquirySamples), pdf: percentile95(pdfTimes),
      };
      for (const [operation, value] of Object.entries(localP95)) expect(value, operation).toBeLessThanOrEqual(profile.maxP95ApiMs);
      await testInfo.attach("local-operation-latency-ms", {
        contentType: "application/json",
        body: JSON.stringify({ profile: profile.name, localP95, conversionSamples, enquirySamples, pdfTimes }),
      });

      // Verify bounded indexes remain intact (SP16 Partial)
      const idxCount = Number(
        harness.queryScalar(`
          select count(*)::int from pg_indexes
          where schemaname = 'public'
            and indexname in ('quote_form_visits_time', 'quotation_acceptances_time', 'quote_enquiries_inbox');
        `),
      );
      expect(idxCount).toBe(3);

      testInfo.annotations.push({
        type: "partial",
        description:
          "SP15/SP16/SP18/SP23 (Partial / DEF-02): Measured in local Chromium lab proxy environment; production CDN TTFB, real user Web Vitals, and multi-tenant scale benchmarks require staging/production telemetry.",
      });
    },
  );

  test(
    "IQ-P4-15-TC007: Light bounded concurrent workload & failure-recovery exploratory verification @phase4 @performance",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Performance & Workload Governance",
        requirementId: "SP09,SP15,SP16,SP17,SP18,SP24",
        scenarioId: "Routine Bounded Concurrent Workload Charter",
        testCaseId: "IQ-P4-15-TC007",
        tags: ["@phase4", "@performance"],
        expectedResult:
          "Concurrent bounded enquiry + traffic requests stay error-free without 500 responses or DB corruption, keeping heavy stress/endurance isolated under @stress.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 12_500, minimum: 12_500, surcharge: 0, discount: 0 },
        fields: [],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const results = await Promise.all(
          Array.from({ length: 5 }, (_, idx) =>
            anon.api.submitPublicEnquiry(form.slug, {
              version: pub.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: `Bounded Workload Guest ${idx}`,
              email: `bw-${idx}-${randomUUID().slice(0, 6)}@example.test`,
              consent: true,
              notes: "Light routine bounded concurrency check",
              answers: {},
            }),
          ),
        );
        const receipts = await Promise.all(results.map(async (response) => {
          expect(response.status()).toBe(201);
          const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number; currency: string } };
          expect(receipt).toMatchObject({ totalCents: 12_500, currency: "USD" });
          return receipt.reference;
        }));
        expect(new Set(receipts).size).toBe(5);
        const savedRows = harness.queryJsonRows<{ id: string; quote_version: number; total_cents: number; currency: string }>(`
          select id, quote_version, total_cents, currency from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by id
        `);
        expect(savedRows).toEqual(receipts.sort().map((id) => ({ id, quote_version: 1, total_cents: 12_500, currency: "USD" })));
      } finally {
        await anon.context.close();
      }
    },
  );
});
