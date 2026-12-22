import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

const VIEWPORT_MATRIX = [
  { name: "mobile-320", width: 320, height: 780 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

test.describe("Batch I — Phase 4.15 Cross-Browser, Accessibility, Dependency & Residual Risk Review (SP19–SP24)", () => {
  test(
    "IQ-P4-15-TC005: Cross-viewport (320/390/768/1440px) responsive layout, keyboard focus navigation & friendly non-leaking failures @phase4 @compatibility @a11y",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security & Performance",
        requirementId: "SP19,SP22,SP23",
        scenarioId: "Cross-Browser Compatibility, Keyboard A11y & Friendly Errors",
        testCaseId: "IQ-P4-15-TC005",
        tags: ["@phase4", "@compatibility", "@a11y"],
        expectedResult:
          "Hosted quote, private customer quotation, leads, and analytics render with zero horizontal overflow at 320/390/768/1440px; keyboard Tab moves visible focus into interactive form controls; broken links render human-friendly copy without internal stack traces.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const configured = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        conditions: { version: 1, rules: [] },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, configured.revision)).status).toBe(200);
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, { currency: "USD" });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const publicPage = new PublicQuotePage(anon.page);
        await publicPage.gotoHosted(form.slug);

        await expect(publicPage.continueButton).toBeVisible();
        for (const vp of VIEWPORT_MATRIX) {
          await anon.page.setViewportSize({ width: vp.width, height: vp.height });
          await assertNoHorizontalOverflow(anon.page);
        }

        await anon.page.setViewportSize({ width: 320, height: 780 });
        await anon.page.getByLabel("Rooms").fill("2");
        await publicPage.continueButton.focus();
        await anon.page.keyboard.press("Enter");
        await expect(anon.page.getByRole("heading", { name: "Where should we send your quotation?" })).toBeFocused();
        await anon.page.keyboard.press("Tab");
        await expect(publicPage.nameInput).toBeFocused();
        await assertNoHorizontalOverflow(anon.page);

        // Private customer quotation view across mobile/desktop + friendly unavailable token state
        const customerPage = new CustomerConversionPage(anon.page);
        await customerPage.gotoQuotation(issued.token);
        await expect(customerPage.acceptButton).toBeVisible();
        for (const vp of VIEWPORT_MATRIX) {
          await anon.page.setViewportSize({ width: vp.width, height: vp.height });
          await assertNoHorizontalOverflow(anon.page);
        }

        await customerPage.gotoQuotation("nonexistent-friendly-token-000");
        await expect(anon.page.getByRole("status").filter({ hasText: "This quotation link is unavailable" })).toBeVisible();
        const friendlyText = await anon.page.locator("body").innerText();
        expect(friendlyText).not.toMatch(/TypeError|ReferenceError|ECONNREFUSED|supabase/iu);
      } finally {
        await anon.context.close();
      }

      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      await leadsPage.gotoLeads();
      await expect(leadsPage.leadsHeading).toBeVisible();
      for (const vp of VIEWPORT_MATRIX) {
        await owner.page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(owner.page);
      }

      const analyticsPage = new NotificationsAnalyticsPage(owner.page);
      await analyticsPage.gotoAnalytics();
      await expect(analyticsPage.analyticsHeading).toBeVisible();
      for (const vp of VIEWPORT_MATRIX) {
        await owner.page.setViewportSize({ width: vp.width, height: vp.height });
        await assertNoHorizontalOverflow(owner.page);
      }

      testInfo.annotations.push({
        type: "partial",
        description:
          "SP19/SP23 (Partial / DEF-02): Headless Chromium/Firefox/WebKit viewport & keyboard DOM checks exclude physical mobile device ergonomics and native assistive screen readers (NVDA/JAWS/VoiceOver).",
      });
    },
  );

  test(
    "IQ-P4-15-TC006: Runtime dependency provenance and tracker denylist and DEF-01..DEF-10 residual risk register @phase4 @security @compatibility",
    async ({ qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security & Performance",
        requirementId: "SP20,SP21,SP22,SP24",
        scenarioId: "Dependency Audit, Zero Third-Party Trackers & Residual Risk Governance",
        testCaseId: "IQ-P4-15-TC006",
        tags: ["@phase4", "@security", "@compatibility"],
        expectedResult:
          "package.json contains no banned third-party marketing/analytics trackers or unapproved network telemetry SDKs; traceability ledger explicitly retains DEF-01..DEF-10 and UNRESOLVED-TSC-NEXT-TYPES.",
      });

      const pkgPath = resolve(qaEnv.repoRoot, "package.json");
      expect(existsSync(pkgPath)).toBe(true);
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const allDeps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });

      // Ensure no third-party advertising/tracking SDKs entered production bundle (SP21)
      const bannedTrackingPackages = [
        "posthog-js",
        "mixpanel-browser",
        "@segment/analytics-next",
        "react-ga4",
        "@amplitude/analytics-browser",
        "@sentry/nextjs",
      ];
      for (const tracker of bannedTrackingPackages) {
        expect(allDeps, `Unexpected telemetry/tracker dependency ${tracker} found`).not.toContain(tracker);
      }

      const lock = JSON.parse(readFileSync(resolve(qaEnv.repoRoot, "package-lock.json"), "utf8")) as {
        packages: Record<string, { version?: string; license?: string; resolved?: string; integrity?: string }>;
      };
      const runtime = Object.keys(pkg.dependencies ?? {});
      expect(runtime.length).toBeGreaterThan(0);
      const inventory = runtime.map((name) => {
        const packagePath = `node_modules/${name}`;
        const pinned = lock.packages[packagePath];
        expect(pinned?.license, `${name} requires declared runtime licence metadata`).toMatch(/\S/u);
        expect(pinned?.resolved, `${name} requires a pinned HTTPS source`).toMatch(/^https:\/\//u);
        expect(pinned?.integrity, `${name} requires integrity metadata`).toMatch(/^sha(?:256|384|512)-/u);
        const installed = JSON.parse(readFileSync(resolve(qaEnv.repoRoot, packagePath, "package.json"), "utf8")) as {
          version?: string; license?: string;
        };
        expect(installed.version, name).toBe(pinned.version);
        expect(installed.license, name).toBe(pinned.license);
        return { name, version: pinned.version, license: pinned.license };
      });
      await testInfo.attach("direct-runtime-dependency-inventory", {
        contentType: "application/json", body: JSON.stringify(inventory),
      });
      testInfo.annotations.push({
        type: "partial",
        description: "SP20 needs a current vulnerability advisory report and a transitive licence review. Manifest comparisons do not establish either.",
      });

      // Verify residual risk register preserves DEF-01..DEF-10 accurately (SP24)
      const traceability = JSON.parse(
        readFileSync(resolve(qaEnv.repoRoot, "tests/automation/traceability/phase4-traceability.json"), "utf8"),
      ) as {
        releaseGates: Array<{ id: string }>;
        unresolvedValidationItems?: Array<{ id: string }>;
      };
      expect(traceability.releaseGates.map((g) => g.id)).toEqual([
        "DEF-01",
        "DEF-02",
        "DEF-03",
        "DEF-04",
        "DEF-05",
        "DEF-06",
        "DEF-07",
        "DEF-08",
        "DEF-09",
        "DEF-10",
      ]);
      expect(traceability.unresolvedValidationItems?.some((u) => u.id === "UNRESOLVED-TSC-NEXT-TYPES")).toBe(true);
    },
  );
});
