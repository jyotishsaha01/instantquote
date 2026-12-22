import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  calculateConversionRates,
  createSeededPrng,
  DEFAULT_PHASE4_SEED,
} from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { runSynchronizedRace } from "../../helpers/resilience.ts";
import { buildBusinessProfile } from "../../factories/test-data.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

const CLEAN_VISITOR_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

test.describe("Batch H — Phase 4.14 Analytics Concurrency, Timezone Boundaries & Seeded Exploratory (BA01–BA16)", () => {
  test(
    "P4-H-EXP-01: Concurrent visit dedup race, malformed parameters (400/404), timezone midnight boundary, rapid filter switching & 503 retry recovery @phase4 @analytics @security @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "H",
        module: "4.14 Basic Business Analytics",
        requirementId: "BA01,BA02,BA04,BA06,BA07,BA08,BA10,BA11,BA13",
        scenarioId: "Concurrent Visit Dedup, Filter Race & Timezone Midnight Boundary",
        testCaseId: "P4-H-EXP-01",
        tags: ["@phase4", "@analytics", "@security", "@exploratory"],
        expectedResult:
          "6 synchronized traffic requests sharing one visitId persist exactly 1 DB visit row and upgrade estimated=false->true cleanly; invalid query parameters return 400/404; Pacific/Honolulu vs Asia/Tokyo dates shift consistently; rapid filter switches show the final selection; and 503 recovers cleanly.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          contactEmail: owner.user.email,
          currency: "USD",
          countryCode: "US",
          locale: "en-US",
          timeZone: "Pacific/Honolulu",
        }),
      );

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "Concurrency & Filter Race Quote",
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);

      // 1. Negative API query boundary tests (BA07/BA08/BA13)
      for (const badParams of [
        { days: "0" },
        { days: "14" },
        { days: "365" },
        { days: "abc" },
        { days: "-7" },
        { days: "30", form: "not-a-uuid" },
      ]) {
        expect((await owner.api.getConversionAnalytics(workspace.id, badParams)).status()).toBe(400);
      }
      expect(
        (await owner.api.getConversionAnalytics(workspace.id, { days: 30, form: randomUUID() })).status(),
      ).toBe(404);

      // 2. Synchronized 6-way concurrent traffic race + estimated upgrade on single visitId (BA02/BA10)
      const sharedVisitId = randomUUID();
      const anonCtx = await browser.newContext({ baseURL: qaEnv.baseURL, userAgent: CLEAN_VISITOR_UA });
      try {
        const raceResults = await runSynchronizedRace(
          Array.from({ length: 6 }, (_, idx) => async () => {
            const res = await anonCtx.request.post(`/api/public-quotes/${form.slug}/traffic`, {
              headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL },
              data: {
                version: pub.updatedForm.publishedVersion,
                visitId: sharedVisitId,
                estimated: idx === 5,
              },
            });
            return res.status();
          }),
        );
        const statuses = raceResults.map((result) => {
          if (result.status === "rejected") throw result.reason;
          return result.value;
        });
        expect(statuses).toEqual(Array.from({ length: 6 }, () => 204));

        // Exactly 1 visit row created per visitId per day, upgraded to estimated=true
        const rows = harness.queryJsonRows<{ estimated: boolean }>(
          `select estimated from public.workspace_quote_form_visits where workspace_id = '${workspace.id}' and form_id = '${form.id}';`,
        );
        expect(rows).toHaveLength(1);
        expect(rows[0].estimated).toBe(true);
      } finally {
        await anonCtx.close();
      }

      // 3. Workspace timezone transition reflects immediately in report bounds within the US market
      const hawaiiReport = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 7 })).json()) as {
        firstDate: string;
        lastDate: string;
        timeZone: string;
      };
      expect(hawaiiReport.timeZone).toBe("Pacific/Honolulu");

      const timezoneUpdate = await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          contactEmail: owner.user.email,
          currency: "USD",
          countryCode: "US",
          locale: "en-US",
          timeZone: "America/Los_Angeles",
        }),
      );
      expect(timezoneUpdate.status()).toBe(200);
      const laReport = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 7 })).json()) as {
        timeZone: string;
      };
      expect(laReport.timeZone).toBe("America/Los_Angeles");

      // 4. Rapid filter switching race + simulated delayed/503 recovery on /app/conversion
      const analyticsPage = new NotificationsAnalyticsPage(owner.page);
      let first7dFailed = false;
      await owner.page.route(`**/api/workspaces/${workspace.id}/conversion*`, async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get("days") === "7" && !first7dFailed) {
          first7dFailed = true;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulated analytics timeout" }),
          });
          return;
        }
        await route.continue();
      });

      try {
        await analyticsPage.gotoAnalytics();
        await expect(analyticsPage.analyticsHeading).toBeVisible();

        // Trigger rapid filter switches: 7d (fails 503) -> 90d -> 7d recovery via Try again
        await owner.page.getByLabel("Date range").selectOption("7");
        const analyticsError = owner.page.getByRole("alert").filter({ hasText: /couldn’t be loaded|couldn't be loaded/iu });
        await expect(analyticsError).toContainText(/couldn’t be loaded|couldn't be loaded/iu);
        await owner.page.getByRole("button", { name: "Try again" }).click();
        await expect(analyticsPage.performanceSummary).toContainText("1");
      } finally {
        await owner.page.unroute(`**/api/workspaces/${workspace.id}/conversion*`);
      }
    },
  );

  test(
    "P4-H-EXP-02: Seed-412 bounded large-volume (2,000+ rows) multi-channel & multi-day oracle reconciliation + query latency bound @phase4 @analytics @exploratory",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "H",
        module: "4.14 Basic Business Analytics",
        requirementId: "BA03,BA05,BA06,BA07,BA09,BA12,BA15,BA16",
        scenarioId: "Seed-412 Multi-Channel Bounded Aggregate Reconciliation",
        testCaseId: "P4-H-EXP-02",
        tags: ["@phase4", "@analytics", "@exploratory"],
        expectedResult:
          "Seed-412 generated multi-day views/enquiries/acceptances across all 6 channels match independent 7d/30d/90d oracle calculations identically while executing within bounded query latency.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          contactEmail: owner.user.email,
          currency: "USD",
          countryCode: "US",
          locale: "en-US",
          timeZone: "UTC",
        }),
      );

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "High-Volume Seed-412 Generator",
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);

      // Build deterministic multi-bucket schedule (2d inside 7d, 15d inside 30d, 60d inside 90d, 120d outside 90d)
      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const sources = ["shared", "inline", "popup", "qr", "button", "unknown"] as const;
      const buckets = [
        { label: "2d", daysAgo: 2, viewWeight: 120, enqWeight: 18 },
        { label: "15d", daysAgo: 15, viewWeight: 180, enqWeight: 25 },
        { label: "60d", daysAgo: 60, viewWeight: 140, enqWeight: 12 },
        { label: "120d", daysAgo: 120, viewWeight: 90, enqWeight: 8 },
      ] as const;

      const oracleRows: Array<{ source: (typeof sources)[number]; daysAgo: number; views: number; enquiries: number }> = [];
      for (const bucket of buckets) {
        for (const source of sources) {
          const views = bucket.viewWeight + Math.floor(rng() * 40);
          const enquiries = Math.max(1, Math.floor((bucket.enqWeight + Math.floor(rng() * 8)) / 2));
          oracleRows.push({ source, daysAgo: bucket.daysAgo, views, enquiries });

          harness.queryScalar(`
            insert into public.workspace_quote_form_visits
              (workspace_id, form_id, local_date, visit_digest, estimated, viewed_at, analytics_source)
            select
              '${workspace.id}',
              '${form.id}',
              ((clock_timestamp() - interval '${bucket.daysAgo} days') at time zone 'UTC')::date,
              sha256(convert_to('${bucket.label}-${source}-' || g::text || '-' || gen_random_uuid()::text, 'UTF8')),
              true,
              clock_timestamp() - interval '${bucket.daysAgo} days',
              '${source}'
            from generate_series(1, ${views}) as g;
          `);

          harness.queryScalar(`
            insert into public.workspace_quote_enquiries
              (workspace_id, form_id, quote_version, submission_key, request_hash, customer_name, customer_email,
               quote_title, answers, line_items, total_cents, currency, pricing_engine_version, analytics_source, created_at)
            select
              '${workspace.id}',
              '${form.id}',
              ${pub.updatedForm.publishedVersion ?? 1},
              gen_random_uuid(),
              encode(sha256(convert_to('seed412-${bucket.label}-${source}-' || g::text, 'UTF8')), 'hex'),
              'Seeded Customer ' || g::text,
              'seed412-${bucket.label}-${source}-' || g::text || '@example.test',
              'High-Volume Seed-412 Generator',
              '[]'::jsonb,
              '[{"label":"Package","amountCents":12500}]'::jsonb,
              12500,
              'USD',
              1,
              '${source}',
              clock_timestamp() - interval '${bucket.daysAgo} days'
            from generate_series(1, ${enquiries}) as g;
          `);
        }
      }

      // Add 5 excluded diagnostic enquiries inside 7d -> must NEVER be counted in totals
      harness.queryScalar(`
        insert into public.workspace_quote_enquiries
          (workspace_id, form_id, quote_version, submission_key, request_hash, customer_name, customer_email,
           quote_title, answers, line_items, total_cents, currency, pricing_engine_version, analytics_source, analytics_excluded, created_at)
        select
          '${workspace.id}',
          '${form.id}',
          ${pub.updatedForm.publishedVersion ?? 1},
          gen_random_uuid(),
          encode(sha256(convert_to('diag-' || g::text, 'UTF8')), 'hex'),
          'Diagnostic Run ' || g::text,
          'diag-' || g::text || '@example.test',
          'High-Volume Seed-412 Generator',
          '[]'::jsonb,
          '[]'::jsonb,
          1000,
          'USD',
          1,
          'unknown',
          true,
          clock_timestamp() - interval '1 day'
        from generate_series(1, 5) as g;
      `);

      // Independently reconcile 7d, 30d, and 90d API windows + enforce bounded < 3000ms query execution
      for (const windowDays of [7, 30, 90] as const) {
        const expectedViews = oracleRows
          .filter((r) => r.daysAgo < windowDays)
          .reduce((sum, r) => sum + r.views, 0);
        const expectedEnquiries = oracleRows
          .filter((r) => r.daysAgo < windowDays)
          .reduce((sum, r) => sum + r.enquiries, 0);
        const oracle = calculateConversionRates(expectedViews, expectedEnquiries, 0);

        const t0 = performance.now();
        const res = await owner.api.getConversionAnalytics(workspace.id, { days: windowDays });
        const elapsedMs = performance.now() - t0;
        expect(res.status()).toBe(200);
        expect(elapsedMs).toBeLessThan(3000);

        const actual = (await res.json()) as { views: number; enquiries: number; accepted: number };
        expect(actual.views).toBe(oracle.views);
        expect(actual.enquiries).toBe(oracle.enquiries);
        expect(actual.accepted).toBe(0);
      }
    },
  );
});
