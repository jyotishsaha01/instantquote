import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { embedParent, quoteIntegrationPath, websiteAddress } from "../src/domain/website-integration.ts";
import { defaultQuotationPopup, quotationPopupSettings, resolveQuotationPopup } from "../src/domain/quotation-popup.ts";
import { websiteHealthRows, websiteHealthStatus } from "../src/domain/website-health.ts";
import { inspectWebsite, quotationPlacement, linksToQuotation, platformFromPage, publicAddress, scanWebsite } from "../src/server/website-scan.ts";

const website = new URL("https://business.example.org/");
const publicDns = [{ address: "8.8.8.8", family: 4 }];
const ok = { status: 200, headers: { "content-type": "text/html" }, html: "<html></html>" };

test("IE37/IE68 · website addresses are restricted to public web destinations", () => {
  assert.equal(websiteAddress(" www.business.example.org/contact#top ")?.href, "https://www.business.example.org/contact");
  for (const value of ["https://127.0.0.1", "http://169.254.169.254", "file:///tmp/a", "https://[::1]/",
    "https://user:pass@business.example.org/", "https://business.example.org:8443/a", "https://hostname.local/",
    "https://business.example.org\\other.example.org", "https://hostname.internal"]) assert.equal(websiteAddress(value), null, value);
  for (const address of ["127.2.1.1", "192.168.20.1", "10.10.10.10", "169.254.169.254", "100.100.100.200",
    "168.63.129.16", "198.18.1.2", "224.0.0.1", "::1", "::ffff:8.8.8.8", "fe80::1", "fd00::1", "2002::1", "2001:db8::1"]) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.ok(publicAddress("8.8.8.8"));
  assert.ok(publicAddress("2606:4700:4700::1111"));
});

test("IE68 · scanner pins the checked address and blocks unsafe resolution and redirects", async () => {
  let sent = 0;
  const send = async (_url: URL, destination: { address: string }) => {
    sent++;
    assert.equal(destination.address, "8.8.8.8");
    return ok;
  };
  assert.equal(await scanWebsite(website, async () => [...publicDns, { address: "127.0.0.1", family: 4 }], send), null);
  assert.equal(sent, 0);
  const reached = await scanWebsite(website, async () => publicDns, send);
  assert.equal(reached?.url.href, website.href);
  for (const location of ["http://127.0.0.1/", "http://business.example.org/", "https://other.local/"]) {
    const visits: string[] = [];
    assert.equal(await scanWebsite(website, async () => publicDns, async (url) => {
      visits.push(url.href);
      return { status: 302, headers: { location }, html: "" };
    }), null);
    assert.deepEqual(visits, [website.href]);
  }
  const resolutions: string[] = [];
  const blocked = await scanWebsite(website, async (host) => {
    resolutions.push(host);
    return host === website.hostname ? publicDns : [{ address: "::1", family: 6 }];
  }, async () => ({ status: 302, headers: { location: "https://external.example.org/" }, html: "" }));
  assert.equal(blocked, null);
  assert.deepEqual(resolutions, [website.hostname, "external.example.org"]);
  let redirectCount = 0;
  assert.equal(await scanWebsite(website, async () => publicDns, async () => {
    redirectCount++;
    return { status: 302, headers: { location: "/next" }, html: "" };
  }), null);
  assert.equal(redirectCount, 4);
});

test("IE29/IE63–67 · evidence comes from recognized platform signals and the expected link or frame", () => {
  function platform(html: string) { return platformFromPage({ headers: {}, html }); }
  assert.equal(platform('<meta name="generator" content="WordPress 6"><link href="/wp-content/plugins/elementor/main.css">'), "elementor");
  assert.equal(platform('<link href="/wp-content/themes/studio/site.css">'), "wordpress");
  assert.equal(platform('<img src="https://static.wixstatic.com/media/fixture">'), "wix");
  assert.equal(platform('<a href="/we-support-wordpress/">WordPress services</a>'), "unknown");
  const button = new URL("https://app.example.org/quote/q-example");
  const frame = new URL("https://app.example.org/embed/q-example?installation=current");
  assert.equal(linksToQuotation('<a href="https://app.example.org/quote/q-example">Get a Quote</a>', website, button, "button"), true);
  assert.equal(linksToQuotation('<a data-href="https://app.example.org/quote/q-example">Demo</a>', website, button, "button"), false);
  assert.equal(linksToQuotation('<!--<a href="https://app.example.org/quote/q-example">Get a Quote</a>-->', website, button, "button"), false);
  assert.equal(linksToQuotation('<iframe src="https://app.example.org/embed/q-example?installation=previous"></iframe>', website, frame, "inline"), false);
  assert.equal(linksToQuotation('<iframe src="https://app.example.org/embed/q-example?installation=current&amp;instance=demo"></iframe>', website, frame, "inline"), true);
  assert.equal(quoteIntegrationPath("q-example", "inline", "id"), "/embed/q-example?installation=id");
});

test("PW04/PW05/PW18 · popup customization validates input and inherits readable brand colors", () => {
  assert.deepEqual(quotationPopupSettings(defaultQuotationPopup), defaultQuotationPopup);
  assert.deepEqual(resolveQuotationPopup(defaultQuotationPopup, "#faf6ef"),
    { ...defaultQuotationPopup, color: "#faf6ef", ink: "#000000" });
  assert.deepEqual(quotationPopupSettings({ ...defaultQuotationPopup, style: "icon", label: "  Get a quote  " }),
    { ...defaultQuotationPopup, style: "icon", label: "Get a quote" });
  for (const invalid of [{ color: "red" }, { label: "" }, { label: "A".repeat(41) }, { label: "Get\u202e a quote" },
    { position: "top" }, { style: "html" }, { floating: "true" }, { extra: true }]) {
    assert.equal(quotationPopupSettings({ ...defaultQuotationPopup, ...invalid }), null);
  }
});

