import { expect, type BrowserContext, type Page } from "@playwright/test";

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

export async function allowChromiumLocalWidgetNetwork(context: BrowserContext, origin: string) {
  if (context.browser()?.browserType().name() === "chromium") {
    await context.grantPermissions(["local-network-access"], { origin });
  }
}

export async function widgetTransport(page: Page, appOrigin: string) {
  const upstream = new URL(appOrigin);
  if (page.context().browser()?.browserType().name() !== "webkit" || upstream.protocol === "https:") return upstream.origin;
  if (upstream.hostname !== "127.0.0.1") throw new Error("The WebKit widget fixture requires a loopback upstream.");
  const fixtureOrigin = "https://instantquote-widget.example.test";
  // Transport-only TLS termination for an anonymous device. Preserve cross-origin headers and
  // backend responses. Translate only the fixture's own Origin to its corresponding upstream.
  await page.context().route(`${fixtureOrigin}/**`, async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    const headers = { ...request.headers() };
    if (headers.origin === fixtureOrigin) headers.origin = upstream.origin;
    const response = await route.fetch({
      url: `${upstream.origin}${target.pathname}${target.search}`,
      headers,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  return fixtureOrigin;
}

export async function openConnectedWidgetHost(
  page: Page, appOrigin: string, website: string, widget: { installationId: string; slug: string },
) {
  const host = new URL(website);
  await allowChromiumLocalWidgetNetwork(page.context(), host.origin);
  const widgetOrigin = await widgetTransport(page, appOrigin);
  await page.route(`${host.origin}/**`, async (route) => {
    if (route.request().url() === host.href) {
      await route.fulfill({ status: 200, contentType: "text/html", body: buildHostHtml(widgetOrigin, [widget]) });
      return;
    }
    await route.abort();
  });
  const manifestUrl = new URL(`/api/website-integrations/widget/${widget.installationId}`, widgetOrigin).href;
  const manifestReady = page.waitForResponse((response) => response.url() === manifestUrl, { timeout: 10_000 });
  const [manifest] = await Promise.all([manifestReady, page.goto(host.href)]);
  expect(manifest.status()).toBe(200);
  expect(manifest.headers()["access-control-allow-origin"]).toBe(host.origin);
}
