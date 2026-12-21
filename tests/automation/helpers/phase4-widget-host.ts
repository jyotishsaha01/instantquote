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
