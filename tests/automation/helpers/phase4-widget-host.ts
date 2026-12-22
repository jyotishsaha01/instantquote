import { expect, type Page } from "@playwright/test";

export function buildHostHtml(appOrigin: string, widgets: Array<{ installationId: string; slug: string }>) {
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

export async function openConnectedWidgetHost(
  page: Page, appOrigin: string, website: string, widget: { installationId: string; slug: string },
) {
  const host = new URL(website);
  const context = page.context();
  if (context.browser()?.browserType().name() === "chromium") {
    await context.grantPermissions(["local-network-access"], { origin: host.origin });
  }
  await page.route(`${host.origin}/**`, async (route) => {
    if (route.request().url() === host.href) {
      await route.fulfill({ status: 200, contentType: "text/html", body: buildHostHtml(appOrigin, [widget]) });
      return;
    }
    await route.abort();
  });
  const manifestUrl = new URL(`/api/website-integrations/widget/${widget.installationId}`, appOrigin).href;
  const manifestReady = page.waitForResponse((response) => response.url() === manifestUrl, { timeout: 10_000 });
  const [manifest] = await Promise.all([manifestReady, page.goto(host.href)]);
  expect(manifest.status()).toBe(200);
  expect(manifest.headers()["access-control-allow-origin"]).toBe(host.origin);
}
