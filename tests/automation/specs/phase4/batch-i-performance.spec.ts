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
import { buildWebsiteIntegrationPayload, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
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
        experience: { ...draft2.configuration.experience as object, layout: "steps" },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        conditions: { version: 1, rules: [] },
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
        if (testInfo.project.name === "chromium") expect(tracksLayoutShifts).toBe(true);
        if (tracksLayoutShifts) expect(vitals.cls).toBeLessThanOrEqual(0.1);

        const repricingRequests: string[] = [];
        anon.page.on("request", (request) => {
          const pathname = new URL(request.url()).pathname;
          if (
            (request.resourceType() === "fetch" || request.resourceType() === "xhr")
            && pathname.startsWith(`/api/public-quotes/${form.slug}/`)
            && !pathname.endsWith("/traffic")
          ) {
            repricingRequests.push(pathname);
          }
        });
        const rooms = anon.page.getByRole("spinbutton", { name: /Rooms/u });
        await rooms.fill("3");
        await expect(anon.page.locator(".estimate strong").first()).toHaveText(/^(?:US)?\$75\.00$/u);
        expect(repricingRequests).toEqual([]);
        await publicPage.continueButton.click();
        await expect(anon.page.getByRole("heading", { name: "Where should we send your quotation?" })).toBeFocused();
        await anon.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const interaction = await anon.page.evaluate(() => (window as unknown as {
          qaInteractionTiming: { supported: boolean; durations: number[] };
        }).qaInteractionTiming);
        const longestObservedMs = interaction.durations.length ? Math.max(...interaction.durations) : null;
        if (testInfo.project.name === "chromium") {
          expect(interaction.supported).toBe(true);
          expect(longestObservedMs).not.toBeNull();
        }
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
        conditions: { version: 1, rules: [] },
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status, JSON.stringify(pub.body)).toBe(200);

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

  test(
    "IQ-P4-15-P21-WIDGET-CACHE-INDEX-OVERLOAD: Widget JS/CSS payload budgets, embed single-traffic dedup, hot-path pg_indexes + local EXPLAIN plan & overload zero-corruption guard @phase4 @performance",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Performance & Indexing — P21",
        requirementId: "SP09,SP15,SP16,SP18,SP23",
        scenarioId: "Widget Asset Budget, Embed Request Dedup, Index Plan Check & Rate-Limit State Safety",
        testCaseId: "IQ-P4-15-TC004,IQ-P4-15-TC007,P4-AUTO-PERF-01",
        tags: ["@phase4", "@performance"],
        expectedResult:
          "Widget JS/CSS assets stay lightweight (< 25 KB); /embed triggers exactly 1 traffic POST on mount; local hot-path indexes and EXPLAIN plans verify indexed lookup; 429 rate-limit hits preserve prior committed enquiries cleanly.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [],
        conditions: { version: 1, rules: [] },
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // 1) SP15: Widget JS (~10 KB) and CSS (~3 KB) lightweight payload & fast local delivery checks
      const [jsRes, cssRes] = await Promise.all([
        owner.page.request.get("/widgets/quotation.js"),
        owner.page.request.get("/widgets/quotation.css"),
      ]);
      expect(jsRes.status()).toBe(200);
      expect(cssRes.status()).toBe(200);
      expect((await jsRes.body()).byteLength).toBeLessThanOrEqual(25 * 1024);
      expect((await cssRes.body()).byteLength).toBeLessThanOrEqual(10 * 1024);

      const wpSite = "https://perf-widget.example.com";
      const created = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, { action: "save", method: "inline", platform: "unknown", step: "install", website: wpSite }),
      );
      expect(created.status()).toBe(201);
      const { id: widgetId } = (await created.json()) as { id: string };

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const manifestRes = await anon.api.getPublicWidget(widgetId, undefined, { Origin: wpSite });
        expect([200, 404]).toContain(manifestRes.status());
        expect(manifestRes.headers()["vary"]).toContain("Origin");

        // /embed mount emits strictly 1 initial /traffic POST (zero duplicate resource flood)
        let trafficPostCount = 0;
        anon.page.on("request", (req) => {
          if (new URL(req.url()).pathname === `/api/public-quotes/${form.slug}/traffic` && req.method() === "POST") {
            trafficPostCount += 1;
          }
        });
        await anon.page.goto(`/embed/${form.slug}?via=inline`);
        await expect(anon.page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect.poll(() => trafficPostCount, { timeout: 5_000 }).toBe(1);

        // SP09 + SP18: Overload / rate-limit boundary on enquiries keeps prior valid enquiries intact
        const burstEmail = syntheticEmail("overload-safe");
        for (let i = 0; i < 5; i += 1) {
          expect(
            (
              await anon.api.submitPublicEnquiry(form.slug, {
                version: pub.updatedForm.publishedVersion,
                submissionKey: randomUUID(),
                name: `Safe Burst ${i}`,
                email: burstEmail,
                consent: true,
                answers: {},
              })
            ).status(),
          ).toBe(201);
        }
        expect(
          (
            await anon.api.submitPublicEnquiry(form.slug, {
              version: pub.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: "Rejected Overflow 6",
              email: burstEmail,
              consent: true,
              answers: {},
            })
          ).status(),
        ).toBe(429);
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_email = '${burstEmail}';`)),
        ).toBe(5);
      } finally {
        await anon.context.close();
      }

      // 2) SP16: Verify hot-path indexes & valid Postgres EXPLAIN (FORMAT JSON) execution plan on seeded tables
      const hotIndexes = Number(
        harness.queryScalar(`
          select count(*)::int from pg_indexes
          where schemaname = 'public'
            and indexname in ('quote_form_visits_time', 'quotation_acceptances_time', 'quote_enquiries_inbox');
        `),
      );
      expect(hotIndexes).toBe(3);

      // With only five rows the planner may correctly prefer a sequential scan.
      // Verify the production index shape, then measure that same index on an isolated, selective workload.
      const indexDefinition = harness.queryScalar(`
        select indexdef from pg_indexes where schemaname = 'public'
          and tablename = 'workspace_quote_enquiries' and indexname = 'quote_enquiries_inbox';
      `);
      expect(indexDefinition).toMatch(/\(workspace_id, created_at DESC, id DESC\)$/u);
      const livePlan = harness.queryScalar(`
        explain (analyze, format json)
        select id, created_at from public.workspace_quote_enquiries
        where workspace_id = '${workspace.id}' order by created_at desc, id desc limit 20;
      `);
      const explainJson = harness.queryScalar(`
        create temporary table inbox_plan_fixture (workspace_id uuid, created_at timestamptz, id uuid);
        create index inbox_plan_fixture_idx on inbox_plan_fixture (workspace_id, created_at desc, id desc);
        insert into inbox_plan_fixture
        select case when n <= 30 then '${workspace.id}'::uuid else gen_random_uuid() end,
          timestamp with time zone '2026-01-01 00:00:00+00' + (n * interval '1 second'), gen_random_uuid()
        from generate_series(1, 3000) n;
        analyze inbox_plan_fixture;
        explain (analyze, format json)
        select id, created_at from inbox_plan_fixture
        where workspace_id = '${workspace.id}' order by created_at desc, id desc limit 20;
      `);
      type ExplainNode = {
        "Node Type"?: string;
        "Index Name"?: string;
        "Index Cond"?: string;
        "Actual Rows"?: number;
        Plans?: ExplainNode[];
      };
      const [explain] = JSON.parse(explainJson) as Array<{ Plan: ExplainNode }>;
      expect(explain.Plan["Node Type"]).toBe("Limit");
      const findNodes = (node: ExplainNode): ExplainNode[] => [
        node,
        ...(node.Plans ?? []).flatMap(findNodes),
      ];
      const workspaceIndexScan = findNodes(explain.Plan).find((node) => node["Index Name"] === "inbox_plan_fixture_idx");
      expect(workspaceIndexScan, "Workspace enquiry query must use its composite inbox index").toBeDefined();
      expect(workspaceIndexScan?.["Index Cond"]).toContain("workspace_id");
      expect(workspaceIndexScan?.["Actual Rows"]).toBeLessThanOrEqual(30);
      expect(explain.Plan["Actual Rows"]).toBe(20);
      const [live] = JSON.parse(livePlan) as Array<{ Plan: ExplainNode }>;
      expect(live.Plan["Actual Rows"]).toBe(5);
      await testInfo.attach("inbox-live-and-selective-plans", {
        contentType: "application/json",
        body: JSON.stringify({ live: live.Plan, selective: explain.Plan }),
      });
    },
  );
});
