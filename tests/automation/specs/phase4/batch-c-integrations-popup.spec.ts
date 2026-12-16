import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload, syntheticEmail, uniqueNonce } from "../../factories/test-data.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

function buildHostHtml(appOrigin: string, widgets: Array<{ installationId: string; slug: string }>) {
  const widgetDivs = widgets
    .map(
      (w, idx) =>
        `<div id="host-slot-${idx}" style="margin:24px 0;">
          <div class="instantquote-embed" data-instantquote-widget="${w.installationId}"
            data-instantquote-manifest="${appOrigin}/api/website-integrations/widget/${w.installationId}">
            <a href="${appOrigin}/quote/${w.slug}">Open quotation on InstantQuote</a>
          </div></div>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>External Studio Host Fixture</title>
    ${widgets.length ? `<link rel="stylesheet" href="${appOrigin}/widgets/quotation.css">` : ""}
    <style>
      body { font-family: Georgia, serif; margin: 0; padding: 16px; color: #111827; background: #f9fafb; }
      #host-unrelated-banner { color: rgb(20, 83, 45); font-size: 18px; }
    </style>
  </head>
  <body>
    <h1 id="host-unrelated-banner">Host Photography Portfolio</h1>
    <button id="host-unrelated-btn" type="button" onclick="this.textContent = 'Native action completed'">Host Native Action</button>
    ${widgetDivs}
    ${widgets.length ? `<script defer src="${appOrigin}/widgets/quotation.js"></script>` : ""}
  </body>
</html>`;
}

test.describe("Batch C — Phase 4.3 Website Integration & Phase 4.4 Popup Widget (IE01–IE70, PW01–PW22)", () => {
  test(
    "IQ-P4-03-TC001 IQ-P4-03-TC007: Two-choice website integration flow, interruption recovery & mobile responsiveness @phase4 @integration",
    async ({ provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(75_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration",
        requirementId: "IE01,IE02,IE09,IE10,IE14,IE15,IE23,IE24,IE29,IE33,IE36,IE37,IE43,IE44,IE45,IE49,IE50,IE51,IE52,IE58,IE59,IE60,IE61,IE62,IE64,IE65,IE66,IE67,IE70",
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
        const recognized = input.website === recognizedSite;
        await route.fulfill({ json: {
          platform: recognized ? "wordpress" : "unknown", reachable: recognized,
          ...(recognized ? { website: recognizedSite } : {}),
        } });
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
      await stage.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(integrationPage.heading).toHaveText("We couldn't identify your website platform");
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

      for (const platform of ["wix", "shopify", "squarespace", "webflow", "unknown"] as const) {
        const method = platform === "wix" ? "inline" : "button";
        const res = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            method,
            platform,
            step: "install",
            website: `https://${platform}-${uniqueNonce("site")}.example.com`,
          }),
        );
        expect([200, 201]).toContain(res.status());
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
          .filter({ hasText: new URL(hostOrigin).hostname }).getByRole("button", { name: "Resume" }).click();
        await expect(integrationPage.heading).toHaveText("Install InstantQuote");
        const customizer = owner.page.locator(".integration-popup-settings");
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
          if (destination.origin !== qaEnv.baseURL) return;
          if (destination.pathname.startsWith("/widgets/")) startupAssets.push(destination.pathname);
          if (destination.pathname === `/embed/${formA.slug}`) popupPageRequests += 1;
        });

        // Fulfill the parent fixture locally and serve the actual connector resources from the test application.
        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const url = route.request().url();
          if (url === `${hostOrigin}/` || url === `${hostOrigin}/control`) {
            await route.fulfill({
              status: 200,
              contentType: "text/html",
              body: buildHostHtml(qaEnv.baseURL, url.endsWith("/control") ? [] : [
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
        await anon.page.goto(`${hostOrigin}/control`);
        const control = await parentNavigation();
        await anon.page.goto(`${hostOrigin}/`);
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
        await expect(inlineFrame).toHaveAttribute("loading", "lazy");
        await expect(inlineFrame).toHaveAttribute("height", "760");
        await expect(inlineFrame).toHaveCSS("width", await anon.page.locator("#host-slot-1 > div").evaluate((element) => getComputedStyle(element).width));
        await expect(inlineFrame).toHaveAttribute("src", new RegExp(`/embed/${formB.slug}\\?`, "u"));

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
        await expect(hostedFallback).toHaveAttribute("href", new URL(`/quote/${formA.slug}`, qaEnv.baseURL).href);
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
          await expect(frame.getByRole("heading", { level: 1 })).toBeVisible();
          await expect(frame.locator('[aria-label="Advertisement"], [data-ad-slot], iframe[src*="doubleclick"]')).toHaveCount(0);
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
        await expect(popup.getByRole("heading", { level: 1 })).toHaveText("Eleanor Popup Version Two");
        await expect(popup.locator("main.public-embed")).toHaveAttribute("data-published-version", "2");
        await coverage.fill("5");
        await expect(popup.locator(".estimate strong").first()).toHaveText("$155.00");
        await expect(dialog.getByRole("link", { name: "Open hosted quotation" }))
          .toHaveAttribute("href", new URL(`/quote/${formA.slug}`, qaEnv.baseURL).href);

        for (const { source, frame, form, shown, cents, version } of [
          { source: "popup", frame: popup, form: formA, shown: "$155.00", cents: 15_500, version: 2 },
          { source: "inline", frame: inlineFrame.contentFrame(), form: formB, shown: "$90.00", cents: 9000, version: 1 },
        ]) {
          await expect(frame.locator(".estimate strong").first()).toHaveText(shown);
          await frame.getByRole("button", { name: "Continue", exact: true }).click();
          await frame.getByLabel("Your name").fill("Widget Channel Customer");
          await frame.getByLabel("Email address").fill(syntheticEmail(source));
          await frame.getByLabel("I agree to share my details for this enquiry").check();
          const responseReady = anon.page.waitForResponse((response) =>
            new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries` && response.request().method() === "POST");
          await frame.locator("form.customer-form button[type='submit']").click();
          const response = await responseReady;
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
          if (source === "popup") await dialog.getByRole("button", { name: "Close quotation" }).click();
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
        contentType: "text/html",
        body: `<!doctype html><title>Local WordPress frame harness</title>
          <iframe data-instantquote-frame title="First quote" height="760" src="${quote}/one"></iframe>
          <iframe data-instantquote-frame title="Second quote" height="760" src="${quote}/two"></iframe>
          <script src="/resize.js"></script>`,
      });
    });
    await page.route(`${quote}/**`, (route) => route.fulfill({
      contentType: "text/html",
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

  test.skip(
    "IQ-P4-03-TC009 IQ-P4-03-MANUAL-GATES: Track external WordPress directory & Wix editor real-device gates separately @phase4 @integration",
    { annotation: [
      { type: "blocked", description: "Requires live WordPress directory plugin approval (DEF-04/IE39), live Wix editor (DEF-05), real-user unaided study (IE34), and physical mobile CMS test (IE47)." },
      { type: "testCaseId", description: "IQ-P4-03-TC009" },
    ] },
    () => {},
  );
});
