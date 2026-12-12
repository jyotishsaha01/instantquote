import { publishedSlug } from "./quote-publication.ts";

export const defaultShareMessage = "Get your personalized quotation in just a few simple steps.";
export const shareMessageLimit = 500;

export type GeneratorSharing = { url: string; title: string; business: string; segment?: string };

export function generatorShareUrl(origin: string, slug: string) {
  if (!publishedSlug.test(slug)) throw new TypeError("Expected a published generator slug.");
  return new URL("/quote/" + slug, origin).href;
}

export function generatorSourceUrl(url: string, source: "shared" | "qr" | "button") {
  const tagged = new URL(url);
  tagged.searchParams.set("via", source);
  return tagged.href;
}

export function generatorShareContent(url: string, title: string, message: string) {
  const subject = title.toWellFormed().replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
  const text = message.slice(0, shareMessageLimit).toWellFormed().replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() || defaultShareMessage;
  const body = text + "\n\n" + url;
  return {
    native: { title: subject, text, url },
    body,
    whatsapp: "https://wa.me/?text=" + encodeURIComponent(body),
    facebook: "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url),
    email: "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body.replace(/\n/g, "\r\n")),
  };
}
