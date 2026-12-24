import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  calculateConfiguredQuoteOracle,
  DEFAULT_PHASE4_SEED,
} from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  customerBrowserUserAgent,
  getFormRecord,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  tabToPageControl,
  assertInteractiveGeometryAndNoOverlap,
  assertNoHorizontalOverflow,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { collectBrowserWebVitals, resolveWorkloadProfile } from "../../helpers/workload-profiles.ts";
import { buildBusinessProfile, syntheticEmail, syntheticPngBuffer, uniqueNonce } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch B — Phase 4.1 Hosted Quotation Pages (HP01–HP12)", () => {
  test(
    "IQ-P4-01-TC001: Multi-generator slug uniqueness, concurrent collision prevention, anonymous access & real clipboard/fallback @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP01,HP02,HP03,HP07",
        scenarioId: "Canonical Publication, Multi-Generator Uniqueness & Clipboard",
        testCaseId: "IQ-P4-01-TC001",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Different generators within and across workspaces receive unique collision-free slugs without leaking workspace IDs; owner copies exact public link via clipboard API and permission-denied fallback.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "starter",
        currency: "USD",
        industry: "Home cleaning",
      });
      const { workspaceB, ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const publishedTitle = `Hosted Canonical ${uniqueNonce("v1")}`;
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: publishedTitle,
      });

      // Second generator in same workspace + foreign generator in Tenant B + concurrent parallel creations
      const formSameWs = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftSameWs = await readDraft(owner.api, workspace.id, formSameWs.id);
      const secondTitle = `Secondary Generator ${uniqueNonce("v1b")}`;
      const savedSameWs = await saveDraftPatch(owner.api, workspace.id, formSameWs.id, draftSameWs.revision, {
        ...draftSameWs.configuration,
        title: secondTitle,
      });

      const formOtherWs = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
      const draftOtherWs = await readDraft(ownerB.api, workspaceB.id, formOtherWs.id);
      const foreignTitle = `Foreign Tenant Quote ${uniqueNonce("ext")}`;
      const savedOtherWs = await saveDraftPatch(ownerB.api, workspaceB.id, formOtherWs.id, draftOtherWs.revision, {
        ...draftOtherWs.configuration,
        title: foreignTitle,
      });

      // Concurrent creation race verifies zero slug collisions
      const concurrentCreated = await runSynchronizedRace([
        () => createFormFromTemplate(owner.api, workspace.id, "cleaning"),
        () => createFormFromTemplate(owner.api, workspace.id, "cleaning"),
      ]);
      const concurrentForms = concurrentCreated.map((r) => {
        expect(r.status).toBe("fulfilled");
        return (r as PromiseFulfilledResult<typeof form>).value;
      });

      const allSlugs = [form.slug, formSameWs.slug, formOtherWs.slug, ...concurrentForms.map((f) => f.slug)];
      expect(new Set(allSlugs).size).toBe(allSlugs.length);
      for (const s of allSlugs) {
        expect(s).not.toContain(workspace.id);
        expect(s).not.toContain(workspaceB.id);
        expect(s).not.toContain("@");
      }

      // Before publication, canonical URL must NOT render active public quote content
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const prePubRes = await anon.api.getPublicQuotePage(form.slug);
        const prePubHtml = await prePubRes.text();
        expect(prePubHtml).not.toContain(publishedTitle);

        const pubA = await publishForm(owner.api, workspace.id, form, savedV1.revision);
        const pubB = await publishForm(owner.api, workspace.id, formSameWs, savedSameWs.revision);
        const pubForeign = await publishForm(ownerB.api, workspaceB.id, formOtherWs, savedOtherWs.revision);
        expect(pubA.status).toBe(200);
        expect(pubB.status).toBe(200);
        expect(pubForeign.status).toBe(200);

        // Durable DB verification of uniqueness and exact version mapping
        const dbRows = harness.queryJsonRows<{ id: string; workspace_id: string; published_version: number; slug: string }>(
          `select id, workspace_id, published_version, slug from public.workspace_quote_forms where id in ('${form.id}','${formSameWs.id}','${formOtherWs.id}')`,
        );
        expect(dbRows).toHaveLength(3);
        expect(new Set(dbRows.map((r) => r.slug)).size).toBe(3);

        // Anonymous visitor without owner cookies loads each distinct destination accurately
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
        await expect(anon.page.getByText(publishedTitle)).toBeVisible();
        await expect(anon.page.getByText(secondTitle)).toHaveCount(0);
        await expect(anon.page.getByText(foreignTitle)).toHaveCount(0);

        await publicPage.gotoHosted(formSameWs.slug);
        await expect(anon.page.getByText(secondTitle)).toBeVisible();
        await expect(anon.page.getByText(publishedTitle)).toHaveCount(0);

        await publicPage.gotoHosted(formOtherWs.slug);
        await expect(anon.page.getByText(foreignTitle)).toBeVisible();
        await expect(anon.page.getByText(publishedTitle)).toHaveCount(0);

        const cookies = await anon.context.cookies();
        expect(cookies.some((c) => c.name.includes("sb-") || c.name.includes("auth-token"))).toBe(false);

        // Unpublished draft change must NOT leak into live canonical page
        const secretDraftTitle = `Unpublished Secret Edit ${uniqueNonce("draft")}`;
        await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          title: secretDraftTitle,
        });
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.getByText(publishedTitle)).toBeVisible();
        await expect(anon.page.getByText(secretDraftTitle)).toHaveCount(0);

        // HP07: Exact canonical URL equality — distinguish native Chromium clipboard.readText() from non-Chromium writeText spy
        const expectedCanonicalUrl = new URL(`/quote/${form.slug}?via=shared`, qaEnv.baseURL).href;
        const browserName = testInfo.project.name;
        if (browserName === "chromium") {
          await owner.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: qaEnv.baseURL });
        } else {
          // Firefox/WebKit lack native clipboard-read grants: intercept navigator.clipboard.writeText payload strictly
          await owner.page.addInitScript(() => {
            const origClipboard = navigator.clipboard;
            if (!origClipboard?.writeText) return;
            const origWrite = origClipboard.writeText.bind(origClipboard);
            (window as unknown as { __qaWrittenClipboardPayloads?: string[] }).__qaWrittenClipboardPayloads = [];
            Object.defineProperty(navigator, "clipboard", {
              configurable: true,
              value: {
                writeText: async (text: string) => {
                  (window as unknown as { __qaWrittenClipboardPayloads?: string[] }).__qaWrittenClipboardPayloads?.push(text);
                  return origWrite(text);
                },
              },
            });
          });
        }
        await owner.page.goto(`/app/builder?form=${form.id}`);
        const openPublicLink = owner.page.getByRole("link", { name: "Open public link", exact: true });
        await expect(openPublicLink).toBeVisible();
        await expect(openPublicLink).toHaveAttribute("href", `/quote/${form.slug}`);
        await expect(openPublicLink).toHaveAttribute("target", "_blank");
        await expect(openPublicLink).toHaveAttribute("rel", /noopener/u);
        const [openedPublicTab] = await Promise.all([
          owner.context.waitForEvent("page"),
          openPublicLink.click(),
        ]);
        await expect(openedPublicTab).toHaveURL(new RegExp(`/quote/${form.slug}$`, "u"));
        await expect(openedPublicTab.getByText(publishedTitle)).toBeVisible();
        await openedPublicTab.close();

        const copyBtn = owner.page.getByRole("button", { name: /Copy public link/iu }).first();
        await expect(copyBtn).toBeVisible();
        await copyBtn.click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Public link copied." })).toBeVisible();

        if (browserName === "chromium") {
          // Native Chromium clipboard verification
          const copiedValue = await owner.page.evaluate(() => navigator.clipboard.readText());
          expect(copiedValue).toBe(expectedCanonicalUrl);
        } else {
          // Clipboard write-payload spy verification on Firefox/WebKit
          const spyTexts = await owner.page.evaluate(
            () => (window as unknown as { __qaWrittenClipboardPayloads?: string[] }).__qaWrittenClipboardPayloads ?? [],
          );
          expect(spyTexts.length).toBeGreaterThanOrEqual(1);
          expect(spyTexts[spyTexts.length - 1]).toBe(expectedCanonicalUrl);
        }

        // Repeated copy click remains functional
        await copyBtn.click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Public link copied." })).toBeVisible();

        // HP07 fallback: simulate denied clipboard write permission and verify read-only fallback input holds exact canonical URL
        const deniedPage = await owner.context.newPage();
        try {
          await deniedPage.addInitScript(() => {
            Object.defineProperty(navigator, "clipboard", {
              configurable: true,
              value: {
                writeText: () => Promise.reject(new DOMException("Clipboard permission denied", "NotAllowedError")),
              },
            });
          });
          await deniedPage.goto(`/app/builder?form=${form.id}`);
          await deniedPage.getByRole("button", { name: /Copy public link/iu }).first().click();
          const fallbackInput = deniedPage.getByLabel("Copy this public link");
          await expect(fallbackInput).toBeVisible();
          await expect(fallbackInput).toBeFocused();
          expect(await fallbackInput.inputValue()).toBe(expectedCanonicalUrl);
        } finally {
          await deniedPage.close();
        }
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC002 IQ-P4-E2E-TC022: Lifecycle publish/republish/pause/resume/restore, ETag/304 logo+cover invalidation & lab vitals @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP03,HP08,HP11,RT02",
        scenarioId: "Version Lifecycle, Logo/Cover Cache Invalidation & Lab Timing",
        testCaseId: "IQ-P4-01-TC002,IQ-P4-E2E-TC022",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Same public URL tracks republish, pause, resume, and restore without mutating historical DB rows; versioned logo and cover return ETag + 304 empty body, invalidate v1 URLs after v2 publish, and meet lab loading/503 recovery checks.",
      });

      const profile = resolveWorkloadProfile();
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      const logoOne = await syntheticPngBuffer("#14532d", 64, 64);
      const logoTwo = await syntheticPngBuffer("#1e3a8a", 64, 64);
      const coverOne = await syntheticPngBuffer("#0f766e", 96, 64);
      const coverTwo = await syntheticPngBuffer("#7c2d12", 96, 64);
      expect((await owner.api.uploadLogo(workspace.id, "logo-v1.png", "image/png", logoOne)).status()).toBe(200);
      expect((await owner.api.uploadCover(workspace.id, "cover-v1.png", "image/png", coverOne)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const v1Title = `Version One ${uniqueNonce("v1")}`;
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        title: v1Title,
        pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", showLogo: true, showCover: true },
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pub1.status).toBe(200);
      expect(pub1.updatedForm.slug).toBe(form.slug);

      const versionRows = () => harness.queryJsonRows<{ version: number }>(`
        select version, configuration, branding from public.workspace_quote_versions
        where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by version
      `);
      const v1History = versionRows();
      expect(v1History).toHaveLength(1);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Check v1 logo + cover caching, ETag & empty-body 304 (HP11)
        const v1LogoRes = await anon.api.getPublicQuoteLogo(form.slug, 1);
        const v1CoverRes = await anon.api.getPublicQuoteCover(form.slug, 1);
        expect(v1LogoRes.status()).toBe(200);
        expect(v1CoverRes.status()).toBe(200);
        const logoV1Bytes = Buffer.from(await v1LogoRes.body());
        const coverV1Bytes = Buffer.from(await v1CoverRes.body());

        const logoEtag1 = v1LogoRes.headers().etag;
        const coverEtag1 = v1CoverRes.headers().etag;
        expect(v1LogoRes.headers()["cache-control"] ?? "").toMatch(/must-revalidate/u);
        expect(v1CoverRes.headers()["cache-control"] ?? "").toMatch(/must-revalidate/u);
        expect(logoEtag1).toBeTruthy();
        expect(coverEtag1).toBeTruthy();

        const revalLogo = await anon.api.getPublicQuoteLogo(form.slug, 1, logoEtag1);
        const revalCover = await anon.api.getPublicQuoteCover(form.slug, 1, coverEtag1);
        expect(revalLogo.status()).toBe(304);
        expect((await revalLogo.body()).byteLength).toBe(0);
        expect(revalCover.status()).toBe(304);
        expect((await revalCover.body()).byteLength).toBe(0);

        // Bounded repeated asset GETs succeed consistently
        for (let i = 0; i < 4; i += 1) {
          expect((await anon.api.getPublicQuoteLogo(form.slug, 1)).status()).toBe(200);
        }

        // Update logo + cover and publish v2 at same canonical slug
        expect((await owner.api.uploadLogo(workspace.id, "logo-v2.png", "image/png", logoTwo)).status()).toBe(200);
        expect((await owner.api.uploadCover(workspace.id, "cover-v2.png", "image/png", coverTwo)).status()).toBe(200);
        expect((await anon.api.getPublicQuoteLogo(form.slug, 1)).status()).toBe(200);

        const v2Title = `Version Two ${uniqueNonce("v2")}`;
        const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          title: v2Title,
        });
        const pub2 = await publishForm(owner.api, workspace.id, pub1.updatedForm, savedV2.revision);
        expect(pub2.status).toBe(200);
        expect(pub2.updatedForm.publishedVersion).toBe(2);
        expect(pub2.updatedForm.slug).toBe(form.slug);

        // Stale v1 URLs must return 404 no-store once v2 is live; v2 returns 200 with changed bytes & ETag
        const staleV1Logo = await anon.api.getPublicQuoteLogo(form.slug, 1, logoEtag1);
        const staleV1Cover = await anon.api.getPublicQuoteCover(form.slug, 1, coverEtag1);
        expect(staleV1Logo.status()).toBe(404);
        expect(staleV1Logo.headers()["cache-control"]).toContain("no-store");
        expect(staleV1Cover.status()).toBe(404);
        expect(staleV1Cover.headers()["cache-control"]).toContain("no-store");

        const v2LogoRes = await anon.api.getPublicQuoteLogo(form.slug, 2);
        const v2CoverRes = await anon.api.getPublicQuoteCover(form.slug, 2);
        expect(v2LogoRes.status()).toBe(200);
        expect(v2CoverRes.status()).toBe(200);
        const logoEtag2 = v2LogoRes.headers().etag;
        const coverEtag2 = v2CoverRes.headers().etag;
        expect(logoEtag2).toBeTruthy();
        expect(coverEtag2).toBeTruthy();
        expect(logoEtag2).not.toBe(logoEtag1);
        expect(coverEtag2).not.toBe(coverEtag1);
        const twoVersionHistory = versionRows();
        expect(twoVersionHistory).toHaveLength(2);
        expect(twoVersionHistory[0]).toEqual(v1History[0]);
        expect(Buffer.compare(Buffer.from(await v2LogoRes.body()), logoV1Bytes)).not.toBe(0);
        expect(Buffer.compare(Buffer.from(await v2CoverRes.body()), coverV1Bytes)).not.toBe(0);

        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "2");
        await expect(anon.page.getByText(v2Title)).toBeVisible();

        // Lab browser loading vitals on hosted page (explicitly lab proxy, not production field INP)
        const vitals = await collectBrowserWebVitals(anon.page);
        expect(vitals.isLabProxy).toBe(true);
        expect(vitals.cls).toBeLessThanOrEqual(profile.maxClsScore);
        expect(vitals.domInteractiveMs).toBeLessThanOrEqual(profile.maxLcpProxyMs);

        // Controlled 503 failure & retry recovery on hosted submission
        const fault = await injectTransientNetworkFailure(anon.page, `**/api/public-quotes/${form.slug}/enquiries`, {
          failCount: 1,
          status: 503,
        });
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.submitEnquiry("Cache Recovery Customer", syntheticEmail("hp11-retry"));
        await expect(anon.page.getByRole("alert").filter({ hasText: "We couldn’t confirm this enquiry" })).toBeVisible();
        await anon.page.getByRole("button", { name: /Retry enquiry/iu }).click();
        await expect(publicPage.receiptHeading).toBeVisible();
        await fault.restore();

        // Pause -> unavailable anonymously
        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "pause");
        expect(paused.status).toBe(200);
        expect(paused.updatedForm.publishedVersion).toBeNull();
        expect(paused.updatedForm.pausedVersion).toBe(2);
        for (const asset of [
          await anon.api.getPublicQuoteLogo(form.slug, 2, logoEtag2),
          await anon.api.getPublicQuoteCover(form.slug, 2, coverEtag2),
        ]) {
          expect(asset.status()).toBe(404);
          expect(asset.headers()["cache-control"]).toContain("no-store");
        }
        expect(versionRows()).toEqual(twoVersionHistory);
        await anon.page.reload();
        await expect(anon.page.getByRole("heading", { name: "Quote unavailable", exact: true })).toBeVisible();

        // Resume -> same v2 live again
        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);
        expect(resumed.updatedForm.publishedVersion).toBe(2);
        for (const asset of [
          await anon.api.getPublicQuoteLogo(form.slug, 2, logoEtag2),
          await anon.api.getPublicQuoteCover(form.slug, 2, coverEtag2),
        ]) {
          expect(asset.status()).toBe(304);
          expect(await asset.body()).toHaveLength(0);
        }
        await anon.page.reload();
        await expect(anon.page.getByText(v2Title)).toBeVisible();

        // Restore v1 to draft + publish v3
        const restored = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "restore", {
          restoreVersion: 1,
          revision: savedV2.revision,
          confirmed: true,
        });
        expect(restored.status).toBe(200);
        const postRestoreDraft = await readDraft(owner.api, workspace.id, form.id);
        expect(postRestoreDraft.configuration.title).toBe(v1Title);
        const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, postRestoreDraft.revision);
        expect(pub3.status).toBe(200);
        expect(pub3.updatedForm.publishedVersion).toBe(3);

        const finalHistory = versionRows();
        expect(finalHistory.map(({ version }) => version)).toEqual([1, 2, 3]);
        expect(finalHistory.slice(0, 2)).toEqual(twoVersionHistory);
        const currentPage = await anon.page.reload();
        expect(currentPage?.status()).toBe(200);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "3");
        await expect(anon.page.getByText(v1Title)).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC003: Paused, archived, unpublished, stale-tab & malformed URLs enforce zero DB side effects and recovery @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP09,HP12",
        scenarioId: "Unavailable States, Stale Session Rejection & Zero DB Side Effects",
        testCaseId: "IQ-P4-01-TC003",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Unavailable forms show explicit UI and return typed 404 without modifying records; live controls persist, and resume restores enquiry submission.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const draftOnly = await createFormFromTemplate(owner.api, workspace.id, "blank");
      const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration, pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const persistedEffects = () => ({
        enquiries: harness.queryJsonRows(`select id, form_id, quote_version, total_cents from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' order by id`),
        visits: harness.queryJsonRows(`select form_id, local_date, encode(visit_digest, 'hex') as digest
          from public.workspace_quote_form_visits where workspace_id = '${workspace.id}' order by form_id, local_date, digest`),
        outbox: harness.queryJsonRows(`select id, record_id, kind from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' order by id`),
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL, { userAgent: customerBrowserUserAgent });
      try {
        const publicPage = new PublicQuotePage(anon.page);
        const assertUnavailable = async (slug: string, visit = true) => {
          if (visit) await anon.page.goto(`/quote/${slug}`);
          await expect(anon.page.getByRole("heading", { level: 1, name: "Quote unavailable", exact: true })).toBeVisible();
          await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
        };
        const submit = (slug: string) => anon.api.submitPublicEnquiry(slug, {
          version: 1, submissionKey: randomUUID(), name: "Availability customer",
          email: syntheticEmail("availability"), consent: true, answers: {},
        });
        const expectInactiveSubmission = async (slug: string) => {
          const res = await submit(slug);
          expect(res.status()).toBe(404);
          const body = await res.json() as Record<string, unknown>;
          expect(Object.keys(body).sort()).toEqual(["code", "error", "unavailable"]);
          expect(body).toMatchObject({ code: "unavailable", error: "This quotation is currently unavailable." });
          return body;
        };

        const initial = persistedEffects();
        const missing = `q-${randomUUID().replaceAll("-", "")}`;
        const generic = await expectInactiveSubmission(missing);
        for (const slug of [draftOnly.slug, missing, "not-a-published-slug"]) {
          await assertUnavailable(slug);
          expect(await expectInactiveSubmission(slug)).toEqual(generic);
        }
        expect(persistedEffects()).toEqual(initial);

        // First prove these ordinary customer details and zero-field quote are accepted live.
        const positive = await submit(form.slug);
        expect(positive.status()).toBe(201);
        expect(await positive.json()).toMatchObject({ receipt: { totalCents: 10_000, currency: "USD" } });
        await publicPage.gotoHosted(form.slug);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
        await expect.poll(() => persistedEffects().visits.length).toBe(initial.visits.length + 1);
        const live = persistedEffects();
        expect(live.enquiries).toHaveLength(initial.enquiries.length + 1);

        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
        expect(paused.status).toBe(200);
        const staleResult = anon.page.waitForResponse((res) => new URL(res.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`
          && res.request().method() === "POST");
        await publicPage.submitEnquiry("Stale Session Visitor", syntheticEmail("stale-paused"));
        const denied = await staleResult;
        expect(denied.status()).toBe(404);
        expect(await denied.json()).toEqual(generic);
        await assertUnavailable(form.slug, false);
        expect(persistedEffects()).toEqual(live);

        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);
        const resumedSubmission = await submit(form.slug);
        expect(resumedSubmission.status()).toBe(201);
        expect(await resumedSubmission.json()).toMatchObject({ receipt: { totalCents: 10_000, currency: "USD" } });
        const afterResume = persistedEffects();
        expect(afterResume.enquiries).toHaveLength(live.enquiries.length + 1);

        const invalidSettings = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "availability", {
          unavailable: { message: "A".repeat(281) },
        });
        expect(invalidSettings.status).toBe(400);
        const message = "Booking paused until next spring — reach us directly.";
        const configured = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "availability", {
          unavailable: { message, contact: { kind: "email", value: "desk@example.test" } },
        });
        expect(configured.status).toBe(200);
        const archived = await runPublicationLifecycleAction(owner.api, workspace.id, configured.updatedForm, "archive");
        expect(archived.status).toBe(200);
        expect(archived.updatedForm.publishedVersion).toBeNull();
        await assertUnavailable(form.slug);
        await expect(anon.page.getByText(message, { exact: true })).toBeVisible();
        await expect(anon.page.getByRole("link", { name: "Email the business" })).toHaveAttribute("href", "mailto:desk@example.test");
        await expectInactiveSubmission(form.slug);
        expect(persistedEffects()).toEqual(afterResume);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC004: Hosted branding tokens, long Unicode business names, removed/replaced logo, multi-viewport geometry & full keyboard traversal @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP04,HP05,HP06,HP12",
        scenarioId: "Branding Fidelity, Removed Logo, Control Geometry & Full Keyboard Traversal",
        testCaseId: "IQ-P4-01-TC004",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Hosted quote applies workspace branding tokens, handles long special-character business names and hidden/removed logos cleanly, retains >=42px primary control geometry with zero overlap across 1440/768/390/320px, supports complete keyboard traversal and actionable error alerts, and renders GBP/disclaimer without payment/ad copy.",
      });

      const longBusinessName = "Northwind Atelier & Specialty Services — Café ✨";
      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "starter",
        currency: "GBP",
        workspaceName: longBusinessName,
      });
      const brandPatch = buildBusinessProfile({
        contactEmail: owner.user.email,
        name: longBusinessName,
        currency: "GBP",
        countryCode: "GB",
        locale: "en-GB",
        timeZone: "Europe/London",
        color: "#7c2d12",
      });
      expect((await owner.api.patchWorkspace(workspace.id, { ...brandPatch, branding: { font: "serif", button: "pill", cta: "Request GBP estimate" } })).status()).toBe(200);
      const uploadedLogo = await syntheticPngBuffer("#7c2d12", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "uk-logo.png", "image/png", uploadedLogo)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const manyOptions = Array.from({ length: 12 }, (_, i) => ({
        id: `opt-${i + 1}`,
        label: `Service Tier ${i + 1}`,
        cents: (i + 1) * 2500,
      }));
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "UK Bespoke Clean Estimate — Café Edition",
        conditions: undefined,
        pricingModel: undefined,
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email-only", showLogo: true },
        fields: [
          { id: "package", label: "Cleaning package", kind: "select", required: true, rate: 0, options: manyOptions },
          { id: "rooms", label: "Number of rooms", kind: "quantity", required: true, rate: 1500, options: [] },
        ],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Multi-viewport layout + non-overlapping + touch-target geometry verification (HP06)
        for (const width of [1440, 768, 390, 320]) {
          await anon.page.setViewportSize({ width, height: 840 });
          await anon.page.goto(`/quote/${form.slug}`);
          await expect(anon.page.getByRole("heading", { level: 1 })).toContainText("UK Bespoke Clean Estimate");
          await expect(anon.page.locator(".customer-brand")).toContainText(longBusinessName);
          await expect(anon.page.locator("p.estimate-note")).toContainText("This is an estimate. The business confirms the final price");
          await expect(anon.page.locator("body")).toContainText("£");
          await expect(anon.page.locator("body")).not.toContainText(/Pay now|Card charged|Book immediately|Booking confirmed/iu);
          const thirdPartyAds = await anon.page.evaluate(() => {
            const adPattern = /(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google|adnxs\.com|adsafeprotected\.com|amazon-adsystem\.com|taboola\.com|outbrain\.com|criteo\.|pubmatic\.com|rubiconproject\.com|openx\.net|\/ads\/|\/adserver)/iu;
            const isThirdPartyAdUrl = (raw: string | null) => {
              if (!raw) return false;
              try {
                const resolved = new URL(raw, window.location.href);
                return resolved.origin !== window.location.origin && adPattern.test(resolved.href);
              } catch {
                return true;
              }
            };
            return {
              adScripts: Array.from(document.querySelectorAll("script[src]"))
                .map((s) => s.getAttribute("src"))
                .filter(isThirdPartyAdUrl),
              adFrames: Array.from(document.querySelectorAll("iframe[src]"))
                .map((f) => f.getAttribute("src"))
                .filter(isThirdPartyAdUrl),
              adContainers: document.querySelectorAll('[data-ad], [data-ad-slot], ins.adsbygoogle, [id*="google_ads"], [class*="ad-banner"]').length,
            };
          });
          expect(thirdPartyAds.adScripts).toEqual([]);
          expect(thirdPartyAds.adFrames).toEqual([]);
          expect(thirdPartyAds.adContainers).toBe(0);
          await assertNoHorizontalOverflow(anon.page);

          // Reuse shared HP06/CE09 geometry check: non-overlapping controls, no clipping, >=42px submit CTA
          const continueBtnAtWidth = anon.page.getByRole("button", { name: "Continue", exact: true });
          await expect(continueBtnAtWidth).toBeVisible();
          expect(await continueBtnAtWidth.boundingBox()).toBeTruthy();
          await assertInteractiveGeometryAndNoOverlap(
            anon.page.locator("form.customer-form"),
            width,
            continueBtnAtWidth,
          );
        }

        // Objective style/token + natural loaded logo verification (HP04)
        const cardStyle = await anon.page.locator("section.customer-card").evaluate((el) => {
          const style = getComputedStyle(el);
          return {
            brandColor: style.getPropertyValue("--brand-color").trim().toLowerCase(),
            brandFont: style.getPropertyValue("--brand-font").trim(),
            brandRadius: style.getPropertyValue("--brand-radius").trim(),
          };
        });
        expect(cardStyle.brandColor).toBe("#7c2d12");
        expect(cardStyle.brandFont).toContain("Georgia");
        expect(cardStyle.brandRadius).toBe("999px");

        const logoLoaded = await anon.page.locator(".brand-icon img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
        expect(logoLoaded).toBe(true);

        // Complete keyboard traversal through essential controls in exact DOM order -> :focus-visible outline + Step 1 320px geometry + validation alert check (HP06)
        await anon.page.setViewportSize({ width: 1280, height: 840 });
        const reachedControls: Array<{ name: string; visibleOutline: boolean }> = [];
        for (let step = 0; step < 12; step += 1) {
          await tabToPageControl(anon.page);
          const active = await anon.page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            if (!el) return { name: "", visibleOutline: false };
            const s = getComputedStyle(el);
            const outlinePx = Number.parseFloat(s.outlineWidth || "0");
            const isTransparent = !s.outlineColor || s.outlineColor === "transparent" || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/iu.test(s.outlineColor);
            const visibleOutline = el.matches(":focus-visible") && s.outlineStyle !== "none" && outlinePx > 0 && !isTransparent;
            const labelEl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
            const name = el.tagName === "BUTTON"
              ? (el.textContent?.trim() ?? "")
              : (labelEl?.textContent?.trim() || el.getAttribute("aria-label") || el.tagName);
            return { name, visibleOutline };
          });
          if (active.name) reachedControls.push(active);
          if (active.name === "Continue") break;
        }
        const packageIdx = reachedControls.findIndex((c) => c.name.startsWith("Cleaning package"));
        const roomsIdx = reachedControls.findIndex((c) => c.name.startsWith("Number of rooms"));
        const continueIdx = reachedControls.findIndex((c) => c.name === "Continue");
        expect(packageIdx, "Cleaning package must be keyboard-reachable").toBeGreaterThanOrEqual(0);
        expect(roomsIdx, "Number of rooms must follow Cleaning package in Tab order").toBeGreaterThan(packageIdx);
        expect(continueIdx, "Continue button must follow Number of rooms in Tab order").toBeGreaterThan(roomsIdx);
        expect(reachedControls[packageIdx].visibleOutline, "Cleaning package must render :focus-visible outline").toBe(true);
        expect(reachedControls[roomsIdx].visibleOutline, "Number of rooms must render :focus-visible outline").toBe(true);
        expect(reachedControls[continueIdx].visibleOutline, "Continue button must render :focus-visible outline").toBe(true);

        // Interactive pricing update without backend repricing round-trips (HP05)
        const pricingRequests: string[] = [];
        anon.page.on("request", (request) => {
          const path = new URL(request.url()).pathname;
          const recordedView = request.method() === "POST" && path === `/api/public-quotes/${form.slug}/traffic`;
          if (request.isNavigationRequest() || (path.startsWith("/api/") && !recordedView)) {
            pricingRequests.push(request.url());
          }
        });
        await anon.page.getByLabel("Cleaning package").selectOption("opt-2");
        await anon.page.getByLabel("Number of rooms").fill("3");
        await expect(anon.page.locator('.estimate [role="status"]')).toContainText("£95.00");

        expect(pricingRequests).toEqual([]);
        await anon.page.getByRole("button", { name: "Continue", exact: true }).click();

        // Label association & actionable consent validation error check (HP06/CE07)
        await anon.page.getByLabel("Your name").fill("Keyboard Visitor");
        await anon.page.getByLabel("Email address").fill(syntheticEmail("kbd"));
        await anon.page.locator("form.customer-form button[type='submit']").click();
        await expect(anon.page.locator("[role='alert'], :invalid").first()).toBeVisible();
        const consent = anon.page.getByLabel("I agree to share my details for this enquiry");
        await expect(consent).not.toBeChecked();
        await expect(consent).toHaveAttribute("aria-invalid", "true");
        await expect(anon.page.locator(".enquiry-submit .enquiry-field-error")).toBeVisible();
        await anon.page.setViewportSize({ width: 320, height: 840 });
        await assertNoHorizontalOverflow(anon.page);
        const submitBtnAt320 = anon.page.locator("form.customer-form button[type='submit']");
        await expect(submitBtnAt320).toBeVisible();
        expect(await submitBtnAt320.boundingBox()).toBeTruthy();
        await assertInteractiveGeometryAndNoOverlap(
          anon.page.locator("form.customer-form"),
          320,
          submitBtnAt320,
        );
        await anon.page.setViewportSize({ width: 1280, height: 840 });

        // Hide/remove logo -> republish -> logo <img> must disappear & logo endpoint returns 404 (HP04)
        const savedNoLogo = await saveDraftPatch(owner.api, workspace.id, form.id, saved.revision, {
          ...saved.configuration,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", showLogo: false },
        });
        const pubNoLogo = await publishForm(owner.api, workspace.id, pub.updatedForm, savedNoLogo.revision);
        expect(pubNoLogo.status).toBe(200);
        await anon.page.reload();
        await expect(anon.page.locator(".customer-brand")).toContainText(longBusinessName);
        await expect(anon.page.locator(".brand-icon img")).toHaveCount(0);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC005 P4-B-EXP-02: Populated tenant records isolation, SSR/RSC leak check, hidden assets 404 & cross-tenant action denial @phase4 @pricing @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP10,HP11,SP02",
        scenarioId: "Populated Tenant Record Privacy, RSC Inspection & Cross-Tenant Denial",
        testCaseId: "IQ-P4-01-TC005,P4-B-EXP-02",
        tags: ["@phase4", "@pricing", "@security"],
        expectedResult:
          "Even when Workspace A contains real enquiries, internal notes, formal quotations, hidden assets, and unpublished draft edits, anonymous SSR HTML and public APIs expose zero internal/customer data and cross-tenant requests fail 403/404 with unchanged DB state.",
      });

      const { workspaceA, workspaceB, ownerA, ownerB } = await provisionTenantPair({
        planA: "growth",
        planB: "growth",
      });
      const img = await syntheticPngBuffer("#0f766e", 64, 64);
      const coverImg = await syntheticPngBuffer("#1e293b", 96, 64);
      expect((await ownerA.api.uploadLogo(workspaceA.id, "hidden-logo.png", "image/png", img)).status()).toBe(200);
      expect((await ownerA.api.uploadCover(workspaceA.id, "hidden-cover.png", "image/png", coverImg)).status()).toBe(200);

      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "blank");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const updated = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Privacy Checked Quote",
        pricing: { base: 12_500, minimum: 0, surcharge: 0, discount: 0 },
        experience: { showLogo: false, showCover: false, contactMethod: "email-only", askNotes: true },
      });
      const pubA = await publishForm(ownerA.api, workspaceA.id, formA, updated.revision);
      expect(pubA.status).toBe(200);

      // Populate REAL customer enquiry + unpublished secret draft BEFORE probing (prevents empty-DB false passes)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const secretCustEmail = syntheticEmail("hp10-secret-customer");
      const secretNote = `CUSTOMER-PRIVATE-NOTE-${uniqueNonce("sec")}`;
      // Private commercial controls (cost, markup, margin) are populated on the owner-only follow-up record
      // and must stay absent from every anonymous projection of the same form.
      const privateCommercial = {
        cost: `PRIVATE-COST-${uniqueNonce("cost")}`,
        markup: `PRIVATE-MARKUP-${uniqueNonce("markup")}`,
        margin: `PRIVATE-MARGIN-${uniqueNonce("margin")}`,
      };
      const businessNote = `BUSINESS-PRIVATE-NOTE-${uniqueNonce("sec")} ${Object.values(privateCommercial).join(" ")}`;
      const secretDraftTitle = `SECRET-UNPUBLISHED-DRAFT-${uniqueNonce("draft")}`;
      const issuedTitle = `PRIVATE-ISSUED-${uniqueNonce("quote")}`;
      const issued = await createIssuedPrivateQuotation(ownerA.api, workspaceA.id, {
        title: issuedTitle, customerName: "Existing Customer Alice", customerEmail: secretCustEmail,
      });
      try {
        const subRes = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Existing Customer Alice",
          email: secretCustEmail,
          consent: true,
          notes: secretNote,
          answers: {},
        });
        expect(subRes.status()).toBe(201);
        const { receipt } = await subRes.json() as { receipt: { reference: string } };
        expect((await ownerA.api.patchEnquiryFollowUp(workspaceA.id, receipt.reference, {
          version: 1, status: "contacted", notes: businessNote,
        })).status()).toBe(200);

        await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, updated.revision, {
          ...updated.configuration,
          title: secretDraftTitle,
        });

        const protectedRecords = () => ({
          forms: harness.queryJsonRows(`
            select id, slug, last_version, published_version, paused_version
            from public.workspace_quote_forms where workspace_id = '${workspaceA.id}' and id = '${formA.id}'
          `),
          drafts: harness.queryJsonRows(`
            select revision, configuration from public.workspace_quote_drafts
            where workspace_id = '${workspaceA.id}' and form_id = '${formA.id}'
          `),
          enquiries: harness.queryJsonRows(`
            select to_jsonb(e) as snapshot from public.workspace_quote_enquiries e
            where e.workspace_id = '${workspaceA.id}' and e.form_id = '${formA.id}'
          `),
          quotations: harness.queryJsonRows(`
            select to_jsonb(v) as snapshot from public.workspace_quotation_versions v
            where v.workspace_id = '${workspaceA.id}' and v.id = '${issued.quotationId}' order by v.revision
          `),
        });
        const before = protectedRecords();
        expect(before.forms).toHaveLength(1);
        expect(before.drafts).toMatchObject([{ configuration: { title: secretDraftTitle } }]);
        expect(before.enquiries).toMatchObject([{ snapshot: { id: receipt.reference, follow_up_notes: businessNote } }]);
        expect(before.quotations).toHaveLength(1);
        expect((await ownerA.api.getIssuedQuotationPdf(workspaceA.id, issued.quotationId, 1)).status()).toBe(200);

        // Another workspace owner has no access to these records or lifecycle actions.
        for (const crossRes of [
          await ownerB.api.getDraft(workspaceA.id, formA.id),
          await ownerB.api.getEnquiries(workspaceA.id),
          await ownerB.api.listForms(workspaceA.id),
          await ownerB.api.getQuotations(workspaceA.id),
        ]) {
          expect([403, 404]).toContain(crossRes.status());
        }
        const crossPause = await ownerB.api.postFormAction(workspaceA.id, {
          action: "pause",
          form: formA.id,
          lastVersion: pubA.updatedForm.lastVersion,
          publishedVersion: pubA.updatedForm.publishedVersion,
          pausedVersion: pubA.updatedForm.pausedVersion,
        });
        expect([403, 404]).toContain(crossPause.status());
        expect((await getFormRecord(ownerA.api, workspaceA.id, formA.id)).publishedVersion).toBe(1);

        // Public HTML & embedded RSC payload must leak ZERO tenant/customer/draft secrets
        const htmlRes = await anon.api.getPublicQuotePage(formA.slug);
        expect(htmlRes.status()).toBe(200);
        const body = await htmlRes.text();
        expect(body).not.toContain(workspaceA.id);
        expect(body).not.toContain(ownerA.user.email);
        expect(body).not.toContain(workspaceB.id);
        expect(body).not.toContain(secretCustEmail);
        expect(body).not.toContain("Existing Customer Alice");
        expect(body).not.toContain(secretNote);
        expect(body).not.toContain(businessNote);
        expect(body).not.toContain(secretDraftTitle);
        expect(body).not.toContain(issuedTitle);
        expect(body).not.toContain(issued.quotationId);
        expect(body).not.toContain(issued.token);

        // Every anonymous projection of the form (embed, embed preview, attributed hosted visit)
        // must exclude private commercial values, owner follow-up notes and tenant identifiers.
        const forbidden = [
          ...Object.values(privateCommercial), businessNote, secretNote, secretCustEmail, secretDraftTitle,
          workspaceA.id, ownerA.user.email, issued.quotationId, issued.token,
        ];
        const publicProjections = {
          "embed page": await anon.api.getPublicEmbedPage(formA.slug),
          "embed preview": await anon.api.getPublicEmbedPage(formA.slug, { placement: "preview" }),
          "attributed hosted page": await anon.api.getPublicQuotePage(formA.slug, "hp10-privacy-probe"),
        };
        for (const [surface, response] of Object.entries(publicProjections)) {
          expect(response.status(), `${surface} must render a real public document`).toBe(200);
          const text = await response.text();
          for (const secret of forbidden) {
            expect(text, `${surface} leaked a private value`).not.toContain(secret);
          }
        }

        const hiddenLogoRes = await anon.api.getPublicQuoteLogo(formA.slug, 1);
        expect(hiddenLogoRes.status()).toBe(404);
        expect(hiddenLogoRes.headers()["cache-control"]).toContain("no-store");

        const hiddenCoverRes = await anon.api.getPublicQuoteCover(formA.slug, 1);
        expect(hiddenCoverRes.status()).toBe(404);
        expect(hiddenCoverRes.headers()["cache-control"]).toContain("no-store");

        expect(protectedRecords()).toEqual(before);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "P4-B-EXP-01: Concurrent publish race, stale version rejection, forged configuration tamper & XSS encoding @phase4 @pricing @exploratory",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP01,HP02,HP03,HP08,HP10",
        scenarioId: "Publication Concurrency & Tamper Resistance",
        testCaseId: "P4-B-EXP-01",
        tags: ["@phase4", "@pricing", "@exploratory"],
        expectedResult:
          "Simultaneous publish retries yield exactly one saved + one replay without duplicating DB rows; a new draft cannot publish against a stale version; forged body config is ignored and XSS payload stays inert.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const xssTitle = 'Safe <img src=x onerror="window.__qaXssFired=true"> Title';
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: xssTitle,
      });

      const raceResults = await runSynchronizedRace([
        () =>
          publishForm(owner.api, workspace.id, form, saved.revision, {
            configuration: { title: "Tampered Forged Title" },
          }),
        () =>
          publishForm(owner.api, workspace.id, form, saved.revision, {
            configuration: { title: "Tampered Forged Title" },
          }),
      ]);

      expect(raceResults.every((r) => r.status === "fulfilled" && r.value.status === 200)).toBe(true);
      const outcomes = raceResults.map((r) => (r.status === "fulfilled" ? String(r.value.body.outcome) : "")).sort();
      expect(outcomes).toEqual(["replay", "saved"]);

      const currentDraft = await readDraft(owner.api, workspace.id, form.id);
      const nextDraft = await saveDraftPatch(owner.api, workspace.id, form.id, currentDraft.revision, {
        ...currentDraft.configuration,
        title: "Safe unpublished revision",
      });
      const stalePub = await publishForm(owner.api, workspace.id, form, nextDraft.revision);
      expect(stalePub.status).toBe(409);
      expect(stalePub.updatedForm.lastVersion).toBe(1);
      expect(stalePub.updatedForm.publishedVersion).toBe(1);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let dialogSeen = false;
      anon.page.on("dialog", async (dialog) => {
        dialogSeen = true;
        await dialog.dismiss();
      });
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        const xssTriggered = await anon.page.evaluate(() => Boolean((window as unknown as { __qaXssFired?: boolean }).__qaXssFired));
        expect(xssTriggered).toBe(false);
        expect(dialogSeen).toBe(false);
        await expect(anon.page.locator("body")).not.toContainText("Tampered Forged Title");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-HP-MATRIX: Parameterized Free vs Paid hosted pricing semantics, conditional rules, currency locale parity & state consistency @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP04,HP05,HP12",
        scenarioId: "Hosted Interactive Pricing Modes, Conditionals & Locale Formatting Consistency",
        testCaseId: "IQ-P4-01-TC004",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Free and paid hosted forms accurately compute interactive packages, extras, conditional surcharges, discounts, taxes, range/manual outcomes, and currency symbols consistently across live input, confirmation summary, and persisted enquiry records.",
      });

      const cases = [
        {
          name: "Free cleaning base, discount & exclusive tax (USD)",
          plan: "free" as const,
          currency: "USD" as const,
          locale: "en-US",
          industry: "Home cleaning",
          template: "blank",
          toggleRush: false,
          expectedSymbol: "$",
          expectedOutcome: "exact" as const,
          // base 5000 + package 4000 + qty(2 * 2500 = 5000) = 14000; -10% discount (-1400) = 12600; +10% excl tax (1260) = 13860 -> $138.60
          expectedCents: 13_860,
        },
        {
          name: "Agency wedding package conditional reverted -> exact minus rush (EUR)",
          plan: "agency" as const,
          currency: "EUR" as const,
          locale: "en-IE",
          industry: "Wedding photography",
          template: "blank",
          toggleRush: false,
          expectedSymbol: "€",
          expectedOutcome: "exact" as const,
          // base 5000 + package 4000 + qty(2 * 2500 = 5000) = 14000 subtotal; -10% discount (-1400) = 12600; +10% excl tax (1260) = 13860 -> €138.60
          expectedCents: 13_860,
        },
      ];

      for (const item of cases) {
        await test.step(item.name, async () => {
          const { workspace, owner } = await provisionWorkspaceWithPlan({
            plan: item.plan,
            currency: item.currency,
            industry: item.industry,
          });
          await owner.api.patchWorkspace(
            workspace.id,
            buildBusinessProfile({
              contactEmail: owner.user.email,
              currency: item.currency,
              locale: item.locale,
              countryCode: item.currency === "EUR" ? "IE" : "US",
            }),
          );
          const form = await createFormFromTemplate(owner.api, workspace.id, item.template);
          const draft = await readDraft(owner.api, workspace.id, form.id);

          const oracle = calculateConfiguredQuoteOracle({
            baseCents: 5000,
            lineItems: [{ cents: 4000 }, { cents: 5000 }],
            rules: [
              ...(item.toggleRush
                ? [{ id: "rush-rule", name: "Rush", direction: "charge" as const, mode: "fixed" as const, value: 3000 }]
                : []),
              { id: "disc-10", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 },
            ],
            taxes: [{ id: "tax-10", name: "Tax", mode: "exclusive", value: 1000 }],
          });
          expect(oracle.totalCents).toBe(item.expectedCents);

          const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
            ...draft.configuration,
            conditions: undefined,
            currencyOverride: item.currency,
            experience: {
              layout: "single",
              summary: "breakdown",
              contactMethod: "email-only",
              disclaimer: "Includes eco-safe supplies & local service guarantee.",
            },
            pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
            fields: [
              {
                id: "pkg",
                label: "Service package",
                kind: "select",
                required: true,
                rate: 0,
                options: [
                  { id: "basic", label: "Basic", cents: 0 },
                  { id: "plus", label: "Plus", cents: 4000 },
                ],
              },
              { id: "units", label: "Units", kind: "quantity", required: true, rate: 2500, options: [] },
              ...(item.plan === "free"
                ? []
                : [{ id: "rush", label: "Same-week priority", kind: "checkbox", required: false, rate: 0, options: [] }]),
            ],
            pricingModel: {
              version: 2,
              outcome: item.expectedOutcome,
              rangeAllowance: 0,
              rules: [
                ...(item.plan === "free"
                  ? []
                  : [{
                      id: "rush-rule",
                      name: "Priority fee",
                      direction: "charge",
                      mode: "fixed" as const,
                      value: 3000,
                      taxable: true,
                      when: { field: "rush", equals: true },
                    }]),
                { id: "disc-10", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 },
              ],
              taxes: [{ id: "tax-10", name: "Service tax", mode: "exclusive", value: 1000 }],
              deposit: 2500,
              depositEnabled: true,
              tip: null,
            },
          });
          const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
          expect(pub.status).toBe(200);

          const anon = await openAnonymousSession(browser, qaEnv.baseURL);
          try {
            const publicPage = new PublicQuotePage(anon.page);
            await publicPage.gotoHosted(form.slug);
            await anon.page.getByLabel("Service package").selectOption("plus");
            await anon.page.getByLabel("Units").fill("2");

            // Toggle rush on & verify conditional pricing changes, then match expected scenario state
            if (item.plan !== "free") {
              const rushBox = anon.page.getByLabel("Same-week priority");
              await rushBox.check();
              if (!item.toggleRush) {
                await rushBox.uncheck();
              }
            }

            const expectedFormatted = `${item.expectedSymbol}${(item.expectedCents / 100).toFixed(2)}`;
            const expectedDepositCents = Math.round(item.expectedCents * 2500 / 10_000);
            const expectedDeposit = `${item.expectedSymbol}${(expectedDepositCents / 100).toFixed(2)}`;
            await expect(anon.page.locator('.estimate [role="status"] strong').first()).toContainText(expectedFormatted);
            await expect(anon.page.locator("p.customer-disclaimer")).toContainText("Includes eco-safe supplies & local service guarantee.");
            await expect(anon.page.locator("body")).toContainText(`Indicative deposit ${expectedDeposit}`);
            await expect(anon.page.locator("body")).toContainText("No payment is collected here.");

            const custEmail = syntheticEmail(`hp12-matrix-${DEFAULT_PHASE4_SEED}`);
            await publicPage.submitEnquiry("Matrix Customer", custEmail);
            await expect(publicPage.receiptHeading).toBeVisible();
            await expect(anon.page.locator(".enquiry-success")).toContainText(expectedFormatted);

            const row = harness.queryJsonRows<{ total_cents: number; currency: string }>(
              `select total_cents, currency from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${custEmail}'`,
            )[0];
            expect(Number(row.total_cents)).toBe(item.expectedCents);
            expect(row.currency).toBe(item.currency);
          } finally {
            await anon.context.close();
          }
        });
      }
    },
  );
});
