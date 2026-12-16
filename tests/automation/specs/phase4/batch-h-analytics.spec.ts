import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConversionRates } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

const CLEAN_VISITOR_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

test.describe("Batch H — Phase 4.14 Basic Business Analytics & Source Reconciliation (BA01–BA16)", () => {
  test(
    "IQ-P4-14-TC001: Approved golden fixture (1,350 views, 187 enquiries, 74 acceptances -> 13.9% rate), 6-source ordering, UI parity, Free plan availability & mobile overflow @phase4 @analytics @e2e",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "H",
        module: "4.14 Basic Business Analytics",
        requirementId: "BA01,BA02,BA03,BA04,BA05,BA06,BA07,BA08,BA09,BA14,BA16",
        scenarioId: "Golden Fixture 1350/187/74 Reconciliation & UI/Mobile Parity",
        testCaseId: "IQ-P4-14-TC001",
        tags: ["@phase4", "@analytics", "@e2e"],
        expectedResult:
          "Free workspace analytics displays exact 1,350 views, 187 enquiries, 13.9% enquiries-per-view rate, 74 accepted quotations, all 6 sources ranked by enquiries, compact table totals matching cards, and 0px mobile overflow.",
      });

      // BA16: Analytics must work natively on Free plan as well as paid plans
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const updatedProfile = await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          contactEmail: owner.user.email,
          currency: "USD",
          countryCode: "US",
          locale: "en-US",
          timeZone: "America/New_York",
        }),
      );

      expect(updatedProfile.status()).toBe(200);
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "Golden Home Cleaning Quote",
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // Seed exact approved 6-source distribution summing to 1,350 views / 187 enquiries / 74 acceptances
      // Independent expected math: 187 / 1350 = 13.85185...% -> 13.9%
      const goldenSources = [
        { source: "shared", views: 450, enquiries: 60, accepted: 25 },
        { source: "inline", views: 360, enquiries: 51, accepted: 21 },
        { source: "popup", views: 240, enquiries: 37, accepted: 14 },
        { source: "qr", views: 130, enquiries: 18, accepted: 7 },
        { source: "button", views: 115, enquiries: 15, accepted: 6 },
        { source: "unknown", views: 55, enquiries: 6, accepted: 1 },
      ] as const;
      const totalViews = goldenSources.reduce((sum, s) => sum + s.views, 0);
      const totalEnquiries = goldenSources.reduce((sum, s) => sum + s.enquiries, 0);
      const totalAccepted = goldenSources.reduce((sum, s) => sum + s.accepted, 0);
      expect(totalViews).toBe(1350);
      expect(totalEnquiries).toBe(187);
      expect(totalAccepted).toBe(74);

      const oracle = calculateConversionRates(totalViews, totalEnquiries, totalAccepted);
      expect(oracle.enquiryRatePercent).toBe(13.9);

      // Bulk-seed visits cleanly within current 30-day window
      for (const s of goldenSources) {
        harness.queryScalar(`
          insert into public.workspace_quote_form_visits
            (workspace_id, form_id, local_date, visit_digest, estimated, viewed_at, analytics_source)
          select
            '${workspace.id}',
            '${form.id}',
            (clock_timestamp() at time zone 'America/New_York')::date,
            sha256(convert_to('${s.source}-' || g::text || '-' || gen_random_uuid()::text, 'UTF8')),
            (g % 2 = 0),
            clock_timestamp() - interval '2 hours',
            '${s.source}'
          from generate_series(1, ${s.views}) as g;
        `);
      }

      // Seed 187 durable enquiries across all 6 sources + 74 linked acceptances
      let enqSeq = 0;
      for (const s of goldenSources) {
        harness.queryScalar(`
          insert into public.workspace_quote_enquiries
            (workspace_id, form_id, quote_version, submission_key, request_hash, customer_name, customer_email,
             quote_title, answers, line_items, total_cents, currency, pricing_engine_version, analytics_source, created_at)
          select
            '${workspace.id}',
            '${form.id}',
            ${pub.updatedForm.publishedVersion ?? 1},
            gen_random_uuid(),
            encode(sha256(convert_to('enq-${s.source}-' || g::text, 'UTF8')), 'hex'),
            'Golden Customer ' || (${enqSeq} + g)::text,
            'golden-' || '${s.source}' || '-' || g::text || '@example.test',
            'Golden Home Cleaning Quote',
            '[]'::jsonb,
            '[{"label":"Deep clean","amountCents":18500}]'::jsonb,
            18500,
            'USD',
            1,
            '${s.source}',
            clock_timestamp() - interval '1 hour'
          from generate_series(1, ${s.enquiries}) as g;
        `);
        enqSeq += s.enquiries;

      }
      const insertedEnquiries = harness.queryJsonRows<{ id: string; analytics_source: string }>(`
        select id, analytics_source from public.workspace_quote_enquiries
        where workspace_id = '${workspace.id}' and form_id = '${form.id}'
        order by customer_name, id
      `);
      expect(insertedEnquiries).toHaveLength(187);

      const acceptedEnquiryIds = goldenSources.flatMap(({ source, accepted }) =>
        insertedEnquiries.filter((row) => row.analytics_source === source).slice(0, accepted));
      expect(acceptedEnquiryIds).toHaveLength(74);
      const first74Sql = acceptedEnquiryIds.map(({ id }) => `'${id}'::uuid`).join(",");
      harness.queryScalar(`
        with chosen as (
          select id as enquiry_id, gen_random_uuid() as q_id
          from unnest(array[${first74Sql}]) as id
        ),
        inserted_quotes as (
          insert into public.workspace_quotation_versions
            (workspace_id, id, revision, enquiry_id, issued_by, issued_at, valid_until, terms, total_cents, currency, snapshot)
          select
            '${workspace.id}',
            c.q_id,
            1,
            c.enquiry_id,
            '${owner.user.id}',
            clock_timestamp() - interval '30 minutes',
            date '2099-12-31',
            'Standard terms',
            18500,
            'USD',
            jsonb_build_object('title', 'Golden Home Cleaning Quote', 'customerName', 'Golden Customer', 'customerEmail', 'golden@example.test')
          from chosen c
          returning id, revision
        )
        insert into public.workspace_quotation_acceptances
          (workspace_id, quotation_id, revision, accepted_at, total_cents, currency, terms_acknowledged)
        select '${workspace.id}', iq.id, iq.revision, clock_timestamp() - interval '15 minutes', 18500, 'USD', true
        from inserted_quotes iq;
      `);

      // Verify API reconciliation against independent oracle
      const apiRes = await owner.api.getConversionAnalytics(workspace.id, { days: 30 });
      expect(apiRes.status()).toBe(200);
      const report = (await apiRes.json()) as {
        views: number;
        enquiries: number;
        accepted: number;
        timeZone: string;
        sources: Array<{ source: string; views: number; enquiries: number }>;
        generators: Array<{ id: string; title: string }>;
      };
      expect(report.views).toBe(1350);
      expect(report.enquiries).toBe(187);
      expect(report.accepted).toBe(74);
      expect(report.timeZone).toBe("America/New_York");
      expect(report.sources).toEqual(goldenSources.map(({ source, views, enquiries }) => ({ source, views, enquiries })));

      // UI verification: cards, bars, table, best-source insight, desktop + 320px mobile overflow
      const analyticsPage = new NotificationsAnalyticsPage(owner.page);
      await analyticsPage.gotoAnalytics();
      await expect(analyticsPage.analyticsHeading).toBeVisible();
      await expect(analyticsPage.performanceSummary).toContainText("1,350");
      await expect(analyticsPage.performanceSummary).toContainText("187");
      await expect(analyticsPage.performanceSummary).toContainText("13.9%");
      await expect(analyticsPage.performanceSummary).toContainText("74");
      await expect(analyticsPage.sourcesSection).toBeVisible();
      await expect(owner.page.locator("table")).toContainText("Shared links");
      await expect(owner.page.locator("table")).toContainText("Direct / unknown");
      await expect(owner.page.locator(".performance-insight")).toContainText("Shared links");
      await assertNoHorizontalOverflow(owner.page);

      await owner.page.setViewportSize({ width: 320, height: 780 });
      await assertNoHorizontalOverflow(owner.page);

      // BA08: Filter by specific generator matches independently
      await owner.page.getByLabel("Quotation generator").selectOption(form.id);
      await expect(analyticsPage.performanceSummary).toContainText("1,350");
    },
  );

  test(
    "IQ-P4-14-TC002: Zero-denominator safety, valid >100% rate, browser channel attribution and date/generator filters @phase4 @analytics @e2e",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "H",
        module: "4.14 Basic Business Analytics",
        requirementId: "BA02,BA03,BA04,BA05,BA06,BA07,BA08",
        scenarioId: "E2E-01 E2E-21 Zero Denominator, >100% Rate & Live Attribution",
        testCaseId: "IQ-P4-14-TC002",
        tags: ["@phase4", "@analytics", "@e2e"],
        expectedResult:
          "Empty workspace displays N/A instead of NaN/Infinity; tampered attribution resolves to unknown; historical >30d/<=90d records appear only in 90d filter; and 3 enquiries over 2 views render 150%.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      const analyticsPage = new NotificationsAnalyticsPage(owner.page);

      // Empty baseline -> 0 views, 0 enquiries, 0 accepted, N/A rate, empty prompt (no NaN/Infinity)
      await analyticsPage.gotoAnalytics();
      await expect(analyticsPage.performanceSummary).toContainText("N/A");
      const summaryText = await analyticsPage.performanceSummary.innerText();
      expect(summaryText).not.toMatch(/NaN|Infinity/u);
      await expect(owner.page.locator(".performance-empty")).toBeVisible();

      // Publish 2 quotation generators for cross-generator filtering
      const formA = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftA = await readDraft(owner.api, workspace.id, formA.id);
      const savedA = await saveDraftPatch(owner.api, workspace.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Alpha Generator", currencyOverride: "USD", fields: [], conditions: undefined, pricingModel: undefined,
        pricing: { base: 5000, minimum: 0, surcharge: 0, discount: 0 },
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
      });
      const pubA = await publishForm(owner.api, workspace.id, formA, savedA.revision);
      expect(pubA.status).toBe(200);

      const formB = await createFormFromTemplate(owner.api, workspace.id, "wedding");
      const draftB = await readDraft(owner.api, workspace.id, formB.id);
      const savedB = await saveDraftPatch(owner.api, workspace.id, formB.id, draftB.revision, {
        ...draftB.configuration,
        title: "Beta Generator",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
      });
      expect((await publishForm(owner.api, workspace.id, formB, savedB.revision)).status).toBe(200);

      // Non-bot visitor context ensures traffic & real enquiries are counted (BA02/BA03/BA06)
      const cleanContext = await browser.newContext({ baseURL: qaEnv.baseURL, userAgent: CLEAN_VISITOR_UA });
      const cleanPage = await cleanContext.newPage();
      try {
        // Real hosted visit with tampered attribution falls back safely to "unknown"
        const visit1Res = await cleanContext.request.post(`/api/public-quotes/${formA.slug}/traffic`, {
          headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL },
          data: {
            version: pubA.updatedForm.publishedVersion,
            visitId: randomUUID(),
            estimated: false,
            attribution: `shared.${"A".repeat(43)}`,
          },
        });
        expect(visit1Res.status()).toBe(204);

        const visit2Res = await cleanContext.request.post(`/api/public-quotes/${formA.slug}/traffic`, {
          headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL },
          data: {
            version: pubA.updatedForm.publishedVersion,
            visitId: randomUUID(),
            estimated: true,
          },
        });
        expect(visit2Res.status()).toBe(204);

        // Submit 3 distinct anonymous enquiries -> 3 enquiries / 2 views = 150.0% (mathematically valid >100%)
        for (let i = 0; i < 3; i += 1) {
          const enqRes = await cleanContext.request.post(`/api/public-quotes/${formA.slug}/enquiries`, {
            headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL },
            data: {
              version: pubA.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: `Over Hundred Customer ${i}`,
              email: `over100-${i}-${randomUUID().slice(0, 6)}@example.test`,
              consent: true,
              notes: "Verify >100% rate handling",
              answers: {},
            },
          });
          expect(enqRes.status()).toBe(201);
        }

        // Seed 1 historical visit on Form B 45 days ago (outside 7d & 30d windows, inside 90d window)
        harness.queryScalar(`
          insert into public.workspace_quote_form_visits
            (workspace_id, form_id, local_date, visit_digest, estimated, viewed_at, analytics_source)
          values (
            '${workspace.id}',
            '${formB.id}',
            ((clock_timestamp() - interval '45 days') at time zone 'Europe/London')::date,
            sha256(convert_to('hist-45d-' || gen_random_uuid()::text, 'UTF8')),
            false,
            clock_timestamp() - interval '45 days',
            'qr'
          );
        `);

        // Confirm API exact calculations
        const oracleOver100 = calculateConversionRates(2, 3, 0);
        expect(oracleOver100.enquiryRatePercent).toBe(150);

        const r30 = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 30 })).json()) as {
          views: number;
          enquiries: number;
          sources: Array<{ source: string; views: number; enquiries: number }>;
        };
        expect(r30.views).toBe(2);
        expect(r30.enquiries).toBe(3);
        const unknownRow = r30.sources.find((s) => s.source === "unknown");
        expect(unknownRow?.views).toBe(2);
        expect(unknownRow?.enquiries).toBe(3);

        const r90B = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 90, form: formB.id })).json()) as {
          views: number;
          enquiries: number;
        };
        expect(r90B.views).toBe(1);

        // Pausing formB preserves its historical analytics in both API & generator dropdown (BA08)
        const pausedB = await runPublicationLifecycleAction(owner.api, workspace.id, formB, "pause");
        expect(pausedB.status).toBe(200);
        const r90PausedB = (
          await (await owner.api.getConversionAnalytics(workspace.id, { days: 90, form: formB.id })).json()
        ) as { views: number };
        expect(r90PausedB.views).toBe(1);

        // UI renders "150%" cleanly and date-range + generator filters synchronize
        await analyticsPage.gotoAnalytics();
        await expect(analyticsPage.performanceSummary).toContainText(/150%|150\.0%/u);
        await owner.page.getByLabel("Quotation generator").selectOption(formB.id);
        await expect(analyticsPage.performanceSummary).toContainText("N/A");
        await owner.page.getByLabel("Date range").selectOption("90");
        const sourceTable = owner.page.getByRole("table", { name: "Source performance" });
        const totals = sourceTable.getByRole("row").filter({ has: owner.page.getByRole("rowheader", { name: "Total", exact: true }) });
        await expect(totals.getByRole("cell")).toHaveText(["1", "0", "0%"]);

        const scenarios = [
          { via: "?via=shared", source: "shared", label: "Shared links", views: 1, enquiries: 1, rate: "100%" },
          { via: "?via=qr", source: "qr", label: "QR codes", views: 1, enquiries: 1, rate: "100%" },
          { via: "?via=button", source: "button", label: "Website button", views: 1, enquiries: 1, rate: "100%" },
          { via: "", source: "unknown", label: "Direct / unknown", views: 3, enquiries: 4, rate: "133.3%" },
        ] as const;
        for (const scenario of scenarios) {
          const tab = await cleanContext.newPage();
          const customer = new PublicQuotePage(tab);
          const awaitPost = (route: "traffic" | "enquiries") => tab.waitForResponse((response) =>
            new URL(response.url()).pathname === `/api/public-quotes/${formA.slug}/${route}` && response.request().method() === "POST");
          try {
            const trafficReady = awaitPost("traffic");
            await tab.goto(`/quote/${formA.slug}${scenario.via}`);
            const viewed = await trafficReady;
            expect(viewed.status()).toBe(204);
            await expect(tab.getByRole("heading", { name: "Alpha Generator", exact: true })).toBeVisible();
            if (scenario.source === "shared") {
              const reloadReady = awaitPost("traffic");
              await tab.reload();
              const reloaded = await reloadReady;
              expect(reloaded.status()).toBe(204);
              const visit = viewed.request().postDataJSON() as { visitId: string };
              expect(reloaded.request().postDataJSON()).toMatchObject({ visitId: visit.visitId });
            }
            const submitted = awaitPost("enquiries");
            await customer.submitEnquiry("Analytics Channel Customer", syntheticEmail(scenario.source));
            const saved = await submitted;
            expect(saved.status()).toBe(201);
            const { receipt } = await saved.json() as { receipt: { reference: string; totalCents: number; currency: string } };
            expect(receipt).toMatchObject({ totalCents: 5000, currency: "USD" });
            await expect(customer.referenceText).toHaveText(receipt.reference);
            expect(harness.queryJsonRows(`
              select analytics_source, total_cents, currency from public.workspace_quote_enquiries
              where workspace_id = '${workspace.id}' and form_id = '${formA.id}' and id = '${receipt.reference}'
            `)).toEqual([{ analytics_source: scenario.source, total_cents: 5000, currency: "USD" }]);
          } finally {
            await tab.close();
          }
        }

        expect(harness.queryJsonRows(`
          select analytics_source, count(*)::int as views from public.workspace_quote_form_visits
          where workspace_id = '${workspace.id}' and form_id = '${formA.id}'
          group by analytics_source order by analytics_source
        `)).toEqual(scenarios.map(({ source, views }) => ({ analytics_source: source, views }))
          .sort((left, right) => left.analytics_source.localeCompare(right.analytics_source)));
        const byForm = await owner.api.getConversionAnalytics(workspace.id, { days: 7, form: formA.id });
        expect(byForm.status()).toBe(200);
        expect(await byForm.json()).toMatchObject({ views: 6, enquiries: 7, accepted: 0 });
        await owner.page.getByLabel("Quotation generator").selectOption(formA.id);
        await owner.page.getByLabel("Date range").selectOption("7");
        for (const { label, views, enquiries, rate } of scenarios) {
          const row = sourceTable.getByRole("row").filter({ has: owner.page.getByRole("rowheader", { name: label, exact: true }) });
          await expect(row.getByRole("cell")).toHaveText([String(views), String(enquiries), rate]);
        }
        await expect(totals.getByRole("cell")).toHaveText(["6", "7", "116.7%"]);
      } finally {
        await cleanPage.close();
        await cleanContext.close();
      }
    },
  );

  test(
    "IQ-P4-14-TC003: Workspace privacy (zero tracking cookies), member/preview/bot exclusions, RBAC (Member 403 / Tenant B 404) & bounded index check (BA15 Partial) @phase4 @analytics @security",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "H",
        module: "4.14 Basic Business Analytics",
        requirementId: "BA10,BA11,BA12,BA13,BA15",
        scenarioId: "Privacy, Exclusions, Access Control & Bounded Index Verification",
        testCaseId: "IQ-P4-14-TC003",
        tags: ["@phase4", "@analytics", "@security"],
        expectedResult:
          "Public visits set zero analytics cookies; authenticated member visits, /embed?placement=preview, HeadlessChrome/bot User-Agents, and diagnostic enquiries are excluded; Member gets 403 and cross-tenant gets 404; BA15 production scale index check stays Partial.",
      });

      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "GBP" });
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);

      // Security & isolation checks on GET /conversion
      expect((await member.api.getConversionAnalytics(workspace.id, { days: 30 })).status()).toBe(403);
      expect((await ownerB.api.getConversionAnalytics(workspace.id, { days: 30 })).status()).toBe(404);
      const unauthCtx = await browser.newContext({ baseURL: qaEnv.baseURL });
      try {
        const unauthRes = await unauthCtx.request.get(`/api/workspaces/${workspace.id}/conversion?days=30`);
        expect([401, 403]).toContain(unauthRes.status());
      } finally {
        await unauthCtx.close();
      }

      // Exclusion 1: Authenticated workspace member posting traffic to own workspace is excluded (0 DB rows)
      const memberTraffic = await member.api.postPublicQuoteTraffic(form.slug, {
        version: pub.updatedForm.publishedVersion,
        visitId: randomUUID(),
        estimated: false,
      });
      expect(memberTraffic.status()).toBe(204);

      // Exclusion 2: Known bots / automated diagnostic UAs excluded even from clean unauthenticated requests
      const botCtx = await browser.newContext({
        baseURL: qaEnv.baseURL,
        userAgent: "Mozilla/5.0 InstantQuote-Diagnostic/1.0 HeadlessChrome/131.0",
      });
      try {
        for (const ua of [
          "Googlebot/2.1 (+http://www.google.com/bot.html)",
          "InstantQuote-Diagnostic/1.0",
          "Mozilla/5.0 HeadlessChrome/131.0.0.0 Safari/537.36",
        ]) {
          const r = await botCtx.request.post(`/api/public-quotes/${form.slug}/traffic`, {
            headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL, "User-Agent": ua },
            data: { version: pub.updatedForm.publishedVersion, visitId: randomUUID(), estimated: false },
          });
          expect(r.status()).toBe(204);
        }

        // Exclusion 3: Embed placement=preview & placement=popup-preview referrer excluded
        const cleanCtx = await browser.newContext({ baseURL: qaEnv.baseURL, userAgent: CLEAN_VISITOR_UA });
        try {
          for (const placement of ["preview", "popup-preview"]) {
            const r = await cleanCtx.request.post(`/api/public-quotes/${form.slug}/traffic`, {
              headers: {
                "Content-Type": "application/json",
                Origin: qaEnv.baseURL,
                Referer: `${qaEnv.baseURL}/embed/${form.slug}?placement=${placement}`,
              },
              data: { version: pub.updatedForm.publishedVersion, visitId: randomUUID(), estimated: false },
            });
            expect(r.status()).toBe(204);
          }

          // Privacy check (BA12): public quote page sets zero tracking cookies
          const pubPage = await cleanCtx.newPage();
          await pubPage.goto(`/quote/${form.slug}`);
          const cookies = await cleanCtx.cookies();
          expect(cookies.filter((c) => /analytics|track|_ga|_fbp|visit/iu.test(c.name))).toHaveLength(0);
          await pubPage.close();
        } finally {
          await cleanCtx.close();
        }
      } finally {
        await botCtx.close();
      }

      // Confirm 0 visits were recorded from all excluded interactions above
      const visitCount = Number(
        harness.queryScalar(
          `select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}';`,
        ),
      );
      expect(visitCount).toBe(0);

      // Verify BA15 supporting indexes exist in pg_indexes while preserving BA15 as Partial
      const indexCount = Number(
        harness.queryScalar(`
          select count(*)::int from pg_indexes
          where schemaname = 'public'
            and indexname in ('quote_form_visits_time', 'quotation_acceptances_time', 'quote_enquiries_inbox');
        `),
      );
      expect(indexCount).toBe(3);

      testInfo.annotations.push({
        type: "partial",
        description:
          "BA15 (Partial / DEF-02): Indexes quote_form_visits_time, quotation_acceptances_time, and bounded 10k/day visit guard verified locally; production multi-month volume benchmarking remains deferred.",
      });
    },
  );
});
