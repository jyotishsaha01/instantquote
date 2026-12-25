import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { observeSubmission } from "../../helpers/submission-observation.ts";
import { observeWebsitePlatformDetection } from "../../helpers/wizard-observation.ts";
import { buildBusinessProfile, buildWebsiteIntegrationPayload, syntheticEmail, uniqueNonce } from "../../factories/test-data.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

import { allowChromiumLocalWidgetNetwork, buildHostHtml, openConnectedWidgetHost, widgetTransport } from "../../helpers/phase4-widget-host.ts";

const EMBED_AD_PATTERN =
  /(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google|adnxs\.com|adsafeprotected\.com|amazon-adsystem\.com|taboola\.com|outbrain\.com|criteo\.|pubmatic\.com|rubiconproject\.com|openx\.net|\/ads\/|\/adserver)/iu;

async function assertNoEmbedAds(target: import("@playwright/test").FrameLocator) {
  await expect(target.locator('[aria-label="Advertisement"], [data-ad], [data-ad-slot], ins.adsbygoogle, [id*="google_ads"], [class*="ad-banner"]')).toHaveCount(0);
  const externalEmbedAssets = await target.locator("body").evaluate((_body, adPatternSource) => {
    const adPattern = new RegExp(adPatternSource, "iu");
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
    };
  }, EMBED_AD_PATTERN.source);
  expect(externalEmbedAssets.adScripts).toEqual([]);
  expect(externalEmbedAssets.adFrames).toEqual([]);
}

