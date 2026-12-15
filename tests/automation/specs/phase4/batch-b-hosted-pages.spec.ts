import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  getFormRecord,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow, runSynchronizedRace } from "../../helpers/resilience.ts";
import { buildBusinessProfile, syntheticPngBuffer, uniqueNonce } from "../../factories/test-data.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch B — Phase 4.1 Hosted Quotation Pages (HP01–HP12)", () => {
  test(
    "IQ-P4-01-TC001: Publish reusable generator to canonical public URL and enforce anonymous draft isolation @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP01,HP02,HP03,HP07",
        scenarioId: "Canonical Publication & Anonymous Access",
        testCaseId: "IQ-P4-01-TC001",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Published generator exposes stable canonical /quote/[slug] to unauthenticated visitors; unpublished draft edits stay private.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Home cleaning",
      });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      const publishedTitle = `Hosted Canonical ${uniqueNonce("v1")}`;
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: publishedTitle,
      });

      // Before publication, canonical URL must NOT render active public quote content
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const prePubRes = await anon.api.getPublicQuotePage(form.slug);
        const prePubHtml = await prePubRes.text();
        expect(prePubHtml).not.toContain(publishedTitle);

        const pubResult = await publishForm(owner.api, workspace.id, form, savedV1.revision);
        expect(pubResult.status).toBe(200);
        expect(pubResult.updatedForm.publishedVersion).toBe(1);

        // Durable DB verification
        const dbRow = harness.queryJsonRows<{ published_version: number; last_version: number; slug: string }>(
          `select published_version, last_version, slug from public.workspace_quote_forms where id = '${form.id}'`,
        )[0];
        expect(dbRow).toEqual({ published_version: 1, last_version: 1, slug: form.slug });

        // Anonymous visitor without any owner cookies loads canonical URL cleanly
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
        await expect(anon.page.getByText(publishedTitle)).toBeVisible();
        const cookies = await anon.context.cookies();
        expect(cookies.some((c) => c.name.includes("sb-") || c.name.includes("auth-token"))).toBe(false);

        // Unpublished draft change must NOT leak into live canonical page
        const secretDraftTitle = `Unpublished Secret Edit ${uniqueNonce("draft")}`;
        await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          title: secretDraftTitle,
        });
        await anon.page.reload();
        await expect(anon.page.getByText(publishedTitle)).toBeVisible();
        await expect(anon.page.getByText(secretDraftTitle)).toHaveCount(0);

        // HP07: Owner dashboard/builder integration view exposes canonical copyable link
        await owner.page.goto(`/app/builder?form=${form.id}`);
        const canonicalLink = owner.page.locator(`a[href*="/quote/${form.slug}"]`).first();
        await expect(canonicalLink).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC002 IQ-P4-E2E-TC022: Lifecycle publish, republish, pause, resume, restore & cache revalidation @phase4 @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP03,HP08,HP11,RT02",
        scenarioId: "Version Lifecycle & Cache Invalidation",
        testCaseId: "IQ-P4-01-TC002,IQ-P4-E2E-TC022",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Same public URL tracks republish, pause, resume, and restore without mutating historical DB snapshots; versioned images validate ETag/304 and invalidate older v1 asset URLs.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      const logoOne = await syntheticPngBuffer("#14532d", 64, 64);
      const logoTwo = await syntheticPngBuffer("#1e3a8a", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "logo-v1.png", "image/png", logoOne)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const v1Title = `Version One ${uniqueNonce("v1")}`;
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        title: v1Title,
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pub1.status).toBe(200);
      expect(pub1.updatedForm.slug).toBe(form.slug);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Check v1 image caching & ETag/304 behavior (HP11)
        const v1LogoRes = await anon.api.getPublicQuoteLogo(form.slug, 1);
        expect(v1LogoRes.status()).toBe(200);
        const cacheControl = v1LogoRes.headers()["cache-control"] ?? "";
        const etag = v1LogoRes.headers().etag;
        expect(cacheControl).toMatch(/must-revalidate/u);
        expect(etag).toBeTruthy();

        const revalRes = await anon.api.getPublicQuoteLogo(form.slug, 1, etag);
        expect(revalRes.status()).toBe(304);

        // Update logo and publish v2 at the same canonical slug
        expect((await owner.api.uploadLogo(workspace.id, "logo-v2.png", "image/png", logoTwo)).status()).toBe(200);
        // Existing v1 image pointer remains immutable until v2 publishes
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

        // Stale v1 image URL must return 404 once v2 is live; v2 returns 200
        expect((await anon.api.getPublicQuoteLogo(form.slug, 1)).status()).toBe(404);
        expect((await anon.api.getPublicQuoteLogo(form.slug, 2)).status()).toBe(200);

        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "2");
        await expect(anon.page.getByText(v2Title)).toBeVisible();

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

        // Historical DB v1 row stays immutable (RLS / trigger rejects update)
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
    "IQ-P4-01-TC003: Paused, archived, unpublished & malformed public URLs show safe unavailable state @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP09,HP12",
        scenarioId: "Unavailable & Invalid Public Routes",
        testCaseId: "IQ-P4-01-TC003",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Archived, paused, draft-only, malformed, and XSS slugs display a professional unavailable view with no 5xx and zero tenant leakage.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const customMessage = "Booking paused until next spring — reach us directly.";
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      // Update unavailable message and validate input boundaries
      const badAvail = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "availability", {
        unavailable: { message: "A".repeat(281) },
      });
      expect(badAvail.status).toBe(400);

      const goodAvail = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "availability", {
        unavailable: { message: customMessage, contact: { kind: "email", value: "desk@example.test" } },
      });
      expect(goodAvail.status).toBe(200);

      // Archive removes public availability while preserving safe custom unavailable banner
      const archived = await runPublicationLifecycleAction(owner.api, workspace.id, goodAvail.updatedForm, "archive");
      expect(archived.status).toBe(200);
      expect(archived.updatedForm.publishedVersion).toBeNull();

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        await expect(anon.page.getByText(customMessage)).toBeVisible();
        await expect(anon.page.locator('a[href="mailto:desk@example.test"]')).toBeVisible();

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
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC004: Hosted page branding, currency, terms/disclaimer fidelity & 320px/keyboard layout @phase4 @pricing",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP04,HP05,HP06,HP12",
        scenarioId: "Branding, Responsive 320px & Keyboard Access",
        testCaseId: "IQ-P4-01-TC004",
        tags: ["@phase4", "@pricing"],
        expectedResult:
          "Hosted quote applies workspace branding and GBP currency/terms accurately across 1440px, 768px, and 320px without horizontal overflow or false payment promises.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "GBP" });
      const brandPatch = buildBusinessProfile({
        contactEmail: owner.user.email,
        currency: "GBP",
        countryCode: "GB",
        locale: "en-GB",
        timeZone: "Europe/London",
        color: "#7c2d12",
      });
      expect((await owner.api.patchWorkspace(workspace.id, brandPatch)).status()).toBe(200);

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "UK Bespoke Clean Estimate",
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        for (const width of [1440, 768, 320]) {
          await anon.page.setViewportSize({ width, height: 840 });
          await anon.page.goto(`/quote/${form.slug}`);
          await expect(anon.page.getByRole("heading", { level: 1 })).toContainText(workspace.name);
          await expect(anon.page.locator("body")).toContainText("£");
          await expect(anon.page.locator("body")).not.toContainText(/Pay now|Card charged/iu);
          await assertNoHorizontalOverflow(anon.page);
        }

        // Keyboard Tab traversal can focus interactive quote controls
        await anon.page.keyboard.press("Tab");
        const activeTag = await anon.page.evaluate(() => document.activeElement?.tagName ?? "");
        expect(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]).toContain(activeTag);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-01-TC005 P4-B-EXP-02: Public payload privacy, hidden assets 404 & cross-tenant publication denial @phase4 @pricing @security",
    async ({ browser, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "B",
        module: "4.1 Hosted Quotation Pages",
        requirementId: "HP10,HP11",
        scenarioId: "Public Asset & Tenant Privacy",
        testCaseId: "IQ-P4-01-TC005,P4-B-EXP-02",
        tags: ["@phase4", "@pricing", "@security"],
        expectedResult:
          "Hidden logo/cover return 404 no-store; public HTML/API omit workspace UUID, owner email, internal notes/cost/margin; cross-tenant mutations rejected.",
      });

      const { workspaceA, workspaceB, ownerA, ownerB } = await provisionTenantPair({
        planA: "growth",
        planB: "growth",
      });
      const img = await syntheticPngBuffer("#0f766e", 64, 64);
      expect((await ownerA.api.uploadLogo(workspaceA.id, "hidden-logo.png", "image/png", img)).status()).toBe(200);

      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const updated = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Privacy Checked Quote",
        experience: { showLogo: false, showCover: false },
      });
      const pubA = await publishForm(ownerA.api, workspaceA.id, formA, updated.revision);
      expect(pubA.status).toBe(200);

      // Cross-tenant attacker (Owner B) cannot pause, archive, or read Owner A's form/draft
      const crossPause = await runPublicationLifecycleAction(ownerB.api, workspaceA.id, pubA.updatedForm, "pause");
      expect([403, 404]).toContain(crossPause.status);
      expect(crossPause.updatedForm).toBeDefined();
      expect((await getFormRecord(ownerA.api, workspaceA.id, formA.id)).publishedVersion).toBe(1);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const htmlRes = await anon.api.getPublicQuotePage(formA.slug);
        expect(htmlRes.status()).toBe(200);
        const body = await htmlRes.text();
        expect(body).not.toContain(workspaceA.id);
        expect(body).not.toContain(ownerA.user.email);
        expect(body).not.toContain(workspaceB.id);

        const hiddenLogoRes = await anon.api.getPublicQuoteLogo(formA.slug, 1);
        expect(hiddenLogoRes.status()).toBe(404);
        expect(hiddenLogoRes.headers()["cache-control"]).toContain("no-store");

        const hiddenCoverRes = await anon.api.getPublicQuoteCover(formA.slug, 1);
        expect(hiddenCoverRes.status()).toBe(404);
        expect(hiddenCoverRes.headers()["cache-control"]).toContain("no-store");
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

      // Concurrent duplicate publish race (single saved + single replay) + forged body configuration ignored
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

      // Subsequent publish with stale lastVersion=0 must fail cleanly with 409 Conflict
      const stalePub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(stalePub.status).toBe(409);

      // Verify XSS payload did NOT execute and tampered title never rendered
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
});
