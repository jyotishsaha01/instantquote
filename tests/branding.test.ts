import assert from "node:assert/strict";
import { test } from "node:test";
import { brandOverrides, brandPresentation, resolveBrandTheme } from "../src/domain/branding.ts";
import { businessInfo, defaultQuotationValidity } from "../src/domain/business-profile.ts";
import { brandedQuotationEmail } from "../src/domain/quotation-email-template.ts";

test("form appearance inherits each unset workspace setting and validates only safe design tokens", () => {
  const workspace = { secondary: "#E6ECEF", font: "serif", cta: "Request an estimate" };
  const selected = resolveBrandTheme("#214e75", workspace, { primary: "#a94533", button: "pill" });
  assert.equal(selected.primary, "#a94533");
  assert.equal(selected.secondary, "#e6ecef");
  assert.equal(selected.cta, "Request an estimate");
  assert.equal(selected.font, "serif");
  assert.equal(brandPresentation(selected)["--brand-radius"], "999px");
  assert.equal(resolveBrandTheme("#214e75", workspace).primary, "#214e75");
  for (const data of [{ primary: "url(https://example.com)" }, { font: "system-script" }, { style: "custom" }, { cta: "" }]) {
    assert.equal(brandOverrides(data), null);
  }
});

test("customer text and CTA get readable contrast even when the saved colours match", () => {
  const style = brandPresentation(resolveBrandTheme("#111111", { background: "#111111", text: "#111111", secondary: "#ffffff" }));
  assert.equal(style["--brand-text"], "#ffffff");
  assert.equal(style["--brand-ink"], "#ffffff");
  assert.equal(style["--brand-secondary-ink"], "#111111");
});

test("quotation defaults follow the workspace date and optional profile data is bounded", () => {
  assert.equal(defaultQuotationValidity(2, "Asia/Kolkata", new Date("2026-12-30T22:00:00Z")), "2027-01-02");
  assert.equal(defaultQuotationValidity(0, "UTC"), "");
  assert.equal(businessInfo({ validityDays: 366 }), null);
  assert.equal(businessInfo({ phone: "+44 20 5555 0100", terms: "  Net 30  " })?.terms, "Net 30");
});

test("branded email keeps approved colours and escapes content", () => {
  const html = brandedQuotationEmail("Studio & Co.", "<em>Prepared</em>\nText", resolveBrandTheme("#214e75", { secondary: "#eeeedd" }));
  assert.ok(html.includes("#214e75") && html.includes("#eeeedd") && html.includes("Studio &amp; Co."));
  assert.match(html, /&lt;em&gt;Prepared&lt;\/em&gt;<br>Text/);
});