test.describe("Batch C — Phase 4.3 Website Integration & Phase 4.4 Popup Widget (IE01–IE70, PW01–PW22)", () => {
  test(
    "IQ-P4-03-TC001 IQ-P4-03-TC007: Two-choice website integration flow, interruption recovery & mobile responsiveness @phase4 @integration",
    async ({ provisionWorkspaceWithPlan, harness, qaEnv }, testInfo) => {
      test.setTimeout(75_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration",
        requirementId: "IE01,IE02,IE09,IE10,IE14,IE15,IE23,IE24,IE29,IE33,IE36,IE37,IE43,IE44,IE45,IE49,IE50,IE51,IE52,IE58,IE59,IE60,IE61,IE62,IE63,IE64,IE65,IE66,IE67,IE70",
        scenarioId: "Post-Publication Two-Choice Wizard & Interrupted Recovery",
        testCaseId: "IQ-P4-03-TC001,IQ-P4-03-TC007",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Wizard offers hosted link vs website installation, persists step progress across reload/interruption, and renders cleanly at 320px/390px/1440px.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const integrationPage = new WebsiteIntegrationPage(owner.page);
      const stage = owner.page.locator(".integration-stage").filter({ has: integrationPage.heading });
      const recognizedSite = "https://detected-wizard.example.com/";
      const unknownSite = "https://unknown-wizard.example.com/";
      const scannerPath = new URL("../../../../src/server/website-scan.ts", import.meta.url);
      const { platformFromPage } = await import(scannerPath.href) as {
        platformFromPage: (page: { headers: Record<string, string>; html: string }) => string;
      };
      const detectionFixtures = new Map([
        [recognizedSite, {
          html: '<meta name="generator" content="WordPress">',
          expected: "wordpress",
          reachable: true,
        }],
        [unknownSite, {
          html: '<main><h1>Independent repair studio</h1></main>',
          expected: "unknown",
          reachable: true,
        }],
      ]);
      expect(platformFromPage({
        headers: {}, html: '<link href="/wp-content/themes/base/style.css"><script src="/wp-content/plugins/elementor/engine.js"></script>',
      })).toBe("elementor");
      const detections: string[] = [];
      await owner.page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: async (value: string) => { document.documentElement.dataset.qaClipboard = value; } },
        });
      });
      const endpoint = `**/api/workspaces/${workspace.id}/website-integrations`;
      await owner.page.route(endpoint, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const input = route.request().postDataJSON();
        if (input.action !== "detect") return route.fallback();
        detections.push(input.website);
        const fixture = detectionFixtures.get(input.website);
        if (!fixture) throw new Error("Unexpected detection fixture");
        const platform = platformFromPage({ headers: {}, html: fixture.html });
        expect(platform).toBe(fixture.expected);
        await route.fulfill({ json: { platform, reachable: fixture.reachable, website: input.website } });
      });
      await owner.page.setViewportSize({ width: 320, height: 840 });
      const startWebsiteSetup = async () => {
        await integrationPage.goto({ form: form.id });
        await expect(integrationPage.heading).toHaveText("Your quotation is live!");
        await expect(stage.getByRole("button", { name: /Share my quotation directly/u })).toBeVisible();
        await stage.getByRole("button", { name: /Connect my website/u }).click();
        await expect(stage.getByRole("radio")).toHaveCount(2);
        await expect(stage.getByRole("radio", { name: /Add a quotation button/u })).toBeChecked();
        await stage.getByRole("radio", { name: /Display inside my website/u }).check();
        await stage.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("What's your website address?");
        await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      };

      await startWebsiteSetup();
      const address = stage.getByLabel("Website address");
      await address.fill("not a valid website");
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(stage.getByRole("alert")).toContainText("Enter a public website address");
      expect(detections).toEqual([]);
      await address.fill(recognizedSite);
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("WordPress identified");
      await expect(stage.getByText("Your website appears to use this platform.")).toBeVisible();
      await stage.getByRole("button", { name: "That’s not correct", exact: true }).click();
      await stage.getByLabel("Website platform").selectOption("wix");
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Display your quotation on Wix");
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByRole("button", { name: "Preview my quotation", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Where should your quotation appear?");
      await expect(stage.getByText("This shows your published quotation. Check its position and size in your website editor before publishing.")).toBeVisible();
      const preview = stage.locator('iframe[title="Published quotation placement preview"]');
      await expect(preview).toHaveAttribute("src", `/embed/${form.slug}?placement=preview`);
      await expect(preview.contentFrame().getByRole("heading", { level: 1 })).toBeVisible();
      await expect(stage.getByText("You're all set!", { exact: true })).toHaveCount(0);
      await stage.getByRole("button", { name: "Save and finish later" }).click();
      await expect(integrationPage.heading).toHaveText("Website setup saved");

      for (const width of [320, 390, 1440]) {
        await owner.page.setViewportSize({ width, height: 840 });
        await integrationPage.goto({ form: form.id });
        const saved = integrationPage.installationsSection.getByRole("listitem").filter({ hasText: new URL(recognizedSite).hostname });
        await saved.getByRole("button", { name: "Resume", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Display your quotation on Wix");
        await assertNoHorizontalOverflow(owner.page);
      }
      const persisted = await owner.api.getWebsiteIntegrations(workspace.id, form.id);
      expect(persisted.status()).toBe(200);
      expect(await persisted.json()).toMatchObject([{ website: recognizedSite, platform: "wix", step: "install", method: "inline" }]);

      await startWebsiteSetup();
      await address.fill(unknownSite);
      const continueUnknown = () => stage.getByRole("button", { name: "Continue", exact: true }).click();
      const expectUnknownFallback = () => expect(integrationPage.heading).toHaveText("We couldn't identify your website platform");
      if (process.env.QA_WIDGET_DIAGNOSTIC === "1") {
        await test.step("wizard unknown platform detection", () => observeWebsitePlatformDetection(
          owner.page, `/api/workspaces/${workspace.id}/website-integrations`, unknownSite, testInfo,
          continueUnknown, expectUnknownFallback,
        ));
      } else {
        await continueUnknown();
        await expectUnknownFallback();
      }
      const platform = stage.getByLabel("Website platform");
      await expect(platform).toHaveValue("unknown");
      await expect(platform.getByRole("option", { name: "I'm not sure", exact: true })).toHaveAttribute("value", "unknown");
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Let's get you started");
      const iframeCode = stage.getByLabel("Iframe example");
      await expect(iframeCode).toBeHidden();
      await expect(stage.getByRole("button", { name: "Add a website button instead" })).toBeVisible();
      await expect(stage.getByRole("button", { name: "Share my quotation directly" })).toBeVisible();
      await stage.getByText("Advanced HTML embed", { exact: true }).click();
      await expect(iframeCode).toHaveValue(new RegExp(`<iframe src="[^"]+/embed/${form.slug}"`, "u"));
      await stage.getByRole("button", { name: "Copy embed code" }).click();
      await expect(owner.page.locator("html")).toHaveAttribute("data-qa-clipboard", await iframeCode.inputValue());
      await stage.getByText("Advanced HTML embed", { exact: true }).click();
      await expect(iframeCode).toBeHidden();
      await stage.getByRole("button", { name: "Add a website button instead" }).click();
      await expect(integrationPage.heading).toHaveText("Add your quotation button");
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByRole("button", { name: "Copy link", exact: true }).click();
      const buttonUrl = new URL(`/quote/${form.slug}?via=button`, qaEnv.baseURL).href;
      await expect(owner.page.locator("html")).toHaveAttribute("data-qa-clipboard", buttonUrl);
      await expect(stage.getByRole("status").filter({ hasText: "Public link copied." })).toBeVisible();
      await expect(stage.getByRole("button", { name: "Verify installation" })).toBeVisible();
      const hosted = await owner.context.request.get(buttonUrl);
      expect(hosted.status()).toBe(200);
      expect(await hosted.text()).toContain('data-published-version="1"');
      expect(detections).toEqual([recognizedSite, unknownSite]);

      const verifyResult = owner.page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith("/website-integrations")
        && response.request().method() === "POST"
        && response.request().postDataJSON()?.action === "verify");
      await stage.getByRole("button", { name: "Verify installation", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Verify your installation");
      const verification = await verifyResult;
      expect(verification.status()).toBe(200);
      const report = await verification.json() as { id: string; checked_at: string; checks: Record<string, unknown> };
      expect(report.checks).toMatchObject({ publication: "pass", website: "unverified", placement: "unverified" });
      for (const [label, state] of [
        ["Website reachable", "unverified"], ["Quotation detected", "unverified"],
        ["Correct published configuration", "pass"],
      ]) {
        await expect(stage.locator(".integration-checks li").filter({ hasText: label }).locator("strong"))
          .toHaveAttribute("data-state", state);
      }
      await expect(stage.getByText("You're all set!", { exact: true })).toHaveCount(0);
      const savedVerification = harness.queryJsonRows<{ checked_at: string }>(`
        select id, checks, checked_at::text as checked_at from public.workspace_website_integrations
        where workspace_id = '${workspace.id}' and form_id = '${form.id}' and id = '${report.id}'
      `);
      expect(savedVerification).toEqual([{
        id: report.id, checks: report.checks, checked_at: expect.any(String),
      }]);
      expect(Date.parse(savedVerification[0].checked_at)).toBe(Date.parse(report.checked_at));
    },
  );

  test(
    "IQ-P4-03-TC002 IQ-P4-03-TC004: Website button setup, Wix/Shopify/Squarespace/Webflow/unknown fallback & address bounds @phase4 @integration",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration",
        requirementId: "IE03,IE26,IE30,IE32,IE37,IE38,IE48,IE50,IE54,IE63,IE64,IE65,IE66,IE67,IE69",
        scenarioId: "Button Method, Supported Platforms & Address Normalization",
        testCaseId: "IQ-P4-03-TC002,IQ-P4-03-TC004,IQ-P4-03-TC005",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Supported platforms (button, wix, shopify, squarespace, webflow, unknown) save tailored instructions cleanly; reserved/invalid URLs are rejected 400; ?via=button opens hosted quote.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const detectorModule = new URL("../../../../src/server/website-scan.ts", import.meta.url);
      const { platformFromPage } = await import(detectorModule.href);
      const evidence = [
        { html: '<meta name="generator" content="WordPress 6.8">', expected: "wordpress" },
        { html: '<link href="/wp-content/plugins/elementor/style.css">', expected: "elementor" },
        { html: '<img src="https://static.wixstatic.com/logo.png">', expected: "wix" },
        { html: '<link href="https://cdn.shopify.com/theme.css">', expected: "shopify" },
        { html: '<div data-squarespace="site"></div>', expected: "squarespace" },
        { html: '<html data-wf-site="studio"></html>', expected: "webflow" },
        { html: '<title>WordPress, Wix and other site builders compared</title>', expected: "unknown" },
      ];
      for (const { html, expected } of evidence) expect(platformFromPage({ headers: {}, html })).toBe(expected);

      const platformFixtures: Array<{
        platform: "elementor" | "wix" | "shopify" | "squarespace" | "webflow" | "unknown";
        method: "inline" | "button";
        host: string;
        expectedHeading: string;
        expectedText: RegExp;
      }> = [
        {
          platform: "elementor",
          method: "inline",
          host: `elementor-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Install InstantQuote",
          expectedText: /One plugin for the WordPress block editor and Elementor/iu,
        },
        {
          platform: "wix",
          method: "inline",
          host: `wix-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Display your quotation on Wix",
          expectedText: /Add Elements.*Embed a site/isu,
        },
        {
          platform: "shopify",
          method: "button",
          host: `shopify-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Add your quotation button",
          expectedText: /Get a Quote/iu,
        },
        {
          platform: "squarespace",
          method: "button",
          host: `squarespace-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Add your quotation button",
          expectedText: /Open your website editor/iu,
        },
        {
          platform: "webflow",
          method: "button",
          host: `webflow-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Add your quotation button",
          expectedText: /Attach your quotation link and publish the page/iu,
        },
        {
          platform: "unknown",
          method: "button",
          host: `unknown-${uniqueNonce("site")}.example.com`,
          expectedHeading: "Add your quotation button",
          expectedText: /Your quotation link/iu,
        },
      ];

      for (const pf of platformFixtures) {
        const res = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method: pf.method,
            platform: pf.platform,
            step: "install",
            website: `https://${pf.host}`,
          }),
        );
        expect([200, 201]).toContain(res.status());
      }

      // IE03: Verify plain-language tailored UI instructions (and zero exposed code) across Elementor, Wix, Shopify, Squarespace, Webflow & Unknown
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      const stage = owner.page.locator(".integration-stage").filter({ has: integrationPage.heading });
      for (const pf of platformFixtures) {
        await integrationPage.goto({ form: form.id });
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: pf.host }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText(pf.expectedHeading);
        await expect(stage).toContainText(pf.expectedText);
        await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
        if (pf.platform === "elementor") {
          await expect(stage).toContainText("Use a desktop editor if your mobile editor can’t place or publish the widget.");
        } else if (pf.platform === "wix") {
          await expect(stage).toContainText("Adjust the element height in your desktop and mobile layouts.");
        } else {
          await expect(stage.locator("ol.integration-steps li")).toHaveCount(4);
        }
      }

      // Invalid/unsupported/reserved URLs fail validation cleanly (400)
      for (const badSite of ["not a url", "http://localhost:3000", "https://bad.internal", "ftp://files.example.com"]) {
        const badRes = await owner.api.postWebsiteIntegration(workspace.id, {
          form: form.id,
          action: "save",
          method: "button",
          platform: "unknown",
          step: "platform",
          website: badSite,
        });
        expect(badRes.status()).toBe(400);
      }

      // Button destination `/quote/[slug]?via=button` opens hosted page anonymously
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const res = await anon.api.getPublicQuotePage(form.slug, "button");
        expect(res.status()).toBe(200);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-03-TC003 IQ-P4-03-TC011: Shared WordPress/Elementor connector approve, connect, expiration, decline & disconnect @phase4 @integration",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration",
        requirementId: "IE03,IE25,IE26,IE27,IE30,IE35,IE38,IE39,IE40,IE41,IE42,IE43,IE44",
        scenarioId: "WordPress & Elementor Shared Connector Lifecycle",
        testCaseId: "IQ-P4-03-TC003,IQ-P4-03-TC011",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Shared WordPress/Elementor installation approves one-time SHA-256 challenge, exchanges verifier once, blocks expired/replayed/cross-origin widget reads, and leaves IE39/IE42 as external/deferred.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const wpSite = "https://eleanor-wp.example.com";
      const createRes = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, {
          action: "save",
          method: "inline",
          platform: "wordpress",
          step: "install",
          website: wpSite,
        }),
      );
      expect(createRes.status()).toBe(201);
      const inst = (await createRes.json()) as { id: string };

      const verifier = randomBytes(32).toString("hex");
      const challenge = createHash("sha256").update(verifier).digest("hex");

      // Approve connection challenge (requires HTTPS + exact matching saved site)
      const httpAuth = await owner.api.postWebsiteIntegration(workspace.id, {
        form: form.id,
        id: inst.id,
        action: "authorize",
        website: "http://eleanor-wp.example.com",
        challenge,
      });
      expect(httpAuth.status()).toBe(400);

      const approveRes = await owner.api.postWebsiteIntegration(workspace.id, {
        form: form.id,
        id: inst.id,
        action: "authorize",
        website: `${wpSite}/`,
        challenge,
      });
      expect(approveRes.status()).toBe(200);

      // WordPress plugin completes connection exchange anonymously with verifier
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const connectRes = await anon.api.verifyWordPressConnection({ website: wpSite, verifier });
        expect(connectRes.status()).toBe(200);
        expect(await connectRes.json()).toMatchObject({ installation: inst.id, slug: form.slug });
        await expect.poll(async () => {
          const response = await owner.api.getWebsiteIntegrations(workspace.id, form.id);
          expect(response.status()).toBe(200);
          const record = (await response.json()).find((entry: { id: string }) => entry.id === inst.id);
          return record?.checked_at && {
            step: record.step,
            version: record.checks?.verifiedVersion,
            website: record.checks?.website,
            placement: record.checks?.placement,
          };
        }, { timeout: 15_000 }).toEqual({ step: "verify", version: 1, website: "unverified", placement: "unverified" });

        // Replay with same verifier must fail cleanly (single-use proof consumed on connect)
        const replayRes = await anon.api.verifyWordPressConnection({ website: wpSite, verifier });
        expect(replayRes.status()).toBe(404);

        // Widget config endpoint allows matching Origin, denies wrong Origin with 404
        const widgetOk = await anon.api.getPublicWidget(inst.id, undefined, { Origin: wpSite });
        expect(widgetOk.status()).toBe(200);

        const widgetWrongOrigin = await anon.api.getPublicWidget(inst.id, undefined, {
          Origin: "https://evil-attacker.example.com",
        });
        expect(widgetWrongOrigin.status()).toBe(404);

        // Once connected, changing website/method in-place is denied 409 ("Add a new installation...")
        const mutateConnected = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            id: inst.id,
            action: "save",
            method: "button",
            platform: "wix",
            step: "install",
            website: "https://other.example.com",
          }),
        );
        expect(mutateConnected.status()).toBe(409);

        // Test expired authorization challenge (simulate > 5 min DB expiration on second installation)
        const expCreate = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method: "inline",
            platform: "elementor",
            step: "install",
            website: "https://expired-wp.example.com",
          }),
        );
        const expInst = (await expCreate.json()) as { id: string };
        const expVerifier = randomBytes(32).toString("hex");
        const expChallenge = createHash("sha256").update(expVerifier).digest("hex");
        expect(
          (
            await owner.api.postWebsiteIntegration(workspace.id, {
              form: form.id,
              id: expInst.id,
              action: "authorize",
              website: "https://expired-wp.example.com/",
              challenge: expChallenge,
            })
          ).status(),
        ).toBe(200);
        harness.queryScalar(
          `update public.workspace_website_integrations set connection_expires_at = now() - interval '10 minutes' where id = '${expInst.id}';`,
        );
        const expiredExchange = await anon.api.verifyWordPressConnection({
          website: "https://expired-wp.example.com",
          verifier: expVerifier,
        });
        expect(expiredExchange.status()).toBe(404);

        // Remove/disconnect connected installation revokes widget endpoint
        const removeRes = await owner.api.postWebsiteIntegration(workspace.id, {
          form: form.id,
          id: inst.id,
          action: "remove",
        });
        expect(removeRes.status()).toBe(200);
        const afterRemoveWidget = await anon.api.getPublicWidget(inst.id, undefined, { Origin: wpSite });
        expect(afterRemoveWidget.status()).toBe(404);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-03-TC006 IQ-P4-03-TC008 IQ-P4-04-TC001..004: Inline/popup widget switching, customization, multi-widget host isolation & keyboard focus @phase4 @integration",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.4 Popup Widget & Multi-Widget Embed",
        requirementId: "IE04,IE05,IE06,IE07,IE08,IE11,IE12,IE13,IE16,IE17,IE18,IE19,IE20,IE21,IE22,IE28,IE31,IE46,IE53,IE54,IE55,IE56,IE57,PW01,PW02,PW03,PW04,PW05,PW06,PW07,PW08,PW09,PW10,PW11,PW12,PW13,PW14,PW15,PW16,PW17,PW18,PW19,PW20,PW21,PW22,ES02,ES17,BA06",
        scenarioId: "Inline <-> Popup Switching, Floating Button & Isolated Multi-Widget Rendering",
        testCaseId: "IQ-P4-03-TC006,IQ-P4-03-TC008,IQ-P4-04-TC001,IQ-P4-04-TC002,IQ-P4-04-TC003,IQ-P4-04-TC004",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Same connector switches inline <-> popup; button validation enforces <=40 chars/hex; two coexisting host widgets operate independently without parent CSS bleed; popup opens only on click, retains selections on close, restores focus on Escape, and offers hosted fallback on frame block.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "starter",
        currency: "USD", market: "US",
        industry: "Wedding photography",
      });
      const formA = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draftA = await readDraft(owner.api, workspace.id, formA.id);
      const savedA = await saveDraftPatch(owner.api, workspace.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Eleanor Popup Widget Quote",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "coverage", label: "Coverage units", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pubA = await publishForm(owner.api, workspace.id, formA, savedA.revision);
      expect(pubA.status).toBe(200);

      const formB = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftB = await readDraft(owner.api, workspace.id, formB.id);
      const savedB = await saveDraftPatch(owner.api, workspace.id, formB.id, draftB.revision, {
        ...draftB.configuration, currencyOverride: "USD", fields: [], conditions: undefined, pricingModel: undefined,
        pricing: { base: 9000, minimum: 0, surcharge: 0, discount: 0 },
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
      });
      const pubB = await publishForm(owner.api, workspace.id, formB, savedB.revision);
      expect(pubB.status).toBe(200);

      const hostOrigin = "https://eleanor-host.example.com";
      const anon = await openAnonymousSession(browser, qaEnv.baseURL, {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      });
      await allowChromiumLocalWidgetNetwork(anon.context, hostOrigin);
      const widgetOrigin = await widgetTransport(anon.page, qaEnv.baseURL);

      const connectWp = async (formId: string) => {
        const res = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(formId, {
            action: "save",
            method: "inline",
            platform: "wordpress",
            step: "install",
            website: hostOrigin,
          }),
        );
        expect(res.status()).toBe(201);
        const rec = (await res.json()) as { id: string };
        const verifier = randomBytes(32).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        const approval = await owner.api.postWebsiteIntegration(workspace.id, {
          form: formId,
          id: rec.id,
          action: "authorize",
          website: `${hostOrigin}/`,
          challenge,
        });
        expect(approval.status()).toBe(200);
        expect((await anon.api.verifyWordPressConnection({ website: hostOrigin, verifier })).status()).toBe(200);
        return rec.id;
      };

      try {
        const widgetPopupId = await connectWp(formA.id);
        const widgetInlineId = await connectWp(formB.id);

        // Button validation boundaries: reject label > 40 chars or invalid hex color
        const badPopup = await owner.api.postWebsiteIntegration(workspace.id, {
          form: formA.id,
          id: widgetPopupId,
          action: "widget",
          mode: "popup",
          settings: { label: "X".repeat(41), color: "#123", position: "right", style: "both", floating: true },
        });
        expect(badPopup.status()).toBe(400);

        const integrationPage = new WebsiteIntegrationPage(owner.page);
        await integrationPage.goto({ form: formA.id });
        await integrationPage.installationsSection.getByRole("listitem")
          .filter({ hasText: new URL(hostOrigin).hostname })
          .filter({ hasText: "Inline quotation" }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText("Verify your installation");
        await owner.page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Install InstantQuote");
        const stage = owner.page.locator(".integration-stage").filter({ has: integrationPage.heading });
        await stage.locator("details.integration-advanced summary").click();
        const customizer = stage.locator(".integration-popup-settings");
        await customizer.getByRole("radio", { name: "Popup", exact: true }).check();
        await expect(customizer.getByLabel("Button text")).toBeHidden();
        await customizer.getByText("Customize your quotation button", { exact: true }).click();
        const brand = customizer.getByRole("radio", { name: "Brand", exact: true });
        await expect(brand).toBeChecked();
        const brandColour = await brand.locator("..").locator("span").evaluate((element) => getComputedStyle(element).backgroundColor);
        const preview = customizer.locator('iframe[title="Live quotation popup preview"]');
        await expect(preview).toHaveAttribute("data-device", "desktop");
        const desktopWidth = (await preview.boundingBox())!.width;
        const previewLauncher = preview.contentFrame().locator("[data-instantquote-widget] > .iq-widget-launch").first();
        await expect(previewLauncher).toHaveAttribute("aria-label", "Get a Quote");
        const previewColour = await previewLauncher.evaluate((element) => {
          const swatch = document.createElement("span");
          swatch.style.color = (element as HTMLElement).style.getPropertyValue("--iq-launch-bg");
          document.body.append(swatch);
          const colour = getComputedStyle(swatch).color;
          swatch.remove();
          return colour;
        });
        expect(previewColour).toBe(brandColour);

        await customizer.getByLabel("Button text").fill("Check availability");
        await customizer.getByRole("radio", { name: "Teal", exact: true }).check();
        await customizer.getByLabel("Show a floating quotation button").check();
        await customizer.getByRole("radio", { name: "Bottom left", exact: true }).check();
        await customizer.getByRole("button", { name: "Mobile" }).click();
        await expect(preview).toHaveAttribute("data-device", "mobile");
        await expect.poll(async () => (await preview.boundingBox())!.width).toBeLessThan(desktopWidth);
        const floatingPreview = preview.contentFrame().locator(".iq-floating-launch");
        await expect(floatingPreview).toHaveAccessibleName("Check availability");
        await expect(floatingPreview).toHaveAttribute("data-position", "left");
        await expect(floatingPreview).toHaveCSS("background-color", "rgb(13, 148, 136)");
        await customizer.getByRole("button", { name: "Desktop" }).click();
        await expect(preview).toHaveAttribute("data-device", "desktop");
        await expect(floatingPreview).toHaveAccessibleName("Check availability");
        await customizer.getByRole("button", { name: "Save display" }).click();
        await expect(customizer.getByRole("status")).toHaveText("Display saved.");

        const expectedStartupAssets = ["/widgets/quotation.css", "/widgets/quotation.js"];
        const startupAssets: string[] = [];
        let popupPageRequests = 0;
        anon.page.on("request", (request) => {
          const destination = new URL(request.url());
          if (destination.origin !== widgetOrigin) return;
          if (destination.pathname.startsWith("/widgets/")) startupAssets.push(destination.pathname);
          if (destination.pathname === `/embed/${formA.slug}`) popupPageRequests += 1;
        });

        // Fulfill the parent fixture locally and serve the actual connector resources from the test application.
        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const url = route.request().url();
          if (url === `${hostOrigin}/` || url === `${hostOrigin}/control`) {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: buildHostHtml(widgetOrigin, url.endsWith("/control") ? [] : [
                { installationId: widgetPopupId, slug: formA.slug },
                { installationId: widgetInlineId, slug: formB.slug },
              ]),
            });
            return;
          }
          await route.abort();
        });

        await anon.page.setViewportSize({ width: 390, height: 844 });
        const parentNavigation = () => anon.page.evaluate(() => {
          const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return {
            interactiveMs: navigation.domInteractive,
            contentLoadedMs: navigation.domContentLoadedEventEnd,
            headingTop: document.querySelector("#host-unrelated-banner")!.getBoundingClientRect().top,
          };
        });
        await anon.page.goto(`${hostOrigin}/control`, { waitUntil: "load" });
        const control = await parentNavigation();
        // Keep the real manifest pending through the host load event to exercise single mounting.
        let releaseManifests!: () => void;
        const hostLoaded = new Promise<void>((resolve) => { releaseManifests = resolve; });
        await anon.page.route(`${widgetOrigin}/api/website-integrations/widget/*`, async (route) => {
          await hostLoaded;
          await route.fallback();
        });
        try {
          await anon.page.goto(`${hostOrigin}/`, { waitUntil: "load" });
        } finally {
          releaseManifests();
        }
        const integrated = await parentNavigation();
        expect(integrated.headingTop).toBe(control.headingTop);
        await testInfo.attach("parent-navigation-timing", {
          contentType: "application/json",
          body: JSON.stringify({ environment: "single controlled browser navigation", control, integrated }),
        });

        // Unrelated host CSS & button remain untouched (IE13 / PW15)
        const hostColor = await anon.page
          .locator("#host-unrelated-banner")
          .evaluate((el) => getComputedStyle(el).color);
        expect(hostColor).toBe("rgb(20, 83, 45)");

        // Popup dialog MUST NOT auto-open without explicit click (PW01/PW02)
        const dialog = anon.page.locator("dialog.iq-quotation-dialog");
        await expect(dialog).toHaveCount(1);
        await expect(dialog).not.toBeVisible();
        await expect(dialog.locator("iframe")).toHaveCount(0);
        expect(popupPageRequests).toBe(0);
        expect(startupAssets.sort()).toEqual(expectedStartupAssets);
        const inlineFrame = anon.page.locator("#host-slot-1 iframe.iq-inline-quotation");
        await expect(inlineFrame).toHaveCount(1);
        await expect(inlineFrame).toHaveAttribute("loading", "lazy");
        await expect(inlineFrame).toHaveAttribute("height", "760");
        await expect(inlineFrame).toHaveCSS("width", await anon.page.locator("#host-slot-1 > div").evaluate((element) => getComputedStyle(element).width));
        await expect(inlineFrame).toHaveAttribute("src", new RegExp(`/embed/${formB.slug}\\?`, "u"));

        // A floating sibling must yield at a viewport height where it would cover the inline form.
        const floatingLauncher = anon.page.locator(".iq-floating-launch");
        await anon.page.setViewportSize({ width: 390, height: 600 });
        await expect(floatingLauncher).toHaveAttribute("data-iq-inline-overlap", "");
        await expect(floatingLauncher).toBeHidden();
        await anon.page.setViewportSize({ width: 390, height: 1200 });
        await expect(floatingLauncher).not.toHaveAttribute("data-iq-inline-overlap");
        await expect(floatingLauncher).toBeVisible();
        await anon.page.setViewportSize({ width: 390, height: 844 });

        // Trigger popup via launcher button, inspect iframe content, close via Escape, verify focus restoration
        const launcher = anon.page.locator("#host-slot-0 .instantquote-embed > a").first();
        await expect(launcher).toHaveAccessibleName("Check availability");
        await expect(anon.page.locator(".iq-floating-launch")).toHaveAttribute("data-position", "left");
        await expect(launcher).toBeVisible();
        await launcher.focus();
        await launcher.click();
        await expect(dialog).toBeVisible();

        await expect(anon.page.getByRole("dialog", { name: "Your personalized quotation" })).toBeVisible();
        const close = dialog.getByRole("button", { name: "Close quotation" });
        const hostedFallback = dialog.getByRole("link", { name: "Open hosted quotation" });
        await expect(close).toBeFocused();
        await expect(hostedFallback).toHaveAttribute("href", new URL(`/quote/${formA.slug}`, widgetOrigin).href);
        const mobileDialog = await dialog.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return { widthShare: bounds.width / innerWidth, heightShare: bounds.height / innerHeight,
            scroll: getComputedStyle(element.querySelector(".iq-dialog-body")!).overflowY };
        });
        expect(mobileDialog.widthShare).toBeGreaterThanOrEqual(0.9);
        expect(mobileDialog.heightShare).toBeGreaterThanOrEqual(0.9);
        expect(mobileDialog.scroll).toBe("auto");
        await anon.page.keyboard.press("Shift+Tab");
        await expect(hostedFallback).toBeFocused();
        await anon.page.keyboard.press("Tab");
        await expect(close).toBeFocused();
        await expect.poll(() => popupPageRequests).toBe(1);
        await expect(inlineFrame).toHaveCount(1);
        const popup = dialog.frameLocator("iframe.iq-popup-frame");
        const coverage = popup.getByRole("spinbutton", { name: /Coverage units/u });
        await expect(coverage).toBeVisible();
        const priceRequests: string[] = [];
        anon.page.on("request", (request) => {
          const path = new URL(request.url()).pathname;
          if (path.startsWith("/api/") && !path.endsWith("/traffic")) priceRequests.push(path);
        });
        await coverage.fill("3");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$75.00");
        await coverage.fill("5");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$125.00");
        expect(priceRequests).toEqual([]);
        for (const frame of [inlineFrame.contentFrame(), popup]) {
          await expect(frame.locator("form.customer-form")).toBeVisible();
          await assertNoEmbedAds(frame);
        }

        // Close popup via Escape key and verify focus returns cleanly (PW16)
        await close.focus();
        await anon.page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();
        await expect(launcher).toBeFocused();
        await launcher.click();
        await expect(dialog).toBeVisible();
        await expect(coverage).toHaveValue("5");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$125.00");
        await dialog.getByRole("button", { name: "Close quotation" }).click();
        await expect(launcher).toBeFocused();
        await anon.page.getByRole("button", { name: "Host Native Action" }).click();
        await expect(anon.page.getByRole("button", { name: "Native action completed" })).toBeVisible();

        const draftNext = await readDraft(owner.api, workspace.id, formA.id);
        const updated = await saveDraftPatch(owner.api, workspace.id, formA.id, draftNext.revision, {
          ...draftNext.configuration,
          title: "Eleanor Popup Version Two",
          fields: [{ id: "coverage", label: "Coverage units", kind: "quantity", required: true, rate: 3100, options: [] }],
        });
        const published = await publishForm(owner.api, workspace.id, pubA.updatedForm, updated.revision);
        expect(published.status).toBe(200);
        await launcher.click();
        await expect(popup.locator("main.public-embed")).toHaveAttribute("data-published-version", "1");
        await expect(coverage).toHaveValue("5");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$125.00");
        await close.click();
        await anon.page.reload();
        await expect(launcher).toHaveAccessibleName("Check availability");
        await launcher.click();
        await expect(dialog.getByText("Eleanor Popup Version Two", { exact: true })).toBeVisible();
        await expect(popup.locator("main.public-embed")).toHaveAttribute("data-published-version", "2");
        await coverage.fill("5");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$155.00");
        await expect(dialog.getByRole("link", { name: "Open hosted quotation" }))
          .toHaveAttribute("href", new URL(`/quote/${formA.slug}`, widgetOrigin).href);

        for (const { source, frame, form, shown, cents, version } of [
          { source: "popup", frame: popup, form: formA, shown: "$155.00", cents: 15_500, version: 2 },
          { source: "inline", frame: inlineFrame.contentFrame(), form: formB, shown: "$90.00", cents: 9000, version: 1 },
        ]) {
          await test.step(`widget-${source} form readiness`, async () => {
            await expect(frame.locator(".estimate strong").first()).toHaveText(shown);
            await expect(frame.getByLabel("Your name")).toBeVisible();
            await frame.getByLabel("Your name").fill("Widget Channel Customer");
            await frame.getByLabel("Email address").fill(syntheticEmail(source));
            await expect(frame.getByLabel("Your name")).toHaveValue("Widget Channel Customer");
            await frame.getByLabel("I agree to share my details for this enquiry").check();
          });
          const response = await observeSubmission(anon.page,
            frame.locator("form.customer-form button[type='submit']"),
            `/api/public-quotes/${form.slug}/enquiries`, source === "popup" ? "widget-popup" : "widget-inline", testInfo,
            process.env.QA_WIDGET_DIAGNOSTIC === "1" ? () => Number(harness.queryScalar(`
              select count(*) from public.workspace_quote_enquiries
              where workspace_id = '${workspace.id}' and form_id = '${form.id}'
            `)) : undefined);
          expect(response.status()).toBe(201);
          const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number; currency: string } };
          expect(receipt).toMatchObject({ totalCents: cents, currency: "USD" });
          await expect(frame.locator(".enquiry-reference")).toHaveText(receipt.reference);
          expect(harness.queryJsonRows(`
            select source, analytics_source, quote_version, total_cents from public.workspace_quote_enquiries
            where workspace_id = '${workspace.id}' and form_id = '${form.id}' and id = '${receipt.reference}'
          `)).toEqual([{ source, analytics_source: source, quote_version: version, total_cents: cents }]);
          const recordedViews = () => Number(harness.queryScalar(`
            select count(*) from public.workspace_quote_form_visits
            where workspace_id = '${workspace.id}' and form_id = '${form.id}' and analytics_source = '${source}'
          `));
          await expect.poll(recordedViews).toBeGreaterThan(0);
          const report = await owner.api.getConversionAnalytics(workspace.id, { days: 7, form: form.id });
          expect(report.status()).toBe(200);
          expect(await report.json()).toMatchObject({
            enquiries: 1, sources: expect.arrayContaining([{ source, views: recordedViews(), enquiries: 1 }]),
          });
          if (source === "popup") {
            await dialog.getByRole("button", { name: "Close quotation" }).click();
            await expect(dialog).toBeHidden();
            await expect(launcher).toBeFocused();
          }
        }

        // Switch popup widget cleanly back inline -> same connector preserved
        const switchToInline = await owner.api.postWebsiteIntegration(workspace.id, {
          form: formA.id,
          id: widgetPopupId,
          action: "widget",
          mode: "inline",
          settings: { label: "Check availability", color: "#14532d", position: "left", style: "both", floating: false },
        });
        expect(switchToInline.status()).toBe(200);

        // Pausing live form disables widget public availability while retaining hosted fallback message (PW11/PW19)
        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, published.updatedForm, "pause");
        expect(paused.status).toBe(200);
        const widgetAfterPause = await anon.api.getPublicWidget(widgetPopupId, undefined, { Origin: hostOrigin });
        expect(widgetAfterPause.status()).toBe(404);
      } finally {
        await anon.context.close();
      }
    },
  );

  test("WordPress resize adapter applies bounded heights only to its matching inline iframe @phase4 @integration", async ({ page }, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "C", module: "4.3 Website Integration", requirementId: "IE05,IE06,IE28",
      scenarioId: "Supported HTTPS Inline Resize", testCaseId: "IQ-P4-03-TC006",
    });
    const plugin = await readFile(new URL("../../../../integrations/wordpress/instantquote/assets/resize.js", import.meta.url), "utf8");
    const parent = "https://resize-studio.example.com";
    const quote = "https://resize-quote.example.com";
    await page.route(`${parent}/**`, async (route) => {
      if (route.request().url().endsWith("/resize.js")) {
        await route.fulfill({ contentType: "text/javascript", body: plugin });
        return;
      }
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><title>Local WordPress frame harness</title>
          <iframe data-instantquote-frame title="First quote" height="760" src="${quote}/one"></iframe>
          <iframe data-instantquote-frame title="Second quote" height="760" src="${quote}/two"></iframe>
          <script src="/resize.js"></script>`,
      });
    });
    await page.route(`${quote}/**`, (route) => route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><title>Quote height fixture</title>
        <button type="button" data-height="240">Minimum supported height</button>
        <button type="button" data-height="2400">Maximum supported height</button>
        <button type="button" data-height="2401">Height above the supported range</button>
        <output aria-label="Sent height"></output>
        <script>
          const settings = new URLSearchParams(location.search);
          document.querySelectorAll('[data-height]').forEach(button => {
            button.addEventListener('click', () => {
              const height = Number(button.dataset.height);
              parent.postMessage({type:'instantquote:resize:v1',instance:settings.get('instance'),height}, settings.get('parent'));
              setTimeout(() => { document.querySelector('output').textContent = height; }, 0);
            });
          });
        </script>`,
    }));
    await page.goto(parent);
    const first = page.locator('iframe[title="First quote"]');
    const second = page.locator('iframe[title="Second quote"]');
    await expect(first).toHaveAttribute("src", /instance=/u);
    await expect(second).toHaveAttribute("src", /instance=/u);
    const firstUrl = new URL((await first.getAttribute("src"))!);
    const secondUrl = new URL((await second.getAttribute("src"))!);
    expect(firstUrl.searchParams.get("parent")).toBe(parent);
    expect(firstUrl.searchParams.get("instance")).not.toBe(secondUrl.searchParams.get("instance"));
    await expect(second).toHaveAttribute("height", "760");
    await first.contentFrame().getByRole("button", { name: "Minimum supported height" }).click();
    await expect(first).toHaveCSS("height", "240px");
    await first.contentFrame().getByRole("button", { name: "Maximum supported height" }).click();
    await expect(first).toHaveCSS("height", "2400px");
    await first.contentFrame().getByRole("button", { name: "Height above the supported range" }).click();
    await expect(first.contentFrame().getByLabel("Sent height")).toHaveText("2401");
    await expect(first).toHaveCSS("height", "2400px");
    await expect(second).toHaveCSS("height", "760px");
  });

  test(
    "IQ-P4-03-P04-RESIZE-ISOLATION-RECOVERY: Iframe isolation, real ManagedEmbedSize resize, brand/pricing parity, multi-popup isolation, republish, loading/fallback recovery & cookie-free access @phase4 @integration @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration (P04 Deep Verification)",
        requirementId: "IE04,IE05,IE07,IE08,IE10,IE11,IE12,IE13,IE14,IE15,IE16",
        scenarioId: "Responsive Iframe Isolation, Live Resize Bridge, Multi-Popup & Failure Recovery",
        testCaseId: "IQ-P4-03-P04-RESIZE-ISOLATION-RECOVERY",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Hostile parent styles cannot break responsive iframe (1440/768/320); real ManagedEmbedSize->resize.js auto-expands within 240-2400px while ignoring spoofed origin/instance/out-of-bounds postMessages; two popup widgets isolate state; republish updates hosted/button/inline/popup/raw embed without reinstall; popup loading/blocked/unavailable recovers with hosted fallback; zero cookie/auth dependency.",
      });

      const brandColor = "#1d4ed8";
      const customCta = "Request Tailored Quote";
      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "agency",
        currency: "USD",
        market: "US",
        industry: "Home cleaning",
      });
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          name: "P04 Isolation Cleaning",
          color: brandColor,
          currency: "USD",
          locale: "en-US",
          countryCode: "US",
          contactEmail: owner.user.email,
        }),
      );

      // Form 1: shared branding + conditional expansion field (for resize & brand/pricing parity)
      const form1 = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form1.id);
      const saved1 = await saveDraftPatch(owner.api, workspace.id, form1.id, draft1.revision, {
        ...draft1.configuration,
        title: "P04 Primary Brand Quote",
        currencyOverride: "USD",
        appearance: { primary: brandColor, font: "serif", button: "pill", cta: customCta },
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 5000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "tier",
            label: "Service tier",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "basic", label: "Basic", cents: 0 },
              { id: "pro", label: "Pro", cents: 7500 },
            ],
          },
          {
            id: "rush", label: "Rush turnaround", kind: "checkbox", required: false, rate: 4000, options: [],
            when: { field: "tier", equals: "pro" },
          },
        ],
        conditions: undefined,
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
      });
      const pub1 = await publishForm(owner.api, workspace.id, form1, saved1.revision);
      expect(pub1.status).toBe(200);

      // Form 2 & Form 3: two independent popup widgets + republish verification
      const form2 = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft2 = await readDraft(owner.api, workspace.id, form2.id);
      const saved2 = await saveDraftPatch(owner.api, workspace.id, form2.id, draft2.revision, {
        ...draft2.configuration,
        title: "Alpha Popup Quote v1",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "units", label: "Rooms", kind: "quantity", required: true, rate: 3000, options: [] }],
      });
      const pub2 = await publishForm(owner.api, workspace.id, form2, saved2.revision);
      expect(pub2.status).toBe(200);

      const form3 = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft3 = await readDraft(owner.api, workspace.id, form3.id);
      const saved3 = await saveDraftPatch(owner.api, workspace.id, form3.id, draft3.revision, {
        ...draft3.configuration,
        title: "Beta Popup Quote v1",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 0, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "units", label: "Hours", kind: "quantity", required: true, rate: 4500, options: [] }],
      });
      const pub3 = await publishForm(owner.api, workspace.id, form3, saved3.revision);
      expect(pub3.status).toBe(200);

      const hostOrigin = "https://p04-studio.example.com";
      const resizeProxyOrigin = "https://p04-resize-app.example.com";
      const resizePlugin = await readFile(new URL("../../../../integrations/wordpress/instantquote/assets/resize.js", import.meta.url), "utf8");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      await allowChromiumLocalWidgetNetwork(anon.context, hostOrigin);
      const widgetOrigin = await widgetTransport(anon.page, qaEnv.baseURL);
      await allowChromiumLocalWidgetNetwork(anon.context, resizeProxyOrigin);

      // IE16: Enforce zero cookie transmission & disabled JS document.cookie across host, embeds & public APIs
      await anon.page.addInitScript(() => {
        try {
          Object.defineProperty(document, "cookie", {
            configurable: true,
            get: () => "",
            set: () => {},
          });
        } catch {
          // Ignore non-configurable frame contexts
        }
      });

      const cookieRequestsObserved: string[] = [];
      const cookieResponses: Array<Promise<string | null>> = [];
      const appOrigins = new Set([qaEnv.baseURL, widgetOrigin, resizeProxyOrigin]);
      anon.context.on("response", (response) => {
        const url = new URL(response.url());
        if (appOrigins.has(url.origin) && /^\/(?:quote|embed|api\/website-integrations\/widget|api\/public-quotes)\//u.test(url.pathname)) {
          cookieResponses.push(response.headerValue("set-cookie").then((value) => value ? url.pathname : null));
        }
      });
      await anon.context.route("**/*", async (route) => {
        const reqUrl = new URL(route.request().url());
        if (!appOrigins.has(reqUrl.origin)) {
          await route.fallback();
          return;
        }
        const headers = await route.request().allHeaders();
        if (headers.cookie) cookieRequestsObserved.push(reqUrl.pathname);
        delete headers.cookie;
        await route.fallback({ headers });
      });

      const connectChannel = async (formId: string, mode: "inline" | "popup", label = "Get a Quote") => {
        const createRes = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(formId, {
            action: "save",
            method: "inline",
            platform: "wordpress",
            step: "install",
            website: hostOrigin,
          }),
        );
        expect(createRes.status()).toBe(201);
        const { id } = (await createRes.json()) as { id: string };
        const verifier = randomBytes(32).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        expect(
          (
            await owner.api.postWebsiteIntegration(workspace.id, {
              form: formId,
              id,
              action: "authorize",
              website: `${hostOrigin}/`,
              challenge,
            })
          ).status(),
        ).toBe(200);
        if (mode === "popup") {
          expect(
            (
              await owner.api.postWebsiteIntegration(workspace.id, {
                form: formId,
                id,
                action: "widget",
                mode: "popup",
                settings: { label, color: "#1d4ed8", position: "right", style: "both", floating: false },
              })
            ).status(),
          ).toBe(200);
        }
        expect((await anon.api.verifyWordPressConnection({ website: hostOrigin, verifier })).status()).toBe(200);
        return id;
      };

      try {
        const instInline1 = await connectChannel(form1.id, "inline");
        const instPopup2 = await connectChannel(form2.id, "popup", "Quote Alpha");
        const instPopup3 = await connectChannel(form3.id, "popup", "Quote Beta");
        const instBrokenManifest = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

        // Button installation saved separately for multi-channel IE10 republish + IE11 multi-form on same domain
        const btnSaveRes = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form2.id, {
            action: "save",
            method: "button",
            platform: "shopify",
            step: "verify",
            website: `${hostOrigin}/services`,
          }),
        );
        expect([200, 201]).toContain(btnSaveRes.status());

        // Proxy HTTPS resize frame origin -> local Next.js app so real ManagedEmbedSize communicates over HTTPS with resize.js
        await anon.page.route(`${resizeProxyOrigin}/**`, async (route) => {
          const u = new URL(route.request().url());
          const hdrs = { ...route.request().headers() };
          delete hdrs.cookie;
          if (route.request().method() === "POST") {
            hdrs.origin = qaEnv.baseURL;
            hdrs.referer = `${qaEnv.baseURL}/`;
          }
          const resp = await route.fetch({ url: `${qaEnv.baseURL}${u.pathname}${u.search}`, headers: hdrs });
          await route.fulfill({ response: resp });
        });

        // Serve host fixture with hostile CSS, global-leak detector, resize.js + quotation.js, 3 active widgets + 1 failed-manifest fallback widget
        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const u = new URL(route.request().url());
          if (u.pathname === "/resize.js") {
            await route.fulfill({ contentType: "text/javascript", body: resizePlugin });
            return;
          }
          if (u.pathname === "/about") {
            await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><h1>About Host</h1>" });
            return;
          }
          if (u.pathname === "/") {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
                <title>P04 Host Isolation</title>
                <link rel="stylesheet" href="${widgetOrigin}/widgets/quotation.css">
                <style>
                  body { font-family: "Courier New", monospace; margin: 0; padding: 16px; color: rgb(31, 41, 55); }
                  h1#host-banner { color: rgb(20, 83, 45); font-size: 26px; margin: 8px 0; }
                  /* Hostile parent overrides that MUST NOT bleed into child iframe DOM */
                  form { display: none !important; }
                  input, select, button { font-size: 48px !important; background: rgb(255, 0, 0) !important; }
                </style>
                <script>
                  window.__foreignMessages = 0;
                  window.addEventListener("message", function (e) { if (e.data && e.data.type === "host:ping") window.__foreignMessages += 1; });
                  window.__beforeWidgetGlobals = Object.keys(window).slice();
                </script>
              </head><body>
                <h1 id="host-banner">Host Isolation Page</h1>
                <a id="host-nav-link" href="${hostOrigin}/about">Host About Link</a>
                <div class="iq-test-host-btn-wrap"><span id="host-click-count">0</span>
                  <span id="host-native-action" role="button" tabindex="0" onclick="document.getElementById('host-click-count').textContent='1'">Native Span Action</span>
                </div>
                <div id="slot-resize-e2e">
                  <iframe data-instantquote-frame title="Primary Brand Resize Frame" height="760" width="100%" style="border:0;width:100%"
                    src="${resizeProxyOrigin}/embed/${form1.slug}?installation=${instInline1}"></iframe>
                </div>
                <div id="slot-popup-alpha" class="instantquote-embed" data-instantquote-widget="${instPopup2}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instPopup2}">
                  <a href="${widgetOrigin}/quote/${form2.slug}">Open Alpha Quote</a>
                </div>
                <div id="slot-popup-beta" class="instantquote-embed" data-instantquote-widget="${instPopup3}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instPopup3}">
                  <a href="${widgetOrigin}/quote/${form3.slug}">Open Beta Quote</a>
                </div>
                <div id="slot-inline-fallback" class="instantquote-embed" data-instantquote-widget="${instBrokenManifest}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instBrokenManifest}">
                  <a id="manifest-fallback-link" href="${widgetOrigin}/quote/${form1.slug}">Fallback Hosted Quotation</a>
                </div>
                <script defer src="/resize.js"></script>
                <script defer src="${widgetOrigin}/widgets/quotation.js"></script>
              </body></html>`,
            });
            return;
          }
          await route.abort();
        });

        await anon.page.setViewportSize({ width: 1440, height: 900 });
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        await expect(anon.page.locator("#host-banner")).toBeVisible();

        // IE13: Zero global window pollution, untouched host styling, unrelated postMessage safe, native click works, unrelated <a> un-hijacked
        const isolationSnapshot = await anon.page.evaluate(() => {
          const banner = document.getElementById("host-banner")!;
          const before = new Set<string>((window as unknown as { __beforeWidgetGlobals: string[] }).__beforeWidgetGlobals);
          const addedGlobals = Object.keys(window).filter((k) =>
            !before.has(k) && k !== "__beforeWidgetGlobals" && !/^\d+$/u.test(k),
          );
          window.postMessage({ type: "host:ping", height: 9999 }, "*");
          document.getElementById("host-native-action")!.click();
          return {
            addedGlobals,
            bannerColor: getComputedStyle(banner).color,
            bannerSize: getComputedStyle(banner).fontSize,
            clickCount: document.getElementById("host-click-count")!.textContent,
          };
        });
        expect(isolationSnapshot.addedGlobals).toEqual([]);
        expect(isolationSnapshot.bannerColor).toBe("rgb(20, 83, 45)");
        expect(isolationSnapshot.bannerSize).toBe("26px");
        expect(isolationSnapshot.clickCount).toBe("1");

        // IE04 + IE05: Real ManagedEmbedSize -> resize.js adapts iframe height on conditional expansion, rejects spoofed origin/instance/bounds, and stays responsive across 1440/768/320
        const primaryFrameLoc = anon.page.locator('iframe[title="Primary Brand Resize Frame"]');
        await expect(primaryFrameLoc).toHaveAttribute("src", /parent=.*instance=/u);
        const primaryFrame = primaryFrameLoc.contentFrame();
        await expect(primaryFrame.locator("form.customer-form")).toBeVisible();

        // Hostile parent CSS (`form { display: none !important }`, `button { background: red; font-size: 48px }`) must NOT apply inside iframe
        const childBtnStyle = await primaryFrame.locator("form.customer-form button").first().evaluate((el) => {
          const s = getComputedStyle(el);
          return { bg: s.backgroundColor, size: s.fontSize };
        });
        expect(childBtnStyle.bg).not.toBe("rgb(255, 0, 0)");
        expect(childBtnStyle.size).not.toBe("48px");

        for (const width of [1440, 768, 320]) {
          await anon.page.setViewportSize({ width, height: 900 });
          await expect(primaryFrame.locator("form.customer-form")).toBeVisible();
          await assertNoHorizontalOverflow(anon.page);
          const innerOverflow = await primaryFrame.locator("body").evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            inner: window.innerWidth,
          }));
          expect(innerOverflow.scroll).toBeLessThanOrEqual(innerOverflow.inner + 1);
        }
        await anon.page.setViewportSize({ width: 1280, height: 900 });

        // IE07 + IE08: Brand color, CTA, conditional oracle pricing ($50 + $75 + $40 = $165.00) & real ManagedEmbedSize auto-resize growth
        const measuredFrameHeight = () => primaryFrameLoc.evaluate((el) => Math.round(el.getBoundingClientRect().height));
        const settledFrameHeight = async () => {
          await expect.poll(async () => {
            const content = await primaryFrame.locator("main.public-embed > :first-child").evaluate((el) => el.getBoundingClientRect().height);
            return (await measuredFrameHeight()) - content;
          }).toBeGreaterThanOrEqual(0);
          await expect.poll(async () => {
            const content = await primaryFrame.locator("main.public-embed > :first-child").evaluate((el) => el.getBoundingClientRect().height);
            return (await measuredFrameHeight()) - content;
          }).toBeLessThanOrEqual(32);
          const height = await measuredFrameHeight();
          expect(height).toBeGreaterThanOrEqual(240);
          expect(height).toBeLessThanOrEqual(2400);
          return height;
        };
        const beforeExpandHeight = await settledFrameHeight();

        const embedTokenColor = await primaryFrame.locator("section.customer-card").evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--brand-color").trim().toLowerCase(),
        );
        expect(embedTokenColor).toBe(brandColor);

        await primaryFrame.getByLabel("Service tier").selectOption("pro");
        await expect(primaryFrame.getByLabel("Rush turnaround")).toBeVisible();
        await primaryFrame.getByLabel("Rush turnaround").check();
        const parityOracle = calculateConfiguredQuoteOracle({
          baseCents: 5000,
          lineItems: [{ cents: 7500 }, { cents: 4000 }],
        });
        expect(parityOracle.totalCents).toBe(16_500);
        await expect(primaryFrame.locator('.estimate [role="status"] strong').first()).toHaveText("$165.00");

        const expandedHeight = await settledFrameHeight();
        expect(expandedHeight).toBeGreaterThan(beforeExpandHeight);
        await primaryFrame.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(primaryFrame.locator("form.customer-form button[type='submit']")).toContainText(customCta);
        expect(await settledFrameHeight()).not.toBe(expandedHeight);
        const heightBeforeSpoof = await primaryFrameLoc.evaluate((el) => el.style.height);

        // Negative IE05 resize attacks: wrong origin/source from host window, wrong instance, out-of-range (239, 2401), non-integer (950.5)
        await anon.page.evaluate(() => {
          window.postMessage({ type: "instantquote:resize:v1", instance: "00000000-0000-4000-8000-000000000000", height: 1800 }, "*");
        });
        await primaryFrame.locator("main").evaluate(() => {
          const params = new URLSearchParams(window.location.search);
          const instance = params.get("instance");
          const parent = params.get("parent")!;
          window.parent.postMessage({ type: "instantquote:resize:v1", instance: "wrong-instance", height: 1999 }, parent);
          window.parent.postMessage({ type: "instantquote:resize:v1", instance, height: 239 }, parent);
          window.parent.postMessage({ type: "instantquote:resize:v1", instance, height: 2401 }, parent);
          window.parent.postMessage({ type: "instantquote:resize:v1", instance, height: 950.5 }, parent);
        });
        await anon.page.evaluate(() => new Promise((r) => setTimeout(r, 80)));
        const afterSpoofHeight = await primaryFrameLoc.evaluate((el) => el.style.height);
        expect(afterSpoofHeight).toBe(heightBeforeSpoof);

        // IE15 inline manifest failure fallback keeps original hosted link usable without throwing
        await expect(anon.page.locator("#manifest-fallback-link")).toBeVisible();
        await expect(anon.page.locator("#manifest-fallback-link")).toHaveAttribute("href", `${widgetOrigin}/quote/${form1.slug}`);

        // IE12: Two independently opening Popup instances on one page — zero ID collision or cross-talk
        const dialogs = anon.page.locator("dialog.iq-quotation-dialog");
        const launcherAlpha = anon.page.locator("#slot-popup-alpha").locator(".iq-widget-launch").first();
        const launcherBeta = anon.page.locator("#slot-popup-beta").locator(".iq-widget-launch").first();
        await expect(launcherAlpha).toHaveAccessibleName("Quote Alpha");
        await expect(launcherBeta).toHaveAccessibleName("Quote Beta");
        await expect(launcherAlpha).toHaveAttribute("aria-haspopup", "dialog");
        await expect(launcherBeta).toHaveAttribute("aria-haspopup", "dialog");
        await expect(dialogs).toHaveCount(2);
        const labelId0 = await dialogs.nth(0).getAttribute("aria-labelledby");
        const labelId1 = await dialogs.nth(1).getAttribute("aria-labelledby");
        expect(labelId0).toBeTruthy();
        expect(labelId1).toBeTruthy();
        expect(labelId0).not.toBe(labelId1);

        await launcherAlpha.click();
        await expect(dialogs.nth(0)).toBeVisible();
        const alphaFrame = dialogs.nth(0).frameLocator("iframe.iq-popup-frame");
        await expect(dialogs.nth(0).locator(".iq-dialog-heading p")).toHaveText("Alpha Popup Quote v1");
        await expect(alphaFrame.locator("main.public-embed")).toHaveAttribute("data-published-version", "1");
        await alphaFrame.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
        await expect(alphaFrame.locator('.estimate [role="status"] strong').first()).toHaveText("$60.00");
        await anon.page.keyboard.press("Escape");
        await expect(dialogs.nth(0)).not.toBeVisible();

        await launcherBeta.click();
        await expect(dialogs.nth(1)).toBeVisible();
        const betaFrame = dialogs.nth(1).frameLocator("iframe.iq-popup-frame");
        await expect(dialogs.nth(1).locator(".iq-dialog-heading p")).toHaveText("Beta Popup Quote v1");
        await expect(betaFrame.locator("main.public-embed")).toHaveAttribute("data-published-version", "1");
        await betaFrame.getByRole("spinbutton", { name: /Hours/u }).fill("3");
        await expect(betaFrame.locator('.estimate [role="status"] strong').first()).toHaveText("$135.00");
        await dialogs.nth(1).getByRole("button", { name: "Close quotation" }).click();
        await expect(dialogs.nth(1)).not.toBeVisible();

        // Re-open Alpha: selections & title preserved independently of Beta
        await launcherAlpha.click();
        await expect(alphaFrame.getByRole("spinbutton", { name: /Rooms/u })).toHaveValue("2");
        await expect(alphaFrame.locator('.estimate [role="status"] strong').first()).toHaveText("$60.00");
        await dialogs.nth(0).getByRole("button", { name: "Close quotation" }).click();

        // IE11: Removing primary inline form installation leaves Alpha/Beta popup installations working intact
        expect((await owner.api.postWebsiteIntegration(workspace.id, { form: form1.id, id: instInline1, action: "remove" })).status()).toBe(200);
        await launcherBeta.click();
        await expect(betaFrame.locator('.estimate [role="status"] strong').first()).toHaveText("$135.00");
        await dialogs.nth(1).getByRole("button", { name: "Close quotation" }).click();

        // IE10: Republish Form 2 v1 -> v2 (new title & $42/room) updates Hosted, Button, Raw Embed, Popup & Inline reloads without reinstall
        const draft2Next = await readDraft(owner.api, workspace.id, form2.id);
        const saved2Next = await saveDraftPatch(owner.api, workspace.id, form2.id, draft2Next.revision, {
          ...draft2Next.configuration,
          title: "Alpha Popup Quote v2",
          fields: [{ id: "units", label: "Rooms", kind: "quantity", required: true, rate: 4200, options: [] }],
        });
        const pub2V2 = await publishForm(owner.api, workspace.id, pub2.updatedForm, saved2Next.revision);
        expect(pub2V2.status).toBe(200);

        // Reload host fixture -> Popup (same instPopup2, no reinstall) reflects v2 ($84.00 for 2 rooms) + submit real cookie-free enquiry (IE16)
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        await launcherAlpha.click();
        const alphaV2Dialog = anon.page.locator("dialog.iq-quotation-dialog").nth(0);
        const alphaV2Frame = alphaV2Dialog.frameLocator("iframe.iq-popup-frame");
        await expect(alphaV2Dialog.locator(".iq-dialog-heading p")).toHaveText("Alpha Popup Quote v2");
        await expect(alphaV2Frame.locator("main.public-embed")).toHaveAttribute("data-published-version", "2");
        await alphaV2Frame.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
        await expect(alphaV2Frame.locator('.estimate [role="status"] strong').first()).toHaveText("$84.00");
        const continueButton = alphaV2Frame.getByRole("button", { name: "Continue", exact: true });
        if (await continueButton.isVisible()) await continueButton.click();
        const cookieFreeEmail = syntheticEmail("ie16-nocookie");
        await alphaV2Frame.getByLabel("Your name").fill("Cookie Free Visitor");
        await alphaV2Frame.getByLabel("Email address").fill(cookieFreeEmail);
        await alphaV2Frame.getByLabel("I agree to share my details for this enquiry").check();
        await alphaV2Frame.locator("form.customer-form button[type='submit']").click();
        await expect(alphaV2Frame.locator(".enquiry-reference")).toBeVisible();
        expect(
          Number(
            harness.queryScalar(
              `select total_cents from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${cookieFreeEmail}'`,
            ),
          ),
        ).toBe(8400);

        // Hosted, Button & Raw Embed also reflect v2 immediately without reinstall
        for (const chUrl of [`/quote/${form2.slug}`, `/quote/${form2.slug}?via=button`, `/embed/${form2.slug}`]) {
          await anon.page.goto(chUrl);
          await expect(anon.page.locator("main")).toHaveAttribute("data-published-version", "2");
          await anon.page.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
          await expect(anon.page.locator('.estimate [role="status"] strong').first()).toHaveText("$84.00");
        }

        // IE14 + IE15: Loading state ("Loading quotation…") -> real paused publication causes real ManagedPopupFrame popup-unavailable:v1 fallback -> resume recovers cleanly
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        await expect(launcherAlpha).toHaveAttribute("aria-haspopup", "dialog");
        let pausedForm2 = await runPublicationLifecycleAction(owner.api, workspace.id, pub2V2.updatedForm, "pause");
        expect(pausedForm2.status).toBe(200);

        let releaseGate!: () => void;
        const gate = new Promise<void>((r) => {
          releaseGate = r;
        });
        const embedPattern = `${widgetOrigin}/embed/${form2.slug}*`;
        await anon.page.route(embedPattern, async (route) => {
          await gate;
          await route.fallback();
        });

        await launcherAlpha.click();
        const alphaDialog = anon.page.locator("dialog.iq-quotation-dialog").nth(0);
        const dialogStatus = alphaDialog.locator(".iq-dialog-status");
        await expect(alphaDialog).toBeVisible();
        await expect(dialogStatus).toContainText("Loading quotation…");
        await expect(alphaDialog.locator("iframe.iq-popup-frame")).toBeHidden();
        await expect(alphaDialog.getByRole("link", { name: "Open hosted quotation" })).toHaveAttribute("href", `${widgetOrigin}/quote/${form2.slug}`);

        // Release real /embed request against paused form -> real ManagedPopupFrame sends instantquote:popup-unavailable:v1
        releaseGate();
        await expect(dialogStatus).toBeVisible();
        await expect(dialogStatus).toContainText("The quotation couldn’t open here. You can open the hosted quotation below.");
        await anon.page.unroute(embedPattern);
        await expect(alphaDialog.locator("iframe.iq-popup-frame")).toBeHidden();
        await expect(alphaDialog.getByRole("link", { name: "Open hosted quotation" })).toBeVisible();

        // Recover: resume form, close dialog, re-open launcher -> fresh iframe mounts and sends popup-ready:v1 cleanly
        const resumedForm2 = await runPublicationLifecycleAction(owner.api, workspace.id, pausedForm2.updatedForm, "resume");
        expect(resumedForm2.status).toBe(200);
        await alphaDialog.getByRole("button", { name: "Close quotation" }).click();
        await launcherAlpha.click();
        await expect(alphaDialog.locator("iframe.iq-popup-frame")).toBeVisible();
        await expect(dialogStatus).toBeHidden();
        await expect(alphaDialog.locator(".iq-dialog-heading p")).toHaveText("Alpha Popup Quote v2");
        await expect(alphaDialog.frameLocator("iframe.iq-popup-frame").locator("main.public-embed")).toHaveAttribute("data-published-version", "2");

        // Switch instPopup2 cleanly to inline without reinstalling -> reload host fixture confirms inline v2 also serves without reinstall (IE10)
        await alphaDialog.getByRole("button", { name: "Close quotation" }).click();
        expect(
          (
            await owner.api.postWebsiteIntegration(workspace.id, {
              form: form2.id,
              id: instPopup2,
              action: "widget",
              mode: "inline",
              settings: { label: "Quote Alpha", color: "#1d4ed8", position: "right", style: "both", floating: false },
            })
          ).status(),
        ).toBe(200);
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        const inlineV2Frame = anon.page.locator("#slot-popup-alpha iframe.iq-inline-quotation").contentFrame();
        await expect(inlineV2Frame.locator("main.public-embed")).toHaveAttribute("data-published-version", "2");

        // Unrelated host navigation link still works (not hijacked by quotation.js click listener)
        await anon.page.locator("#host-nav-link").click();
        await expect(anon.page).toHaveURL(`${hostOrigin}/about`);

        // Confirm IE16: zero Cookie headers sent & zero Set-Cookie emitted on public/embed/widget/enquiry requests
        expect(cookieRequestsObserved).toEqual([]);
        expect((await Promise.all(cookieResponses)).filter(Boolean)).toEqual([]);

        // Reload IE07 + IE08 hosted branding parity for Form 1 cleanly against oracle
        await anon.page.goto(`/quote/${form1.slug}`);
        const hostedTokenColor = await anon.page.locator("section.customer-card").evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--brand-color").trim().toLowerCase(),
        );
        expect(hostedTokenColor).toBe(brandColor);
        await anon.page.getByLabel("Service tier").selectOption("basic");
        await anon.page.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(anon.page.locator("form.customer-form button[type='submit']")).toContainText(customCta);
      } finally {
        await anon.context.close();
      }
    },
  );

  test("IE29 IE63 IE68: Pinned scanner consumes resolved public HTML evidence @phase4 @integration", async ({}, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "C", module: "4.3 Website Integration",
      requirementId: "IE29,IE63,IE68", scenarioId: "Resolved public scan and verification evidence",
      testCaseId: "IQ-P4-03-TC010",
    });
    const modulePath = new URL("../../../../src/server/website-scan.ts", import.meta.url);
    const { inspectWebsite, platformFromPage, quotationPlacement } = await import(modulePath.href);
    const home = new URL("https://fixture-studio.example.com/");
    const expectedQuote = new URL("https://quote.example.com/quote/q-abcdefabcdefabcdefabcdefabcdefab");
    const resolved = { address: "8.8.8.8", family: 4 };
    const lookedUp: string[] = [];
    const requested: Array<{ url: string; address: string }> = [];
    const result = await inspectWebsite(home, async (hostname: string) => {
      lookedUp.push(hostname);
      return [resolved];
    }, async (url: URL, destination: { address: string }, signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      requested.push({ url: url.href, address: destination.address });
      if (url.pathname === "/") return { status: 302, headers: { location: "/services" }, html: "" };
      return {
        status: 200, headers: { "content-type": "text/html" },
        html: `<meta name="generator" content="WordPress"><a href="${expectedQuote.href}">Get an estimate</a>`,
      };
    });
    expect(lookedUp).toEqual([home.hostname, home.hostname]);
    expect(requested).toEqual([
      { url: home.href, address: resolved.address },
      { url: new URL("/services", home).href, address: resolved.address },
    ]);
    expect(result.kind).toBe("page");
    expect(result.page.url.href).toBe(new URL("/services", home).href);
    expect(platformFromPage(result.page)).toBe("wordpress");
    for (const [platform, html] of [
      ["elementor", '<script src="/wp-content/plugins/elementor/frontend.js"></script>'],
      ["wix", '<script src="https://static.wixstatic.com/widget.js"></script>'],
      ["shopify", '<script src="https://cdn.shopify.com/widget.js"></script>'],
      ["squarespace", '<main data-squarespace="page"></main>'],
      ["webflow", '<html data-wf-site="fixture"></html>'],
      ["unknown", '<main>Independent business</main>'],
    ]) {
      expect(platformFromPage({ html, headers: {} })).toBe(platform);
    }
    expect(quotationPlacement(result.page.html, result.page.url, expectedQuote, "button")).toBe("expected");
    expect(quotationPlacement("<p>Get an estimate</p>", result.page.url, expectedQuote, "button")).toBe("absent");
  });

  test("IE25: WordPress approval persists only the selected quotation and site @phase4 @integration", async ({
    browser, harness, provisionWorkspaceWithPlan, qaEnv,
  }, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "C", module: "4.3 Website Integration",
      requirementId: "IE25,IE40", scenarioId: "Scoped approval and connection persistence",
      testCaseId: "IQ-P4-03-P05-WIZARD-ENTITLEMENTS-SECURITY",
    });
    const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", market: "US" });
    const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
    const draft = await readDraft(owner.api, workspace.id, form.id);
    const configured = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
      ...draft.configuration, title: "WordPress approval quotation",
    });
    expect((await publishForm(owner.api, workspace.id, form, configured.revision)).status).toBe(200);
    const otherForm = await createFormFromTemplate(owner.api, workspace.id, "blank");
    const otherDraft = await readDraft(owner.api, workspace.id, otherForm.id);
    expect((await publishForm(owner.api, workspace.id, otherForm, otherDraft.revision)).status).toBe(200);
    const site = "https://r02-approval.example.com/";
    const verifier = randomBytes(32).toString("hex");
    const challenge = createHash("sha256").update(verifier).digest("hex");
    const approvalPathFor = (proof: string) =>
      `/app/integration?form=${form.id}&connect=${proof}&site=${encodeURIComponent(site)}`;
    const approvalPath = approvalPathFor(challenge);
    const installations = () => harness.queryJsonRows<{ id: string }>(`
      select id, form_id, website, platform, method, step,
        connection_hash is not null as approved, connected_at is not null as connected,
        connection_expires_at is not null as grant_pending
      from public.workspace_website_integrations where workspace_id = '${workspace.id}' order by id
    `);
    const studio = new WebsiteIntegrationPage(owner.page);
    const stage = owner.page.locator(".integration-stage").filter({ has: studio.heading });
    await owner.page.goto(approvalPath);
    await expect(studio.heading).toHaveText("Connect your account");
    await expect(stage).toContainText(site);
    await expect(stage).toContainText("WordPress approval quotation");
    await expect(stage.locator(".integration-permissions li")).toHaveText([
      "Access the selected published quotation",
      "Display it on the pages you approve in WordPress",
      "Reflect your published updates automatically",
    ]);
    expect(installations()).toEqual([]);
    await stage.getByRole("button", { name: "Back", exact: true }).click();
    await expect(studio.heading).toHaveText("Your quotation is live!");
    expect(installations()).toEqual([]);

    await owner.page.goto(approvalPath);
    await stage.getByRole("button", { name: "Authorize connection", exact: true }).click();
    await expect(stage.getByRole("status")).toContainText("Approved.");
    const [installation] = installations();
    const expected = {
      id: installation?.id, form_id: form.id, website: site, platform: "wordpress",
      method: "inline", step: "install", approved: true, connected: false, grant_pending: true,
    };
    expect(installations()).toEqual([expected]);
    const wrongFormAuthorization = await owner.api.postWebsiteIntegration(workspace.id, {
      form: otherForm.id,
      id: installation.id,
      action: "authorize",
      website: site,
      challenge: randomBytes(32).toString("hex"),
    });
    expect(wrongFormAuthorization.status()).toBe(404);
    expect(installations()).toEqual([expected]);
    const client = await openAnonymousSession(browser, qaEnv.baseURL);
    try {
      const wrongSite = await client.api.verifyWordPressConnection({
        website: "https://unapproved-r02-site.example.com/",
        verifier,
      });
      expect(wrongSite.status()).toBe(404);
      expect(installations()).toEqual([expected]);

      // Age only this synthetic grant so the ordinary completion flow observes expiry without a wall-clock wait.
      harness.queryScalar(`update public.workspace_website_integrations
        set connection_expires_at = now() - interval '1 minute'
        where workspace_id = '${workspace.id}' and form_id = '${form.id}' and id = '${installation.id}'`);
      const expired = await client.api.verifyWordPressConnection({ website: site, verifier });
      expect(expired.status()).toBe(404);
      expect(await expired.json()).toEqual({ error: "Approve this connection in InstantQuote, then try again in WordPress." });
      expect(installations()).toEqual([expected]);

      const freshVerifier = randomBytes(32).toString("hex");
      const freshChallenge = createHash("sha256").update(freshVerifier).digest("hex");
      const listUrl = `**/api/workspaces/${workspace.id}/website-integrations?form=${form.id}`;
      let delayedLookup = false;
      let releaseInitialList!: () => void;
      const initialListGate = new Promise<void>((resolve) => { releaseInitialList = resolve; });
      const holdInitialList = async (route: import("@playwright/test").Route) => {
        delayedLookup = true;
        await initialListGate;
        await route.fallback();
      };
      await owner.page.route(listUrl, holdInitialList, { times: 1 });
      try {
        await owner.page.goto(approvalPathFor(freshChallenge));
        await stage.getByRole("button", { name: "Authorize connection", exact: true }).click();
        await expect(stage.getByRole("status")).toContainText("Approved.");
        expect(delayedLookup).toBe(true);
      } finally {
        releaseInitialList();
      }
      const response = await client.api.verifyWordPressConnection({ website: site, verifier: freshVerifier });
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ installation: expected.id, slug: form.slug, title: "WordPress approval quotation" });
      const connected = { ...expected, step: "verify", connected: true, grant_pending: false };
      expect(installations()).toEqual([connected]);

      await openConnectedWidgetHost(client.page, qaEnv.baseURL, site, { installationId: installation.id, slug: form.slug });
      await expect(client.page.frameLocator("iframe.iq-inline-quotation").locator("main[data-published-version]"))
        .toHaveAttribute("data-published-version", "1");

      const retry = await client.api.verifyWordPressConnection({ website: site, verifier: freshVerifier });
      expect(retry.status()).toBe(404);
      expect(installations()).toEqual([connected]);

      const revokedSite = "https://r02-revoked.example.com/";
      const revokedVerifier = randomBytes(32).toString("hex");
      const revokedChallenge = createHash("sha256").update(revokedVerifier).digest("hex");
      const revokedCreation = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, {
          action: "save",
          method: "inline",
          platform: "wordpress",
          step: "install",
          website: revokedSite,
        }),
      );
      expect(revokedCreation.status()).toBe(201);
      const { id: revokedId } = (await revokedCreation.json()) as { id: string };
      expect(
        (
          await owner.api.postWebsiteIntegration(workspace.id, {
            form: form.id,
            id: revokedId,
            action: "authorize",
            website: revokedSite,
            challenge: revokedChallenge,
          })
        ).status(),
      ).toBe(200);
      expect(installations()).toHaveLength(2);
      expect(
        (
          await owner.api.postWebsiteIntegration(workspace.id, {
            form: form.id,
            id: revokedId,
            action: "remove",
          })
        ).status(),
      ).toBe(200);
      const revokedExchange = await client.api.verifyWordPressConnection({
        website: revokedSite,
        verifier: revokedVerifier,
      });
      expect(revokedExchange.status()).toBe(404);
      expect(installations()).toEqual([connected]);
    } finally {
      await client.context.close();
    }
    await studio.goto({ form: form.id });
    await expect(studio.installationsSection).toContainText("Connected to WordPress");
  });

  test("IE21 IE57: Free installation entitlement and scoped workspace roles @phase4 @integration", async ({
    harness, provisionRoleMatrix,
  }, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "C", module: "4.3 Website Integration",
      requirementId: "IE21,IE57,PW22", scenarioId: "Free publication and integration authorization",
      testCaseId: "IQ-P4-03-P05-WIZARD-ENTITLEMENTS-SECURITY", tags: ["@phase4", "@integration"],
      expectedResult: "A default Free workspace can install a published Free quotation. Paid-template publication and unpublished or Member installation fail without changing saved data.",
    });
    const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
    const free = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-001");
    const freeDraft = await readDraft(owner.api, workspace.id, free.id);
    expect((await publishForm(owner.api, workspace.id, free, freeDraft.revision)).status).toBe(200);

    const gated = await createFormFromTemplate(owner.api, workspace.id, "TPL-PEST-001");
    const gatedDraft = await readDraft(owner.api, workspace.id, gated.id);
    const readInstalls = () => harness.queryJsonRows(`
      select id, form_id, website, platform, method, step from public.workspace_website_integrations
      where workspace_id = '${workspace.id}' order by id
    `);
    const policy = () => harness.queryScalar(`
      select coalesce(public.workspace_pricing_policy('${workspace.id}')->>'token', 'legacy')
    `);
    const before = readInstalls();
    expect(before).toEqual([]);
    expect(policy()).toBe("legacy");
    const blocked = await publishForm(owner.api, workspace.id, gated, gatedDraft.revision);
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({ code: "pricing-policy", error: expect.stringContaining("requires Starter or higher to publish") });
    expect(blocked.updatedForm.publishedVersion).toBeNull();
    expect(await readDraft(owner.api, workspace.id, gated.id)).toEqual(gatedDraft);

    const payload = (form: string) => buildWebsiteIntegrationPayload(form, {
      action: "save", method: "button", platform: "squarespace", step: "install", website: "https://owner-installation.example.com/",
    });
    expect((await owner.api.postWebsiteIntegration(workspace.id, payload(gated.id))).status()).toBe(404);
    expect((await member.api.getWebsiteIntegrations(workspace.id, free.id)).status()).toBe(403);
    expect((await member.api.postWebsiteIntegration(workspace.id, payload(free.id))).status()).toBe(403);
    expect(readInstalls()).toEqual(before);

    await member.page.goto(`/app/integration?form=${free.id}`);
    await expect(member.page.getByRole("button", { name: /Connect my website/iu })).toHaveCount(0);
    await expect(member.page.locator('section[aria-label="Website installations"]')).toHaveCount(0);

    const permitted = await manager.api.postWebsiteIntegration(workspace.id, payload(free.id));
    expect(permitted.status()).toBe(201);
    const { id } = await permitted.json() as { id: string };
    expect((await owner.api.getWebsiteIntegrations(workspace.id, free.id)).status()).toBe(200);
    expect(readInstalls()).toEqual([{
      id, form_id: free.id, website: "https://owner-installation.example.com/", platform: "squarespace",
      method: "button", step: "install",
    }]);
    const beforeUpdate = readInstalls();
    const update = { ...payload(free.id), id, step: "verify" };
    expect((await member.api.postWebsiteIntegration(workspace.id, update)).status()).toBe(403);
    expect(readInstalls()).toEqual(beforeUpdate);
    const authorizedUpdate = await owner.api.postWebsiteIntegration(workspace.id, update);
    expect(authorizedUpdate.status()).toBe(200);
    expect(await authorizedUpdate.json()).toMatchObject({ id, step: "verify" });
    expect(readInstalls()).toEqual(beforeUpdate.map((record) => ({ ...record, step: "verify" })));
    expect((await owner.page.request.get(`/quote/${free.slug}?via=button`)).status()).toBe(200);
    await member.page.goto(`/quote/${gated.slug}`);
    await expect(member.page.getByRole("heading", { name: "Quote unavailable", exact: true })).toBeVisible();
    await expect(member.page.locator("form.customer-form")).toHaveCount(0);
    expect(policy()).toBe("legacy");

    // Configure the existing active-form cap for this disposable fixture.
    harness.queryScalar(`update public.workspaces set quote_form_publish_limit = 1 where id = '${workspace.id}'`);
    const second = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-001");
    const secondDraft = await readDraft(owner.api, workspace.id, second.id);
    const capped = await publishForm(owner.api, workspace.id, second, secondDraft.revision);
    expect(capped.status).toBe(409);
    expect(capped.body).toMatchObject({ error: expect.stringContaining("active form limit") });
    expect(await readDraft(owner.api, workspace.id, second.id)).toEqual(secondDraft);
    expect((await manager.api.postWebsiteIntegration(workspace.id, payload(second.id))).status()).toBe(404);
    expect(readInstalls()).toEqual(beforeUpdate.map((record) => ({ ...record, step: "verify" })));
    expect((await owner.page.request.get(`/quote/${free.slug}?via=button`)).status()).toBe(200);
  });

  test(
    "IQ-P4-03-P05-WIZARD-ENTITLEMENTS-SECURITY: Scoped CSP/CORS headers, popup postMessage spoof guard, full authorize wizard, no-code flows, privacy attribution & multi-method verify @phase4 @integration @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration (P05 Security, Wizard & Attribution)",
        requirementId: "IE17,IE18,IE19,IE20,IE22,IE23,IE24,IE25,IE28,IE29,IE30",
        scenarioId: "Frame/Widget Security Headers, Auth Wizard, No-Code Flows & Attribution",
        testCaseId: "IQ-P4-03-P05-WIZARD-ENTITLEMENTS-SECURITY",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Embed/manifest/private routes emit exact CSP & CORS headers; forged popup postMessages and http:// parents are rejected; authorize wizard enforces scoped permissions & Back decline without credential creation; shared/button/unknown attributions reconcile without PII; verify checks distinguish pass/unverified/failed honestly.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      const freeForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const freeDraft = await readDraft(owner.api, workspace.id, freeForm.id);
      const savedFree = await saveDraftPatch(owner.api, workspace.id, freeForm.id, freeDraft.revision, {
        ...freeDraft.configuration,
        title: "P05 Free Wizard Form",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 8000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2000, options: [] }],
      });
      const pubFree = await publishForm(owner.api, workspace.id, freeForm, savedFree.revision);
      expect(pubFree.status).toBe(200);

      // IE23 + IE24 + IE28: Full no-code UI journey from scratch for Button setup (zero raw <textarea>/<pre>/<code> across standard screens)
      const noCodeIntegrationPage = new WebsiteIntegrationPage(owner.page);
      const stage = owner.page.locator(".integration-stage").filter({ has: noCodeIntegrationPage.heading });
      const btnSite = "https://nocode-btn.example.com/";
      const detectStubPattern = `**/api/workspaces/${workspace.id}/website-integrations`;
      await owner.page.route(detectStubPattern, async (route) => {
        if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "detect") {
          const w = String(route.request().postDataJSON()?.website ?? "");
          await route.fulfill({ json: { platform: w.includes("nocode-wp") ? "wordpress" : "shopify", reachable: true, website: w } });
          return;
        }
        await route.fallback();
      });

      await noCodeIntegrationPage.goto({ form: freeForm.id });
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByRole("button", { name: /Connect my website/iu }).click();
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByRole("radio", { name: /Add a quotation button/iu }).check();
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByLabel("Website address").fill(btnSite);
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(noCodeIntegrationPage.heading).toHaveText("Shopify identified");
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);
      await stage.getByRole("button", { name: "Continue with Shopify", exact: true }).click();
      await expect(noCodeIntegrationPage.heading).toHaveText("Add your quotation button");
      await expect(stage.locator("ol.integration-steps li")).toHaveCount(4);
      await expect(stage.locator("textarea, pre, code")).toHaveCount(0);

      // IE29 UI Verify action on saved button record against unreachable test host -> must show honest Unverified, never fake Verified
      await stage.getByRole("button", { name: "Verify installation", exact: true }).click();
      await expect(noCodeIntegrationPage.heading).toHaveText("Verify your installation");
      const statusChecks = stage.locator(".integration-checks strong");
      await expect(statusChecks).toHaveCount(4);
      await expect(stage.locator('.integration-checks strong[data-state="pass"]').first()).toBeVisible();
      await expect(stage.locator('.integration-checks li', { hasText: "Website reachable" }).locator("strong")).not.toHaveAttribute("data-state", "pass");
      await owner.page.unroute(detectStubPattern);

      // IE25: Traverse FULL customer-facing authorization wizard (`/app/integration?form=...&connect=...&site=...`)
      const wpSite = "https://wizard-auth.example.com";
      const verifier = randomBytes(32).toString("hex");
      const challenge = createHash("sha256").update(verifier).digest("hex");

      // Negative IE25: non-HTTPS `site` in query MUST NOT open the authorization screen
      await owner.page.goto(`/app/integration?form=${freeForm.id}&connect=${challenge}&site=${encodeURIComponent("http://insecure-wp.example.com")}`);
      await expect(noCodeIntegrationPage.heading).not.toHaveText("Connect your account");

      // Valid HTTPS authorization wizard UI: minimal 3-bullet scoped permissions + named form & site -> click Back (decline) first
      await owner.page.goto(`/app/integration?form=${freeForm.id}&connect=${challenge}&site=${encodeURIComponent(wpSite)}`);
      await expect(stage).toContainText("Step 4 — Authorization");
      await expect(noCodeIntegrationPage.heading).toHaveText("Connect your account");
      await expect(stage).toContainText(`${wpSite}/`);
      await expect(stage).toContainText("P05 Free Wizard Form");
      await expect(stage.locator("ul.integration-permissions li")).toHaveCount(3);
      await expect(stage).toContainText("Access the selected published quotation");
      await expect(stage).toContainText("Display it on the pages you approve in WordPress");
      await expect(stage).toContainText("Reflect your published updates automatically");
      await stage.getByRole("button", { name: "Back", exact: true }).click();
      await expect(noCodeIntegrationPage.heading).toHaveText("Your quotation is live!");
      expect(
        Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_website_integrations where workspace_id = '${workspace.id}' and connection_hash is not null`,
          ),
        ),
      ).toBe(0);

      // Re-open authorize wizard, approve, complete WordPress handshake, verify UI "Connected to WordPress", then UI Remove cleanup
      await owner.page.goto(`/app/integration?form=${freeForm.id}&connect=${challenge}&site=${encodeURIComponent(wpSite)}`);
      await stage.getByRole("button", { name: "Authorize connection", exact: true }).click();
      await expect(stage.getByRole("status")).toContainText("Approved. Return to InstantQuote settings in WordPress and choose Finish connection.");

      const anon = await openAnonymousSession(browser, qaEnv.baseURL, {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      });
      await allowChromiumLocalWidgetNetwork(anon.context, wpSite);
      const widgetOrigin = await widgetTransport(anon.page, qaEnv.baseURL);
      try {
        const handshake = await anon.api.verifyWordPressConnection({ website: wpSite, verifier });
        expect(handshake.status()).toBe(200);
        const { installation: wpInstId } = (await handshake.json()) as { installation: string };

        await noCodeIntegrationPage.goto({ form: freeForm.id });
        const wpItem = noCodeIntegrationPage.installationsSection.getByRole("listitem").filter({ hasText: "wizard-auth.example.com" });
        await expect(wpItem).toContainText("Connected to WordPress");

        // Switch connected WP record to popup with default settings (IE28 sensible defaults)
        expect(
          (
            await owner.api.postWebsiteIntegration(workspace.id, {
              form: freeForm.id,
              id: wpInstId,
              action: "widget",
              mode: "popup",
              settings: { label: "Get a Quote", color: "#214e75", position: "right", style: "both", floating: false },
            })
          ).status(),
        ).toBe(200);

        // IE17: Verify HTTP security headers on /embed, private /app + /api/workspaces routes, and widget manifest CORS headers
        const embedResp = await anon.context.request.get(`${qaEnv.baseURL}/embed/${freeForm.slug}`);
        expect(embedResp.status()).toBe(200);
        expect(embedResp.headers()["content-security-policy"]).toContain("frame-ancestors 'self' https:");
        expect(embedResp.headers()["referrer-policy"]).toBe("no-referrer");

        const privAppResp = await owner.context.request.get(`${qaEnv.baseURL}/app/integration?form=${freeForm.id}`);
        expect(privAppResp.headers()["x-frame-options"]).toBe("DENY");
        expect(privAppResp.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

        const manifestResp = await anon.api.getPublicWidget(wpInstId, undefined, { Origin: wpSite });
        expect(manifestResp.status()).toBe(200);
        expect(manifestResp.headers()["cache-control"]).toBe("no-store");
        expect(manifestResp.headers()["vary"]).toContain("Origin");
        expect(manifestResp.headers()["x-content-type-options"]).toBe("nosniff");
        expect(manifestResp.headers()["access-control-allow-origin"]).toBe(wpSite);
        expect(manifestResp.headers()["access-control-allow-origin"]).not.toBe("*");

        // Negative IE17: http:// non-localhost parent on /embed renders unavailable (no customer-form)
        await anon.page.goto(`/embed/${freeForm.slug}?display=popup&installation=${wpInstId}&parent=http://insecure.example.com&instance=${wpInstId}`);
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);

        // IE17 + IE18 + IE20 + IE22: Popup host with non-widget frame-ancestors check, zero ad scripts, forged popup postMessage rejections & real Escape close
        await anon.page.route(`${wpSite}/**`, async (route) => {
          if (new URL(route.request().url()).pathname === "/") {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: `<!doctype html><html><head><link rel="stylesheet" href="${widgetOrigin}/widgets/quotation.css"></head><body>
                <h1>Auth Popup Host</h1>
                <div class="instantquote-embed" data-instantquote-widget="${wpInstId}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${wpInstId}">
                  <a href="${widgetOrigin}/quote/${freeForm.slug}">Open quote</a>
                </div>
                <script defer src="${widgetOrigin}/widgets/quotation.js"></script>
              </body></html>`,
            });
            return;
          }
          await route.abort();
        });
        await anon.page.setViewportSize({ width: 320, height: 800 });
        await anon.page.goto(`${wpSite}/`, { waitUntil: "commit" });
        const popupLink = anon.page.locator(".instantquote-embed > a.iq-widget-launch");
        await expect(popupLink).toHaveAttribute("aria-haspopup", "dialog");
        await popupLink.click();
        const dlg = anon.page.locator("dialog.iq-quotation-dialog");
        await expect(dlg).toBeVisible();
        const popupFrame = dlg.frameLocator("iframe.iq-popup-frame");
        await expect(popupFrame.locator("form.customer-form")).toBeVisible();

        // IE20: zero advertisement scripts, iframes, or ad containers inside popup frame
        await assertNoEmbedAds(popupFrame);

        // IE17 negative: forged popup-close:v1 & popup-unavailable:v1 from wrong origin/source or wrong instance MUST NOT close/hide dialog
        await anon.page.evaluate(() => {
          window.postMessage({ type: "instantquote:popup-close:v1", instance: "00000000-0000-4000-8000-000000000000" }, "*");
          window.postMessage({ type: "instantquote:popup-unavailable:v1", instance: "00000000-0000-4000-8000-000000000000" }, "*");
        });
        await popupFrame.locator("main").evaluate(() => {
          window.parent.postMessage({ type: "instantquote:popup-close:v1", instance: "wrong-instance" }, "*");
        });
        await expect(dlg).toBeVisible();
        await expect(dlg.locator("iframe.iq-popup-frame")).toBeVisible();

        // Real Escape inside popup iframe sends authentic popup-close:v1 and closes dialog cleanly
        await popupFrame.getByRole("spinbutton", { name: /Rooms/u }).focus();
        await anon.page.keyboard.press("Escape");
        await expect(dlg).not.toBeVisible();

        // IE28 fallback default sizing check when no resize.js script is mounted (760px fallback at 320px without horizontal overflow)
        await anon.page.goto(`/embed/${freeForm.slug}`);
        await expect(anon.page.locator("form.customer-form")).toBeVisible();
        await assertNoHorizontalOverflow(anon.page);

        // IE19: Privacy-conscious source attribution across direct (?via missing -> unknown), ?via=button -> button, ?via=shared -> shared, and forged attribution -> unknown
        const emailDirect = syntheticEmail("ie19-direct");
        const emailBtn = syntheticEmail("ie19-button");
        const emailShared = syntheticEmail("ie19-shared");
        for (const [url, email] of [
          [`/quote/${freeForm.slug}`, emailDirect],
          [`/quote/${freeForm.slug}?via=button`, emailBtn],
          [`/quote/${freeForm.slug}?via=shared`, emailShared],
        ] as const) {
          await anon.page.goto(url);
          await expect(anon.page.getByLabel("Your name")).toBeVisible();
          await anon.page.getByLabel("Your name").fill("Attribution Tester");
          await anon.page.getByLabel("Email address").fill(email);
          await anon.page.getByLabel("I agree to share my details for this enquiry").check();
          await anon.page.locator("form.customer-form button[type='submit']").click();
          await expect(anon.page.locator(".enquiry-reference")).toBeVisible();
        }

        // Tampered attribution MAC in API degrades honestly to `unknown`
        const emailTampered = syntheticEmail("ie19-tampered");
        const tamperedRes = await anon.api.submitPublicEnquiry(freeForm.slug, {
          version: pubFree.updatedForm.publishedVersion,
          submissionKey: crypto.randomUUID(),
          name: "Tampered Attr",
          email: emailTampered,
          attribution: "popup.tamperedSignature1234567890123456789012",
          consent: true,
          answers: { rooms: "2" },
        });
        expect(tamperedRes.status()).toBe(201);

        const attrRows = harness.queryJsonRows<{ customer_email: string; analytics_source: string; source: string }>(
          `select lower(customer_email) as customer_email, analytics_source, source from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) in ('${emailDirect}','${emailBtn}','${emailShared}','${emailTampered}')`,
        );
        const byEmail = Object.fromEntries(attrRows.map((r) => [r.customer_email, r]));
        expect(byEmail[emailDirect]?.analytics_source).toBe("unknown");
        expect(byEmail[emailBtn]?.analytics_source).toBe("button");
        expect(byEmail[emailShared]?.analytics_source).toBe("shared");
        expect(byEmail[emailTampered]?.analytics_source).toBe("unknown");

        // Zero IP / user-agent PII columns on workspace_quote_form_visits
        const visitCols = harness.queryJsonRows<{ column_name: string }>(
          `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'workspace_quote_form_visits'`,
        ).map((c) => c.column_name);
        expect(visitCols.some((c) => /ip_address|user_agent|cookie/iu.test(c))).toBe(false);

        const analyticsRes = await owner.api.getConversionAnalytics(workspace.id, { days: 7, form: freeForm.id });
        expect(analyticsRes.status()).toBe(200);
        const analyticsJson = await analyticsRes.json() as { sources: Array<{ source: string; enquiries: number }> };
        expect(analyticsJson.sources.find((s) => s.source === "button")?.enquiries).toBe(1);
        expect(analyticsJson.sources.find((s) => s.source === "shared")?.enquiries).toBe(1);
        expect(analyticsJson.sources.find((s) => s.source === "unknown")?.enquiries).toBeGreaterThanOrEqual(2);

        // IE29 multi-method verification rules (`button`, `inline`, `popup`, dynamic script page, `404` missing page)
        const scanUrl = new URL("../../../../src/server/website-scan.ts", import.meta.url);
        const { inspectWebsite, quotationPlacement } = await import(scanUrl.href);
        const siteUrl = new URL("https://multi-method-check.example.com/");
        const buttonTarget = new URL(`/quote/${freeForm.slug}?via=button`, qaEnv.baseURL);
        const inlineTarget = new URL(`/embed/${freeForm.slug}?installation=${wpInstId}`, qaEnv.baseURL);
        expect(quotationPlacement(`<a href="${buttonTarget.href}">Quote</a>`, siteUrl, buttonTarget, "button")).toBe("expected");
        expect(quotationPlacement(`<iframe src="${inlineTarget.href}"></iframe>`, siteUrl, inlineTarget, "inline", wpInstId, false)).toBe("expected");
        expect(quotationPlacement(`<iframe src="${inlineTarget.href}"></iframe>`, siteUrl, inlineTarget, "inline", wpInstId, true)).toBe("other");
        expect(quotationPlacement(
          `<div data-instantquote-widget="${wpInstId}" data-instantquote-manifest="${qaEnv.baseURL}/api/website-integrations/widget/${wpInstId}"></div>`,
          siteUrl,
          inlineTarget,
          "inline",
          wpInstId,
          true,
        )).toBe("expected");
        expect(
          await inspectWebsite(siteUrl, async () => [{ address: "8.8.8.8", family: 4 }], async () => ({ status: 404, headers: { "content-type": "text/html" }, html: "" })),
        ).toEqual({ kind: "missing" });
        expect(
          await inspectWebsite(siteUrl, async () => [{ address: "8.8.8.8", family: 4 }], async () => ({ status: 503, headers: { "content-type": "text/html" }, html: "" })),
        ).toEqual({ kind: "unverified" });

        // IE25 UI Remove cleanup + zero deletion of Free form / historical leads (DEF-01 respected)
        owner.page.once("dialog", (dialog) => dialog.accept());
        await wpItem.getByRole("button", { name: "Remove" }).click();
        await expect(noCodeIntegrationPage.installationsSection.getByRole("listitem").filter({ hasText: "wizard-auth.example.com" })).toHaveCount(0);
        expect((await anon.api.getPublicQuotePage(freeForm.slug)).status()).toBe(200);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-03-P06-LIFECYCLE-FALLBACK-RESPONSIVE: Merged entry, direct/button/widget paths, zero API keys, scoped auth bounds, failed setup fallback, responsive 320/390/1440 wizard & UI disconnect preserving form+leads @phase4 @integration @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration (P06 Lifecycle, Responsive & Disconnect)",
        requirementId: "IE31,IE35,IE36,IE38,IE40,IE45,IE46,IE48,IE49,IE50,IE51,IE52",
        scenarioId: "Two-Choice Entry, Responsive Wizard, All Modes, Failed Fallback & UI Disconnection",
        testCaseId: "IQ-P4-03-P06-LIFECYCLE-FALLBACK-RESPONSIVE",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Entry has exactly 2 choices with no redundant skip; zero website/plugin needed for direct sharing+enquiry; all 3 modes (direct share, button, widget) work from one UI without manual API keys; WP shows exact wp-admin link + admin/desktop guidance while Wix shows zero WP link + HTTP/mobile guidance; 320/390/1440px screens never clip or overflow; failed detect/verify preserves immediate hosted fallback; cross-form/tenant auth fails 403/404; cancelling UI Remove preserves row while accepting Remove revokes widget (404) without deleting generator, enquiries or sibling installations.",
      });

      const { workspaceA, ownerA, ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const savedA = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "P06 Lifecycle Form A",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 6500, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "visits", label: "Visits", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pubA = await publishForm(ownerA.api, workspaceA.id, formA, savedA.revision);
      expect(pubA.status).toBe(200);

      // Second published form on Workspace A for cross-form IE40 authorization tamper check
      const formB = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftB = await readDraft(ownerA.api, workspaceA.id, formB.id);
      expect((await publishForm(ownerA.api, workspaceA.id, formB, draftB.revision)).status).toBe(200);

      const integrationPage = new WebsiteIntegrationPage(ownerA.page);
      const stage = ownerA.page.locator(".integration-stage").filter({ has: integrationPage.heading });

      // IE52 + IE49 + IE46: Merged entry offers ONLY 2 choices (no redundant skip) & works with zero website/plugin setup
      await ownerA.page.setViewportSize({ width: 320, height: 844 });
      await integrationPage.goto({ form: formA.id });
      await expect(integrationPage.heading).toHaveText("Your quotation is live!");
      const entryChoices = stage.locator(".integration-choices button.integration-choice");
      await expect(entryChoices).toHaveCount(2);
      await expect(entryChoices.nth(0)).toContainText("Connect my website");
      await expect(entryChoices.nth(1)).toContainText("Share my quotation directly");
      await expect(stage.getByRole("button", { name: /^Skip\b/iu })).toHaveCount(0);
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_website_integrations where workspace_id = '${workspaceA.id}'`)),
      ).toBe(0);

      // Direct share without website or plugin -> anonymous quote calculation & durable DB enquiry
      await entryChoices.nth(1).click();
      await expect(integrationPage.heading).toHaveText("Share your quotation");
      const directAnon = await openAnonymousSession(browser, qaEnv.baseURL);
      const p06LeadEmail = syntheticEmail("p06-direct");
      try {
        await directAnon.page.goto(`/quote/${formA.slug}?via=shared`);
        await directAnon.page.getByRole("spinbutton", { name: /Visits/u }).fill("2");
        await expect(directAnon.page.locator(".estimate").first().locator('[role="status"] strong').first()).toHaveText("US$115.00");
        await expect(directAnon.page.getByLabel("Your name")).toBeVisible();
        await directAnon.page.getByLabel("Your name").fill("No Plugin Lead");
        await directAnon.page.getByLabel("Email address").fill(p06LeadEmail);
        await directAnon.page.getByLabel("I agree to share my details for this enquiry").check();
        await directAnon.page.locator("form.customer-form button[type='submit']").click();
        await expect(directAnon.page.locator(".enquiry-reference")).toBeVisible();
      } finally {
        await directAnon.context.close();
      }
      expect(
        Number(
          harness.queryScalar(
            `select total_cents from public.workspace_quote_enquiries where workspace_id = '${workspaceA.id}' and lower(customer_email) = '${p06LeadEmail}'`,
          ),
        ),
      ).toBe(11_500);

      // IE45 + IE36 + IE50 + IE51: Failure recovery fallback + 320/390/1440 responsive traversal across method -> address -> platform -> install -> placement -> verify
      const assertNoApiKeyInputs = async () => {
        await expect(stage.getByLabel(/api.?key|secret|access.?token|password|credential/iu)).toHaveCount(0);
      };

      const wpSite = "https://p06-wp.example.com/blog/";
      const routePattern = `**/api/workspaces/${workspaceA.id}/website-integrations`;
      let detectFailOnce = true;
      await ownerA.page.route(routePattern, async (route) => {
        if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "detect") {
          const w = String(route.request().postDataJSON()?.website ?? "");
          if (detectFailOnce) {
            detectFailOnce = false;
            await route.fulfill({ status: 503, json: { error: "Website check timed out." } });
            return;
          }
          await route.fulfill({ json: { platform: "wordpress", reachable: true, website: w } });
          return;
        }
        await route.fallback();
      });

      await integrationPage.goto({ form: formA.id });
      await stage.getByRole("button", { name: /Connect my website/iu }).click();
      await expect(integrationPage.heading).toHaveText("Connect your website");
      await assertNoApiKeyInputs();
      // IE51: Recommended `button` is checked by default alongside accessible `inline` radio
      await expect(stage.getByRole("radio", { name: /Add a quotation button/iu })).toBeChecked();
      await expect(stage.getByRole("radio", { name: /Display inside my website/iu })).toBeEnabled();
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);

      // Select `inline`, test 503 failed detect preserves immediate hosted fallback link + share option (IE45)
      await stage.getByRole("radio", { name: /Display inside my website/iu }).check();
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("What's your website address?");
      await assertNoApiKeyInputs();
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);

      await stage.getByLabel("Website address").fill(wpSite);
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(stage.getByRole("alert")).toContainText("Website check timed out.");
      await expect(ownerA.page.locator(`footer.integration-fallback a[href="/quote/${formA.slug}"]`)).toBeVisible();
      await expect(ownerA.page.locator("footer.integration-fallback").getByRole("button", { name: "Share my quotation directly" })).toBeVisible();

      // Retry detect -> WordPress identified -> continue to Install InstantQuote (IE38 exact wp-admin href + IE48 explanations + IE51 unforced switch)
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("WordPress identified");
      await assertNoApiKeyInputs();
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);

      await stage.getByRole("button", { name: "Continue with WordPress", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Install InstantQuote");
      await assertNoApiKeyInputs();
      await expect(stage).toContainText("Open WordPress with an administrator account. Directory availability is unverified.");
      await expect(stage).toContainText("Use a desktop editor if your mobile editor can’t place or publish the widget.");
      const adminLink = stage.getByRole("link", { name: /Open WordPress admin/iu });
      await expect(adminLink).toHaveAttribute("href", "https://p06-wp.example.com/blog/wp-admin/");
      await expect(stage.getByRole("button", { name: "Add a website button instead" })).toBeVisible();
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);

      // Placement preview screen at 320px, then switch to 1440px and Verify screen
      await stage.getByRole("button", { name: "Preview my quotation", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Where should your quotation appear?");
      await expect(stage.locator('iframe[title="Published quotation placement preview"]')).toBeVisible();
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 320);

      await ownerA.page.setViewportSize({ width: 1440, height: 900 });
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 1440);
      await stage.getByRole("button", { name: "Verify installation", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Verify your installation");
      await assertNoApiKeyInputs();
      await expect(ownerA.page.locator(`footer.integration-fallback a[href="/quote/${formA.slug}"]`)).toBeVisible();

      // Switch responsive viewport to 390px and complete Wix vs Button comparison without invented marketplace links (IE36 + IE38 + IE48)
      await ownerA.page.setViewportSize({ width: 390, height: 844 });
      await ownerA.page.unroute(routePattern);
      const wixSaveRes = await ownerA.api.postWebsiteIntegration(
        workspaceA.id,
        buildWebsiteIntegrationPayload(formA.id, {
          action: "save",
          method: "inline",
          platform: "wix",
          step: "install",
          website: "https://p06-wix.example.com",
        }),
      );
      expect(wixSaveRes.status()).toBe(201);
      await integrationPage.goto({ form: formA.id });
      await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p06-wix.example.com" }).getByRole("button", { name: "Resume" }).click();
      await expect(integrationPage.heading).toHaveText("Display your quotation on Wix");
      await expect(stage.getByRole("link", { name: /Open WordPress admin/iu })).toHaveCount(0);
      await expect(stage).toContainText("Adjust the element height in your desktop and mobile layouts.");
      await assertNoHorizontalOverflow(ownerA.page);
      await assertInteractiveGeometryAndNoOverlap(stage, 390);

      // Sibling button installation from UI (`Add a website button instead`) + hosted verification (IE50: direct + button + widget all available)
      await integrationPage.goto({ form: formA.id });
      await stage.getByRole("button", { name: /Connect my website/iu }).click();
      await stage.getByRole("radio", { name: /Add a quotation button/iu }).check();
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await stage.getByLabel("Website address").fill("https://p06-btn.example.com");
      await ownerA.page.route(routePattern, async (route) => {
        if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "detect") {
          await route.fulfill({ json: { platform: "squarespace", reachable: true, website: "https://p06-btn.example.com/" } });
          return;
        }
        await route.fallback();
      });
      await test.step("wizard Squarespace platform detection", () => observeWebsitePlatformDetection(
        ownerA.page, `/api/workspaces/${workspaceA.id}/website-integrations`, "https://p06-btn.example.com/", testInfo,
        () => stage.getByRole("button", { name: "Continue", exact: true }).click(),
        () => expect(integrationPage.heading).toHaveText("Squarespace identified"),
        "squarespace",
      ));
      await stage.getByRole("button", { name: "Continue with Squarespace", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("Add your quotation button");
      await assertNoApiKeyInputs();
      await expect(stage.locator('a[href^="http"]')).toHaveCount(0);
      await ownerA.page.unroute(routePattern);

      // IE40 Scoped authorization without manual credentials + cross-form / cross-workspace blocks
      const wpListRes = await ownerA.api.getWebsiteIntegrations(workspaceA.id, formA.id);
      const wpRecord = (await wpListRes.json() as Array<{ id: string; website: string }>).find((r) => r.website.includes("p06-wp.example.com"))!;
      expect(wpRecord).toBeTruthy();
      const verifier = randomBytes(32).toString("hex");
      const challenge = createHash("sha256").update(verifier).digest("hex");

      // Negative IE40: wrong form ID on authorize returns 404; different workspace owner B returns 403/404
      expect(
        (await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formB.id, id: wpRecord.id, action: "authorize", website: wpRecord.website, challenge })).status(),
      ).toBe(404);
      expect(
        [403, 404].includes(
          (await ownerB.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: wpRecord.id, action: "authorize", website: wpRecord.website, challenge })).status(),
        ),
      ).toBe(true);

      // Legitimate approve & handshake
      expect(
        (await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: wpRecord.id, action: "authorize", website: wpRecord.website, challenge })).status(),
      ).toBe(200);
      const anonCheck = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const handRes = await anonCheck.api.verifyWordPressConnection({ website: wpRecord.website, verifier });
        expect(handRes.status()).toBe(200);
        const handBody = (await handRes.json()) as Record<string, unknown>;
        expect(handBody).toMatchObject({ installation: wpRecord.id, slug: formA.slug });
        expect(Object.keys(handBody)).not.toContain("verifier");

        expect((await anonCheck.api.getPublicWidget(wpRecord.id, undefined, { Origin: "https://p06-wp.example.com" })).status()).toBe(200);

        // IE31: Code-free UI disconnection — dismiss preserves record; accept revokes widget (404) while preserving generator, enquiry lead & sibling installations
        await integrationPage.goto({ form: formA.id });
        const wpListItem = integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p06-wp.example.com" });
        await expect(wpListItem).toContainText("Connected to WordPress");

        ownerA.page.once("dialog", (d) => d.dismiss());
        await wpListItem.getByRole("button", { name: "Remove" }).click();
        await expect(wpListItem).toBeVisible();

        ownerA.page.once("dialog", (d) => d.accept());
        await wpListItem.getByRole("button", { name: "Remove" }).click();
        await expect(integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p06-wp.example.com" })).toHaveCount(0);

        // Revoked widget returns 404 publicly, while sibling installations, published form & leads remain completely intact
        expect((await anonCheck.api.getPublicWidget(wpRecord.id, undefined, { Origin: "https://p06-wp.example.com" })).status()).toBe(404);
        expect((await anonCheck.api.getPublicQuotePage(formA.slug)).status()).toBe(200);
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceA.id}' and lower(customer_email) = '${p06LeadEmail}'`)),
        ).toBe(1);
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_website_integrations where workspace_id = '${workspaceA.id}' and form_id = '${formA.id}'`)),
        ).toBe(2);
      } finally {
        await anonCheck.context.close();
      }
    },
  );

  test(
    "IQ-P4-03-P07-COEXISTENCE-DETECTION-UX: Same-form coexisting methods, UI method swap, centralized lead inbox, Free allowance, progressive disclosure, no-jargon/no-support self-serve & failed setup preservation @phase4 @integration",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration (P07 Coexistence, Detection & UX)",
        requirementId: "IE05,IE08,IE17,IE19,IE31,IE53,IE54,IE55,IE56,IE57,IE58,IE59,IE60,IE62,IE63,IE69,IE70,PW11,PW18,PW22",
        scenarioId: "Coexisting Methods on Same Form, UI Method Switch, Centralized Inbox & Progressive UX",
        testCaseId: "IQ-P4-03-P07-COEXISTENCE-DETECTION-UX",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Single Free generator coexists across shared link, button, inline and popup widgets, recording identical oracle totals ($150.00) in one workspace inbox with accurate per-source attribution; UI toggles inline <-> popup and removes button cleanly; no-website + failed-integration workspace keeps core quotation/leads intact; details/advanced disclosures default closed; zero jargon or paid AI dependencies exist.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
      const accessPolicy = () => harness.queryJsonRows(`
        select coalesce(public.workspace_pricing_policy(w.id)->>'token', 'legacy') as policy,
          w.quote_form_publish_limit, public.workspace_email_allowed(w.id) as automated_email
        from public.workspaces w where w.id = '${workspace.id}'
      `);
      const defaultAccess = accessPolicy();
      expect(defaultAccess).toMatchObject([{ policy: "legacy", automated_email: false }]);
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "P07 Unified Coexistence Form",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] },
          { id: "supplies", label: "Cleaning supplies", kind: "checkbox", required: false, rate: 1500, options: [] },
        ],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // IE53 + IE57: Connect inline + popup + button on the SAME active Free-plan generator with $0 extra fee
      const hostOrigin = "https://p07-coexist.example.com";
      const anon = await openAnonymousSession(browser, qaEnv.baseURL, {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      });
      await allowChromiumLocalWidgetNetwork(anon.context, hostOrigin);
      const widgetOrigin = await widgetTransport(anon.page, qaEnv.baseURL);

      const connectSameForm = async (mode: "inline" | "popup") => {
        const createRes = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method: "inline",
            platform: "wordpress",
            step: "install",
            website: hostOrigin,
          }),
        );
        expect(createRes.status()).toBe(201);
        const { id } = (await createRes.json()) as { id: string };
        if (mode === "popup") {
          expect(
            (
              await owner.api.postWebsiteIntegration(workspace.id, {
                form: form.id,
                id,
                action: "widget",
                mode: "popup",
                settings: { label: "Coexist Popup", color: "#214e75", position: "right", style: "both", floating: false },
              })
            ).status(),
          ).toBe(200);
        }
        const verifier = randomBytes(32).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        expect(
          (await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id, action: "authorize", website: `${hostOrigin}/`, challenge })).status(),
        ).toBe(200);
        expect((await anon.api.verifyWordPressConnection({ website: hostOrigin, verifier })).status()).toBe(200);
        return id;
      };

      try {
        const instInline = await connectSameForm("inline");
        const instPopup = await connectSameForm("popup");
        const btnSave = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method: "button",
            platform: "shopify",
            step: "install",
            website: `${hostOrigin}/contact`,
          }),
        );
        expect(btnSave.status()).toBe(201);
        const btnId = ((await btnSave.json()) as { id: string }).id;

        const installations = () => harness.queryJsonRows<{ id: string; widget_mode: string; connected_at: string | null }>(`
          select id, form_id, method, widget_mode, connected_at from public.workspace_website_integrations
          where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by id
        `);
        expect(installations()).toHaveLength(3);
        expect(installations()).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: instInline, widget_mode: "inline", connected_at: expect.any(String) }),
          expect.objectContaining({ id: instPopup, widget_mode: "popup", connected_at: expect.any(String) }),
          expect.objectContaining({ id: btnId, method: "button" }),
        ]));
        for (const id of [instInline, instPopup]) {
          const anonymousManifest = await anon.api.getPublicWidget(id);
          expect(anonymousManifest.status()).toBe(404);
          expect(anonymousManifest.headers()["access-control-allow-origin"]).toBeUndefined();
          expect(await anonymousManifest.text()).toBe("");
        }

        const resizeOrigin = "https://p07-quotation.example.test";
        // The plugin requires HTTPS. Forward this synthetic origin to the isolated app.
        await anon.page.route(`${resizeOrigin}/**`, async (route) => {
          const { pathname, search } = new URL(route.request().url());
          const response = await route.fetch({ url: new URL(pathname + search, qaEnv.baseURL).href });
          await route.fulfill({ response });
        });
        const unconnectedHost = "https://p07-unconnected.example.com";
        await allowChromiumLocalWidgetNetwork(anon.context, unconnectedHost);
        await anon.page.route(`${unconnectedHost}/`, (route) => route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: buildHostHtml(widgetOrigin, [{ installationId: instPopup, slug: form.slug }]),
        }));
        await anon.page.goto(`${unconnectedHost}/`, { waitUntil: "commit" });
        const fallback = anon.page.getByRole("link", { name: "Open quotation on InstantQuote", exact: true });
        await expect(fallback).toHaveAttribute("href", `${widgetOrigin}/quote/${form.slug}`);
        await expect(anon.page.locator("iframe, dialog")).toHaveCount(0);
        expect(installations()).toHaveLength(3);

        const wordpressResize = await readFile(new URL(
          "../../../../integrations/wordpress/instantquote/assets/resize.js", import.meta.url,
        ), "utf8");
        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const pathname = new URL(route.request().url()).pathname;
          if (pathname === "/qa-resize.js") {
            await route.fulfill({ contentType: "text/javascript", body: wordpressResize });
            return;
          }
          if (pathname === "/") {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: `<!doctype html><html><head><link rel="stylesheet" href="${widgetOrigin}/widgets/quotation.css"></head><body>
                <a href="${qaEnv.baseURL}/quote/${form.slug}?via=button">Website quote button</a>
                <div id="slot-inline" class="instantquote-embed" data-instantquote-widget="${instInline}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instInline}">
                  <a href="${widgetOrigin}/quote/${form.slug}">Inline Quote</a>
                </div>
                <div id="slot-popup" class="instantquote-embed" data-instantquote-widget="${instPopup}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instPopup}">
                  <a href="${widgetOrigin}/quote/${form.slug}">Popup Quote</a>
                </div>
                <iframe data-instantquote-frame title="WordPress resizing quotation" height="760"
                  src="${resizeOrigin}/embed/${form.slug}?installation=${instInline}"></iframe>
                <script defer src="/qa-resize.js"></script>
                <script defer src="${widgetOrigin}/widgets/quotation.js"></script>
              </body></html>`,
            });
            return;
          }
          await route.abort();
        });

        // IE55 + IE56: Same active generator & pricing ($100 + 2*$25 = $150.00) across shared link, button, inline & popup into ONE centralized inbox
        const oracle = calculateConfiguredQuoteOracle({ baseCents: 10_000, lineItems: [{ cents: 5000 }] });
        expect(oracle.totalCents).toBe(15_000);

        const emailShared = syntheticEmail("p07-shared");
        const emailButton = syntheticEmail("p07-button");
        const emailInline = syntheticEmail("p07-inline");
        const emailPopup = syntheticEmail("p07-popup");

        const inspectPricing = async (surface: import("@playwright/test").Page | import("@playwright/test").FrameLocator) => {
          await expect(surface.locator("main[data-published-version]")).toHaveAttribute("data-published-version", "1");
          await expect(surface.locator("form.customer-form")).toBeVisible();
          await surface.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
          const estimate = surface.locator(".estimate").first();
          await estimate.getByText("View breakdown", { exact: true }).click();
          await expect(estimate.locator(".estimate-line").filter({ hasText: "Rooms" }).locator("dd")).toHaveText("$50.00");
          const supplies = surface.getByRole("checkbox", { name: "Cleaning supplies" });
          await supplies.check();
          await expect(estimate.locator(".estimate-line").filter({ hasText: "Cleaning supplies" }).locator("dd")).toHaveText("$15.00");
          await expect(estimate.locator('[role="status"] strong')).toHaveText("$165.00");
          await supplies.uncheck();
          await expect(estimate.locator(".estimate-line").filter({ hasText: "Cleaning supplies" })).toHaveCount(0);
          await expect(estimate.locator('[role="status"] strong')).toHaveText("$150.00");
        };
        for (const [url, email] of [
          [`/quote/${form.slug}?via=shared`, emailShared],
          [`/quote/${form.slug}?via=button`, emailButton],
        ] as const) {
          if (email === emailButton) {
            await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
            await anon.page.getByRole("link", { name: "Website quote button" }).click();
            await expect(anon.page).toHaveURL(new URL(url, qaEnv.baseURL).href);
          } else {
            await anon.page.goto(url);
          }
          await inspectPricing(anon.page);
          if (await anon.page.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
            await anon.page.getByRole("button", { name: "Continue", exact: true }).click();
          }
          await anon.page.getByLabel("Your name").fill("Coexist Visitor");
          await anon.page.getByLabel("Email address").fill(email);
          await anon.page.getByLabel("I agree to share my details for this enquiry").check();
          await anon.page.locator("form.customer-form button[type='submit']").click();
          await expect(anon.page.locator(".enquiry-reference")).toBeVisible();
        }

        const waitForManifest = (id: string) => anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/website-integrations/widget/${id}`);
        const manifests = [waitForManifest(instInline), waitForManifest(instPopup)];
        const embedResponse = anon.page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.origin === widgetOrigin && url.pathname === `/embed/${form.slug}`
            && url.searchParams.get("installation") === instInline;
        });
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        for (const [index, manifest] of (await Promise.all(manifests)).entries()) {
          expect(manifest.status()).toBe(200);
          expect(manifest.headers()).toMatchObject({
            "access-control-allow-origin": hostOrigin, vary: expect.stringContaining("Origin"),
            "cache-control": "no-store",
          });
          expect(await manifest.json()).toMatchObject({
            mode: index === 0 ? "inline" : "popup", title: "P07 Unified Coexistence Form",
            hosted: `/quote/${form.slug}`,
            embed: `/embed/${form.slug}?installation=${index === 0 ? instInline : instPopup}`,
          });
        }
        const servedEmbed = await embedResponse;
        expect(servedEmbed.status()).toBe(200);
        expect(servedEmbed.headers()["content-security-policy"]).toMatch(/frame-ancestors 'self' https:/u);
        expect(servedEmbed.headers()["referrer-policy"]).toBe("no-referrer");
        const inlineFrame = anon.page.locator("#slot-inline iframe.iq-inline-quotation").contentFrame();
        await expect(inlineFrame.locator("form.customer-form")).toBeVisible();
        const resizingFrame = anon.page.frameLocator('iframe[title="WordPress resizing quotation"]');
        const parentFrame = anon.page.locator('iframe[title="WordPress resizing quotation"]');
        await expect(parentFrame).toHaveAttribute("src", /instance=/u);
        // Chromium may suspend animation frames for offscreen cross-origin contents.
        await parentFrame.scrollIntoViewIfNeeded();
        await expect.poll(() => parentFrame.evaluate((frame) => frame.style.height)).not.toBe("");
        const initialHeight = (await parentFrame.boundingBox())?.height ?? 0;
        expect(initialHeight).toBeGreaterThanOrEqual(240);
        const siblingFrame = anon.page.locator("#slot-inline iframe.iq-inline-quotation");
        const siblingHeight = (await siblingFrame.boundingBox())?.height ?? 0;
        expect(siblingHeight).toBeGreaterThan(0);
        await resizingFrame.getByText("View breakdown", { exact: true }).click();
        await expect.poll(async () => (await parentFrame.boundingBox())?.height ?? 0).toBeGreaterThan(initialHeight);
        const resizedHeight = await parentFrame.evaluate((frame) => frame.style.height);
        expect(resizedHeight).toMatch(/^\d+px$/u);
        await expect(parentFrame).toHaveCSS("height", resizedHeight);
        expect((await parentFrame.boundingBox())?.height).toBeLessThanOrEqual(2400);
        expect((await siblingFrame.boundingBox())?.height).toBe(siblingHeight);

        await inspectPricing(inlineFrame);
        if (await inlineFrame.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
          await inlineFrame.getByRole("button", { name: "Continue", exact: true }).click();
        }
        await inlineFrame.getByLabel("Your name").fill("Coexist Inline");
        await inlineFrame.getByLabel("Email address").fill(emailInline);
        await inlineFrame.getByLabel("I agree to share my details for this enquiry").check();
        await inlineFrame.locator("form.customer-form button[type='submit']").click();
        await expect(inlineFrame.locator(".enquiry-reference")).toBeVisible();
        // The receipt legitimately resizes its own iframe. Bring it onscreen and let the
        // child ResizeObserver update the parent before checking popup isolation.
        if (await siblingFrame.evaluate((el) => new URL((el as HTMLIFrameElement).src).searchParams.has("instance"))) {
          await siblingFrame.scrollIntoViewIfNeeded();
          await expect.poll(async () => {
            const height = (await siblingFrame.boundingBox())?.height ?? 0;
            const content = await inlineFrame.locator("main.public-embed > :first-child").evaluate((el) => el.getBoundingClientRect().height);
            const padding = height - content;
            return padding >= 0 && padding <= 32;
          }).toBe(true);
        }
        const siblingAfterReceipt = await siblingFrame.evaluate((el) => el.style.height || el.getAttribute("height"));

        const launcher = anon.page.locator("#slot-popup > a.iq-widget-launch");
        await expect(launcher).toHaveAccessibleName("Coexist Popup");
        await expect(launcher).toHaveAttribute("aria-haspopup", "dialog");
        await launcher.click();
        const dlg = anon.page.locator("dialog.iq-quotation-dialog");
        await expect(dlg).toBeVisible();
        const popupFrame = dlg.frameLocator("iframe.iq-popup-frame");
        await expect(dlg.locator("iframe.iq-popup-frame")).toHaveAttribute("title", "P07 Unified Coexistence Form");
        await expect(dlg.locator(".iq-dialog-status")).toBeHidden();
        await inspectPricing(popupFrame);
        const popupSrc = await dlg.locator("iframe.iq-popup-frame").getAttribute("src");
        const popupRooms = popupFrame.getByRole("spinbutton", { name: /Rooms/u });
        await popupRooms.press("Escape");
        await expect(dlg).toBeHidden();
        await expect(launcher).toBeFocused();
        expect(await siblingFrame.evaluate((el) => el.style.height || el.getAttribute("height"))).toBe(siblingAfterReceipt);
        await launcher.click();
        await expect(dlg).toBeVisible();
        await expect(dlg.locator("iframe.iq-popup-frame")).toHaveAttribute("src", popupSrc!);
        await expect(popupRooms).toHaveValue("2");
        if (await popupFrame.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
          await popupFrame.getByRole("button", { name: "Continue", exact: true }).click();
        }
        await popupFrame.getByLabel("Your name").fill("Coexist Popup");
        await popupFrame.getByLabel("Email address").fill(emailPopup);
        await popupFrame.getByLabel("I agree to share my details for this enquiry").check();
        await popupFrame.locator("form.customer-form button[type='submit']").click();
        await expect(popupFrame.locator(".enquiry-reference")).toBeVisible();

        const readLeads = () => harness.queryJsonRows<{
          id: string; email: string; analytics_source: string; source: string; total_cents: number;
        }>(`
          select id, lower(customer_email) as email, analytics_source, source, total_cents, quote_version, currency
          from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by id
        `);
        const persisted = readLeads();
        expect(persisted).toHaveLength(4);
        expect(new Set(persisted.map(({ id }) => id)).size).toBe(4);
        for (const [email, analyticsSource, source] of [
          [emailShared, "shared", "hosted"], [emailButton, "button", "hosted"],
          [emailInline, "inline", "inline"], [emailPopup, "popup", "popup"],
        ]) {
          expect(persisted.find((lead) => lead.email === email)).toMatchObject({
            analytics_source: analyticsSource, source, total_cents: 15_000, quote_version: 1, currency: "USD",
          });
        }
        const leadsRes = await owner.api.getEnquiries(workspace.id);
        expect(leadsRes.status()).toBe(200);
        const leadsBody = (await leadsRes.json()) as { enquiries: Array<{ reference: string; email: string | null; totalCents: number; source: string }> };
        expect(leadsBody.enquiries).toHaveLength(4);
        for (const lead of persisted) {
          expect(leadsBody.enquiries.find(({ reference }) => reference === lead.id)).toMatchObject({
            email: lead.email, totalCents: lead.total_cents, source: lead.source,
          });
        }

        // IE54 + IE60 + IE59 + IE62: Browser UI method switch (Inline -> Popup -> Inline), progressive disclosure closed by default, plain-language & zero support-call gates
        const integrationPage = new WebsiteIntegrationPage(owner.page);
        const stage = owner.page.locator(".integration-stage").filter({ has: integrationPage.heading });
        await integrationPage.goto({ form: form.id });
        await expect(integrationPage.heading).toHaveText("Your quotation is live!");
        await expect(stage).not.toContainText(/Schedule call|Book onboarding call|Contact support to activate/iu);

        // Resume inline installation -> disclosure details MUST start closed (IE60)
        await integrationPage.installationsSection.getByRole("listitem")
          .filter({ hasText: "Inline quotation" }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText("Verify your installation");
        await stage.getByRole("button", { name: "Back", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Install InstantQuote");
        const wpDetails = stage.locator("details.integration-advanced").first();
        expect(await wpDetails.getAttribute("open")).toBeNull();
        await wpDetails.locator("summary").click();
        expect(await wpDetails.getAttribute("open")).not.toBeNull();

        // Switch Inline -> Popup in UI & save
        const customizer = stage.locator(".integration-popup-settings");
        await customizer.getByRole("radio", { name: "Popup", exact: true }).check();
        await customizer.getByRole("button", { name: "Save display" }).click();
        await expect(customizer.getByRole("status")).toHaveText("Display saved.");

        // Removing one connection preserves the other installations, their generator and its enquiries.
        const beforeRemoval = installations();
        const publication = () => harness.queryJsonRows(`
          select v.version, v.configuration from public.workspace_quote_versions v
          join public.workspace_quote_forms f on (f.workspace_id, f.id, f.published_version) = (v.workspace_id, v.form_id, v.version)
          where f.workspace_id = '${workspace.id}' and f.id = '${form.id}'
        `);
        const live = publication();
        expect(live).toMatchObject([{ version: 1 }]);
        await integrationPage.goto({ form: form.id });
        owner.page.once("dialog", (d) => d.accept());
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "Quotation button" }).getByRole("button", { name: "Remove" }).click();
        await expect.poll(installations).toEqual(beforeRemoval.filter(({ id }) => id !== btnId));
        expect(publication()).toEqual(live);
        expect(readLeads()).toEqual(persisted);

        // IE59 + IE60 + IE62 + IE63 + IE69 + IE70: Plain-language error/steps, closed Advanced HTML disclosure, same-origin-only detect call, and failed detect still allows direct hosted quote+enquiry
        const externalDetectRequests: string[] = [];
        owner.page.on("request", (req) => {
          const u = new URL(req.url());
          if (u.origin !== qaEnv.baseURL && req.url().startsWith("http")) externalDetectRequests.push(req.url());
        });
        await integrationPage.goto({ form: form.id });
        await stage.getByRole("button", { name: /Connect my website/iu }).click();
        await expect(stage).toContainText("Choose how visitors will open your quotation.");
        await stage.getByRole("radio", { name: /Display inside my website/u }).check();
        await expect(stage).not.toContainText(/\b(?:CORS|CSP|SDK|OAuth|JWT|Webhook|JSON)\b/u);
        await stage.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(stage).toContainText("We’ll look at your public website to find the right instructions.");

        // Intercept detect cleanly with same-origin unknown result -> verify progressive disclosure + failure leaves hosted quote operational (IE70/IE58)
        const unknownSite = "https://p07-unknown-nosite.example.com";
        const detectRoute = `**/api/workspaces/${workspace.id}/website-integrations`;
        await owner.page.route(detectRoute, async (route) => {
          if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "detect") {
            await route.fulfill({ json: { platform: "unknown", reachable: false } });
            return;
          }
          await route.fallback();
        });
        await stage.getByLabel("Website address").fill(unknownSite);
        await stage.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("We couldn't identify your website platform");
        await stage.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Let's get you started");
        const htmlDisclosure = stage.locator("details.integration-advanced");
        expect(await htmlDisclosure.getAttribute("open")).toBeNull();
        expect(externalDetectRequests).toEqual([]);
        await owner.page.unroute(detectRoute);
        const unverifiedInstallation = await owner.api.postWebsiteIntegration(workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save", method: "inline", platform: "unknown", step: "verify", website: unknownSite,
          }),
        );
        expect(unverifiedInstallation.status()).toBe(201);
        const { id: unverifiedId } = await unverifiedInstallation.json() as { id: string };
        const verified = await owner.api.postWebsiteIntegration(workspace.id, {
          form: form.id, id: unverifiedId, action: "verify", page: unknownSite,
        });
        expect(verified.status()).toBe(200);
        expect(await verified.json()).toMatchObject({
          id: unverifiedId, checks: { website: "unverified", placement: "unverified", verifiedVersion: 1 },
        });

        // Hosted quotation still accepts an enquiry after failed/inconclusive integration setup (IE58 + IE70)
        await anon.page.goto(`/quote/${form.slug}?via=unrecognized`);
        await anon.page.getByRole("spinbutton", { name: /Rooms/u }).fill("2");
        await expect(anon.page.locator('.estimate [role="status"] strong').first()).toHaveText("$150.00");
        const fallbackEmail = syntheticEmail("p07-ie70-fallback");
        if (await anon.page.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
          await anon.page.getByRole("button", { name: "Continue", exact: true }).click();
        }
        await anon.page.getByLabel("Your name").fill("Post Failure Lead");
        await anon.page.getByLabel("Email address").fill(fallbackEmail);
        await anon.page.getByLabel("I agree to share my details for this enquiry").check();
        await anon.page.locator("form.customer-form button[type='submit']").click();
        await expect(anon.page.locator(".enquiry-reference")).toBeVisible();
        expect(readLeads().find(({ email }) => email === fallbackEmail)).toMatchObject({
          id: await anon.page.locator(".enquiry-reference").textContent(), total_cents: 15_000,
          currency: "USD", quote_version: 1, source: "hosted", analytics_source: "unknown",
        });
        const analytics = await owner.api.getConversionAnalytics(workspace.id, { days: 30, form: form.id });
        expect(analytics.status()).toBe(200);
        const report = await analytics.json() as { enquiries: number; sources: Array<{ source: string; enquiries: number }> };
        expect(report.enquiries).toBe(5);
        for (const source of ["shared", "button", "inline", "popup", "unknown"]) {
          expect(report.sources.find((row) => row.source === source)?.enquiries, source).toBe(1);
        }
        expect(publication()).toEqual(live);
        expect(accessPolicy()).toEqual(defaultAccess);
        expect(harness.queryJsonRows(`
          select id from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'
        `)).toEqual([]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-04-P08-POPUP-FULL-MATRIX: Existing site CTA trigger, customizer defaults/styles/Navy+reset, boundary rejections, 320/390/768/1440 long-form dialog scroll, scrollY restoration, bundle size budget, Free+member entitlements, popup<->inline lifecycle & blocked-frame hosted handoff @phase4 @integration @security",
    async ({ browser, harness, provisionRoleMatrix, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.4 Popup Widget (P08 Complete Matrix & Boundaries)",
        requirementId: "PW03,PW04,PW07,PW11,PW13,PW14,PW15,PW17,PW18,PW19,PW20,PW21,PW22",
        scenarioId: "Popup Trigger Compatibility, Visual Customization, Multi-Viewport Dialog, Scroll Preservation, Lifecycle & Blocked Fallback Handoff",
        testCaseId: "IQ-P4-04-P08-POPUP-FULL-MATRIX",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Free workspace configures all popup text/icon/color/position options with zero code and single connection row; existing outside <a href='/quote/slug'> triggers popup and restores focus+scrollY; invalid/control-char popup settings reject 400 and member rejects 403; dialog adapts cleanly across 320/390/768/1440px with long-form scroll; asset bundles remain lightweight without duplication; blocked popup hands off via real target=_blank link to hosted form and persists DB enquiry; mode switch & Remove keep form and leads intact.",
      });

      const brandColor = "#0f766e";
      const customCta = "Get P08 Popup Estimate";
      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "USD", market: "US" });
      await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({
          name: "P08 Popup Cleaning",
          color: brandColor,
          currency: "USD",
          locale: "en-US",
          countryCode: "US",
          contactEmail: owner.user.email,
        }),
      );

      // Long-content published form on Free workspace (`PW07` long scroll + `PW11` hosted<->popup renderer/pricing parity + `PW22` Free allowance)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        title: "P08 Free Popup Experience",
        currencyOverride: "USD",
        appearance: { primary: brandColor, font: "serif", button: "pill", cta: customCta },
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "tier",
            label: "Cleaning package",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "std", label: "Standard", cents: 0 },
              { id: "deep", label: "Deep Clean", cents: 5000 },
            ],
          },
          { id: "windows", label: "Extra windows", kind: "quantity", required: false, rate: 2500, options: [] },
          { id: "note_a", label: "Property entry guidance", kind: "text", required: false, rate: 0, options: [] },
          { id: "note_b", label: "Parking instructions", kind: "text", required: false, rate: 0, options: [] },
          { id: "note_c", label: "Pet & alarm notes", kind: "text", required: false, rate: 0, options: [] },
        ],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // Connect ONE WordPress installation (`PW13` reuse single connection row across modes)
      const hostOrigin = "https://p08-popup-site.example.com";
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      await allowChromiumLocalWidgetNetwork(anon.context, hostOrigin);
      const widgetOrigin = await widgetTransport(anon.page, qaEnv.baseURL);
      try {
        const saveRes = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method: "inline",
            platform: "wordpress",
            step: "install",
            website: hostOrigin,
          }),
        );
        expect(saveRes.status()).toBe(201);
        const { id: instId } = (await saveRes.json()) as { id: string };
        const verifier = randomBytes(32).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        expect(
          (await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id: instId, action: "authorize", website: `${hostOrigin}/`, challenge })).status(),
        ).toBe(200);
        expect((await anon.api.verifyWordPressConnection({ website: hostOrigin, verifier })).status()).toBe(200);
        const initialConnection = harness.queryJsonRows<{ id: string; widget_mode: string; connected_at: string | null }>(
          `select id, widget_mode, connected_at::text as connected_at from public.workspace_website_integrations where workspace_id = '${workspace.id}' and form_id = '${form.id}' and id = '${instId}'`,
        )[0];
        expect(initialConnection?.connected_at).toBeTruthy();

        // PW04 + PW22 negative validation: member role 403 denied; malformed/control-char/extra-key/oversized settings rejected 400
        expect(
          (
            await member.api.postWebsiteIntegration(workspace.id, {
              form: form.id,
              id: instId,
              action: "widget",
              mode: "popup",
              settings: { label: "Get a Quote", color: null, position: "right", style: "both", floating: false },
            })
          ).status(),
        ).toBe(403);

        for (const badSettings of [
          { label: "   ", color: null, position: "right", style: "both", floating: false },
          { label: "Line\nBreak", color: null, position: "right", style: "both", floating: false },
          { label: "Good Label", color: "#12345z", position: "right", style: "both", floating: false },
          { label: "Good Label", color: null, position: "center", style: "both", floating: false },
          { label: "Good Label", color: null, position: "right", style: "badge", floating: false },
        ]) {
          expect(
            (await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id: instId, action: "widget", mode: "popup", settings: badSettings })).status(),
          ).toBe(400);
        }

        // PW04 + PW14 + PW20 + PW21: UI no-code popup customization (`Get a Quote`, Navy #172554, Bottom left, Icon+text, Mobile/Desktop preview) & Save display
        const integrationPage = new WebsiteIntegrationPage(owner.page);
        await integrationPage.goto({ form: form.id });
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p08-popup-site.example.com" }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText("Verify your installation");
        await owner.page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Install InstantQuote");
        const stage = owner.page.locator(".integration-stage").filter({ has: integrationPage.heading });
        await stage.locator("details.integration-advanced summary").filter({ hasText: /Quotation display/u }).click();
        const customizer = stage.locator(".integration-popup-settings");

        await customizer.getByRole("radio", { name: "Popup", exact: true }).check();
        await customizer.getByText("Customize your quotation button", { exact: true }).click();
        // Verify sensible defaults before modifying
        await expect(customizer.getByLabel("Button text")).toHaveValue("Get a Quote");
        await expect(customizer.getByRole("radio", { name: "Brand", exact: true })).toBeChecked();
        await expect(customizer.getByRole("radio", { name: "Icon + text", exact: true })).toBeChecked();
        await expect(customizer.getByLabel("Show a floating quotation button")).not.toBeChecked();
        // PW14: zero mandatory programming inputs/code blocks during popup customization
        await expect(stage.locator("textarea, pre, code")).toHaveCount(0);

        // Configure Navy (#172554), Text-only then Icon-only then Icon+text, Bottom left floating, toggle Mobile/Desktop, check PW20 ad-free preview
        await customizer.getByRole("radio", { name: "Text", exact: true }).check();
        await expect(customizer.locator('iframe[title="Live quotation popup preview"]').contentFrame().locator(".iq-launch-symbol")).toHaveCount(0);
        await customizer.getByRole("radio", { name: "Icon", exact: true }).check();
        await customizer.getByRole("radio", { name: "Icon + text", exact: true }).check();
        await customizer.getByRole("radio", { name: "Navy", exact: true }).check();
        await customizer.getByLabel("Show a floating quotation button").check();
        await customizer.getByRole("radio", { name: "Bottom left", exact: true }).check();

        // Whitespace-only label disables Save display safely
        await customizer.getByLabel("Button text").fill("   ");
        await expect(customizer.getByRole("button", { name: "Save display" })).toBeDisabled();
        await customizer.getByLabel("Button text").fill("Get a Quote");

        const previewFrame = customizer.locator('iframe[title="Live quotation popup preview"]');
        await expect(previewFrame.contentFrame().locator('[aria-label="Advertisement"], [data-ad-slot]')).toHaveCount(0);
        await customizer.getByRole("button", { name: "Mobile" }).click();
        await expect(previewFrame).toHaveAttribute("data-device", "mobile");
        await customizer.getByRole("button", { name: "Desktop" }).click();
        await expect(previewFrame).toHaveAttribute("data-device", "desktop");

        await customizer.getByRole("button", { name: "Save display" }).click();
        await expect(customizer.getByRole("status")).toHaveText("Display saved.");

        // Confirm PW13: still ONLY 1 installation row (preserving exact original instId & connected_at) in PostgreSQL after switching Inline -> Popup
        expect(
          harness.queryJsonRows<{ id: string; widget_mode: string; connected_at: string | null }>(
            `select id, widget_mode, connected_at::text as connected_at from public.workspace_website_integrations where workspace_id = '${workspace.id}' and form_id = '${form.id}'`,
          ),
        ).toEqual([{ id: instId, widget_mode: "popup", connected_at: initialConnection.connected_at }]);

        // Build scrollable host page with an EXISTING website CTA button outside `.instantquote-embed` (`PW03` + `PW15`)
        const assetSizes: Record<string, number> = {};
        const completedAssets: string[] = [];
        let iframeFetches = 0;
        anon.page.on("requestfinished", (req) => {
          const url = new URL(req.url());
          if (url.origin === widgetOrigin && url.pathname.startsWith("/widgets/")) completedAssets.push(url.pathname);
        });
        anon.page.on("request", (req) => {
          const url = new URL(req.url());
          if (url.origin === widgetOrigin && url.pathname === `/embed/${form.slug}`) iframeFetches += 1;
        });
        anon.page.on("response", async (res) => {
          const p = new URL(res.url()).pathname;
          if (new URL(res.url()).origin === widgetOrigin && (p === "/widgets/quotation.js" || p === "/widgets/quotation.css")) {
            assetSizes[p] = (await res.body().catch(() => Buffer.alloc(0))).byteLength;
          }
        });

        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const u = new URL(route.request().url());
          if (u.pathname === "/other-page") {
            await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><h1>Other Page</h1>" });
            return;
          }
          if (u.pathname === "/") {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1" />
                <link rel="stylesheet" href="${widgetOrigin}/widgets/quotation.css">
                <style>body{margin:0;padding:24px;font-family:system-ui;} .spacer{height:750px;}</style>
              </head><body>
                <h1 id="host-h1">Scrollable Portfolio</h1>
                <a id="unrelated-host-link" href="${hostOrigin}/other-page">Portfolio Work</a>
                <div class="spacer"></div>
                <a id="existing-site-hero-cta" href="${widgetOrigin}/quote/${form.slug}">Book Your Clean</a>
                <div class="spacer"></div>
                <div id="mount-a" class="instantquote-embed" data-instantquote-widget="${instId}"
                  data-instantquote-manifest="${widgetOrigin}/api/website-integrations/widget/${instId}">
                  <a href="${widgetOrigin}/quote/${form.slug}">Fallback link</a>
                </div>
                <script defer src="${widgetOrigin}/widgets/quotation.js"></script>
              </body></html>`,
            });
            return;
          }
          await route.abort();
        });

        // Desktop (1440px): verify PW17 light script size + 0 pre-click popup iframe fetches + applied Navy (#172554) bottom-left floating button
        await anon.page.setViewportSize({ width: 1440, height: 900 });
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        const floatingBtn = anon.page.locator(".iq-floating-launch");
        await expect(floatingBtn).toHaveAttribute("data-position", "left");
        await anon.page.waitForLoadState("load");
        await expect.poll(() => Object.keys(assetSizes).length).toBe(2);
        await expect(anon.page.locator('link[rel="stylesheet"][href$="/widgets/quotation.css"]')).toHaveCount(1);
        await expect(anon.page.locator('script[src$="/widgets/quotation.js"]')).toHaveCount(1);
        expect(completedAssets.filter((path) => path === "/widgets/quotation.js")).toHaveLength(1);
        expect([...new Set(completedAssets)].sort()).toEqual(["/widgets/quotation.css", "/widgets/quotation.js"]);
        const startupBytes = completedAssets.reduce((sum, path) => sum + assetSizes[path], 0);
        expect(startupBytes).toBeLessThan(25 * 1024);
        await testInfo.attach("widget-startup-assets", {
          contentType: "application/json",
          body: JSON.stringify({ completedAssets, assetSizes, startupBytes }),
        });
        expect(iframeFetches).toBe(0);
        expect(assetSizes["/widgets/quotation.js"]).toBeGreaterThan(500);
        expect(assetSizes["/widgets/quotation.js"]).toBeLessThan(16_384);
        expect(assetSizes["/widgets/quotation.css"]).toBeLessThan(10_240);

        await expect(floatingBtn).toHaveCSS("background-color", "rgb(23, 37, 84)");

        // PW03 + PW15: Scroll parent window to Y=640, click existing site hero CTA OUTSIDE `.instantquote-embed`, verify scroll lock, scroll inside popup, Escape restores scrollY & focus
        await anon.page.evaluate(() => window.scrollTo(0, 640));
        const beforeOpenY = await anon.page.evaluate(() => window.scrollY);
        expect(beforeOpenY).toBeGreaterThanOrEqual(500);

        const existingCta = anon.page.locator("#existing-site-hero-cta");
        await existingCta.click();
        const dlg = anon.page.locator("dialog.iq-quotation-dialog");
        await expect(dlg).toBeVisible();
        await expect.poll(() => iframeFetches).toBe(1);

        // Host scroll locked while modal dialog is open
        const lockedOverflow = await anon.page.evaluate(() => getComputedStyle(document.documentElement).overflow);
        expect(lockedOverflow).toBe("hidden");

        // PW11: Renderer & calculation parity inside popup against oracle ($100 + $50 + $25 = $175.00)
        const popupFrame = dlg.frameLocator("iframe.iq-popup-frame");
        await expect(popupFrame.locator("form.customer-form")).toBeVisible();
        await assertNoEmbedAds(popupFrame);
        const tokenColor = await popupFrame.locator("section.customer-card").evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--brand-color").trim().toLowerCase(),
        );
        expect(tokenColor).toBe(brandColor);
        await popupFrame.getByLabel("Cleaning package").selectOption("deep");
        await popupFrame.getByLabel("Extra windows").fill("1");
        await expect(popupFrame.locator(".estimate [role='status'] strong")).toHaveText("$175.00");
        const oracle = calculateConfiguredQuoteOracle({ baseCents: 10_000, lineItems: [{ cents: 5000 }, { cents: 2500 }] });
        expect(oracle.totalCents).toBe(17_500);
        await popupFrame.getByRole("button", { name: "Continue", exact: true }).click();
        await expect(popupFrame.getByRole("heading", { name: "Where should we send your quotation?" })).toBeVisible();
        await expect(popupFrame.locator("form.customer-form button[type='submit']")).toContainText(customCta);

        // Press Escape -> closes popup, restores focus to `#existing-site-hero-cta` AND preserves host scrollY!
        await dlg.getByRole("button", { name: "Close quotation" }).focus();
        await anon.page.keyboard.press("Escape");
        await expect(dlg).not.toBeVisible();
        await expect(existingCta).toBeFocused();
        const afterCloseY = await anon.page.evaluate(() => window.scrollY);
        expect(Math.abs(afterCloseY - beforeOpenY)).toBeLessThanOrEqual(5);

        // PW17 warm reopen: reopening does NOT fetch `/embed/[slug]` a second time (`iframeFetches === 1`) and retains answers
        await existingCta.click();
        await expect(dlg).toBeVisible();
        expect(iframeFetches).toBe(1);
        await expect(popupFrame.locator(".estimate [role='status'] strong")).toHaveText("$175.00");

        // PW07 multi-viewport checks across Tablet (768x1024), Mobile (390x844), and Narrow Mobile (320x700)
        for (const [w, h, mobileExpect] of [
          [768, 1024, false],
          [390, 844, true],
          [320, 700, true],
        ] as const) {
          await anon.page.setViewportSize({ width: w, height: h });
          const metrics = await dlg.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const closeBox = el.querySelector(".iq-dialog-close")!.getBoundingClientRect();
            const bodyOverflowY = getComputedStyle(el.querySelector(".iq-dialog-body")!).overflowY;
            return {
              widthShare: r.width / window.innerWidth,
              heightShare: r.height / window.innerHeight,
              closeW: closeBox.width,
              closeH: closeBox.height,
              bodyOverflowY,
            };
          });
          expect(metrics.closeW).toBeGreaterThanOrEqual(44);
          expect(metrics.closeH).toBeGreaterThanOrEqual(44);
          expect(metrics.bodyOverflowY).toBe("auto");
          if (mobileExpect) {
            expect(metrics.widthShare).toBeGreaterThanOrEqual(0.9);
            expect(metrics.heightShare).toBeGreaterThanOrEqual(0.9);
          }
          await expect(popupFrame.locator("form.customer-form")).toBeVisible();
          const innerOverflow = await popupFrame.locator("body").evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            inner: window.innerWidth,
          }));
          expect(innerOverflow.scroll).toBeLessThanOrEqual(innerOverflow.inner + 1);
        }
        await dlg.getByRole("button", { name: "Close quotation" }).click();

        // PW18 negative: mismatched parent on `/embed/[slug]?display=popup` blocked
        const blockedPop = await openAnonymousSession(browser, qaEnv.baseURL);
        try {
          await blockedPop.page.goto(`/embed/${form.slug}?display=popup&installation=${instId}&parent=https://wrong-parent.example.com&instance=${instId}`);
          await expect(blockedPop.page.locator("form.customer-form")).toHaveCount(0);
        } finally {
          await blockedPop.context.close();
        }

        // PW19: abort the real embed transport while keeping the publication available for hosted fallback.
        const blockedEmbedPath = `/embed/${form.slug}`;
        await anon.page.route(`${widgetOrigin}${blockedEmbedPath}**`, (route) => route.abort());
        const blockedEmbedRequest = anon.page.waitForEvent("requestfailed", (request) => {
          const url = new URL(request.url());
          return url.origin === widgetOrigin && url.pathname === blockedEmbedPath;
        });
        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        await expect(floatingBtn).toHaveAttribute("aria-haspopup", "dialog");
        const blockedEmbed = blockedEmbedRequest;
        await anon.page.locator("#existing-site-hero-cta").click();
        await blockedEmbed;
        await expect(dlg).toBeVisible();
        await expect(dlg.locator(".iq-dialog-status")).toContainText("The quotation couldn’t open here. You can open the hosted quotation below.");
        await expect(dlg.locator("iframe.iq-popup-frame")).toBeHidden();

        // Confirm the real hosted handoff completes a customer submission ($175.00).
        const [hostedTab] = await Promise.all([
          anon.context.waitForEvent("page"),
          dlg.getByRole("link", { name: "Open hosted quotation" }).click(),
        ]);
        await hostedTab.waitForLoadState("domcontentloaded");
        expect(hostedTab.url()).toBe(new URL(`/quote/${form.slug}`, widgetOrigin).href);
        await hostedTab.getByLabel("Cleaning package").selectOption("deep");
        await hostedTab.getByLabel("Extra windows").fill("1");
        await expect(hostedTab.locator('.estimate [role="status"] strong')).toHaveText("$175.00");
        await hostedTab.getByRole("button", { name: "Continue", exact: true }).click();
        const handoffEmail = syntheticEmail("pw19-handoff");
        await hostedTab.getByLabel("Your name").fill("Popup Fallback Visitor");
        await hostedTab.getByLabel("Email address").fill(handoffEmail);
        await hostedTab.getByLabel("I agree to share my details for this enquiry").check();
        await hostedTab.locator("form.customer-form button[type='submit']").click();
        await expect(hostedTab.locator(".enquiry-reference")).toBeVisible();
        await hostedTab.close();
        expect(
          Number(harness.queryScalar(`select total_cents from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${handoffEmail}'`)),
        ).toBe(17_500);

        // PW04 reset to Brand defaults & floating false + PW21 switch back Inline -> Popup removed from host -> UI Remove preserves form & lead
        await integrationPage.goto({ form: form.id });
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p08-popup-site.example.com" }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText("Verify your installation");
        await owner.page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(integrationPage.heading).toHaveText("Install InstantQuote");
        await stage.locator("details.integration-advanced summary").filter({ hasText: /Quotation display/u }).click();
        await customizer.getByText("Customize your quotation button", { exact: true }).click();
        await customizer.getByRole("radio", { name: "Brand", exact: true }).check();
        await customizer.getByLabel("Show a floating quotation button").uncheck();
        await customizer.getByRole("radio", { name: "Inline", exact: true }).check();
        await customizer.getByRole("button", { name: "Save display" }).click();
        await expect(customizer.getByRole("status")).toHaveText("Display saved.");

        await anon.page.goto(`${hostOrigin}/`, { waitUntil: "commit" });
        await expect(anon.page.locator("#mount-a iframe.iq-inline-quotation")).toHaveCount(1);
        await expect(anon.page.locator("dialog.iq-quotation-dialog")).toHaveCount(0);

        // UI Remove removes installation without deleting form or historical lead
        await integrationPage.goto({ form: form.id });
        owner.page.once("dialog", (d) => d.accept());
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p08-popup-site.example.com" }).getByRole("button", { name: "Remove" }).click();
        await expect(integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p08-popup-site.example.com" })).toHaveCount(0);
        expect((await anon.api.getPublicQuotePage(form.slug)).status()).toBe(200);
        expect(
          harness.queryJsonRows<{ id: string; slug: string; published_version: number }>(
            `select id, slug, published_version from public.workspace_quote_forms where workspace_id = '${workspace.id}' and id = '${form.id}'`,
          ),
        ).toEqual([{ id: form.id, slug: form.slug, published_version: 1 }]);
        expect(
          harness.queryJsonRows<{ form_id: string; total_cents: number }>(
            `select form_id, total_cents from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${handoffEmail}'`,
          ),
        ).toEqual([{ form_id: form.id, total_cents: 17_500 }]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test.skip(
    "IQ-P4-03-TC009 IQ-P4-03-MANUAL-GATES: Track external WordPress directory & Wix editor real-device gates separately @phase4 @integration",
    { annotation: [
      { type: "blocked", description: "Requires live WordPress directory plugin approval (DEF-04/IE39), live Wix editor (DEF-05), real-user unaided study (IE34), and physical mobile CMS test (IE47)." },
      { type: "testCaseId", description: "IQ-P4-03-TC009" },
    ] },
    () => {},
  );
});
