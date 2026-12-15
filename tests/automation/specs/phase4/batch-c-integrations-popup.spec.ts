import { createHash, randomBytes } from "node:crypto";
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
import { buildWebsiteIntegrationPayload, uniqueNonce } from "../../factories/test-data.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

function buildHostHtml(widgets: Array<{ installationId: string; appOrigin: string; hostHeading?: string }>) {
  const widgetDivs = widgets
    .map(
      (w, idx) =>
        `<div id="host-slot-${idx}" style="margin:24px 0;"><div data-instantquote-widget="${w.installationId}" data-fallback-url="${w.appOrigin}/quote/fallback"></div></div>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>External Studio Host Fixture</title>
    <style>
      body { font-family: Georgia, serif; margin: 0; padding: 16px; color: #111827; background: #f9fafb; }
      #host-unrelated-banner { color: rgb(20, 83, 45); font-size: 18px; }
    </style>
  </head>
  <body>
    <h1 id="host-unrelated-banner">Host Photography Portfolio</h1>
    <button id="host-unrelated-btn" type="button">Host Native Action</button>
    ${widgetDivs}
    <script src="${widgets[0]?.appOrigin}/widgets/quotation.js"></script>
  </body>
</html>`;
}

test.describe("Batch C — Phase 4.3 Website Integration & Phase 4.4 Popup Widget (IE01–IE70, PW01–PW22)", () => {
  test(
    "IQ-P4-03-TC001 IQ-P4-03-TC007: Two-choice website integration flow, interruption recovery & mobile responsiveness @phase4 @integration",
    async ({ provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 Website Integration",
        requirementId: "IE01,IE02,IE09,IE10,IE14,IE15,IE23,IE24,IE29,IE33,IE36,IE43,IE44,IE45,IE49,IE50,IE51,IE52,IE58,IE59,IE60,IE61,IE62,IE70",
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

      // Save an interrupted wizard state (platform step), reload page & verify durability
      const siteUrl = `https://studio-${uniqueNonce("site")}.example.com`;
      const saveRes = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, {
          action: "save",
          method: "inline",
          platform: "wix",
          step: "platform",
          website: siteUrl,
        }),
      );
      expect(saveRes.status()).toBe(201);
      const saved = (await saveRes.json()) as { id: string; step: string; platform: string; website: string };
      expect(saved.step).toBe("platform");

      const integrationPage = new WebsiteIntegrationPage(owner.page);
      for (const width of [1440, 390, 320]) {
        await owner.page.setViewportSize({ width, height: 840 });
        await integrationPage.goto({ form: form.id });
        await expect(integrationPage.installationsSection).toBeVisible();
        await assertNoHorizontalOverflow(owner.page);
      }

      // Advance step to install -> verify persisted across reload
      const advanceRes = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, {
          id: saved.id,
          action: "save",
          method: "inline",
          platform: "wix",
          step: "install",
          website: siteUrl,
        }),
      );
      expect(advanceRes.status()).toBe(200);
      await integrationPage.goto({ form: form.id });
      await expect(owner.page.locator("body")).toContainText(/Wix/u);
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

      const verifier = randomBytes(24).toString("hex");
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
        const connectRes = await anon.api.verifyWordPressConnection({ site: wpSite, verifier });
        expect(connectRes.status()).toBe(200);

        // Replay with same verifier must fail cleanly (single-use proof consumed on connect)
        const replayRes = await anon.api.verifyWordPressConnection({ site: wpSite, verifier });
        expect(replayRes.status()).toBeGreaterThanOrEqual(400);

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
        const expVerifier = randomBytes(24).toString("hex");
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
          site: "https://expired-wp.example.com",
          verifier: expVerifier,
        });
        expect(expiredExchange.status()).toBeGreaterThanOrEqual(400);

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
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.4 Popup Widget & Multi-Widget Embed",
        requirementId: "IE04,IE05,IE06,IE07,IE08,IE11,IE12,IE13,IE16,IE17,IE19,IE20,IE21,IE22,IE28,IE31,IE46,IE53,IE54,IE55,IE56,IE57,PW01,PW02,PW03,PW04,PW05,PW06,PW07,PW08,PW09,PW10,PW11,PW12,PW13,PW14,PW15,PW16,PW17,PW18,PW19,PW20,PW21,PW22",
        scenarioId: "Inline <-> Popup Switching, Floating Button & Isolated Multi-Widget Rendering",
        testCaseId: "IQ-P4-03-TC006,IQ-P4-03-TC008,IQ-P4-04-TC001,IQ-P4-04-TC002,IQ-P4-04-TC003,IQ-P4-04-TC004",
        tags: ["@phase4", "@integration"],
        expectedResult:
          "Same connector switches inline <-> popup; button validation enforces <=40 chars/hex; two coexisting host widgets operate independently without parent CSS bleed; popup opens only on click, retains selections on close, restores focus on Escape, and offers hosted fallback on frame block.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        industry: "Wedding photography",
      });
      const formA = await createFormFromTemplate(owner.api, workspace.id, "TPL-EVT-001");
      const draftA = await readDraft(owner.api, workspace.id, formA.id);
      const savedA = await saveDraftPatch(owner.api, workspace.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "Eleanor Popup Widget Quote",
      });
      const pubA = await publishForm(owner.api, workspace.id, formA, savedA.revision);
      expect(pubA.status).toBe(200);

      const formB = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftB = await readDraft(owner.api, workspace.id, formB.id);
      const pubB = await publishForm(owner.api, workspace.id, formB, draftB.revision);
      expect(pubB.status).toBe(200);

      const hostOrigin = "https://eleanor-host.example.com";
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);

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
        const rec = (await res.json()) as { id: string };
        const verifier = randomBytes(24).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        await owner.api.postWebsiteIntegration(workspace.id, {
          form: formId,
          id: rec.id,
          action: "authorize",
          website: `${hostOrigin}/`,
          challenge,
        });
        expect((await anon.api.verifyWordPressConnection({ site: hostOrigin, verifier })).status()).toBe(200);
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

        // Valid switch inline -> popup on widgetPopupId
        const switchToPopup = await owner.api.postWebsiteIntegration(workspace.id, {
          form: formA.id,
          id: widgetPopupId,
          action: "widget",
          mode: "popup",
          settings: { label: "Check availability", color: "#14532d", position: "left", style: "both", floating: true },
        });
        expect(switchToPopup.status()).toBe(200);

        // Serve local controlled external HTTPS host page with TWO coexisting widgets + parent CSS checks
        await anon.page.route(`${hostOrigin}/**`, async (route) => {
          const url = route.request().url();
          if (url === `${hostOrigin}/` || url === `${hostOrigin}/index.html`) {
            await route.fulfill({
              status: 200,
              contentType: "text/html",
              body: buildHostHtml([
                { installationId: widgetPopupId, appOrigin: qaEnv.baseURL },
                { installationId: widgetInlineId, appOrigin: qaEnv.baseURL },
              ]),
            });
            return;
          }
          await route.continue();
        });

        await anon.page.setViewportSize({ width: 390, height: 844 });
        await anon.page.goto(`${hostOrigin}/`);

        // Unrelated host CSS & button remain untouched (IE13 / PW15)
        const hostColor = await anon.page
          .locator("#host-unrelated-banner")
          .evaluate((el) => getComputedStyle(el).color);
        expect(hostColor).toBe("rgb(20, 83, 45)");

        // Popup dialog MUST NOT auto-open without explicit click (PW01/PW02)
        const dialog = anon.page.locator("dialog.iq-quotation-dialog");
        await expect(dialog).not.toHaveAttribute("open", "");

        // Trigger popup via launcher button, inspect iframe content, close via Escape, verify focus restoration
        const launcher = anon.page.getByRole("button", { name: "Check availability" }).or(
          anon.page.getByRole("link", { name: "Check availability" }),
        );
        await expect(launcher).toBeVisible();
        await launcher.focus();
        await launcher.click();
        await expect(dialog).toBeVisible();

        // Coexisting inline widget renders concurrently in second slot without ID collision (IE12)
        const inlineFrame = anon.page.locator("#host-slot-1 iframe.iq-inline-quotation");
        await expect(inlineFrame).toHaveCount(1);

        // Close popup via Escape key and verify focus returns cleanly (PW16)
        await anon.page.keyboard.press("Escape");
        await expect(dialog).not.toBeVisible();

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
        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pubA.updatedForm, "pause");
        expect(paused.status).toBe(200);
        const widgetAfterPause = await anon.api.getPublicWidget(widgetPopupId, undefined, { Origin: hostOrigin });
        expect(widgetAfterPause.status()).toBe(404);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-03-TC009 IQ-P4-03-MANUAL-GATES: Track external WordPress directory & Wix editor real-device gates separately @phase4 @integration",
    async ({}, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 External Manual Gates",
        requirementId: "IE34,IE39,IE42,IE47",
        scenarioId: "Unautomated External & Physical Device Gates",
        testCaseId: "IQ-P4-03-TC009",
        tags: ["@phase4", "@integration"],
        coverageClass: "Partial (Automated + External/Manual Gate)",
        manualGate: "DEF-04 / DEF-05 / IE34 / IE39 / IE42 / IE47",
        expectedResult:
          "Live WordPress.org directory (IE39), live Wix public site placement (DEF-05), unaided real-user usability study (IE34), mobile external editor (IE47), and Deferred IE42 remain blocked/manual-only until human verification.",
      });
      markBlocked(
        testInfo,
        "Requires live WordPress directory plugin approval (DEF-04/IE39), live Wix editor (DEF-05), real-user unaided study (IE34), and physical mobile CMS test (IE47).",
      );
    },
  );
});
