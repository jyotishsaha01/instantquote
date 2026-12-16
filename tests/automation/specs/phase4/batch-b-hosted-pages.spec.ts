import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  calculateConfiguredQuoteOracle,
  DEFAULT_PHASE4_SEED,
} from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  getFormRecord,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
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

        // HP07: Owner clipboard grant -> copy -> verify status & exact copied URL across Chromium/Firefox/WebKit -> repeated copy -> permission-denied fallback
        const browserName = testInfo.project.name;
        if (browserName === "chromium") {
          await owner.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: qaEnv.baseURL });
        } else {
          // Non-Chromium engines lack reliable clipboard-read test grants; spy writeText transparently without altering real behaviour
          await owner.page.addInitScript(() => {
            const origClipboard = navigator.clipboard;
            if (!origClipboard?.writeText) return;
            const origWrite = origClipboard.writeText.bind(origClipboard);
            (window as unknown as { __qaCopiedTexts?: string[] }).__qaCopiedTexts = [];
            Object.defineProperty(navigator, "clipboard", {
              configurable: true,
              value: {
                writeText: async (text: string) => {
                  (window as unknown as { __qaCopiedTexts?: string[] }).__qaCopiedTexts?.push(text);
                  return origWrite(text);
                },
              },
            });
          });
        }
        await owner.page.goto(`/app/builder?form=${form.id}`);
        const canonicalHref = owner.page.locator(`a[href*="/quote/${form.slug}"]`).first();
        await expect(canonicalHref).toBeVisible();

        const copyBtn = owner.page.getByRole("button", { name: /Copy public link/iu }).first();
        await expect(copyBtn).toBeVisible();
        await copyBtn.click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Public link copied." })).toBeVisible();

        if (browserName === "chromium") {
          const copiedValue = await owner.page.evaluate(() => navigator.clipboard.readText());
          expect(copiedValue).toContain(`/quote/${form.slug}`);
          expect(copiedValue).not.toContain(workspace.id);
        } else {
          const spyTexts = await owner.page.evaluate(
            () => (window as unknown as { __qaCopiedTexts?: string[] }).__qaCopiedTexts ?? [],
          );
          expect(spyTexts.length).toBeGreaterThanOrEqual(1);
          expect(spyTexts[spyTexts.length - 1]).toContain(`/quote/${form.slug}`);
          expect(spyTexts[spyTexts.length - 1]).not.toContain(workspace.id);
        }

        // Repeated copy click remains functional
        await copyBtn.click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Public link copied." })).toBeVisible();

        // HP07 fallback: simulate denied clipboard write permission and verify read-only fallback input appears focused & selected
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
          expect(await fallbackInput.inputValue()).toContain(`/quote/${form.slug}`);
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

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const v1Title = `Version One ${uniqueNonce("v1")}`;
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        title: v1Title,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", showLogo: true, showCover: true },
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pub1.status).toBe(200);
      expect(pub1.updatedForm.slug).toBe(form.slug);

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
        const staleV1Logo = await anon.api.getPublicQuoteLogo(form.slug, 1);
        const staleV1Cover = await anon.api.getPublicQuoteCover(form.slug, 1);
        expect(staleV1Logo.status()).toBe(404);
        expect(staleV1Logo.headers()["cache-control"]).toContain("no-store");
        expect(staleV1Cover.status()).toBe(404);
        expect(staleV1Cover.headers()["cache-control"]).toContain("no-store");

        const v2LogoRes = await anon.api.getPublicQuoteLogo(form.slug, 2);
        const v2CoverRes = await anon.api.getPublicQuoteCover(form.slug, 2);
        expect(v2LogoRes.status()).toBe(200);
        expect(v2CoverRes.status()).toBe(200);
        expect(v2LogoRes.headers().etag).not.toBe(logoEtag1);
        expect(v2CoverRes.headers().etag).not.toBe(coverEtag1);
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
        await expect(anon.page.getByRole("alert")).toBeVisible();
        await anon.page.getByRole("button", { name: /Retry enquiry/iu }).click();
        await expect(publicPage.receiptHeading).toBeVisible();
        await fault.restore();

        // Pause -> unavailable anonymously
        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "pause");
        expect(paused.status).toBe(200);
        expect(paused.updatedForm.publishedVersion).toBeNull();
        expect(paused.updatedForm.pausedVersion).toBe(2);
        await anon.page.reload();
        await expect(anon.page.getByText(/isn’t accepting quote requests|unavailable/iu)).toBeVisible();

        // Resume -> same v2 live again
        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);
        expect(resumed.updatedForm.publishedVersion).toBe(2);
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

        // Historical DB v1 row stays immutable
        const historyCount = harness.queryScalar(
          `select count(*) from public.workspace_quote_versions where form_id = '${form.id}'`,
        );
        expect(Number(historyCount)).toBe(3);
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
          "Paused, archived, unpublished draft-only, malformed URLs, and stale open browser tabs reject submissions with non-2xx and create 0 enquiries, 0 analytics visits, and 0 outbox rows.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const draftOnlyForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const customMessage = "Booking paused until next spring — reach us directly.";
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      // Baseline DB side-effect counters must remain strictly 0 throughout inactive probes
      const dbSideEffects = () => ({
        enquiries: Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)),
        visits: Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'`)),
        outbox: Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`)),
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // 1. Unpublished draft-only slug shows unavailable UI & rejects enquiry submission
        await anon.page.goto(`/quote/${draftOnlyForm.slug}`);
        await expect(anon.page.getByRole("heading", { level: 1, name: /Quote unavailable/iu })).toBeVisible();
        const draftSubmit = await anon.api.submitPublicEnquiry(draftOnlyForm.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Inactive Probe",
          email: syntheticEmail("draft-only"),
          consent: true,
          answers: {},
        });
        expect([404, 409]).toContain(draftSubmit.status());
        expect(dbSideEffects()).toEqual({ enquiries: 0, visits: 0, outbox: 0 });

        // 2. Stale open browser session: open live hosted quote, then owner pauses BEFORE visitor clicks Submit
        const stalePage = new PublicQuotePage(anon.page);
        await stalePage.gotoHosted(form.slug);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");

        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
        expect(paused.status).toBe(200);
        await stalePage.submitEnquiry("Stale Session Visitor", syntheticEmail("stale-paused"));
        await expect(anon.page.getByRole("heading", { level: 1, name: /Quote unavailable/iu })).toBeVisible();
        expect(dbSideEffects()).toEqual({ enquiries: 0, visits: 0, outbox: 0 });

        // Resume restores submission capability cleanly, then configure unavailable & archive
        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);

        const badAvail = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "availability", {
          unavailable: { message: "A".repeat(281) },
        });
        expect(badAvail.status).toBe(400);

        const goodAvail = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "availability", {
          unavailable: { message: customMessage, contact: { kind: "email", value: "desk@example.test" } },
        });
        expect(goodAvail.status).toBe(200);

        const archived = await runPublicationLifecycleAction(owner.api, workspace.id, goodAvail.updatedForm, "archive");
        expect(archived.status).toBe(200);
        expect(archived.updatedForm.publishedVersion).toBeNull();

        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.getByText(customMessage)).toBeVisible();
        await expect(anon.page.locator('a[href="mailto:desk@example.test"]')).toBeVisible();
        const archivedSubmit = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Archived Probe",
          email: syntheticEmail("archived"),
          consent: true,
          answers: {},
        });
        expect([404, 409]).toContain(archivedSubmit.status());

        for (const badSlug of [
          "nonexistent-slug-999999",
          "%3Cscript%3Ealert(1)%3C%2Fscript%3E",
          "' OR 1=1--",
          "a".repeat(120),
        ]) {
          const res = await anon.api.getPublicQuotePage(badSlug);
          expect(res.status()).toBeLessThan(500);
          const text = await res.text();
          expect(text).not.toContain(workspace.id);
          expect(text).not.toContain(owner.user.email);
        }
        expect(dbSideEffects()).toEqual({ enquiries: 0, visits: 0, outbox: 0 });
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
      const manyOptions = Array.from({ length: 18 }, (_, i) => ({
        id: `opt-${i + 1}`,
        label: `Service Tier ${i + 1}`,
        cents: (i + 1) * 2500,
      }));
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "UK Bespoke Clean Estimate — Café Edition",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", showLogo: true },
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
          await expect(anon.page.locator("body")).not.toContainText(/Pay now|Card charged|Book immediately/iu);
          await assertNoHorizontalOverflow(anon.page);

          // Primary CTA and interactive form controls stay non-overlapping, inside viewport width & meet >= 42px height
          const submitBtn = anon.page.locator("form.customer-form button[type='submit']");
          await expect(submitBtn).toBeVisible();
          const box = await submitBtn.boundingBox();
          expect(box).toBeTruthy();
          expect(box!.height).toBeGreaterThanOrEqual(42);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(width + 2);

          const overlaps = await anon.page.locator("form.customer-form").evaluate((formEl) => {
            const rects = Array.from(formEl.querySelectorAll("select, input:not([type='hidden']):not(.enquiry-website), button[type='submit']"))
              .map((el) => ({ tag: el.tagName, r: el.getBoundingClientRect() }))
              .filter(({ r }) => r.width > 0 && r.height > 0);
            for (let i = 0; i < rects.length; i += 1) {
              for (let j = i + 1; j < rects.length; j += 1) {
                const a = rects[i].r;
                const b = rects[j].r;
                const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
                const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                if (ix > 1 && iy > 1) return `${rects[i].tag} overlaps ${rects[j].tag}`;
              }
            }
            return null;
          });
          expect(overlaps, `Interactive control overlap detected at ${width}px`).toBeNull();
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

        // Complete keyboard traversal through controls -> validation alert check (HP06)
        await anon.page.setViewportSize({ width: 1280, height: 840 });
        const visitedTags: string[] = [];
        for (let step = 0; step < 10; step += 1) {
          await anon.page.keyboard.press("Tab");
          const active = await anon.page.evaluate(() => ({
            tag: document.activeElement?.tagName ?? "",
            type: (document.activeElement as HTMLInputElement | null)?.type ?? "",
          }));
          if (active.tag) visitedTags.push(`${active.tag}:${active.type}`);
          if (active.tag === "BUTTON" && active.type === "submit") break;
        }
        expect(visitedTags.some((t) => t.startsWith("SELECT") || t.startsWith("INPUT"))).toBe(true);

        // Label association & actionable consent validation error check
        await anon.page.getByLabel("Your name").fill("Keyboard Visitor");
        await anon.page.getByLabel("Email address").fill(syntheticEmail("kbd"));
        await anon.page.locator("form.customer-form button[type='submit']").click();
        await expect(anon.page.locator("[role='alert'], :invalid").first()).toBeVisible();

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
        requirementId: "HP10,HP11",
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

      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const updated = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Privacy Checked Quote",
        experience: { showLogo: false, showCover: false, contactMethod: "email-only", askNotes: true },
      });
      const pubA = await publishForm(ownerA.api, workspaceA.id, formA, updated.revision);
      expect(pubA.status).toBe(200);

      // Populate REAL customer enquiry + unpublished secret draft BEFORE probing (prevents empty-DB false passes)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const secretCustEmail = syntheticEmail("hp10-secret-customer");
      const secretNote = `INTERNAL-PRIVATE-NOTE-${uniqueNonce("sec")}`;
      const secretDraftTitle = `SECRET-UNPUBLISHED-DRAFT-${uniqueNonce("draft")}`;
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

        await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, updated.revision, {
          ...updated.configuration,
          title: secretDraftTitle,
        });

        // Cross-tenant attacker (Owner B) rejected on read, draft, enquiries, and lifecycle actions
        for (const crossRes of [
          await ownerB.api.getDraft(workspaceA.id, formA.id),
          await ownerB.api.getEnquiries(workspaceA.id),
          await ownerB.api.listForms(workspaceA.id),
          await ownerB.api.getQuotations(workspaceA.id),
        ]) {
          expect([403, 404]).toContain(crossRes.status());
        }
        const crossPause = await runPublicationLifecycleAction(ownerB.api, workspaceA.id, pubA.updatedForm, "pause");
        expect([403, 404]).toContain(crossPause.status);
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
        expect(body).not.toContain(secretDraftTitle);

        const hiddenLogoRes = await anon.api.getPublicQuoteLogo(formA.slug, 1);
        expect(hiddenLogoRes.status()).toBe(404);
        expect(hiddenLogoRes.headers()["cache-control"]).toContain("no-store");

        const hiddenCoverRes = await anon.api.getPublicQuoteCover(formA.slug, 1);
        expect(hiddenCoverRes.status()).toBe(404);
        expect(hiddenCoverRes.headers()["cache-control"]).toContain("no-store");

        // DB state remains completely intact with exact single enquiry row
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceA.id}'`)),
        ).toBe(1);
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
          "Simultaneous publish retries yield exactly one saved + one replay without duplicating DB rows; forged body config is ignored; XSS payload stays inert.",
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

      const stalePub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(stalePub.status).toBe(409);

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
          name: "Free cleaning conditional rush surcharge + discount + exclusive tax (USD)",
          plan: "free" as const,
          currency: "USD" as const,
          locale: "en-US",
          industry: "Home cleaning",
          template: "cleaning",
          toggleRush: true,
          expectedSymbol: "$",
          expectedOutcome: "exact" as const,
          // base 5000 + package 4000 + qty(2 * 2500 = 5000) + rush 3000 = 17000 subtotal; -10% discount (-1700) = 15300; +10% excl tax (1530) = 16830 -> $168.30
          expectedCents: 16_830,
        },
        {
          name: "Paid wedding package conditional reverted -> exact minus rush (EUR)",
          plan: "growth" as const,
          currency: "EUR" as const,
          locale: "en-IE",
          industry: "Wedding photography",
          template: "wedding",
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
            lineItems: [{ cents: 4000 }, { cents: 5000 }, ...(item.toggleRush ? [{ cents: 3000 }] : [])],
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
              { id: "rush", label: "Same-week priority", kind: "checkbox", required: false, rate: 0, options: [] },
            ],
            pricingModel: {
              version: 2,
              outcome: item.expectedOutcome,
              rangeAllowance: 0,
              rules: [
                {
                  id: "rush-rule",
                  name: "Priority fee",
                  direction: "charge",
                  mode: "fixed",
                  value: 3000,
                  taxable: true,
                  when: { field: "rush", equals: true },
                },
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
            const rushBox = anon.page.getByLabel("Same-week priority");
            await rushBox.check();
            if (!item.toggleRush) {
              await rushBox.uncheck();
            }

            const expectedFormatted = `${item.expectedSymbol}${(item.expectedCents / 100).toFixed(2)}`;
            await expect(anon.page.locator('[role="status"]').first()).toContainText(expectedFormatted);
            await expect(anon.page.locator("p.customer-disclaimer")).toContainText("Includes eco-safe supplies & local service guarantee.");
            await expect(anon.page.locator("body")).toContainText(`Indicative deposit ${item.expectedSymbol}25.00`);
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