test("PW13/PW21 · placement recognizes only the scoped WordPress widget marker", () => {
  const target = new URL("https://app.example.org/embed/q-example?installation=current");
  const widget = '<div data-instantquote-widget="current" data-instantquote-manifest="https://app.example.org/api/website-integrations/widget/current">';
  assert.equal(linksToQuotation(widget, website, target, "inline", "current"), true);
  assert.equal(linksToQuotation(widget.replace("app.example.org", "other.example.org"), website, target, "inline", "current"), false);
  assert.equal(linksToQuotation(widget, website, target, "inline", "previous"), false);
});

test("IE05/IE12/IE17 · WordPress resize checks origin, source window, instance and numeric limits", () => {
  assert.equal(embedParent("https://business.example.org"), "https://business.example.org");
  assert.equal(embedParent("https://business.example.org/path"), null);
  assert.equal(embedParent("http://business.example.org"), null);
  class Element {}
  class Frame extends Element {
    src = "https://app.example.org/embed/q-example";
    style = { height: "760px" };
    contentWindow = {};
    isConnected = true;
    hasAttribute(name: string) { return name === "data-instantquote-frame"; }
  }
  const first = new Frame();
  const second = new Frame();
  let receive: (event: unknown) => void = () => assert.fail("Message handler was not registered");
  let counter = 0;
  runInNewContext(readFileSync("integrations/wordpress/instantquote/assets/resize.js", "utf8"), {
    Element, HTMLIFrameElement: Frame, URL, crypto: { randomUUID: () => "frame-" + (++counter) },
    document: { querySelectorAll: () => [first, second], body: {} },
    MutationObserver: class { observe() {} },
    window: { location: { origin: website.origin }, addEventListener: (_: string, fn: typeof receive) => { receive = fn; } },
  });
  assert.equal(new URL(first.src).searchParams.get("parent"), website.origin);
  const good = { origin: "https://app.example.org", source: first.contentWindow, data: { type: "instantquote:resize:v1", instance: "frame-1", height: 950 } };
  receive({ ...good, origin: "https://other.example.org" });
  receive({ ...good, source: second.contentWindow });
  receive({ ...good, data: { ...good.data, instance: "frame-2" } });
  receive({ ...good, data: { ...good.data, height: 99999 } });
  assert.equal(first.style.height, "760px");
  receive(good);
  assert.equal(first.style.height, "950px");
  assert.equal(second.style.height, "760px");
});

test("HC05/21/24/25 · scoped checks distinguish a missing page from blocked or off-site responses", async () => {
  for (const status of [404, 410, 403, 429, 500]) {
    const result = await inspectWebsite(website, async () => publicDns, async () => ({ ...ok, status }));
    assert.equal(result.kind, status === 404 || status === 410 ? "missing" : "unverified");
  }
  let lookups = 0;
  const redirect = await inspectWebsite(website, async () => { lookups++; return publicDns; }, async () =>
    ({ status: 302, headers: { location: "https://unrelated.example.org/" }, html: "" }));
  assert.equal(redirect.kind, "unverified");
  assert.equal(lookups, 1);
  const inaccessible = await inspectWebsite(website, async () => [{ address: "::1", family: 6 }], async () => {
    assert.fail("Blocked address must never reach the request transport");
  });
  assert.equal(inaccessible.kind, "unverified");
});

test("HC07–09 · a wrong quotation and a legacy iframe are identified without treating them as popup installations", () => {
  const slug = "q-" + "a".repeat(32);
  const different = "q-" + "b".repeat(32);
  const target = new URL("https://app.example.org/quote/" + slug);
  const frame = new URL("https://app.example.org/embed/" + slug + "?installation=current");
  assert.equal(quotationPlacement(`<a href="${target}">Quote</a>`, website, target, "button"), "expected");
  assert.equal(quotationPlacement(`<a href="${target.href.replace(slug, different)}">Quote</a>`, website, target, "button"), "other");
  assert.equal(quotationPlacement(`<iframe src="${frame}"></iframe>`, website, frame, "inline", "current", true), "other");
  assert.equal(quotationPlacement('<div id="app"></div>', website, frame, "inline"), "absent");
});

test("HC10/21/22 · status ages independently without concealing confirmed failures or passing legacy evidence", () => {
  const current = { hosted: "pass", website: "pass", placement: "pass", publication: "pass", rendering: "pass", verifiedVersion: 3 } as const;
  assert.equal(websiteHealthStatus(current, false, 3), "healthy");
  assert.equal(websiteHealthStatus(current, false, 4), "unverified");
  assert.equal(websiteHealthStatus(current, false, null), "failed");
  assert.equal(websiteHealthStatus({ website: "pass", placement: "pass", publication: "pass", rendering: "pass" }, false, 3), "unverified");
  assert.equal(websiteHealthStatus({ ...current, placement: "failed" }, false, 4), "failed");
  assert.deepEqual(websiteHealthRows({ ...current, qr: "pass" }, true, 3).map(({ key }) => key), ["hosted", "publication", "rendering", "qr"]);
});
