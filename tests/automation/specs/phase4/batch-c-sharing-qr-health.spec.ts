import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { connect } from "node:net";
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
import { decodePngQr, decodeSvgQr } from "../../helpers/qr-decoder.ts";
import { assertAccessibilityBaseline, assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow, injectTransientNetworkFailure, runSynchronizedRace } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload, syntheticEmail } from "../../factories/test-data.ts";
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
      const shareTitle = "Studio cleaning estimate";
      const shareDescription = `Choose your services and get a personalized quotation from ${workspace.name}.`;
      const publishedDraft = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration, title: shareTitle,
      });
      const pub = await publishForm(owner.api, workspace.id, form, publishedDraft.revision);
      expect(pub.status).toBe(200);
      const privateMarker = "Private unpublished draft marker";
      const afterPublish = await readDraft(owner.api, workspace.id, form.id);
      await saveDraftPatch(owner.api, workspace.id, form.id, afterPublish.revision, {
        ...afterPublish.configuration, title: privateMarker,
      });

      const integrationPage = new WebsiteIntegrationPage(owner.page);

      // Stub local browser capabilities so no external application opens.
      await owner.page.addInitScript(() => {
        Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: async (data: { title: string; text: string; url: string }) => {
            document.documentElement.dataset.qaShareCalls = String(Number(document.documentElement.dataset.qaShareCalls ?? "0") + 1);
            document.documentElement.dataset.qaSharePayload = JSON.stringify(data);
            if (document.documentElement.dataset.qaShareSucceed === "true") {
              await Promise.resolve();
              document.documentElement.dataset.qaShareResolved = "true";
              return;
            }
            document.documentElement.dataset.qaShareResolved = "false";
            throw new DOMException("Share cancelled by user", "AbortError");
          },
        });
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { async writeText(text: string) {
            document.documentElement.dataset.qaCopied = text;
            if (document.documentElement.dataset.qaDenyClipboard === "true") throw new Error("Clipboard denied");
          } },
        });
      });

      await integrationPage.goto({ form: form.id, share: true });
      await expect(integrationPage.shareSection).toBeVisible();
      const url = new URL(`/quote/${form.slug}?via=shared`, qaEnv.baseURL).href;
      const html = owner.page.locator("html");
      expect(await html.getAttribute("data-qa-share-payload")).toBeNull();
      const openQuoteLink = owner.page.locator("a.generator-open-link");
      await expect(openQuoteLink).toHaveAttribute("href", url);
      await expect(openQuoteLink).toHaveAttribute("target", "_blank");
      await expect(openQuoteLink).toHaveAttribute("rel", /noopener/u);
      const copyLink = owner.page.getByRole("button", { name: "Copy link", exact: true });
      await copyLink.click();
      await expect(html).toHaveAttribute("data-qa-copied", url);
      await expect(owner.page.getByText("Public link copied.", { exact: true })).toBeVisible();
      await html.evaluate((node) => node.setAttribute("data-qa-deny-clipboard", "true"));
      await copyLink.click();
      const manualCopy = owner.page.getByLabel("Copy this public link");
      await expect(manualCopy).toHaveValue(url);
      await expect(manualCopy).toBeFocused();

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
      const unicodeMsg = "Hi café ✨ — check your bespoke 日本 clean & shine estimate!";
      await owner.page.getByRole("textbox", { name: "Sharing message", exact: true }).fill(unicodeMsg);

      const waLink = owner.page.locator('a[href*="wa.me"], a[href*="api.whatsapp.com"]').first();
      await expect(waLink).toHaveAttribute("target", "_blank");
      await expect(waLink).toHaveAttribute("rel", /noopener/u);
      const waHref = await waLink.getAttribute("href");
      expect(waHref).toBeTruthy();
      const waUrl = new URL(waHref!);
      expect(waUrl.origin).toBe("https://wa.me");
      expect(waUrl.searchParams.get("text")).toBe(`${unicodeMsg}\n\n${url}`);

      const mailLink = owner.page.locator('a[href^="mailto:"]').first();
      const mailHref = await mailLink.getAttribute("href");
      expect(mailHref).toBeTruthy();
      const email = new URL(mailHref!);
      expect(email.protocol).toBe("mailto:");
      expect(email.searchParams.get("subject")).toBe(shareTitle);
      expect(email.searchParams.get("body")).toBe(`${unicodeMsg}\r\n\r\n${url}`);
      const fbLink = owner.page.getByRole("link", { name: "Facebook" });
      await expect(fbLink).toHaveAttribute("target", "_blank");
      await expect(fbLink).toHaveAttribute("rel", /noopener/u);
      const fbUrl = new URL((await fbLink.getAttribute("href"))!);
      expect(fbUrl.origin).toBe("https://www.facebook.com");
      expect(fbUrl.pathname).toBe("/sharer/sharer.php");
      expect(fbUrl.searchParams.get("u")).toBe(url);

      // Confirm a click dispatches each web handoff while intercepting navigation locally.
      const context = owner.page.context();
      const external = (target: URL) => target.origin !== new URL(qaEnv.baseURL).origin;
      const webHandoffs = [waUrl.href, fbUrl.href];
      const observedHandoffs: string[] = [];
      const interceptHandoff = async (route: import("@playwright/test").Route) => {
        const request = route.request();
        if (request.isNavigationRequest() && webHandoffs.includes(request.url())) {
          observedHandoffs.push(request.url());
          await route.fulfill({ contentType: "text/plain", body: "Synthetic share destination" });
        } else {
          await route.abort();
        }
      };
      await context.route(external, interceptHandoff);
      try {
        for (const [link, destination] of [[waLink, waUrl.href], [fbLink, fbUrl.href]] as const) {
          const [popup] = await Promise.all([owner.page.waitForEvent("popup"), link.click()]);
          try {
            await expect(popup).toHaveURL(destination);
            await expect(popup.locator("body")).toHaveText("Synthetic share destination");
          } finally {
            await popup.close();
          }
        }
        expect(observedHandoffs).toEqual(webHandoffs);
      } finally {
        await context.unroute(external, interceptHandoff);
      }

      // Successful navigator.share on More apps resolves observably, invokes once, and shows zero fallback notice (SQ03/SQ22)
      await html.evaluate((node) => {
        node.removeAttribute("data-qa-share-payload");
        node.removeAttribute("data-qa-share-calls");
        node.removeAttribute("data-qa-share-resolved");
        node.setAttribute("data-qa-share-succeed", "true");
      });
      await owner.page.getByRole("button", { name: /More apps/iu }).click();
      await expect(html).toHaveAttribute("data-qa-share-resolved", "true");
      await expect(html).toHaveAttribute("data-qa-share-calls", "1");
      expect(JSON.parse((await html.getAttribute("data-qa-share-payload")) ?? "null")).toEqual({
        title: shareTitle, text: unicodeMsg, url,
      });
      await expect(owner.page.getByRole("status").filter({ hasText: /copy your message and link/iu })).toHaveCount(0);

      // Reset mock state before cancelled navigator.share scenarios on Instagram / More apps (SQ21/SQ22)
      await html.evaluate((node) => {
        node.removeAttribute("data-qa-share-succeed");
        node.removeAttribute("data-qa-share-payload");
        node.removeAttribute("data-qa-share-calls");
        node.removeAttribute("data-qa-share-resolved");
      });
      await owner.page.getByRole("button", { name: /Instagram/iu }).click();
      await expect(html).toHaveAttribute("data-qa-share-calls", "1");
      await expect(html).toHaveAttribute("data-qa-share-resolved", "false");
      await expect(owner.page.getByRole("status").filter({ hasText: /Instagram|copy/iu })).toBeVisible();
      await html.evaluate((node) => {
        node.removeAttribute("data-qa-share-payload");
        node.removeAttribute("data-qa-share-calls");
        node.removeAttribute("data-qa-share-resolved");
      });
      await owner.page.getByRole("button", { name: /More apps/iu }).click();
      await expect(html).toHaveAttribute("data-qa-share-calls", "1");
      await expect(html).toHaveAttribute("data-qa-share-resolved", "false");
      expect(JSON.parse((await html.getAttribute("data-qa-share-payload")) ?? "null")).toEqual({
        title: shareTitle, text: unicodeMsg, url,
      });
      await expect(owner.page.getByRole("button", { name: /Copy message and link/iu })).toBeVisible();
      // A mailto action must retain its prepared payload and offer recovery without a local composer.
      await mailLink.evaluate((element) => element.addEventListener("click", (event) => {
        event.preventDefault();
        document.documentElement.dataset.qaMailto = (element as HTMLAnchorElement).href;
      }, { once: true }));
      await mailLink.click();
      await expect(html).toHaveAttribute("data-qa-mailto", email.href);
      await expect(owner.page.getByRole("status").filter({ hasText: /email app didn’t open/iu })).toBeVisible();
      await owner.page.setViewportSize({ width: 320, height: 840 });
      await assertNoHorizontalOverflow(owner.page);

      // SQ13: Sharing actions must NOT record synthetic enquiries or conversion claims
      const enquiryCount = Number(
        harness.queryScalar(`select count(*) from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`),
      );
      expect(enquiryCount).toBe(0);
      expect(harness.queryScalar(`select count(*) from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'`)).toBe("0");

      // Anonymously visiting the shared URL with ?via=shared resolves cleanly
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}?via=shared`);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
        const canonical = new URL(`/quote/${form.slug}`, qaEnv.baseURL).href;
        await expect(anon.page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
        await expect(anon.page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonical);
        await expect(anon.page.locator('meta[property="og:type"]')).toHaveAttribute("content", "website");
        await expect(anon.page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", workspace.name);
        await expect(anon.page.locator('meta[property="og:title"]')).toHaveAttribute("content", shareTitle + " · " + workspace.name);
        await expect(anon.page.locator('meta[property="og:description"]')).toHaveAttribute("content", shareDescription);
        const publicHead = await anon.page.locator("head").innerHTML();
        expect(publicHead).not.toContain(privateMarker);
        expect(publicHead).not.toContain(owner.user.email);
        expect(publicHead).not.toContain(workspace.id);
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

      const externalRequests: string[] = [];
      const origin = new URL(qaEnv.baseURL).origin;
      await owner.page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === "blob:" || url.protocol === "data:") return route.fallback();
        externalRequests.push(url.origin);
        return route.abort();
      });
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id, share: true });
      await owner.page.getByRole("tab", { name: "QR code" }).click();
      await expect(integrationPage.qrHeading).toBeVisible();

      async function downloadQr(format: "PNG" | "SVG") {
        const link = owner.page.getByRole("link", { name: new RegExp(`^Download ${format}`, "u") });
        const pending = owner.page.waitForEvent("download");
        await link.click();
        const download = await pending;
        expect(download.suggestedFilename()).toBe(`quotation-qr.${format.toLowerCase()}`);
        return readFile(await download.path());
      }

      // Decode downloaded bytes independently, including filename, quiet zone and pixel contrast.
      const decodedPng = await decodePngQr(await downloadQr("PNG"));
      const decodedSvg = decodeSvgQr((await downloadQr("SVG")).toString("utf8"));
      const expectedDestination = new URL(`/quote/${form.slug}?via=qr`, qaEnv.baseURL).href;
      expect(decodedPng.text).toBe(expectedDestination);
      expect(decodedSvg.text).toBe(expectedDestination);
      expect(decodedPng.quietZoneModules).toBeGreaterThanOrEqual(3.5);
      expect(decodedSvg.quietZoneModules).toBeGreaterThanOrEqual(4);
      expect(decodedPng.contrastRatio).toBeGreaterThanOrEqual(15);
      expect(externalRequests).toEqual([]);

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
        await expect(anon.page.getByRole("heading", { name: "Quote unavailable", exact: true })).toBeVisible();
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-05-P09-SHARING-QR-BOUNDARIES: Default/sanitized message bounds, unavailable share fallbacks, multi-viewport tabs & QR lifecycle/archive blocking @phase4 @integration @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.5 Shareable Links & QR (P09 Full Boundaries & Lifecycle)",
        requirementId: "SQ01,SQ03,SQ04,SQ05,SQ06,SQ07,SQ11,SQ14,SQ15,SQ17,SQ19,SQ20,SQ21,SQ22,SQ23,SQ25",
        scenarioId: "Share Default/Max/XSS Bounds, Unsupported/Denied Fallbacks, QR Resolution & Archived Blocking",
        testCaseId: "IQ-P4-05-P09-SHARING-QR-BOUNDARIES",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Default share text, whitespace fallback, HTML-escaped/control-char stripping and 500-char caps preserve clean encoding across wa.me/mailto/Facebook; End/ArrowLeft tabs and 320/768/1440px sharing layouts stay accessible without overflow; Email, canShare=false and missing navigator.share trigger copy fallback without automatic sending/enquiries; QR PNG (>=1200px) & SVG use local uqr without paid APIs; v1->v2->pause->resume->restore->archive enforce exact unavailability (404) with 0 DB leakage.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const formA = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftA = await readDraft(owner.api, workspace.id, formA.id);
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "P09 Clean & Shine v1",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [],
      });
      const pubV1 = await publishForm(owner.api, workspace.id, formA, savedV1.revision);
      expect(pubV1.status).toBe(200);

      // Distinct generator slug uniqueness (`SQ01`)
      const formB = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draftB = await readDraft(owner.api, workspace.id, formB.id);
      expect((await publishForm(owner.api, workspace.id, formB, draftB.revision)).status).toBe(200);
      expect(formA.slug).not.toBe(formB.slug);

      // Stub clipboard denial + navigator.canShare toggling cleanly to exercise unsupported/denied fallback paths
      await owner.page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            async writeText(text: string) {
              document.documentElement.dataset.qaCopied = text;
              if (document.documentElement.dataset.qaDenyClipboard === "true") throw new Error("Clipboard denied");
            },
          },
        });
        Object.defineProperty(navigator, "canShare", {
          configurable: true,
          value: () => document.documentElement.dataset.qaCanShare !== "false",
        });
        Object.defineProperty(navigator, "share", {
          configurable: true,
          get() {
            if (document.documentElement.dataset.qaNoShare === "true") return undefined;
            return async (data: { title: string; text: string; url: string }) => {
              document.documentElement.dataset.qaSharePayload = JSON.stringify(data);
              throw new DOMException("Cancelled", "AbortError");
            };
          },
        });
      });

      const externalCalls: string[] = [];
      const outgoingWrites: string[] = [];
      const monitorShareRequest = (req: import("@playwright/test").Request) => {
        const url = new URL(req.url());
        if (["http:", "https:"].includes(url.protocol) && url.origin !== new URL(qaEnv.baseURL).origin) {
          externalCalls.push(url.origin);
        }
        if (!["GET", "HEAD", "OPTIONS"].includes(req.method())) {
          outgoingWrites.push(`${req.method()} ${url.origin}${url.pathname}`);
        }
      };

      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: formA.id, share: true });
      const shareSection = integrationPage.shareSection;
      await expect(shareSection).toBeVisible();
      const sharedUrl = new URL(`/quote/${formA.slug}?via=shared`, qaEnv.baseURL).href;
      owner.page.context().on("request", monitorShareRequest);

      // SQ23 + SQ25: Zero social OAuth / connect prompts anywhere on share UI
      await expect(owner.page.getByText(/connect (?:facebook|instagram|whatsapp|social)|sign in to (?:facebook|instagram)/iu)).toHaveCount(0);

      // SQ07: Default share message applies automatically before personalization is enabled
      const defaultMsg = "Get your personalized quotation in just a few simple steps.";
      const waDefault = await owner.page.locator('a[href*="wa.me"]').first().getAttribute("href");
      expect(decodeURIComponent(waDefault!)).toContain(defaultMsg);
      const mailDefault = new URL((await owner.page.locator('a[href^="mailto:"]').first().getAttribute("href"))!);
      expect(mailDefault.searchParams.get("body")).toBe(`${defaultMsg}\r\n\r\n${sharedUrl}`);

      // Whitespace-only input falls back cleanly to defaultMsg; HTML/control-char input stays plain text capped <= 500 chars
      const personalizeCheck = owner.page.getByLabel("Personalize sharing message");
      await personalizeCheck.check();
      const msgBox = owner.page.getByRole("textbox", { name: "Sharing message", exact: true });
      await expect(msgBox).toHaveValue(defaultMsg);
      await expect(msgBox).toHaveAttribute("maxlength", "500");
      await msgBox.fill("   \t  ");
      await expect(owner.page.locator(".generator-share-message")).toHaveText(defaultMsg);

      const xssPrefix = "<img src=x onerror=alert(1)> A&B – café 日本 ✨ ";
      const expectedTruncatedMsg = `${xssPrefix}${"Z".repeat(500 - xssPrefix.length)}`;
      expect(expectedTruncatedMsg.length).toBe(500);
      const xssSpecial = `${xssPrefix}${"Z".repeat(480)}`;
      await msgBox.fill(xssSpecial);
      await expect(owner.page.locator(".generator-share-message")).toHaveText(expectedTruncatedMsg);
      await expect(owner.page.locator(".generator-share-preview img")).toHaveCount(0);

      // Encoded special characters (&, Unicode) in WhatsApp & Mailto links + uncheck personalization reverts to default (SQ04/SQ07)
      const waCustom = new URL((await owner.page.locator('a[href*="wa.me"]').first().getAttribute("href"))!);
      expect(waCustom.origin).toBe("https://wa.me");
      expect(waCustom.searchParams.get("text")).toBe(`${expectedTruncatedMsg}\n\n${sharedUrl}`);
      const mailCustom = new URL((await owner.page.locator('a[href^="mailto:"]').first().getAttribute("href"))!);
      expect(mailCustom.searchParams.get("subject")).toBe("P09 Clean & Shine v1");
      expect(mailCustom.searchParams.get("body")).toBe(`${expectedTruncatedMsg}\r\n\r\n${sharedUrl}`);

      await personalizeCheck.uncheck();
      const waReverted = new URL((await owner.page.locator('a[href*="wa.me"]').first().getAttribute("href"))!);
      expect(waReverted.searchParams.get("text")).toBe(`${defaultMsg}\n\n${sharedUrl}`);
      await personalizeCheck.check();
      await msgBox.fill(xssSpecial);

      // SQ19 + SQ21 + SQ22 + SQ14: Email fallback, canShare=false, missing navigator.share & multiline clipboard denial fallback
      const htmlEl = owner.page.locator("html");
      const moreApps = owner.page.getByRole("button", { name: /More apps/iu });
      await moreApps.click();
      await expect(owner.page.getByRole("status").filter({ hasText: /copy your message and link/iu })).toBeVisible();
      const cancelledPayload = await htmlEl.getAttribute("data-qa-share-payload");
      expect(JSON.parse(cancelledPayload ?? "{}")).toMatchObject({ title: "P09 Clean & Shine v1", text: expectedTruncatedMsg, url: sharedUrl });
      await htmlEl.evaluate((n) => {
        n.removeAttribute("data-qa-share-payload");
        n.setAttribute("data-qa-can-share", "false");
        n.setAttribute("data-qa-deny-clipboard", "true");
      });
      await moreApps.click();
      await expect(owner.page.getByRole("status").filter({ hasText: /copy your message and link/iu })).toBeVisible();
      expect(await htmlEl.getAttribute("data-qa-share-payload")).toBeNull();

      await htmlEl.evaluate((n) => { n.removeAttribute("data-qa-can-share"); n.setAttribute("data-qa-no-share", "true"); });
      await owner.page.getByRole("button", { name: /Instagram/iu }).click();
      await expect(owner.page.getByRole("status").filter({ hasText: /Instagram/iu })).toBeVisible();
      await expect(owner.page.getByRole("link", { name: "Open Instagram" })).toHaveAttribute("href", "https://www.instagram.com/");

      // Clicking Email shows email-app fallback notice + Copy message and link with multiline manual textarea recovery on denied clipboard
      await owner.page.locator('a[href^="mailto:"]').evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
      await owner.page.locator('a[href^="mailto:"]').click();
      await expect(owner.page.getByRole("status").filter({ hasText: /email app didn’t open/iu })).toBeVisible();
      await owner.page.getByRole("button", { name: /Copy message and link/iu }).click();
      const manualMultiline = owner.page.getByLabel("Copy this message and link");
      await expect(manualMultiline).toBeFocused();
      await expect(manualMultiline).toHaveValue(`${expectedTruncatedMsg}\n\n${sharedUrl}`);

      // SQ14: Keyboard End & ArrowLeft tabs + aria-controls + multi-viewport geometry (320 / 768 / 1440px)
      const shareTab = owner.page.getByRole("tab", { name: "Share link" });
      const qrTab = owner.page.getByRole("tab", { name: "QR code" });
      await shareTab.focus();
      await owner.page.keyboard.press("End");
      await expect(qrTab).toHaveAttribute("aria-selected", "true");
      await expect(qrTab).toHaveAttribute("tabindex", "0");
      await expect(shareTab).toHaveAttribute("tabindex", "-1");
      await owner.page.keyboard.press("ArrowLeft");
      await expect(shareTab).toHaveAttribute("aria-selected", "true");
      await owner.page.keyboard.press("End");
      await expect(qrTab).toBeFocused();
      await expect(qrTab).toHaveAttribute("aria-selected", "true");
      const qrTabFocus = await qrTab.evaluate((el) => {
        const s = getComputedStyle(el);
        const outlinePx = Number.parseFloat(s.outlineWidth || "0");
        const isTransparent = !s.outlineColor || s.outlineColor === "transparent" || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/iu.test(s.outlineColor);
        return el.matches(":focus-visible") && s.outlineStyle !== "none" && outlinePx > 0 && !isTransparent;
      });
      expect(qrTabFocus, "Keyboard End traversal must focus QR tab with :focus-visible outline").toBe(true);
      const qrPanelId = await qrTab.getAttribute("aria-controls");
      expect(qrPanelId).toBeTruthy();
      const qrPanel = owner.page.locator(`[id="${qrPanelId}"]`);
      await expect(qrPanel).toBeVisible();
      await expect(qrPanel.getByRole("heading", { name: "Scan to get a quote" })).toBeVisible();
      await assertAccessibilityBaseline(owner.page, qrPanel);

      for (const width of [320, 768, 1440]) {
        await owner.page.setViewportSize({ width, height: 840 });
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(shareSection, width);
      }

      // SQ11 + SQ17: Download QR PNG, verify high resolution (>=1200px PNG IHDR), local uqr source & zero paid external endpoints
      await owner.page.setViewportSize({ width: 1280, height: 840 });
      await expect(integrationPage.qrHeading).toBeVisible();
      const dlWait = owner.page.waitForEvent("download");
      await owner.page.getByRole("link", { name: /^Download PNG/u }).click();
      const pngBytes = await readFile(await (await dlWait).path());
      const pngWidth = pngBytes.readUInt32BE(16);
      const pngHeight = pngBytes.readUInt32BE(20);
      expect(pngWidth).toBeGreaterThanOrEqual(1200);
      expect(pngHeight).toBe(pngWidth);
      const decodedPng = await decodePngQr(pngBytes);
      expect(decodedPng.text).toBe(new URL(`/quote/${formA.slug}?via=qr`, qaEnv.baseURL).href);
      const destination = (url: string) => {
        const { pathname, search } = new URL(url);
        return pathname + search;
      };
      const sharedPath = destination(sharedUrl);
      const qrPath = destination(decodedPng.text);
      expect(decodedPng.quietZoneModules).toBeGreaterThanOrEqual(3.5);
      expect(decodedPng.contrastRatio).toBeGreaterThanOrEqual(15);

      const qrAssetSrc = await readFile(new URL("../../../../src/features/generator-qr-assets.ts", import.meta.url), "utf8");
      expect(qrAssetSrc).toContain('from "uqr"');
      expect(qrAssetSrc).not.toMatch(/qrserver|chart\.googleapis|bit\.ly|apikey|bearer/iu);
      expect(externalCalls).toEqual([]);
      expect(outgoingWrites).toEqual([]);
      owner.page.context().off("request", monitorShareRequest);

      // SQ25: Zero outbound social/email/enquiry/view mutations caused by owner share interactions
      expect(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)).toBe("0");
      expect(harness.queryScalar(`select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'`)).toBe("0");
      expect(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`)).toBe("0");

      // SQ01 + SQ15: Full lifecycle on `?via=shared` & `?via=qr` -> republish v2 ($145) -> pause (UI unavailable + API 404 + 0 DB) -> resume -> restore v1 ($100 + submit) -> archive (404 + 0 DB)
      const draftV2 = await readDraft(owner.api, workspace.id, formA.id);
      const savedV2 = await saveDraftPatch(owner.api, workspace.id, formA.id, draftV2.revision, {
        ...draftV2.configuration,
        title: "P09 Clean & Shine v2",
        pricing: { base: 14_500, minimum: 0, surcharge: 0, discount: 0 },
      });
      const pubV2 = await publishForm(owner.api, workspace.id, pubV1.updatedForm, savedV2.revision);
      expect(pubV2.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Republish v2 shows $145.00 at canonical URL & decoded QR destination
        for (const pathUrl of [sharedPath, qrPath]) {
          await anon.page.goto(pathUrl);
          await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "2");
          await expect(anon.page.locator('[role="status"]').first()).toContainText("$145.00");
        }

        // Pause -> UI unavailable + API submit 404 with 0 enquiries saved
        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pubV2.updatedForm, "pause");
        expect(paused.status).toBe(200);
        await anon.page.goto(qrPath);
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
        const pauseSubmit = await anon.api.submitPublicEnquiry(formA.slug, {
          version: 2,
          submissionKey: randomUUID(),
          name: "Paused Blocked",
          email: syntheticEmail("sq15-pause"),
          consent: true,
          answers: {},
        });
        expect(pauseSubmit.status()).toBe(404);
        expect(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)).toBe("0");

        // Resume + Restore v1 to draft + publish v3 -> same URL/QR renders v3 carrying restored $100.00 and submits cleanly
        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);
        const restored = await runPublicationLifecycleAction(owner.api, workspace.id, resumed.updatedForm, "restore", {
          restoreVersion: 1,
          revision: savedV2.revision,
          confirmed: true,
        });
        expect(restored.status).toBe(200);
        const postRestoreDraft = await readDraft(owner.api, workspace.id, formA.id);
        const pubV3 = await publishForm(owner.api, workspace.id, restored.updatedForm, postRestoreDraft.revision);
        expect(pubV3.status).toBe(200);

        await anon.page.goto(qrPath);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "3");
        await expect(anon.page.locator('[role="status"]').first()).toContainText("$100.00");
        await expect(anon.page.locator(".customer-card")).toHaveAttribute("data-layout", "single");
        await expect(anon.page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
        const restoredEmail = syntheticEmail("sq01-restored");
        await anon.page.getByLabel("Your name").fill("Restored QR Visitor");
        await anon.page.getByLabel("Email address").fill(restoredEmail);
        await anon.page.getByLabel("I agree to share my details for this enquiry").check();
        await anon.page.locator("form.customer-form button[type='submit']").click();
        await expect(anon.page.locator(".enquiry-reference")).toBeVisible();
        const history = () => harness.queryJsonRows(`
          select id, quote_version, total_cents, currency, source, analytics_source, answers, line_items
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${formA.id}' order by id
        `);
        const restoredSnapshot = history();
        expect(restoredSnapshot).toMatchObject([{
          id: await anon.page.locator(".enquiry-reference").textContent(),
          quote_version: 3, total_cents: 10_000, currency: "USD", source: "hosted", analytics_source: "qr",
        }]);

        // Archive -> BOTH `?via=shared` & `?via=qr` block forms & direct API POST returns 404 preserving DB count at 1
        const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pubV3.updatedForm, "archive");
        expect(archived.status).toBe(200);
        for (const archUrl of [sharedPath, qrPath]) {
          await anon.page.goto(archUrl);
          await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
        }
        const archSubmit = await anon.api.submitPublicEnquiry(formA.slug, {
          version: pubV3.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Archived Blocked",
          email: syntheticEmail("sq15-archive"),
          consent: true,
          answers: {},
        });
        expect(archSubmit.status()).toBe(404);
        expect(history()).toEqual(restoredSnapshot);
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
        checks: { hosted: string; qr: string; mobile: string; verifiedVersion: number; lastSuccessful?: string };
      };
      expect(healthy.checks.hosted).toBe("pass");
      expect(healthy.checks.qr).toBe("pass");
      expect(healthy.checks.verifiedVersion).toBe(1);
      expect(healthy.checks.lastSuccessful).toBe(healthy.checked_at);
      expect(healthy.checks.mobile).toBe("pass");

      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await owner.page.setViewportSize({ width: 320, height: 840 });
      await integrationPage.goto({ form: form.id, health: true });
      const appOrigin = new URL(owner.page.url()).origin;
      const outward: string[] = [];
      await owner.page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === appOrigin) return route.fallback();
        outward.push(url.origin);
        return route.abort();
      });
      const checkResult = owner.page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith("/website-integrations") && response.request().method() === "POST");
      await integrationPage.checkHealthButton.click();
      const check = await checkResult;
      expect(check.status()).toBe(200);
      expect((await check.json()).checks).toMatchObject({ mobile: "pass", qr: "pass", hosted: "pass" });
      expect(outward).toEqual([]);
      const mobile = owner.page.locator(".integration-health-checks li").filter({ hasText: "Mobile layout" });
      await expect(mobile).toHaveAttribute("data-state", "pass");
      await expect(mobile).toContainText("The hosted form includes its mobile viewport and responsive layout.");
      await assertNoHorizontalOverflow(owner.page);

      // Pause form -> hosted health degrades honestly while preserving original lastSuccessful timestamp
      const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
      expect(paused.status).toBe(200);
      const degradedRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(degradedRes.status()).toBe(200);
      const degraded = (await degradedRes.json()) as typeof healthy;
      expect(degraded.checks.hosted).toBe("failed");
      expect(degraded.checks.lastSuccessful).toBe((await check.json()).checked_at);

      // UI displays troubleshooting disclosure when degraded
      await integrationPage.goto({ form: form.id, health: true });
      const result = owner.page.getByRole("status").filter({ has: owner.page.getByRole("heading", { name: "Your integration needs attention" }) });
      await expect(result).toHaveAttribute("data-state", "failed");
      await expect(result.locator("time").first()).toHaveAttribute("datetime", degraded.checked_at);
      await expect(result.locator("time").last()).toHaveAttribute("datetime", (await check.json()).checked_at);
      const troubleshooting = owner.page.getByText("Help me fix this", { exact: true });
      await troubleshooting.click();
      await expect(owner.page.getByRole("link", { name: "Open quote builder" })).toHaveAttribute("href", `/app/builder?form=${form.id}`);

      // Resume and save a website destination before checking URL scope.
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
      expect(instARes.status()).toBe(201);
      const instA = (await instARes.json()) as { id: string };
      const wrongDomainVerify = await owner.api.postWebsiteIntegration(workspace.id, {
        form: form.id,
        id: instA.id,
        action: "verify",
        page: "https://site-beta.example.com/quote",
      });
      expect(wrongDomainVerify.status()).toBe(400);
    },
  );

  test(
    "Hosted health remains available across plans and scoped to authorized workspace roles @phase4 @integration",
    async ({ browser, harness, provisionRoleMatrix, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Integration Health Checker",
        requirementId: "HC23,HC24,HC25,HC26",
        scenarioId: "Hosted health entitlements, bounded checks and authorization",
        testCaseId: "IQ-P4-06-TC001,IQ-P4-06-TC002,IQ-P4-06-TC003",
        expectedResult: "All plans can check health, and denied or over-budget checks leave health records unchanged.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix();
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      expect((await publishForm(owner.api, workspace.id, form, draft.revision)).status).toBe(200);

      const check = { action: "health", form: form.id };
      const health = () => owner.api.getWebsiteIntegrations(workspace.id, form.id, "hosted");
      for (const plan of ["free", "starter", "growth", "agency"] as const) {
        await test.step(`Hosted health on ${plan}`, async () => {
          harness.setWorkspacePlan(workspace.id, plan);
          const response = await owner.api.postWebsiteIntegration(workspace.id, check);
          expect(response.status()).toBe(200);
          const result = await response.json();
          expect(result).toMatchObject({ checks: { hosted: "pass", qr: "pass", verifiedVersion: 1 } });
          expect(result.checked_at).toBe(result.checks.lastSuccessful);
          expect(await (await health()).json()).toEqual(result);
        });
      }

      const other = await provisionWorkspaceWithPlan({ plan: "free" });
      const guest = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const install = await owner.api.postWebsiteIntegration(workspace.id, buildWebsiteIntegrationPayload(form.id, {
          action: "save", method: "button", platform: "unknown", website: "https://site-alpha.example.com/", step: "verify",
        }));
        expect(install.status()).toBe(201);
        const { id } = (await install.json()) as { id: string };
        const readInstallations = async () => (await owner.api.getWebsiteIntegrations(workspace.id, form.id)).json();
        const saved = await readInstallations();
        const hosted = await (await health()).json();
        const budget = () => harness.queryScalar(
          `select requests from public.workspace_website_scan_budget where workspace_id = '${workspace.id}'`,
        );

        const initialBudget = budget();

        // Assert benign scope mismatches without opening an external destination.
        const denied = await owner.api.postWebsiteIntegration(workspace.id, {
          form: form.id, id, action: "verify", page: "https://site-beta.example.com/quote",
        });
        expect(denied.status()).toBe(400);
        expect(await denied.json()).toEqual({ error: "Enter a published page on the website you selected." });

        for (const [api, status] of [[guest.api, 401], [member.api, 403], [other.owner.api, 404]] as const) {
          expect((await api.getWebsiteIntegrations(workspace.id, form.id, "hosted")).status()).toBe(status);
          expect((await api.postWebsiteIntegration(workspace.id, check)).status()).toBe(status);
          expect((await api.postWebsiteIntegration(workspace.id, { form: form.id, id, action: "verify" })).status()).toBe(status);
        }
        expect(await readInstallations()).toEqual(saved);
        expect(await (await health()).json()).toEqual(hosted);
        expect(budget()).toBe(initialBudget);
        expect((await manager.api.getWebsiteIntegrations(workspace.id, form.id, "hosted")).status()).toBe(200);

        // Two admitted checks, one rejected. Seed only the test workspace's window.
        harness.queryScalar(`update public.workspace_website_scan_budget set window_start = now(), requests = 4
          where workspace_id = '${workspace.id}'`);
        expect((await manager.api.postWebsiteIntegration(workspace.id, check)).status()).toBe(200);
        expect((await owner.api.postWebsiteIntegration(workspace.id, check)).status()).toBe(200);
        const atLimit = await (await health()).json();
        const limited = await owner.api.postWebsiteIntegration(workspace.id, check);
        expect(limited.status()).toBe(429);
        expect(await limited.json()).toEqual({ error: "Too many website checks. Wait a minute and try again." });
        expect(budget()).toBe("6");
        expect(await (await health()).json()).toEqual(atLimit);
        const neighbor = await createFormFromTemplate(other.owner.api, other.workspace.id, "cleaning");
        const neighborDraft = await readDraft(other.owner.api, other.workspace.id, neighbor.id);
        expect((await publishForm(other.owner.api, other.workspace.id, neighbor, neighborDraft.revision)).status).toBe(200);
        const neighborCheck = await other.owner.api.postWebsiteIntegration(other.workspace.id, { ...check, form: neighbor.id });
        expect(neighborCheck.status()).toBe(200);
        expect(await neighborCheck.json()).toMatchObject({ checks: { hosted: "pass" } });

        harness.queryScalar(`update public.workspace_website_scan_budget set window_start = now() - interval '61 seconds'
          where workspace_id = '${workspace.id}'`);
        expect((await owner.api.postWebsiteIntegration(workspace.id, check)).status()).toBe(200);
        expect(budget()).toBe("1");

        await test.step("Enforce the health route request body limit without consuming rejected work", async () => {
          const json = JSON.stringify(check);
          const post = (bytes: number) => {
            const payload = json.padEnd(bytes, " ");
            expect(Buffer.byteLength(payload)).toBe(bytes);
            return owner.context.request.post(`/api/workspaces/${workspace.id}/website-integrations`, {
              headers: { "content-type": "application/json", origin: qaEnv.baseURL },
              data: payload,
            });
          };
          for (const bytes of [4095, 4096]) {
            const response = await post(bytes);
            expect(response.status()).toBe(200);
            expect(await response.json()).toMatchObject({ checks: { hosted: "pass", verifiedVersion: 1 } });
          }
          const allowed = await (await health()).json();
          expect(budget()).toBe("3");

          expect((await post(4097)).status()).toBe(400);
          expect(budget()).toBe("3");
          expect(await (await health()).json()).toEqual(allowed);
          expect(await readInstallations()).toEqual(saved);
        });
      } finally {
        await guest.context.close();
      }
    },
  );

  test(
    "Website diagnostics identify mode-specific placement and bound inconclusive checks @phase4 @integration",
    async ({}, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4", batch: "C", module: "4.6 Integration Health Checker",
        requirementId: "HC08,HC09,HC13,HC24,HC25", scenarioId: "Placement evidence, scanner deadline, redirect budget and HTTPS integrity",
        testCaseId: "IQ-P4-06-TC002",
      });

      // Resolve from the application checkout and use injected, network-free adapters.
      const moduleUrl = new URL("../../../../src/server/website-scan.ts", import.meta.url);
      const { inspectWebsite, quotationPlacement } = await import(moduleUrl.href);
      const website = new URL("https://business.example.org/");
      const application = new URL("https://quotes.example.org/");
      const installation = "c009a044-e7dd-4250-93dc-c6c72a4a092a";
      const embed = new URL("/embed/q-0123456789abcdef0123456789abcdef", application);
      embed.searchParams.set("installation", installation);
      const iframe = `<iframe title="Service quotation" src="${embed.href}"></iframe>`;
      const widget = `<div data-instantquote-widget="${installation}"
        data-instantquote-manifest="${application.href}api/website-integrations/widget/${installation}"></div>`;

      expect(quotationPlacement(iframe, website, embed, "inline", installation)).toBe("expected");
      expect(quotationPlacement(iframe, website, embed, "inline", installation, true)).toBe("other");
      expect(quotationPlacement(widget, website, embed, "inline", installation, true)).toBe("expected");
      expect(quotationPlacement(`<!-- ${widget} -->`, website, embed, "inline", installation, true)).toBe("absent");

      const hosted = new URL("/quote/q-0123456789abcdef0123456789abcdef?via=button", application);
      const respond = (status: number, html: string) => inspectWebsite(website,
        async () => [{ address: "8.8.8.8", family: 4 }],
        async () => ({ status, headers: { "content-type": "text/html" }, html }));
      const observed = await respond(200, `<a href="${hosted.href}">Get a Quote</a>`);
      expect(observed.kind).toBe("page");
      if (observed.kind !== "page") throw new Error("The published fixture did not produce a page result");
      expect(quotationPlacement(observed.page.html, observed.page.url, hosted, "button")).toBe("expected");
      expect(quotationPlacement('<a href="https://other.example.com/booking">Other service</a>', website, hosted, "button")).toBe("absent");
      expect(await respond(404, "Not found")).toEqual({ kind: "missing" });
      expect(await respond(503, "Temporarily unavailable")).toEqual({ kind: "unverified" });
      const started = performance.now();
      let transportCalls = 0;
      const stalled = await inspectWebsite(website, () => new Promise(() => {}), () => {
        transportCalls += 1;
        throw new Error("Transport must never run without a resolved destination");
      });
      expect(stalled).toEqual({ kind: "unverified" });
      const elapsed = performance.now() - started;
      expect(elapsed).toBeGreaterThan(5_000);
      expect(elapsed).toBeLessThan(8_000);
      expect(transportCalls).toBe(0);

      const destinations: string[] = [];
      const redirects = await inspectWebsite(website, async () => [{ address: "8.8.8.8", family: 4 }], async (url: URL) => {
        destinations.push(url.href);
        return { status: 302, headers: { location: `/article-${destinations.length}` }, html: "" };
      });
      expect(redirects).toEqual({ kind: "unverified" });
      expect(destinations).toEqual([
        website.href, new URL("/article-1", website).href,
        new URL("/article-2", website).href, new URL("/article-3", website).href,
      ]);

      const opportunities: string[] = [];
      const downgraded = await inspectWebsite(website, async () => [{ address: "8.8.8.8", family: 4 }], async (url: URL) => {
        opportunities.push(url.href);
        return { status: 302, headers: { location: "http://business.example.org/article" }, html: "" };
      });
      expect(downgraded).toEqual({ kind: "unverified" });
      expect(opportunities).toEqual([website.href]);
    },
  );

  test(
    "IQ-P4-06-TC003 P4-AUTO-HC17-01: HC17 safe automatic recovery vs non-recovery barrier & zero diagnostic side effects @phase4 @integration",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Health Auto-Recovery (HC17 Priority)",
        requirementId: "HC02,HC17,HC22,HC28",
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

      const readHealth = () => harness.queryJsonRows<{
        published_version: number | null;
        hosted_health: { checked_at: string; checks: Record<string, unknown> } | null;
      }>(`
        select published_version, hosted_health from public.workspace_quote_forms
        where workspace_id = '${workspace.id}' and id = '${form.id}'
      `)[0];

      // 1) Initial baseline health recorded for v1
      const initHealthRes = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(initHealthRes.status()).toBe(200);
      const initHealth = (await initHealthRes.json()) as {
        checked_at: string;
        checks: { verifiedVersion: number; lastSuccessful?: string };
      };
      expect(initHealth.checks).toMatchObject({ verifiedVersion: 1, publication: "pass", hosted: "pass" });
      expect(readHealth()).toEqual({ published_version: 1, hosted_health: initHealth });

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

      expect(readHealth()).toEqual({ published_version: null, hosted_health: pauseCheck });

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

      const automatic = readHealth();
      expect(automatic).toMatchObject({
        published_version: 2,
        hosted_health: { checks: { verifiedVersion: 2, hosted: "pass", publication: "pass" } },
      });

      // 4) Simulate interrupted manual UI check (first POST 503 -> must NOT falsely turn green -> second retry succeeds)
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id, health: true });
      const fault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/website-integrations`, {
        failCount: 1,
        status: 503,
      });
      const checkBtn = integrationPage.checkHealthButton.first();
      try {
        await checkBtn.click();
        await expect.poll(fault.interceptedCount).toBe(1);
        await expect(owner.page.getByRole("alert").filter({ hasText: "Injected QA HTTP 503 fault" })).toBeVisible();
        expect(readHealth()).toEqual(automatic);
      } finally {
        await fault.restore();
      }

      const retryReady = owner.page.waitForResponse((response) =>
        new URL(response.url()).pathname === `/api/workspaces/${workspace.id}/website-integrations`
        && response.request().method() === "POST");
      await checkBtn.click();
      const retry = await retryReady;
      expect(retry.status()).toBe(200);
      const confirmed = await retry.json() as { checked_at: string; checks: Record<string, unknown> };
      expect(confirmed.checks).toMatchObject({ publication: "pass", hosted: "pass", verifiedVersion: 2 });
      expect(Date.parse(confirmed.checked_at)).toBeGreaterThan(Date.parse(automatic.hosted_health!.checked_at));
      expect(readHealth()).toEqual({ published_version: 2, hosted_health: confirmed });
      const healthy = owner.page.locator('.integration-health-result[data-state="healthy"]');
      await expect(healthy).toBeVisible();
      await expect(healthy.locator("p").filter({ hasText: "Hosted link and QR code" }).locator("time"))
        .toHaveAttribute("datetime", confirmed.checked_at);
      await expect(healthy.locator("p").filter({ hasText: "Last successful check" }).locator("time"))
        .toHaveAttribute("datetime", confirmed.checked_at);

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

  test(
    "IQ-P4-06-P10-HEALTH-MATRIX-AND-PLUGIN-CHECKS: Centralized method health switching, automatic WP+mode-change rechecks, pending progress, plugin failed vs unverified states & oracle calculation validation @phase4 @integration @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Integration Health Checker (P10 Centralized UI, Automatic Checks, Plugin & Rendering)",
        requirementId: "HC01,HC02,HC03,HC05,HC06,HC07,HC08,HC09,HC11",
        scenarioId: "Centralized Method Switch, Automatic Re-Check, Plugin Status Matrix & Rendering Validation",
        testCaseId: "IQ-P4-06-P10-HEALTH-MATRIX-AND-PLUGIN-CHECKS",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Integration health opens via both entry button and per-item Check health, switches cleanly across Hosted/Button/Inline/Popup without state leakage; WP connection and Inline->Popup mode switch trigger automatic checks; manual Check asserts pending aria-busy progress; connected WP plugin shows unverified while disconnected shows failed and button omits plugin row; valid defaults yield rendering=pass reconciling $150.00 oracle while inline and missing-default forms stay unverified.",
      });

      const { workspace: workspaceA, owner: ownerA } = await provisionWorkspaceWithPlan({ plan: "free", market: "US" });
      const { workspace: workspaceB, owner: ownerB } = await provisionWorkspaceWithPlan({ plan: "free", market: "US" });
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const savedA = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "P10 Oracle Health Form",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 12_000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 3000, options: [],
          settings: { preset: "quantity", defaultValue: "1" } }],
      });
      expect((await publishForm(ownerA.api, workspaceA.id, formA, savedA.revision)).status).toBe(200);

      // Workspace B form with required text lacking default -> enquiryEstimate(defaultAnswers) === null -> rendering="unverified"
      const formB = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
      const draftB = await readDraft(ownerB.api, workspaceB.id, formB.id);
      const savedB = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, draftB.revision, {
        ...draftB.configuration,
        conditions: undefined,
        pricingModel: undefined,
        pricing: { base: 9000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "access_req", label: "Gate access code", kind: "text", required: true, rate: 0, options: [] }],
      });
      expect((await publishForm(ownerB.api, workspaceB.id, formB, savedB.revision)).status).toBe(200);

      // Scan #1 (Workspace A): Hosted health confirms rendering=pass and matches $150.00 ($120 base + 1*$30) oracle in public browser
      const hostRes = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, action: "health" });
      expect(hostRes.status()).toBe(200);
      const configuredReport = await hostRes.json();
      expect(configuredReport.checks).toMatchObject({ hosted: "pass", qr: "pass", publication: "pass", rendering: "pass" });

      // Workspace B Scan #1: Valid hosted page with required empty default triggers honest `rendering: "unverified"`
      const unconfRes = await ownerB.api.postWebsiteIntegration(workspaceB.id, { form: formB.id, action: "health" });
      expect(unconfRes.status()).toBe(200);
      const incompleteReport = await unconfRes.json();
      expect(incompleteReport.checks).toMatchObject({ hosted: "pass", publication: "pass", rendering: "unverified" });
      const persistedRendering = () => harness.queryJsonRows(`
        select id, hosted_health->'checks'->>'rendering' as rendering
        from public.workspace_quote_forms
        where (workspace_id, id) in (('${workspaceA.id}', '${formA.id}'), ('${workspaceB.id}', '${formB.id}'))
      `);
      expect(persistedRendering()).toEqual(expect.arrayContaining([
        { id: formA.id, rendering: "pass" }, { id: formB.id, rendering: "unverified" },
      ]));

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect(calculateConfiguredQuoteOracle({ baseCents: 12_000, lineItems: [{ cents: 3000 }] }).totalCents).toBe(15_000);
        await anon.page.goto(`/quote/${formA.slug}`);
        await expect(anon.page.getByRole("spinbutton", { name: "Rooms" })).toHaveValue("1");
        await expect(anon.page.locator('.estimate [role="status"]').first()).toContainText("$150.00");
        await anon.page.goto(`/quote/${formB.slug}`);
        await expect(anon.page.getByLabel("Gate access code")).toHaveValue("");
        await expect(anon.page.locator('.estimate [role="status"] strong')).toHaveText("Complete the required details");
        await anon.page.getByLabel("Gate access code").fill("Side gate");
        await expect(anon.page.locator('.estimate [role="status"] strong')).toHaveText("$90.00");
        expect(persistedRendering()).toEqual(expect.arrayContaining([
          { id: formA.id, rendering: "pass" }, { id: formB.id, rendering: "unverified" },
        ]));

        // Create 3 installations on formA: Connected WP (Inline->Popup), Pending WP (disconnected), and Shopify Button
        const wpSiteA = "https://p10-wp-connected.example.com/";
        const wpInstId = ((await (
          await ownerA.api.postWebsiteIntegration(workspaceA.id, buildWebsiteIntegrationPayload(formA.id, {
            action: "save", method: "inline", platform: "wordpress", step: "install", website: wpSiteA,
          }))
        ).json()) as { id: string }).id;
        const verifier = randomBytes(32).toString("hex");
        const challenge = createHash("sha256").update(verifier).digest("hex");
        expect((await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: wpInstId, action: "authorize", website: wpSiteA, challenge })).status()).toBe(200);
        // Scan #2 (Workspace A): Connection handshake triggers automatic post-connect recordInstallationCheck (`plugin: "unverified"` since test domain is unresolvable)
        expect((await anon.api.verifyWordPressConnection({ website: wpSiteA, verifier })).status()).toBe(200);

        let afterConnectAt = "";
        await expect.poll(async () => {
          const rows = (await (await ownerA.api.getWebsiteIntegrations(workspaceA.id, formA.id)).json()) as Array<{
            id: string; checked_at: string | null; page_url: string | null;
            checks?: { plugin?: string; rendering?: string; website?: string; verifiedVersion?: number };
          }>;
          const r = rows.find((x) => x.id === wpInstId);
          afterConnectAt = r?.checked_at ?? "";
          return Boolean(r?.checked_at && r.page_url === wpSiteA && r.checks?.plugin === "unverified" && r.checks.rendering === "unverified" && r.checks.verifiedVersion === 1);
        }, { timeout: 10_000 }).toBe(true);

        // Scan #3 (Workspace A): Inline -> Popup mode switch on record with page_url automatically triggers recordInstallationCheck updating checked_at
        const widgetSwitch = await ownerA.api.postWebsiteIntegration(workspaceA.id, {
          form: formA.id, id: wpInstId, action: "widget", mode: "popup",
          settings: { label: "Get a Quote", color: null, position: "right", style: "both", floating: false },
        });
        expect(widgetSwitch.status()).toBe(200);
        const switchedBody = (await widgetSwitch.json()) as { checked_at: string; widget_mode: string; checks: { plugin: string; rendering: string } };
        expect(switchedBody.widget_mode).toBe("popup");
        expect(switchedBody.checks).toMatchObject({ plugin: "unverified", rendering: "unverified" });
        expect(Date.parse(switchedBody.checked_at)).toBeGreaterThanOrEqual(Date.parse(afterConnectAt));

        const wpPendingId = ((await (
          await ownerA.api.postWebsiteIntegration(workspaceA.id, buildWebsiteIntegrationPayload(formA.id, {
            action: "save", method: "inline", platform: "wordpress", step: "verify", website: "https://p10-wp-pending.example.com/",
          }))
        ).json()) as { id: string }).id;

        const btnId = ((await (
          await ownerA.api.postWebsiteIntegration(workspaceA.id, buildWebsiteIntegrationPayload(formA.id, {
            action: "save", method: "button", platform: "shopify", step: "verify", website: "https://p10-shop-btn.example.com/",
          }))
        ).json()) as { id: string }).id;

        // Scan #4 (Workspace A): Pending disconnected WP `verify` returns `checks.plugin === "failed"` (vs connected `unverified`)
        const pendingVerify = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: wpPendingId, action: "verify" });
        expect(pendingVerify.status()).toBe(200);
        expect((await pendingVerify.json()).checks.plugin).toBe("failed");

        // HC01 + HC03 + HC06 + HC07 + HC08 + HC09 + HC11 UI: Open via entry link, open via per-item `Check health`, switch dropdown & verify deterministic pending state
        const integrationPage = new WebsiteIntegrationPage(ownerA.page);
        await integrationPage.goto({ form: formA.id });
        await integrationPage.installationsSection.getByRole("listitem").filter({ hasText: "p10-shop-btn.example.com" }).getByRole("button", { name: "Check health" }).click();
        await expect(integrationPage.heading).toHaveText("Integration health");

        const methodSelect = ownerA.page.getByLabel("Integration method");
        await expect(methodSelect).toHaveValue(btnId);

        // Scan #5 (Workspace A): Gate one-click `Check my integration` on Website button -> assert aria-busy, disabled button & pending text -> check rendering=pass and zero Plugin row
        let releaseBtnGate!: () => void;
        const btnGate = new Promise<void>((r) => { releaseBtnGate = r; });
        const apiPattern = `**/api/workspaces/${workspaceA.id}/website-integrations`;
        let gatedOnce = false;
        await ownerA.page.route(apiPattern, async (route) => {
          if (!gatedOnce && route.request().method() === "POST") {
            gatedOnce = true;
            await btnGate;
          }
          await route.continue();
        });
        await integrationPage.checkHealthButton.click();
        await expect(ownerA.page.locator(".integration-health")).toHaveAttribute("aria-busy", "true");
        await expect(ownerA.page.getByRole("button", { name: /Checking your integration…/u })).toBeDisabled();
        await expect(ownerA.page.locator(".integration-health-progress")).toContainText("Checking website button…");
        releaseBtnGate();

        const btnCheckRows = ownerA.page.locator(".integration-health-checks li");
        await expect(btnCheckRows.filter({ hasText: "Quotation functionality" })).toHaveAttribute("data-state", "pass");
        await expect(btnCheckRows.filter({ hasText: "Hosted quotation page" })).toHaveAttribute("data-state", "pass");
        await expect(btnCheckRows.filter({ hasText: "Business website" })).toHaveAttribute("data-state", "unverified");
        await expect(btnCheckRows.filter({ hasText: "Plugin connection" })).toHaveCount(0);
        await ownerA.page.unroute(apiPattern);

        // Switch method dropdown -> Connected Popup (`plugin: "unverified"`, `rendering: "unverified"`, `website: "unverified"`, `mobile: "unverified"`), Pending Inline (`plugin: "failed"`), Hosted & QR (`pass`)
        await methodSelect.selectOption(wpInstId);
        await expect(ownerA.page.locator(".integration-health-result")).toContainText("Popup quotation");
        await expect(btnCheckRows.filter({ hasText: "Plugin connection" })).toHaveAttribute("data-state", "unverified");
        await expect(btnCheckRows.filter({ hasText: "Quotation functionality" })).toHaveAttribute("data-state", "unverified");
        await expect(btnCheckRows.filter({ hasText: "Business website" })).toHaveAttribute("data-state", "unverified");
        await expect(btnCheckRows.filter({ hasText: "Mobile layout" })).toHaveAttribute("data-state", "unverified");

        await methodSelect.selectOption(wpPendingId);
        await expect(btnCheckRows.filter({ hasText: "Plugin connection" })).toHaveAttribute("data-state", "failed");
        await expect(btnCheckRows.filter({ hasText: "Plugin connection" })).toContainText("Connect the InstantQuote plugin in WordPress");

        await methodSelect.selectOption("");
        await expect(ownerA.page.locator(".integration-health-result")).toHaveAttribute("data-state", "healthy");

        // Central discovery from Integration entry CTA button also opens health screen directly (`HC01`)
        await integrationPage.goto({ form: formA.id });
        await ownerA.page.getByRole("button", { name: "Integration health" }).click();
        await expect(integrationPage.heading).toHaveText("Integration health");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-06-P11-RECOVERY-SECURITY-FALLBACK-MATRIX: Health states, active hosted fallback, multi-site isolation, mobile/framing security, HC17 recovery & concurrent bounds @phase4 @integration @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Integration Health Checker (P11 States, Security, Fallback, Recovery & Bounds)",
        requirementId: "HC12,HC13,HC17,HC19,HC21,HC22,HC24,HC25,HC27",
        scenarioId: "Five Health States, Active Hosted Fallback, Multi-Site Persistence, Mobile/Security & Concurrency Bounds",
        testCaseId: "IQ-P4-06-TC001,IQ-P4-06-TC002,IQ-P4-06-TC003",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "UI distinguishes neutral, pending, healthy, unverified (including stale version transition) and failed states with active hosted fallback and Help me fix this guidance; independent installations retain separate checks/timestamps; Free plan runs with external browser egress blocked and zero paid monitoring SDKs; framing headers, security states, mobile viewports, optimistic 409/after()/restore recovery and concurrent 6/min rate/redirect/SSRF bounds enforce cleanly.",
      });

      const { workspaceA, workspaceB, ownerA, ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });
      const blockThirdParty = async (route: { request: () => { url: () => string }; abort: () => Promise<void>; continue: () => Promise<void> }) => {
        const parsed = new URL(route.request().url());
        if (["127.0.0.1", "localhost", "::1"].includes(parsed.hostname) || parsed.protocol === "data:" || parsed.protocol === "blob:") {
          await route.continue();
        } else {
          await route.abort();
        }
      };
      await ownerA.page.route("**/*", blockThirdParty);

      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const savedA1 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, draftA.revision, {
        ...draftA.configuration,
        title: "P11 Free Health Form",
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 10_000, minimum: 0, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pubA1 = await publishForm(ownerA.api, workspaceA.id, formA, savedA1.revision);
      expect(pubA1.status).toBe(200);
      const liveFormA1 = pubA1.updatedForm;

      // Save 3 distinct installations on formA (`save` consumes 0 scan budget)
      const saveInstall = async (body: { method: "button" | "inline"; platform: "shopify" | "wordpress" | "wix"; step: "install" | "verify"; website: string }) => {
        const res = await ownerA.api.postWebsiteIntegration(workspaceA.id, buildWebsiteIntegrationPayload(formA.id, { action: "save", ...body }));
        expect(res.status()).toBe(201);
        return (await res.json()) as { id: string; website: string; checked_at: string | null; checks: Record<string, unknown> | null };
      };
      const instBtn = await saveInstall({ method: "button", platform: "shopify", step: "verify", website: "https://site-one.example.com/" });
      const instInline = await saveInstall({ method: "inline", platform: "wordpress", step: "verify", website: "https://site-two.example.com/" });
      const instFresh = await saveInstall({ method: "button", platform: "wix", step: "install", website: "https://site-three.example.com/" });

      // HC22 + HC12 + HC13: Check each site independently; verify inline mobile stays `unverified` while button mobile stays `pass`, without cross-mutating sibling sites
      const btnVerifyRes = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: instBtn.id, action: "verify" });
      expect(btnVerifyRes.status()).toBe(200);
      const btnChecked = (await btnVerifyRes.json()) as { id: string; checked_at: string; checks: Record<string, unknown> };
      expect(btnChecked.checks).toMatchObject({
        hosted: "pass", publication: "pass", rendering: "pass", mobile: "pass", website: "unverified", placement: "unverified", security: "unverified", verifiedVersion: 1,
      });

      // HC22 sibling invariant: a failing check on one installation must leave every other installation row byte-identical.
      const siblingRows = (ids: string[]) => harness.queryJsonRows(`
        select to_jsonb(i) as snapshot from public.workspace_website_integrations i
        where i.workspace_id = '${workspaceA.id}' and i.id in (${ids.map((id) => `'${id}'`).join(", ")})
        order by i.id
      `);
      const siblingsBeforeFailure = siblingRows([instBtn.id, instFresh.id]);
      expect(siblingsBeforeFailure).toHaveLength(2);
      const inlineVerifyRes = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, id: instInline.id, action: "verify" });
      expect(inlineVerifyRes.status()).toBe(200);
      const inlineChecked = (await inlineVerifyRes.json()) as { id: string; checked_at: string; checks: Record<string, unknown> };
      expect(inlineChecked.checks).toMatchObject({
        hosted: "pass", publication: "pass", rendering: "unverified", plugin: "failed", mobile: "unverified", security: "unverified", verifiedVersion: 1,
      });

      const hostedCheckRes = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, action: "health" });
      expect(hostedCheckRes.status()).toBe(200);
      const hostedChecked = (await hostedCheckRes.json()) as { checked_at: string; checks: Record<string, unknown> };
      expect(hostedChecked.checks).toMatchObject({ hosted: "pass", qr: "pass", mobile: "pass", verifiedVersion: 1 });
      // The failed inline check and the subsequent hosted health check changed neither sibling installation.
      expect(siblingRows([instBtn.id, instFresh.id])).toEqual(siblingsBeforeFailure);

      const afterSiteList = (await (await ownerA.api.getWebsiteIntegrations(workspaceA.id, formA.id)).json()) as Array<{
        id: string; checked_at: string | null; checks: Record<string, unknown> | null;
      }>;
      expect(afterSiteList.find((x) => x.id === instBtn.id)?.checked_at).toBe(btnChecked.checked_at);
      expect(afterSiteList.find((x) => x.id === instInline.id)?.checked_at).toBe(inlineChecked.checked_at);
      expect(afterSiteList.find((x) => x.id === instFresh.id)?.checked_at).toBeNull();

      // UI verification of HC21 (5 distinct states), HC19 (active hosted fallback & paused builder link), HC12 (mobile layout text + 320px/375px), HC22 (dropdown isolation)
      const integrationPage = new WebsiteIntegrationPage(ownerA.page);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await integrationPage.goto({ form: formA.id, health: true });
        const methodSelect = ownerA.page.getByLabel("Integration method");
        const checkRows = ownerA.page.locator(".integration-health-checks li");
        const helpSummary = ownerA.page.locator(".integration-health-help summary");

        // State 1 (Neutral pre-check on unchecked `instFresh`)
        await methodSelect.selectOption(instFresh.id);
        await expect(ownerA.page.locator(".integration-health-progress")).toContainText("Check this integration to see whether customers can open your quotation.");
        await expect(ownerA.page.locator(".integration-health-result")).toHaveCount(0);
        await expect(integrationPage.checkHealthButton).toHaveText(/Check my integration/);

        // State 2 (Pending) -> State 3 (Unverified on `instFresh`) + HC19 fallback href
        let releaseGate!: () => void;
        const gatePromise = new Promise<void>((r) => { releaseGate = r; });
        const apiPatternA = `**/api/workspaces/${workspaceA.id}/website-integrations`;
        let gated = false;
        await ownerA.page.route(apiPatternA, async (route) => {
          if (!gated && route.request().method() === "POST") {
            gated = true;
            await gatePromise;
          }
          await route.continue();
        });
        await integrationPage.checkHealthButton.click();
        await expect(ownerA.page.locator(".integration-health")).toHaveAttribute("aria-busy", "true");
        await expect(ownerA.page.locator(".integration-health-progress")).toContainText("Checking website button…");
        releaseGate();
        await expect(ownerA.page.locator('.integration-health-result[data-state="unverified"]')).toContainText("We couldn't complete the check");
        await expect(integrationPage.checkHealthButton).toHaveText(/Check again/);
        await ownerA.page.unroute(apiPatternA);

        const fallbackLink = ownerA.page.getByRole("link", { name: "Open hosted quotation" });
        await expect(fallbackLink).toHaveAttribute("href", `/quote/${formA.slug}`);
        await expect(helpSummary).toHaveText("Help me fix this");

        // State 4 (Failed on `instInline` with connected_at missing) + HC12 inline mobile unverified note + HC19 active hosted fallback even when failed
        await methodSelect.selectOption(instInline.id);
        await expect(ownerA.page.locator('.integration-health-result[data-state="failed"]')).toContainText("Your integration needs attention");
        await expect(checkRows.filter({ hasText: "Mobile layout" })).toHaveAttribute("data-state", "unverified");
        await expect(checkRows.filter({ hasText: "Mobile layout" })).toContainText("Open the published website on a phone to check the size and placement.");
        await expect(checkRows.filter({ hasText: "Connection security" })).toHaveAttribute("data-state", "unverified");
        await expect(fallbackLink).toHaveAttribute("href", `/quote/${formA.slug}`);
        await helpSummary.click();
        await expect(ownerA.page.locator(".integration-health-help")).toContainText("Check that the InstantQuote plugin is active and the page uses the approved connection.");
        await expect(ownerA.page.getByRole("button", { name: "Review installation" })).toBeVisible();

        // HC17 + HC22: transient 503 while re-checking a saved plugin installation must not turn it green, must not
        // touch sibling installations, and the retry must persist a fresh check for that installation only.
        const inlineRowBefore = siblingRows([instInline.id]);
        const siblingsBeforeRetry = siblingRows([instBtn.id, instFresh.id]);
        const installFault = await injectTransientNetworkFailure(ownerA.page, `**/api/workspaces/${workspaceA.id}/website-integrations`, {
          failCount: 1, status: 503,
        });
        try {
          await integrationPage.checkHealthButton.click();
          await expect.poll(installFault.interceptedCount).toBe(1);
          await expect(ownerA.page.getByRole("alert").filter({ hasText: "Injected QA HTTP 503 fault" })).toBeVisible();
          await expect(ownerA.page.locator('.integration-health-result[data-state="healthy"]')).toHaveCount(0);
          expect(siblingRows([instInline.id])).toEqual(inlineRowBefore);
          expect(siblingRows([instBtn.id, instFresh.id])).toEqual(siblingsBeforeRetry);
        } finally {
          await installFault.restore();
        }
        const installRetryReady = ownerA.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/workspaces/${workspaceA.id}/website-integrations`
          && response.request().method() === "POST");
        await integrationPage.checkHealthButton.click();
        const installRetry = await installRetryReady;
        expect(installRetry.status()).toBe(200);
        const installRetried = await installRetry.json() as { id: string; checked_at: string; checks: Record<string, unknown> };
        expect(installRetried).toMatchObject({ id: instInline.id, checks: { plugin: "failed" } });
        expect(Date.parse(installRetried.checked_at)).toBeGreaterThan(Date.parse(inlineChecked.checked_at));
        await expect(ownerA.page.locator('.integration-health-result[data-state="failed"]')).toBeVisible();
        expect(siblingRows([instBtn.id, instFresh.id])).toEqual(siblingsBeforeRetry);

        // Confirm HC19 active hosted fallback destination renders and computes live estimate ($100 + $25 = $125.00) while installation fails
        await anon.page.goto(`/quote/${formA.slug}`);
        await expect(anon.page.locator('.estimate [role="status"]')).toContainText("$125.00");

        // IQ-P4-06-TC001 Step 4 + HC21 stale transition: republishing v2 auto-updates hosted_health (`after()`) WITHOUT consuming scan budget or rescanning instBtn, while instBtn flips stale pass->unverified
        const budgetBeforePublish = harness.queryScalar(
          `select requests from public.workspace_website_scan_budget where workspace_id = '${workspaceA.id}'`,
        );
        const savedA2 = await saveDraftPatch(ownerA.api, workspaceA.id, formA.id, savedA1.revision, {
          ...savedA1.configuration,
          title: "P11 Republished V2",
        });
        const pubA2 = await publishForm(ownerA.api, workspaceA.id, liveFormA1, savedA2.revision);
        expect(pubA2.status).toBe(200);
        const liveFormA2 = pubA2.updatedForm;
        await expect.poll(async () => {
          const r = await (await ownerA.api.getWebsiteIntegrations(workspaceA.id, formA.id, "hosted")).json() as {
            checks?: { verifiedVersion?: number; hosted?: string };
          } | null;
          return r?.checks?.verifiedVersion === 2 && r.checks.hosted === "pass";
        }, { timeout: 10_000 }).toBe(true);
        const budgetAfterPublish = harness.queryScalar(
          `select requests from public.workspace_website_scan_budget where workspace_id = '${workspaceA.id}'`,
        );
        expect(budgetAfterPublish).toBe(budgetBeforePublish);

        // Simulated persisted external security diagnostic states (`HC13`: pass vs failed frame-block & HTTP) verified via real DB -> GET -> IntegrationHealth UI (clearly distinct from live external HTTPS scan)
        harness.queryScalar(`
          update public.workspace_website_integrations
          set checks = jsonb_set(jsonb_set(checks, '{security}', '"failed"'), '{notes,security}', '"Browser security settings block quotation frames on this page."')
          where id = '${instInline.id}'
        `);
        harness.queryScalar(`
          update public.workspace_website_integrations
          set checks = jsonb_set(jsonb_set(checks, '{security}', '"pass"'), '{notes,security}', '"The site and quotation use HTTPS."')
          where id = '${instBtn.id}'
        `);

        await integrationPage.goto({ form: formA.id, health: true });
        await methodSelect.selectOption("");
        // State 5 (Healthy hosted check)
        await expect(ownerA.page.locator('.integration-health-result[data-state="healthy"]')).toContainText("Everything looks good!");
        await expect(checkRows.filter({ hasText: "Mobile layout" })).toContainText("The hosted form includes its mobile viewport and responsive layout.");

        // Outdated version transitions instBtn `hosted`/`publication`/`mobile` from pass -> unverified while preserving persisted `security: pass`
        await methodSelect.selectOption(instBtn.id);
        const versionCheck = checkRows.filter({ has: ownerA.page.getByText("Published version", { exact: true }) });
        await expect(versionCheck).toHaveAttribute("data-state", "unverified");
        await expect(versionCheck).toContainText("The published version changed. Check this integration again.");
        await expect(checkRows.filter({ hasText: "Connection security" })).toHaveAttribute("data-state", "pass");
        await expect(checkRows.filter({ hasText: "Connection security" })).toContainText("The site and quotation use HTTPS.");

        await methodSelect.selectOption(instInline.id);
        await expect(checkRows.filter({ hasText: "Connection security" })).toHaveAttribute("data-state", "failed");
        await expect(checkRows.filter({ hasText: "Connection security" })).toContainText("Browser security settings block quotation frames on this page.");

        // HC13 pure domain check for HTTP downgrade security note + HTTP rejected by WordPress `authorize` (`400`)
        const healthDomainUrl = new URL("../../../../src/domain/website-health.ts", import.meta.url);
        const { websiteHealthRows, websiteHealthStatus } = (await import(healthDomainUrl.href)) as {
          websiteHealthRows: (
            checks: Record<string, unknown>,
            hostedOnly: boolean,
            currentVersion: number | null,
          ) => Array<{ key: string; label: string; state: string; note?: string }>;
          websiteHealthStatus: (checks: Record<string, unknown>, hostedOnly: boolean, currentVersion: number | null) => string;
        };
        const httpFailedRows = websiteHealthRows({
          hosted: "pass", website: "pass", placement: "pass", publication: "pass", rendering: "unverified",
          security: "failed", verifiedVersion: 2, notes: { security: "Enable HTTPS on the published website." },
        }, false, 2);
        expect(httpFailedRows.find((r) => r.key === "security")).toMatchObject({ state: "failed", note: "Enable HTTPS on the published website." });
        expect(websiteHealthStatus({
          hosted: "pass", website: "pass", placement: "pass", publication: "pass", rendering: "unverified", security: "failed", verifiedVersion: 2,
        }, false, 2)).toBe("failed");

        const httpWpSave = await saveInstall({ method: "inline", platform: "wordpress", step: "install", website: "http://plain-http.example.com/" });
        const httpAuth = await ownerA.api.postWebsiteIntegration(workspaceA.id, {
          form: formA.id, id: httpWpSave.id, action: "authorize", website: "http://plain-http.example.com/", challenge: createHash("sha256").update(randomBytes(24)).digest("hex"),
        });
        expect(httpAuth.status()).toBe(400);

        // HC12 mobile 320px & 375px responsive checks on Health UI, Hosted form and Embed route
        await ownerA.page.setViewportSize({ width: 320, height: 720 });
        await methodSelect.selectOption("");
        await assertNoHorizontalOverflow(ownerA.page);
        await assertInteractiveGeometryAndNoOverlap(ownerA.page.locator(".integration-health"), 320, integrationPage.checkHealthButton);
        await ownerA.page.setViewportSize({ width: 1280, height: 800 });

        for (const width of [320, 375]) {
          await anon.page.setViewportSize({ width, height: 740 });
          await anon.page.goto(`/quote/${formA.slug}`);
          await expect(anon.page.locator("form.customer-form")).toBeVisible();
          await expect(anon.page.locator('.estimate [role="status"]')).toBeVisible();
          await assertNoHorizontalOverflow(anon.page);
          await anon.page.goto(`/embed/${formA.slug}?preview=1`);
          await expect(anon.page.locator("form.customer-form")).toBeVisible();
          await expect(anon.page.locator('.estimate [role="status"]')).toBeVisible();
          await assertNoHorizontalOverflow(anon.page);
        }
        await anon.page.setViewportSize({ width: 1280, height: 800 });

        // Pause `formA` -> hosted link hidden, Help me fix this reveals `Open quote builder` fallback link
        const pausedA = await runPublicationLifecycleAction(ownerA.api, workspaceA.id, liveFormA2, "pause");
        expect(pausedA.status).toBe(200);
        await integrationPage.goto({ form: formA.id, health: true });
        await expect(ownerA.page.getByRole("link", { name: "Open hosted quotation" })).toHaveCount(0);
        await expect(ownerA.page.locator('.integration-health-result[data-state="failed"]')).toBeVisible();
        await helpSummary.click();
        await expect(ownerA.page.getByRole("link", { name: "Open quote builder" })).toHaveAttribute("href", `/app/builder?form=${formA.id}`);

        // HC13 live HTTP header enforcement on Next.js routes (`/embed` permits framing; `/app` and `/api` send DENY + frame-ancestors 'none')
        const embedResp = await anon.page.request.get(`/embed/${formA.slug}`);
        expect(embedResp.headers()["content-security-policy"] ?? "").toContain("frame-ancestors");
        expect((embedResp.headers()["x-frame-options"] ?? "").toUpperCase()).not.toBe("DENY");
        const appResp = await ownerA.api.getWebsiteIntegrations(workspaceA.id, formA.id, "hosted");
        expect(appResp.headers()["x-frame-options"]?.toUpperCase()).toBe("DENY");
        expect(appResp.headers()["content-security-policy"] ?? "").toContain("frame-ancestors 'none'");
      } finally {
        await ownerA.page.unroute("**/*", blockThirdParty);
        await anon.context.close();
      }

      // Workspace B: HC17 recovery depth (restore stale-version recovery, after(), optimistic 409 lock, connected immutability) + HC24 concurrency & HC25 extended SSRF
      const formB = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
      const draftB = await readDraft(ownerB.api, workspaceB.id, formB.id);
      const savedB1 = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, draftB.revision, { ...draftB.configuration, title: "P11 Recovery V1" });
      const pubB1 = await publishForm(ownerB.api, workspaceB.id, formB, savedB1.revision);
      expect(pubB1.status).toBe(200);
      expect((await ownerB.api.postWebsiteIntegration(workspaceB.id, { form: formB.id, action: "health" })).status()).toBe(200);

      const savedB2 = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, savedB1.revision, { ...savedB1.configuration, title: "P11 Recovery V2" });
      const pubB2 = await publishForm(ownerB.api, workspaceB.id, pubB1.updatedForm, savedB2.revision);
      expect(pubB2.status).toBe(200);
      const liveFormB2 = pubB2.updatedForm;
      await expect.poll(async () => {
        const h = (await (await ownerB.api.getWebsiteIntegrations(workspaceB.id, formB.id, "hosted")).json()) as { checks?: { verifiedVersion?: number } } | null;
        return h?.checks?.verifiedVersion === 2;
      }, { timeout: 10_000 }).toBe(true);

      // Connected WP site cannot be silently overwritten via `save` (`409` barrier); restore keeps stale version honest until checked or republished
      const wpSiteB = "https://hc17-wp.example.com/";
      const instB = (await (await ownerB.api.postWebsiteIntegration(workspaceB.id, buildWebsiteIntegrationPayload(formB.id, {
        action: "save", method: "inline", platform: "wordpress", step: "install", website: wpSiteB,
      }))).json()) as { id: string };
      const verifierB = randomBytes(32).toString("hex");
      expect((await ownerB.api.postWebsiteIntegration(workspaceB.id, {
        form: formB.id, id: instB.id, action: "authorize", website: wpSiteB, challenge: createHash("sha256").update(verifierB).digest("hex"),
      })).status()).toBe(200);
      const guestB = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect((await guestB.api.verifyWordPressConnection({ website: wpSiteB, verifier: verifierB })).status()).toBe(200);
      } finally {
        await guestB.context.close();
      }
      const overwriteAttempt = await ownerB.api.postWebsiteIntegration(workspaceB.id, {
        form: formB.id, id: instB.id, action: "save", method: "button", platform: "wix", step: "platform", website: "https://hijack.example.com/",
      });
      expect(overwriteAttempt.status()).toBe(409);

      // HC17 optimistic concurrency race (`verify` vs `widget` mode switch): every response is clean 200 or 409 lock, zero 500s
      const raceInst = await runSynchronizedRace([
        () => ownerB.api.postWebsiteIntegration(workspaceB.id, { form: formB.id, id: instB.id, action: "verify" }),
        () => ownerB.api.postWebsiteIntegration(workspaceB.id, {
          form: formB.id, id: instB.id, action: "widget", mode: "popup",
          settings: { label: "Quote", color: null, position: "right", style: "both", floating: true },
        }),
      ]);
      for (const r of raceInst) {
        expect(r.status).toBe("fulfilled");
        if (r.status === "fulfilled") {
          expect([200, 409]).toContain(r.value.status());
        }
      }

      // Restoring v1 only creates a draft; the following publication advances the live version once.
      const restored = await runPublicationLifecycleAction(ownerB.api, workspaceB.id, liveFormB2, "restore", {
        revision: savedB2.revision,
        restoreVersion: 1,
        confirmed: true,
      });
      expect(restored.status).toBe(200);
      const restoredDraft = await readDraft(ownerB.api, workspaceB.id, formB.id);
      const nextVersion = Number(liveFormB2.publishedVersion) + 1;
      const recoveredDraft = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, restoredDraft.revision, {
        ...restoredDraft.configuration, title: "P11 Restored Quotation",
      });
      const recoveredPublication = await publishForm(ownerB.api, workspaceB.id, restored.updatedForm, recoveredDraft.revision);
      expect(recoveredPublication.status).toBe(200);
      expect(recoveredPublication.updatedForm.publishedVersion).toBe(nextVersion);
      await expect.poll(async () => {
        const response = await ownerB.api.getWebsiteIntegrations(workspaceB.id, formB.id, "hosted");
        expect(response.status()).toBe(200);
        return response.json();
      }, { timeout: 10_000 }).toMatchObject({ checks: { verifiedVersion: nextVersion, hosted: "pass" } });
      const intactInst = ((await (await ownerB.api.getWebsiteIntegrations(workspaceB.id, formB.id)).json()) as Array<{ id: string; website: string; connected_at: string | null }>).find((x) => x.id === instB.id);
      expect(intactInst?.website).toBe(wpSiteB);
      expect(intactInst?.connected_at).toBeTruthy();

      // HC24 concurrent 8x health burst on clean budget window: <= 6 succeed, overflow returns 429 cleanly without exceeding budget=6
      harness.queryScalar(`delete from public.workspace_website_scan_budget where workspace_id = '${workspaceB.id}'`);
      const burst = await runSynchronizedRace(
        Array.from({ length: 8 }, () => () => ownerB.api.postWebsiteIntegration(workspaceB.id, { form: formB.id, action: "health" })),
      );
      const statuses = burst.map((r) => {
        expect(r.status).toBe("fulfilled");
        return r.status === "fulfilled" ? r.value.status() : 0;
      });
      const okCount = statuses.filter((s) => s === 200).length;
      const conflictCount = statuses.filter((s) => s === 409).length;
      const limitedCount = statuses.filter((s) => s === 429).length;
      // Budget admission and optimistic persistence are separate. Admitted checks may race to update the same row.
      expect(okCount).toBeGreaterThanOrEqual(1);
      expect(okCount + conflictCount).toBe(6);
      expect(limitedCount).toBe(2);
      expect(Number(harness.queryScalar(`select requests from public.workspace_website_scan_budget where workspace_id = '${workspaceB.id}'`))).toBe(6);

      // HC24 + HC25 + HC27 domain/scanner boundary & zero paid monitoring dependency verification
      const scanUrl = new URL("../../../../src/server/website-scan.ts", import.meta.url);
      const { inspectWebsite, publicAddress } = (await import(scanUrl.href)) as {
        inspectWebsite: (
          input: URL,
          resolve?: (host: string) => Promise<Array<{ address: string; family: number }>>,
          send?: (url: URL) => Promise<{ status: number; headers: Record<string, string | string[] | undefined>; html: string }>,
          scoped?: boolean,
        ) => Promise<{ kind: string }>;
        publicAddress: (address: string) => boolean;
      };
      for (const blocked of ["::ffff:127.0.0.1", "::ffff:169.254.169.254", "100.127.255.254", "198.18.0.1", "203.0.113.1", "fd00:ec2::254", "ff02::1"]) {
        expect(publicAddress(blocked), `publicAddress must block ${blocked}`).toBe(false);
      }

      // 3 redirects (4 HTTP requests total) succeed; non-HTML returns unverified; IPv6 ::1 rebind aborts before hop-2 fetch
      let hops = 0;
      const threeHopOk = await inspectWebsite(
        new URL("https://three-hops.example.org/"),
        async () => [{ address: "8.8.8.8", family: 4 }],
        async () => {
          hops += 1;
          return hops <= 3
            ? { status: 302, headers: { location: `/step-${hops}` }, html: "" }
            : { status: 200, headers: { "content-type": "text/html" }, html: "<html><body>OK</body></html>" };
        },
      );
      expect(threeHopOk.kind).toBe("page");
      expect(hops).toBe(4);

      expect(await inspectWebsite(
        new URL("https://json.example.org/"),
        async () => [{ address: "8.8.8.8", family: 4 }],
        // The production transport discards non-HTML bodies before returning the response.
        async () => ({ status: 200, headers: { "content-type": "application/json" }, html: "" }),
      )).toEqual({ kind: "unverified" });

      let v6RebindFetches = 0;
      expect(await inspectWebsite(
        new URL("https://v6-rebind.example.org/"),
        async (host: string) => [{ address: host.startsWith("internal.") ? "fd00::1" : "2606:4700:4700::1111", family: 6 }],
        async () => {
          v6RebindFetches += 1;
          return { status: 302, headers: { location: "https://internal.v6-rebind.example.org/" }, html: "" };
        },
      )).toEqual({ kind: "unverified" });
      expect(v6RebindFetches).toBe(1);

      const pkgJson = await readFile(new URL("../../../../package.json", import.meta.url), "utf8");
      const integrationsSrc = await readFile(new URL("../../../../src/server/website-integrations.ts", import.meta.url), "utf8");
      const healthUiSrc = await readFile(new URL("../../../../src/features/integration-health.tsx", import.meta.url), "utf8");
      const scanSrc = await readFile(scanUrl, "utf8");
      for (const src of [pkgJson, integrationsSrc, healthUiSrc, scanSrc]) {
        expect(src).not.toMatch(/sentry|datadog|pingdom|uptimerobot|checkly|newrelic|betterstack/iu);
      }
      expect(integrationsSrc).toContain("1048576");
      expect(integrationsSrc).toContain("4500");
      expect(scanSrc).toContain("maxHeaderSize: 16384");
      expect(scanSrc).toContain("393216");
      expect(scanSrc).toContain("AbortSignal.timeout(5500)");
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

  test(
    "HC24: Next server enforces its inbound request-header boundary over loopback HTTP @phase4 @integration",
    async ({ qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.6 Integration Health Checker",
        requirementId: "HC24",
        scenarioId: "Actual local HTTP request-header boundary",
        testCaseId: "IQ-P4-06-TC003",
        tags: ["@phase4", "@integration"],
        expectedResult: "The largest accepted request header and its one-byte-larger neighbor are measured against the actual 16 KiB server parser boundary; the latter receives 431.",
      });

      const target = new URL(qaEnv.baseURL);
      expect(target.protocol).toBe("http:");
      expect(target.hostname).toBe("127.0.0.1");
      async function responseStatusFor(headerBytes: number) {
        const base = `Host: ${target.host}\r\nX-Pad: \r\nConnection: close\r\n\r\n`;
        const paddingBytes = headerBytes - Buffer.byteLength(base);
        if (paddingBytes < 0) throw new Error("Requested request header is smaller than its fixed fields.");
        const headers = base.replace("X-Pad: \r\n", `X-Pad: ${"x".repeat(paddingBytes)}\r\n`);
        return new Promise<number>((resolve, reject) => {
          const socket = connect(Number(target.port || 80), target.hostname);
          let response = "";
          socket.setTimeout(5000, () => socket.destroy(new Error("Local request-header boundary probe timed out.")));
          socket.on("data", (chunk) => { response += chunk.toString("latin1"); });
          socket.once("error", reject);
          socket.once("close", () => {
            const status = /^HTTP\/1\.[01] (\d{3})\b/u.exec(response);
            if (!status) reject(new Error("Local server returned no valid HTTP status."));
            else resolve(Number(status[1]));
          });
          socket.once("connect", () => socket.write(`GET /widgets/quotation.js HTTP/1.1\r\n${headers}`));
        });
      }

      let acceptedBytes = 16_000;
      let rejectedBytes = 16_448;
      expect(await responseStatusFor(acceptedBytes)).toBe(200);
      expect(await responseStatusFor(rejectedBytes)).toBe(431);
      while (rejectedBytes - acceptedBytes > 1) {
        const midpoint = Math.floor((acceptedBytes + rejectedBytes) / 2);
        const status = await responseStatusFor(midpoint);
        expect([200, 431]).toContain(status);
        if (status === 431) rejectedBytes = midpoint;
        else acceptedBytes = midpoint;
      }
      expect(acceptedBytes).toBeLessThan(16_384);
      expect(rejectedBytes).toBeLessThanOrEqual(16_384);
      expect(rejectedBytes - acceptedBytes).toBe(1);
      expect(await responseStatusFor(acceptedBytes)).toBe(200);
      expect(await responseStatusFor(rejectedBytes)).toBe(431);
      console.info(`HC24 request-header boundary: ${acceptedBytes} bytes accepted; ${rejectedBytes} bytes rejected.`);
    },
  );
});
