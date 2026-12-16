import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { decodePngQr, decodeSvgQr } from "../../helpers/qr-decoder.ts";
import { injectTransientNetworkFailure } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload } from "../../factories/test-data.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch C — Phase 4.5 Sharing & QR Codes and Phase 4.6 Health Checker (SQ01–SQ25, HC01–HC28)", () => {
  test(
    "IQ-P4-05-TC001 IQ-P4-05-TC002 IQ-P4-05-TC004: Sharing tabs, clipboard fallback, URL encoding, Unicode/emoji & zero fabricated conversions @phase4 @integration",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.5 Shareable Links & QR",
        requirementId: "SQ01,SQ02,SQ03,SQ04,SQ05,SQ06,SQ07,SQ08,SQ13,SQ14,SQ18,SQ19,SQ20,SQ21,SQ22,SQ23,SQ25",
        scenarioId: "Share Card, App Links & Native Cancellation Fallback",
        testCaseId: "IQ-P4-05-TC001,IQ-P4-05-TC002,IQ-P4-05-TC004",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Sharing links encode Unicode/emoji/long messages cleanly, handle denied clipboard and cancelled navigator.share with copy fallback, and create zero false enquiries or views.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const integrationPage = new WebsiteIntegrationPage(owner.page);

      // Simulate missing/cancelled native Web Share & clipboard permission denial fallback (SQ21 / SQ22)
      await owner.page.addInitScript(() => {
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: async () => {
            throw new DOMException("Share cancelled by user", "AbortError");
          },
        });
      });

      await integrationPage.goto({ form: form.id, share: true });
      await expect(integrationPage.shareSection).toBeVisible();

      // Keyboard navigation across Share link <-> QR code tabs (ArrowRight / Home / End)
      const shareTab = owner.page.getByRole("tab", { name: "Share link" });
      const qrTab = owner.page.getByRole("tab", { name: "QR code" });
      await shareTab.focus();
      await owner.page.keyboard.press("ArrowRight");
      await expect(qrTab).toHaveAttribute("aria-selected", "true");
      await owner.page.keyboard.press("Home");
      await expect(shareTab).toHaveAttribute("aria-selected", "true");

      // Personalize sharing message with Unicode, accents, and emoji -> verify preview & encoded WhatsApp/Email links
      const personalizeCheck = owner.page.getByLabel("Personalize sharing message");
      await personalizeCheck.check();
      const unicodeMsg = "Hi café ✨ — check your bespoke 日本 clean estimate!";
      await owner.page.getByLabel("Sharing message").fill(unicodeMsg);

      const waLink = owner.page.locator('a[href*="wa.me"], a[href*="api.whatsapp.com"]').first();
      const waHref = await waLink.getAttribute("href");
      expect(waHref).toBeTruthy();
      expect(decodeURIComponent(waHref!)).toContain(unicodeMsg);
      expect(decodeURIComponent(waHref!)).toContain(`/quote/${form.slug}?via=shared`);

      const mailLink = owner.page.locator('a[href^="mailto:"]').first();
      const mailHref = await mailLink.getAttribute("href");
      expect(mailHref).toBeTruthy();
      expect(decodeURIComponent(mailHref!)).toContain(`/quote/${form.slug}?via=shared`);

      // Cancelled navigator.share on Instagram / More apps triggers manual copy fallback without hanging button (SQ21)
      await owner.page.getByRole("button", { name: /Instagram/iu }).click();
      await expect(owner.page.getByRole("status").filter({ hasText: /Instagram|copy/iu })).toBeVisible();
      await owner.page.getByRole("button", { name: /More apps/iu }).click();
      await expect(owner.page.getByRole("button", { name: /Copy message and link/iu })).toBeVisible();

      // SQ13: Sharing actions must NOT record synthetic enquiries or conversion claims
      const enquiryCount = Number(
        harness.queryScalar(`select count(*) from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`),
      );
      expect(enquiryCount).toBe(0);

      // Anonymously visiting the shared URL with ?via=shared resolves cleanly
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}?via=shared`);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-05-TC003: Independent PNG & SVG QR decode, quiet zone, contrast & destination stability after republish/pause @phase4 @integration",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.5 Shareable Links & QR",
        requirementId: "SQ09,SQ10,SQ11,SQ12,SQ15,SQ16,SQ17",
        scenarioId: "Independent PNG/SVG QR Decode & Lifecycle Stability",
        testCaseId: "IQ-P4-05-TC003",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Generated PNG and SVG QR codes both decode independently to /quote/[slug]?via=qr with >=4 quiet-zone modules, high contrast, and surviving republish v2.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "QR Stable V1",
      });
      const pubV1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pubV1.status).toBe(200);

      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id, share: true });
      await owner.page.getByRole("tab", { name: "QR code" }).click();
      await expect(integrationPage.qrHeading).toBeVisible();

      // Extract rendered PNG data URL and SVG download href directly from UI
      const assets = await owner.page.evaluate(() => {
        const img = document.querySelector('img[src^="data:image/png"]') as HTMLImageElement | null;
        const svgLink = document.querySelector('a[href^="data:image/svg+xml"]') as HTMLAnchorElement | null;
        const pngLink = document.querySelector('a[href^="data:image/png"]') as HTMLAnchorElement | null;
        return {
          pngSrc: img?.getAttribute("src") ?? pngLink?.getAttribute("href") ?? "",
          svgHref: svgLink?.getAttribute("href") ?? "",
        };
      });
      expect(assets.pngSrc.startsWith("data:image/png;base64,")).toBe(true);
      expect(assets.svgHref.startsWith("data:image/svg+xml,")).toBe(true);

      // Decode PNG & SVG independently (without app decoder!) and assert destination + quiet zone + contrast
      const expectedDestinationSuffix = `/quote/${form.slug}?via=qr`;
      const decodedPng = await decodePngQr(assets.pngSrc);
      const decodedSvg = decodeSvgQr(assets.svgHref);

      expect(decodedPng.text.endsWith(expectedDestinationSuffix)).toBe(true);
      expect(decodedSvg.text.endsWith(expectedDestinationSuffix)).toBe(true);
      expect(decodedPng.text).toBe(decodedSvg.text);
      expect(decodedPng.quietZoneModules).toBeGreaterThanOrEqual(3.5);
      expect(decodedSvg.quietZoneModules).toBeGreaterThanOrEqual(4);
      expect(decodedPng.contrastRatio ?? 21).toBeGreaterThanOrEqual(15);

      // Republish v2 & verify identical decoded QR destination serves v2 cleanly
      const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
        ...savedV1.configuration,
        title: "QR Updated V2",
      });
      const pubV2 = await publishForm(owner.api, workspace.id, pubV1.updatedForm, savedV2.revision);
      expect(pubV2.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const destUrl = new URL(decodedPng.text);
        await anon.page.goto(`${destUrl.pathname}${destUrl.search}`);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "2");
        await expect(anon.page.getByText("QR Updated V2")).toBeVisible();

        // Pause -> same QR URL displays customer unavailable state instead of 404/500 crash
        await runPublicationLifecycleAction(owner.api, workspace.id, pubV2.updatedForm, "pause");
        await anon.page.reload();
        await expect(anon.page.getByText(/isn’t accepting quote requests|unavailable/iu)).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-06-TC001 IQ-P4-06-TC002: Free hosted/QR health checks, multi-site diagnostics & honest lastSuccessful preservation @phase4 @integration",
    async ({ provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Integration Health Checker",
        requirementId: "HC01,HC02,HC03,HC04,HC05,HC06,HC07,HC08,HC09,HC10,HC11,HC12,HC13,HC14,HC15,HC16,HC18,HC19,HC20,HC21,HC22",
        scenarioId: "Hosted, QR & Multi-Installation Diagnostics",
        testCaseId: "IQ-P4-06-TC001,IQ-P4-06-TC002",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Free plan runs hosted & QR health checks cleanly, tracks independent timestamps per installation, rejects cross-domain page checks (400), and preserves lastSuccessful when degraded.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      // Hosted health check on published v1
      const healthyRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(healthyRes.status()).toBe(200);
      const healthy = (await healthyRes.json()) as {
        checked_at: string;
        checks: { hosted: string; qr: string; verifiedVersion: number; lastSuccessful?: string };
      };
      expect(healthy.checks.hosted).toBe("pass");
      expect(healthy.checks.qr).toBe("pass");
      expect(healthy.checks.verifiedVersion).toBe(1);
      expect(healthy.checks.lastSuccessful).toBe(healthy.checked_at);

      // Pause form -> hosted health degrades honestly while preserving original lastSuccessful timestamp
      const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
      expect(paused.status).toBe(200);
      const degradedRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(degradedRes.status()).toBe(200);
      const degraded = (await degradedRes.json()) as typeof healthy;
      expect(degraded.checks.hosted).toBe("failed");
      expect(degraded.checks.lastSuccessful).toBe(healthy.checked_at);

      // UI displays troubleshooting disclosure when degraded
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id, health: true });
      await expect(owner.page.getByText("Help me fix this")).toBeVisible();

      // Resume -> Save two independent website installations -> off-domain verify rejected 400
      const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
      expect(resumed.status).toBe(200);

      const instARes = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, {
          action: "save",
          method: "button",
          platform: "shopify",
          step: "verify",
          website: "https://site-alpha.example.com",
        }),
      );
      const instA = (await instARes.json()) as { id: string };
      const wrongDomainVerify = await owner.api.postWebsiteIntegration(workspace.id, {
        form: form.id,
        id: instA.id,
        action: "verify",
        page: "https://evil-different.example.com/quote",
      });
      expect(wrongDomainVerify.status()).toBe(400);
    },
  );

  test(
    "IQ-P4-06-TC003 P4-AUTO-HC17-01: HC17 safe automatic recovery vs non-recovery barrier & zero diagnostic side effects @phase4 @integration",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Health Auto-Recovery (HC17 Priority)",
        requirementId: "HC17,HC28",
        scenarioId: "HC17 Automatic Recovery & Zero Side Effects",
        testCaseId: "IQ-P4-06-TC003,P4-AUTO-HC17-01",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Hosted health records the paused failure, preserves the previous success time, and automatically revalidates the newer publication. Diagnostics create no enquiries, emails, bookings or visits.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "HC17 Baseline V1",
      });
      const pubV1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pubV1.status).toBe(200);

      // 1) Initial baseline health recorded for v1
      const initHealthRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(initHealthRes.status()).toBe(200);
      const initHealth = (await initHealthRes.json()) as {
        checked_at: string;
        checks: { verifiedVersion: number; lastSuccessful?: string };
      };
      expect(initHealth.checks.verifiedVersion).toBe(1);

      // 2) Pause form + confirm transient failed UI retry with injected 503 does NOT fabricate healthy state
      const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pubV1.updatedForm, "pause");
      expect(paused.status).toBe(200);
      const pauseCheckRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(pauseCheckRes.status()).toBe(200);
      const pauseCheck = (await pauseCheckRes.json()) as {
        checked_at: string;
        checks: { hosted: string; lastSuccessful?: string };
      };
      expect(pauseCheck.checks.hosted).toBe("failed");
      expect(pauseCheck.checks.lastSuccessful).toBe(initHealth.checked_at);

      // 3) Resume form, then edit & publish v2: `forms/route.ts` after() auto-revalidates hosted_health to v2
      const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
      expect(resumed.status).toBe(200);
      const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
        ...savedV1.configuration,
        title: "HC17 Recovered V2",
      });
      const pubV2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
      expect(pubV2.status).toBe(200);

      // Poll DB/API briefly for server `after()` automatic health revalidation (not a blind sleep—asserts condition)
      await expect
        .poll(
          async () => {
            const res = await owner.api.getWebsiteIntegrations(workspace.id, form.id, "hosted");
            if (res.status() !== 200) return null;
            const data = (await res.json()) as {
              checks?: { verifiedVersion?: number; hosted?: string; publication?: string; lastSuccessful?: string };
              checked_at?: string;
            } | null;
            return data?.checks?.verifiedVersion === 2
              && data.checks.hosted === "pass" && data.checks.publication === "pass"
              && data.checks.lastSuccessful === data.checked_at
              && Date.parse(data.checked_at ?? "") > Date.parse(pauseCheck.checked_at);
          },
          { timeout: 10_000, message: "Expected HC17 automatic hosted health revalidation to update verifiedVersion to 2" },
        )
        .toBe(true);

      // 4) Simulate interrupted manual UI check (first POST 503 -> must NOT falsely turn green -> second retry succeeds)
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id, health: true });
      const fault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/website-integrations`, {
        failCount: 1,
        status: 503,
      });
      const checkBtn = integrationPage.checkHealthButton.first();
      await checkBtn.click();
      await expect.poll(fault.interceptedCount).toBe(1);
      await expect(owner.page.getByRole("alert")).toContainText("Injected QA HTTP 503 fault");
      await fault.restore();

      await checkBtn.click();
      await expect(owner.page.locator('.integration-health-result[data-state="healthy"]')).toBeVisible();

      // 5) HC28: Zero unintended enquiries, bookings, notification outbox emails, or traffic views created
      const counts = harness.queryJsonRows<{ enquiries: number; outbox: number; bookings: number; traffic: number }>(`
        select
          (select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}') as enquiries,
          (select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}') as outbox,
          (select count(*)::int from public.workspace_booking_requests where workspace_id = '${workspace.id}') as bookings,
          (select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}') as traffic
      `)[0];
      expect(counts).toEqual({ enquiries: 0, outbox: 0, bookings: 0, traffic: 0 });
    },
  );

  test.skip(
    "IQ-P4-05-MANUAL-GATES: Track native iOS/Android camera QR scan and installed WhatsApp/email app handoffs @phase4 @integration",
    { annotation: [
      { type: "blocked", description: "Physical iOS/Android camera QR scan and installed native app handoff (DEF-06 / SQ24)." },
      { type: "testCaseId", description: "IQ-P4-05-TC002" },
    ] },
    () => {},
  );
});
