import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { sameWebsite, websiteAddress, type WebsitePlatform } from "../domain/website-integration.ts";

const ipv4Denied = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) ipv4Denied.addSubnet(network, bits);
ipv4Denied.addAddress("168.63.129.16");
const ipv6Global = new BlockList();
ipv6Global.addSubnet("2000::", 3, "ipv6");
const ipv6Denied = new BlockList();
for (const [network, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  ipv6Denied.addSubnet(network, bits, "ipv6");
}

export function publicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !ipv4Denied.check(address);
  return family === 6 && ipv6Global.check(address, "ipv6") && !ipv6Denied.check(address, "ipv6");
}

type Destination = { address: string; family: number };
type ScanResponse = { status: number; headers: Record<string, string | string[] | undefined>; html: string };

export async function pinnedRequest(url: URL, destination: Destination, signal: AbortSignal): Promise<ScanResponse> {
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const pending = request(url, {
      agent: false, signal, family: destination.family,
      lookup: (_hostname, options, done) => {
        if (options.all) done(null, [destination]);
        else done(null, destination.address, destination.family);
      },
      headers: { Accept: "text/html", "Accept-Encoding": "identity", "User-Agent": "InstantQuote-Website-Check/1.0" },
      maxHeaderSize: 16384,
    }, async (response) => {
      const status = response.statusCode ?? 0;
      const headers = response.headers;
      try {
        if (status !== 200 || !/^text\/html(?:\s*;|$)/i.test(String(headers["content-type"] ?? ""))) {
          resolve({ status, headers, html: "" });
          response.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of response) {
          bytes += chunk.length;
          if (bytes > 393216) throw new Error("Website exceeds scan size");
          chunks.push(chunk);
        }
        resolve({ status, headers, html: Buffer.concat(chunks).toString("utf8") });
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    pending.on("error", reject);
    pending.end();
  });
}

function untilAbort<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export type WebsiteObservation =
  | { kind: "page"; page: ScanResponse & { url: URL } }
  | { kind: "missing" | "unverified" };

export async function inspectWebsite(input: URL, resolve: (host: string) => Promise<Destination[]> = (host) => lookup(host, { all: true }),
  send: typeof pinnedRequest = pinnedRequest, scoped = true): Promise<WebsiteObservation> {
  const unverified = { kind: "unverified" } as const;
  if (!websiteAddress(input.href)) return unverified;
  const signal = AbortSignal.timeout(5500);
  let url = input;
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      const addresses = await untilAbort(resolve(url.hostname), signal);
      if (!addresses.length || addresses.some(({ address, family }) => isIP(address) !== family || !publicAddress(address))) return unverified;
      const response = await send(url, addresses[0], signal);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.location;
        if (typeof location !== "string" || !location) return unverified;
        const next = websiteAddress(new URL(location, url).href);
        if (!next || (url.protocol === "https:" && next.protocol !== "https:") || (scoped && !sameWebsite(input, next))) return unverified;
        url = next;
        continue;
      }
      if (response.status === 404 || response.status === 410) return { kind: "missing" };
      return response.status === 200 && response.html ? { kind: "page", page: { ...response, url } } : unverified;
    }
  } catch {
    return unverified;
  }
  return unverified;
}

export async function scanWebsite(input: URL, resolve?: (host: string) => Promise<Destination[]>, send?: typeof pinnedRequest) {
  const result = await inspectWebsite(input, resolve, send, false);
  return result.kind === "page" ? result.page : null;
}

export function platformFromPage(page: Pick<ScanResponse, "headers" | "html">): WebsitePlatform {
  const html = page.html.toLowerCase();
  if (/wp-content\/plugins\/elementor\/|["']elementor-frontend["']/.test(html)) return "elementor";
  if (/\/wp-content\/(?:themes|plugins|uploads)\/|name=["']generator["'][^>]*content=["']wordpress|api\.w\.org/.test(html)) return "wordpress";
  if (/static\.wixstatic\.com\/|static\.parastorage\.com\/services\/wix|["']wix.com website builder/.test(html)) return "wix";
  if (/cdn\.shopify\.com\/|shopify\.shop\s*=/.test(html)) return "shopify";
  if (/static\d*\.squarespace\.com\/|data-squarespace/.test(html)) return "squarespace";
  if (/\bdata-wf-site=|website-files\.com\/.+webflow/.test(html)) return "webflow";
  return "unknown";
}

export function quotationPlacement(html: string, page: URL, expected: URL, method: "inline" | "button", installation?: string, requireWidget = false) {
  const tag = method === "button" ? "a" : "iframe";
  const key = method === "button" ? "href" : "src";
  const clean = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const tags = clean.matchAll(new RegExp(`<(?:${tag}${installation ? "|div" : ""})\\s+[^<>]{0,4096}>`, "gi"));
  let other = false;
  for (const [markup] of tags) {
    const attributes = markup.matchAll(/\s+([^\s="'<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g);
    const values = new Map([...attributes].map((attribute) => [attribute[1].toLowerCase(), attribute[2] ?? attribute[3] ?? attribute[4]]));
    if (installation && markup.toLowerCase().startsWith("<div")) {
      const mount = values.get("data-instantquote-widget");
      const manifest = values.get("data-instantquote-manifest");
      if (mount === installation && manifest === new URL("/api/website-integrations/widget/" + installation, expected.origin).href) return "expected";
      if (mount && manifest?.startsWith(expected.origin + "/api/website-integrations/widget/")) other = true;
      continue;
    }
    const candidate = values.get(key);
    if (!candidate) continue;
    try {
      const url = new URL(candidate.replaceAll("&amp;", "&"), page);
      if (url.origin !== expected.origin || url.username || url.password) continue;
      if (!requireWidget && url.pathname === expected.pathname
        && url.searchParams.get("installation") === expected.searchParams.get("installation")) return "expected";
      if (/^\/(?:quote|embed)\/q-[a-f0-9]{32}$/.test(url.pathname)) other = true;
    } catch {
      // Ignore malformed markup on the installation page.
    }
  }
  return other ? "other" : "absent";
}

export function linksToQuotation(html: string, page: URL, expected: URL, method: "inline" | "button", installation?: string) {
  return quotationPlacement(html, page, expected, method, installation) === "expected";
}
