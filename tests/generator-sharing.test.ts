import assert from "node:assert/strict";
import test from "node:test";
import { defaultShareMessage, generatorShareContent, generatorShareUrl, generatorSourceUrl } from "../src/domain/generator-sharing.ts";

const slug = "q-0123456789abcdef0123456789abcdef";
const link = "https://quote.example.org/quote/" + slug;

test("SQ01/09/12/13/18 · a generator URL has only the configured origin and immutable slug", () => {
  assert.equal(generatorShareUrl("https://quote.example.org/path?session=remove#remove", slug), link);
  for (const bad of ["//another.example.org/", slug + "?x=1", slug + "#draft", "f-quoted-document"]) {
    assert.throws(() => generatorShareUrl("https://quote.example.org", bad), TypeError);
  }
});

test("SQ04–07/19–20/25 · targets open with only supported, correctly encoded fields", () => {
  const title = "Eleanor & Lucas";
  const message = "A quote for Zoë & 李!\r\nReady? + 25%";
  const share = generatorShareContent(link, title, message);
  const whatsapp = new URL(share.whatsapp);
  assert.equal(whatsapp.origin, "https://wa.me");
  assert.equal(whatsapp.searchParams.get("text"), share.body);
  assert.deepEqual(share.native, { title, text: message.replace("\r\n", "\n"), url: link });
  const facebook = new URL(share.facebook);
  assert.deepEqual([...facebook.searchParams], [["u", link]]);
  assert.equal(facebook.pathname, "/sharer/sharer.php");
  assert.equal(share.email, "mailto:?subject=Eleanor%20%26%20Lucas&body=" + encodeURIComponent(share.body.replace(/\n/g, "\r\n")));
  assert.equal(generatorShareContent(link, title, "  \n ").native.text, defaultShareMessage);
});

test("SQ20/25 · arbitrary plain text cannot add mail recipients or query parameters", () => {
  const content = generatorShareContent(link, "A\r\nBcc: somebody@example.org", "Hi\u0000&cc=hidden@example.org\ud800");
  const email = new URL(content.email);
  assert.equal(email.pathname, "");
  assert.deepEqual([...email.searchParams.keys()], ["subject", "body"]);
  assert.equal(email.searchParams.get("subject"), "A Bcc: somebody@example.org");
  assert.equal(email.searchParams.get("body"), "Hi&cc=hidden@example.org�\r\n\r\n" + link);
});

test("BA06 · channel markers retain the canonical origin and slug without customer identifiers", () => {
  for (const source of ["shared", "qr", "button"] as const) {
    const tagged = new URL(generatorSourceUrl(link, source));
    assert.equal(tagged.origin + tagged.pathname, link);
    assert.deepEqual([...tagged.searchParams], [["via", source]]);
    assert.equal(new URL(generatorShareContent(tagged.href, "Quotation", "").facebook).searchParams.get("u"), tagged.href);
  }
});
