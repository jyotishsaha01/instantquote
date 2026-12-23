import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import {
  assertInteractiveGeometryAndNoOverlap,
  assertNoHorizontalOverflow,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import {
  buildBusinessProfile,
  buildManualQuotationPayload,
  syntheticEmail,
  syntheticPngBuffer,
} from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

function inflatePdfStreams(buf: Buffer): string {
  const latin = buf.toString("latin1");
  const out: string[] = [];
  for (const [, body] of latin.matchAll(/(?:^|\n)\d+ 0 obj\r?\n([\s\S]*?)\r?\nendobj\b/gu)) {
    const match = /^(.*?)\r?\nstream\r?\n([\s\S]*)\r?\nendstream$/su.exec(body);
    if (!match) continue;
    const raw = Buffer.from(match[2], "latin1");
    out.push(/\/FlateDecode\b/u.test(match[1])
      ? inflateSync(raw, { maxOutputLength: 16 * 1024 * 1024 }).toString("latin1")
      : match[2]);
  }
  return out.join("\n");
}

test.describe("Batch E — Phase 4.10 Professional PDF Generation & Security (PDF01–PDF18)", () => {
  test(
    "IQ-P4-10-TC001 IQ-P4-10-TC003: Elegant & Modern PDFs, draft PNG preview, text extraction & historical revision immutability @phase4 @quotation",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.10 Professional PDF Generation",
        requirementId: "QM11,PDF01,PDF02,PDF03,PDF04,PDF05,PDF06,PDF07,PDF08,PDF09,PDF10,PDF11,PDF13,PDF14,PDF15,PDF16,PDF17,PDF18",
        scenarioId: "Elegant/Modern PDF Content & Historical Integrity",
        testCaseId: "IQ-P4-10-TC001,IQ-P4-10-TC003",
        tags: ["@phase4", "@quotation"],
        expectedResult:
          "Free workspace renders both draft PNG preview and issued A4 PDF with exact extracted $2,349.00 total; revising to $2,114.10 preserves historical rev=1 PDF content and blocks cross-tenant access.",
      });

      const { workspaceA, ownerA, ownerB } = await provisionTenantPair({
        planA: "free",
        planB: "free",
      });
      const logoV1 = await syntheticPngBuffer("#927450", 96, 96);
      expect((await ownerA.api.uploadLogo(workspaceA.id, "pdf-logo.png", "image/png", logoV1)).status()).toBe(200);

      const quotationId = randomUUID();
      const draftV1 = {
        ...buildManualQuotationPayload("USD"),
        title: "Wedding Photography Proposal",
        customerName: "Alex Morgan",
        customerEmail: syntheticEmail("pdf-alex"),
        discountCents: 0,
        taxCents: 0,
        items: [
          { label: "Signature package", quantity: 1, unitCents: 149_900 },
          { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
          { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
        ],
        pdf: {
          version: 1 as const,
          style: "elegant" as const,
          color: "#927450",
          showLogo: true,
          showIntroduction: true,
          showThankYou: true,
          introduction: "Bespoke full-day coverage proposal.",
          thankYou: "Warm regards from our studio.",
        },
      };

      expect((await ownerA.api.saveManualQuotation(workspaceA.id, quotationId, { version: 0, draft: draftV1 })).status()).toBe(201);

      // Before issuance, issued PDF GET must return 404 (cannot download unissued record as official PDF)
      expect((await ownerA.api.getIssuedQuotationPdf(workspaceA.id, quotationId)).status()).toBe(404);

      // Draft preview PNG & review digest check
      const prevRes = await ownerA.api.getQuotationDraftPreview(workspaceA.id, quotationId);
      expect(prevRes.status()).toBe(200);
      const { review } = (await prevRes.json()) as { review: string };

      const draftPreviewPng = await ownerA.api.getDraftPdfPreview(workspaceA.id, quotationId, {
        review,
        settings: draftV1.pdf,
        page: 1,
      });
      expect(draftPreviewPng.status()).toBe(200);
      expect(draftPreviewPng.headers()["content-type"]).toContain("image/png");

      const draftDocument = await ownerA.api.getDraftPdfPreview(workspaceA.id, quotationId, {
        review, settings: draftV1.pdf,
      });
      expect(draftDocument.status()).toBe(200);
      expect(draftDocument.headers()["content-disposition"]).toBe(`attachment; filename="draft-quotation-${quotationId}-r1.pdf"`);
      const parsedDraft = inspectPdfBuffer(await draftDocument.body());
      expect(parsedDraft.infoTitle).toBe("Draft quotation");
      expect(parsedDraft.fullText).toContain("DRAFT");
      expect(parsedDraft.fullText).toContain("NOT ISSUED");
      expect(parsedDraft.fullText).toContain(draftV1.terms);
      expect(harness.queryScalar(`select count(*) from public.workspace_quotation_versions
        where workspace_id = '${workspaceA.id}' and id = '${quotationId}'`)).toBe("0");

      // Issue rev 1 ($2,349.00) and download + inspect PDF bytes independently
      expect((await ownerA.api.issueManualQuotation(workspaceA.id, quotationId, 1, review)).status()).toBe(201);

      const pdf1Res = await ownerA.api.getIssuedQuotationPdf(workspaceA.id, quotationId, 1);
      expect(pdf1Res.status()).toBe(200);
      expect(pdf1Res.headers()["content-type"]).toBe("application/pdf");
      expect(pdf1Res.headers()["cache-control"]).toContain("no-store");
      expect(pdf1Res.headers()["x-content-type-options"]).toBe("nosniff");
      expect(pdf1Res.headers()["content-disposition"]).toContain("attachment");

      const pdf1Buf = Buffer.from(await pdf1Res.body());
      const parsed1 = inspectPdfBuffer(pdf1Buf);
      expect(parsed1.hasEof).toBe(true);
      expect(parsed1.pageCount).toBe(1);
      expect(parsed1.imageCount).toBeGreaterThanOrEqual(1);
      expect(parsed1.fullText).toContain("Wedding Photography Proposal");
      expect(parsed1.fullText).toContain("Alex Morgan");
      expect(parsed1.fullText).toContain("$2,349.00");
      expect(parsed1.fullText).toContain("Page 1 of 1");

      // Also check inline preview header & Modern style draft preview on another draft
      const inlineRes = await ownerA.api.getIssuedQuotationPdf(workspaceA.id, quotationId, 1, { inline: true });
      expect(inlineRes.status()).toBe(200);
      expect(inlineRes.headers()["content-disposition"]).toContain("inline");

      expect(inspectPdfBuffer(await inlineRes.body())).toEqual(parsed1);
      expect(parsed1.infoTitle).toBe("Quotation");
      expect(parsed1.fullText).not.toContain("NOT ISSUED");

      const shared = await ownerA.api.postQuotationShare(workspaceA.id, quotationId, { action: "create", generation: null });
      expect(shared.status()).toBe(200);
      const customer = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const { token } = await shared.json() as { token: string };
        const pdf = await customer.api.postPublicQuotationAccess({ token, action: "pdf" });
        expect(pdf.status()).toBe(200);
        expect(pdf.headers()["content-disposition"]).toBe(pdf1Res.headers()["content-disposition"]);
        expect(inspectPdfBuffer(await pdf.body())).toEqual(parsed1);
      } finally {
        await customer.context.close();
      }

      const separateItems = [{ label: "One-time workshop", quantity: 3, unitCents: 3333 }];
      const separateOracle = calculateItemizedQuotation({ items: separateItems, discountCents: 500, taxCents: 76 });
      expect(separateOracle.totalCents).toBe(9575);
      const independent = await createIssuedPrivateQuotation(ownerA.api, workspaceA.id, {
        title: "Independent workshop", items: separateItems, discountCents: 500, taxCents: 76,
      });
      expect(independent.quotationId).not.toBe(quotationId);
      expect(independent.totalCents).toBe(separateOracle.totalCents);
      const independentPdf = await ownerA.api.getIssuedQuotationPdf(workspaceA.id, independent.quotationId, 1);
      expect(independentPdf.status()).toBe(200);
      expect(independentPdf.headers()["content-disposition"]).toContain(independent.quotationId);
      const independentPdfText = inspectPdfBuffer(await independentPdf.body()).fullText.replace(/\s+/gu, " ");
      expect(independentPdfText).toContain("One-time workshop Qty 3 × US$33.33 US$99.99");
      expect(independentPdfText).toMatch(/Subtotal US\$99\.99 Discount [-−]US\$5\.00 Tax US\$0\.76/u);
      expect(independentPdfText).toContain("TOTAL QUOTATION Currency: USD US$95.75");
      expect(pdf1Res.headers()["content-disposition"]).toContain(quotationId);
      expect(harness.queryJsonRows(`select id, revision, total_cents from public.workspace_quotation_versions
        where workspace_id = '${workspaceA.id}' and id in ('${quotationId}', '${independent.quotationId}')
        order by total_cents`)).toEqual([
        { id: independent.quotationId, revision: 1, total_cents: 9575 },
        { id: quotationId, revision: 1, total_cents: 234900 },
      ]);

      // Revise quotation to $2,114.10 (10% discount = $234.90) -> verify rev=1 stays $2,349.00 and rev=2 shows $2,114.10
      const revRes = await ownerA.api.postQuotationRevision(workspaceA.id, quotationId, {
        revision: 1,
        requestId: randomUUID(),
        validUntil: draftV1.validUntil,
        terms: draftV1.terms,
        pricing: { items: draftV1.items, discountCents: 23_490, taxCents: 0 },
      });
      expect(revRes.status()).toBe(201);

      const pdf1ReFetch = inspectPdfBuffer(Buffer.from(await (await ownerA.api.getIssuedQuotationPdf(workspaceA.id, quotationId, 1)).body()));
      expect(pdf1ReFetch.fullText).toContain("$2,349.00");

      const pdf2Parsed = inspectPdfBuffer(Buffer.from(await (await ownerA.api.getIssuedQuotationPdf(workspaceA.id, quotationId, 2)).body()));
      expect(pdf2Parsed.fullText).toContain("$2,114.10");

      // Cross-tenant Owner B cannot read or render PDF (404)
      expect((await ownerB.api.getIssuedQuotationPdf(workspaceA.id, quotationId, 1)).status()).toBe(404);
      expect((await ownerB.api.getDraftPdfPreview(workspaceA.id, quotationId, { review, settings: draftV1.pdf, page: 1 })).status()).toBe(404);
    },
  );

  test(
    "IQ-P4-10-TC002 P4-E-EXP-02: Multi-page 30-item PDF pagination, repeated page numbers, Japanese script & unsupported glyph 422 preservation @phase4 @quotation @security @exploratory",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.10 Multi-Page Pagination, Fonts & Fault Boundaries",
        requirementId: "PDF04,PDF05,PDF06,PDF07,PDF09,PDF11,PDF12,PDF14,PDF16,PDF17",
        scenarioId: "Multi-Page Pagination & Font/Error Boundaries",
        testCaseId: "IQ-P4-10-TC002,IQ-P4-10-TC004,P4-E-EXP-02",
        tags: ["@phase4", "@quotation", "@security", "@exploratory"],
        expectedResult:
          "30 wrapped items spanning multiple pages generate valid Page 1..N footers, Japanese Unicode renders via bundled font, and unsupported scripts return 422 without deleting stored quotation.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD", market: "US" });

      // 1) Long multi-page Modern PDF (30 detailed line items -> >= 2 pages)
      const longId = randomUUID();
      const thirtyItems = Array.from({ length: 30 }, (_, idx) => ({
        label: `Item [${String(idx + 1).padStart(2, "0")}] — Full venue lighting, audio rigging & extended coverage package`,
        quantity: 1,
        unitCents: 10_000,
      }));
      const longDraft = {
        ...buildManualQuotationPayload("USD"),
        title: "Full Production 30-Line Modern Proposal",
        discountCents: 0,
        taxCents: 0,
        items: thirtyItems,
        pdf: {
          version: 1 as const,
          style: "modern" as const,
          color: "#172554",
          showLogo: false,
          showIntroduction: true,
          showThankYou: true,
          introduction: "Detailed itemization across preparation, execution and post-production deliverables. ".repeat(4),
          thankYou: "Please reach out with any scheduling questions prior to validity expiration.",
        },
      };
      expect((await owner.api.saveManualQuotation(workspace.id, longId, { version: 0, draft: longDraft })).status()).toBe(201);
      const { review: longReview } = (await (await owner.api.getQuotationDraftPreview(workspace.id, longId)).json()) as { review: string };
      expect((await owner.api.issueManualQuotation(workspace.id, longId, 1, longReview)).status()).toBe(201);

      const longPdfRes = await owner.api.getIssuedQuotationPdf(workspace.id, longId, 1);
      expect(longPdfRes.status()).toBe(200);
      const longPdf = Buffer.from(await longPdfRes.body());
      await testInfo.attach("issued-multipage-quotation", { body: longPdf, contentType: "application/pdf" });
      const parsedLong = inspectPdfBuffer(longPdf);
      expect(parsedLong.pageCount).toBeGreaterThanOrEqual(2);
      let itemPages = 0;
      for (const [index, page] of parsedLong.pagesText.entries()) {
        expect(page).toContain(`Page ${index + 1} of ${parsedLong.pageCount}`);
        if (/Item \[\d{2}\]/u.test(page)) {
          itemPages += 1;
          expect(page).toContain("DESCRIPTION");
          expect(page).toContain("AMOUNT");
        } else {
          expect(page).toContain("TOTAL QUOTATION");
          expect(page).toContain("Terms & conditions");
        }
      }
      expect(itemPages).toBeGreaterThanOrEqual(2);
      const longText = parsedLong.fullText.replace(/\s+/gu, " ");
      const rows = [...longText.matchAll(/Item \[(\d{2})\] (.*?)Qty 1 × \$100\.00 \$100\.00/gu)];
      expect(rows.map((row) => row[1])).toEqual(thirtyItems.map((_, index) => String(index + 1).padStart(2, "0")));
      for (const row of rows) {
        expect(row[2]).toContain("Full venue lighting, audio rigging & extended coverage package");
        expect(row[2]).not.toContain("Item [");
      }
      expect(longText).toContain("TOTAL QUOTATION Currency: USD $3,000.00");

      // Invalid page bounds fail 400
      expect((await owner.api.getIssuedQuotationPdf(workspace.id, longId, 1, { page: 0 })).status()).toBe(400);

      // 2) Japanese supported script succeeds cleanly via embedded quotation-japanese.ttf
      const jpId = randomUUID();
      const jpDraft = {
        ...buildManualQuotationPayload("JPY"),
        title: "結婚式フォト見積書",
        customerName: "田中 太郎",
        items: [{ label: "撮影プラン一式", quantity: 1, unitCents: 120_000 }],
        discountCents: 0,
        taxCents: 0,
      };
      expect((await owner.api.saveManualQuotation(workspace.id, jpId, { version: 0, draft: jpDraft })).status()).toBe(201);
      const { review: jpReview } = (await (await owner.api.getQuotationDraftPreview(workspace.id, jpId)).json()) as { review: string };
      expect((await owner.api.issueManualQuotation(workspace.id, jpId, 1, jpReview)).status()).toBe(201);
      const japanesePdf = await owner.api.getIssuedQuotationPdf(workspace.id, jpId, 1);
      expect(japanesePdf.status()).toBe(200);
      const japaneseText = inspectPdfBuffer(Buffer.from(await japanesePdf.body())).fullText;
      expect(japaneseText).toContain("結婚式フォト見積書");
      expect(japaneseText).toContain("撮影プラン一式");

      // 3) DEF-07: Unsupported glyph (Arabic/Emoji) returns 422 cleanly & leaves DB quotation intact
      const badGlyphId = randomUUID();
      const badGlyphDraft = {
        ...buildManualQuotationPayload("USD"),
        title: "Quote with 🎉 مرحبا",
        items: [{ label: "Service ✨", quantity: 1, unitCents: 5000 }],
        discountCents: 0,
        taxCents: 0,
      };
      expect((await owner.api.saveManualQuotation(workspace.id, badGlyphId, { version: 0, draft: badGlyphDraft })).status()).toBe(201);
      const { review: badReview } = (await (await owner.api.getQuotationDraftPreview(workspace.id, badGlyphId)).json()) as { review: string };
      expect((await owner.api.issueManualQuotation(workspace.id, badGlyphId, 1, badReview)).status()).toBe(201);

      const storedVersion = () => harness.queryJsonRows(`
        select revision, currency, total_cents, snapshot from public.workspace_quotation_versions
        where workspace_id = '${workspace.id}' and id = '${badGlyphId}'
      `);
      const issuedBeforeExport = storedVersion();
      expect(issuedBeforeExport).toMatchObject([{ revision: 1, currency: "USD", total_cents: 5000 }]);
      const errPdf = await owner.api.getIssuedQuotationPdf(workspace.id, badGlyphId, 1);
      expect(errPdf.status()).toBe(422);
      expect(await errPdf.json()).toEqual({
        error: "The PDF font cannot display some characters in this quotation. The issued record is still available.",
      });
      expect(storedVersion()).toEqual(issuedBeforeExport);
    },
  );

  test(
    "IQ-P4-10-P16: Branded PDF tokens, full business/customer fields, itemized & KWD/zero-total precision, Customize PDF one-click download, multi-page repeated headers/footers, email+enquiry shared engine & concurrency limits @phase4 @quotation @security @exploratory",
    async ({ browser, harness, provisionRoleMatrix, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "E",
        module: "4.10 Professional PDF Generation — P16 Coverage",
        requirementId: "PDF02,PDF03,PDF04,PDF05,PDF06,PDF09,PDF10,PDF11,PDF12,PDF16,PDF18",
        scenarioId: "Branded Tokens, One-Click Downloads, KWD/Zero Precision, Multi-Page Wrapping, Shared Engine & Rate Limits",
        testCaseId: "IQ-P4-10-TC001,IQ-P4-10-TC002,IQ-P4-10-TC003,IQ-P4-E2E-TC013",
        tags: ["@phase4", "@quotation", "@security", "@exploratory"],
        expectedResult:
          "PDF inherits 80x40 PNG logo & serif branding, renders full businessDetails & customer details, matches calculateItemizedQuotation line-by-line (GBP/KWD/USD zero-total), supports Customize PDF options & browser one-click downloads, repeats headers/footers across all A4 pages without clipping, integrates email-delivered links without leaking attachments, enforces RBAC/revocation, and handles concurrent bursts cleanly.",
      });

      const formatMoney = (units: number, currency: string, locale: string, digits = 2) => {
        const scaled = digits === 0 ? units : Number((units / 10 ** digits).toFixed(digits));
        return new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          numberingSystem: "latn",
        }).format(scaled);
      };

      const { workspace, owner, manager, member } = await provisionRoleMatrix({
        currency: "GBP",
        workspaceName: "CleanCraft London Ltd",
      });
      await owner.api.patchWorkspace(workspace.id, {
        ...buildBusinessProfile({
          name: "CleanCraft London Ltd",
          industry: "Home cleaning",
          countryCode: "GB",
          website: "https://cleancraft.example.test",
          contactEmail: owner.user.email,
          locale: "en-GB",
          timeZone: "Europe/London",
          currency: "GBP",
          color: "#14532d",
        }),
        branding: { font: "serif" },
        info: {
          phone: "+442079460011",
          address: "221B Baker Street, London NW1 6XE",
          description: "Specialist residential care.",
          taxRegistration: "GB987654321",
          validityDays: 14,
          terms: "Net 14 days.",
        },
      });
      // Enable paid Growth entitlements on the role-matrix workspace for transactional email + PDF workflow checks
      harness.setWorkspacePlan(workspace.id, "growth");

      // Upload 80x40 non-square PNG logo (fits inside 168x168 without enlargement -> preserves 80x40 dimensions in PDF XObject)
      const logoBuf = await syntheticPngBuffer("#14532d", 80, 40);
      expect((await owner.api.uploadLogo(workspace.id, "cleancraft-logo.png", "image/png", logoBuf)).status()).toBe(200);

      // 1) Customize PDF UI, option-by-option toggles, fault retry, one-click Draft/Issued downloads, and full content/token checks
      const q1Id = randomUUID();
      const q1CustomerEmail = syntheticEmail("pdf-gbp-cust");
      const q1Items = [
        { label: "Deep Kitchen Clean", quantity: 2, unitCents: 12_550 },
        { label: "Carpet Steam Treatment", quantity: 3, unitCents: 4_500 },
      ];
      const q1Oracle = calculateItemizedQuotation({ items: q1Items, discountCents: 2_500, taxCents: 7_220 });
      expect(q1Oracle.subtotalCents).toBe(38_600);
      expect(q1Oracle.totalCents).toBe(43_320);

      const q1Draft = {
        ...buildManualQuotationPayload("GBP"),
        title: "End of Tenancy Deep Clean",
        customerName: "Charlotte Bronte",
        customerEmail: q1CustomerEmail,
        discountCents: q1Oracle.discountCents,
        taxCents: q1Oracle.taxCents,
        items: q1Items,
        validUntil: "2099-11-15",
        terms: "Payment due on completion. KEY-HANDOFF-INCLUDED.",
        pdf: {
          version: 1 as const,
          style: "elegant" as const,
          showLogo: true,
          showIntroduction: true,
          showThankYou: true,
          introduction: "Tailored London home care proposal.",
          thankYou: "Warm thanks from CleanCraft.",
        },
      };
      expect((await owner.api.saveManualQuotation(workspace.id, q1Id, { version: 0, draft: q1Draft })).status()).toBe(201);

      // Negative validation checks on malformed PDF appearance payloads (do not alter stored draft)
      const { review: r1Review } = (await (await owner.api.getQuotationDraftPreview(workspace.id, q1Id)).json()) as { review: string };
      expect((await owner.api.getDraftPdfPreview(workspace.id, q1Id, { review: r1Review, settings: { version: 2 } })).status()).toBe(400);
      expect(
        (await owner.api.getDraftPdfPreview(workspace.id, q1Id, { review: r1Review, settings: { version: 1, color: "bad-hex" } })).status(),
      ).toBe(400);
      expect(
        (
          await owner.api.getDraftPdfPreview(workspace.id, q1Id, {
            review: r1Review,
            settings: { version: 1, introduction: "x".repeat(501) },
          })
        ).status(),
      ).toBe(400);

      await owner.page.goto(`/app/quotations?quote=${q1Id}`);
      await owner.page.getByRole("button", { name: "Review quotation" }).click();
      const customizeSection = owner.page.getByRole("region", { name: "Customize quotation PDF" });
      await expect(customizeSection).toBeVisible();

      // Open preview with transient failure injection -> verify retry recovers PNG preview
      const previewFault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/quotations/${q1Id}/pdf`);
      await customizeSection.getByRole("button", { name: "Preview and customize" }).click();
      const retryBtn = customizeSection.getByRole("button", { name: "Retry preview" });
      await expect(retryBtn).toBeVisible();
      expect(previewFault.interceptedCount()).toBeGreaterThanOrEqual(1);
      await previewFault.restore();
      await retryBtn.click();
      const previewImg = customizeSection.locator(".quotation-pdf-page-view img");
      await expect(previewImg).toBeVisible();
      expect(await previewImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
      // PDF09: Capture actual Elegant preview PNG bytes & SHA-256 hash before switching to Modern + #7c3aed
      const readPreviewPng = async (): Promise<{ bytes: Buffer; sha256: string }> => {
        const arr = await previewImg.evaluate(async (img: HTMLImageElement) => {
          const res = await fetch(img.src);
          return Array.from(new Uint8Array(await res.arrayBuffer()));
        });
        const bytes = Buffer.from(arr);
        return { bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
      };
      const elegantPreview = await readPreviewPng();
      expect(elegantPreview.bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);

      // Verify both disclosure states at mobile, tablet and desktop widths
      const wordingToggle = customizeSection.locator(".quotation-pdf-wording summary");
      const introductionText = customizeSection.getByLabel("Introduction text");
      for (const viewport of [
        { width: 320, height: 700 },
        { width: 390, height: 844 },
        { width: 768, height: 900 },
        { width: 1440, height: 900 },
      ]) {
        await owner.page.setViewportSize(viewport);
        await expect(introductionText).toBeHidden();
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(customizeSection, viewport.width);
        await wordingToggle.press("Enter");
        await expect(introductionText).toBeVisible();
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(customizeSection, viewport.width);
        await wordingToggle.press("Enter");
      }

      // Toggle Modern, custom #7c3aed swatch, hide logo & introduction, custom thank-you -> verify actual preview PNG bytes change -> Save -> Download draft PDF
      await customizeSection.getByRole("radio", { name: "Modern" }).check();
      const swatchBtn = customizeSection.getByRole("button", { name: "Use #7c3aed" });
      await swatchBtn.click();
      await expect(swatchBtn).toHaveAttribute("aria-pressed", "true");
      await customizeSection.getByLabel("Business logo").uncheck();
      await customizeSection.getByRole("checkbox", { name: "Introduction", exact: true }).uncheck();
      await expect.poll(async () => (await readPreviewPng()).sha256).not.toBe(elegantPreview.sha256);
      expect(await previewImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
      expect((await readPreviewPng()).bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
      await customizeSection.locator("details.quotation-pdf-wording summary").click();
      await customizeSection.getByLabel("Thank-you text").fill("Custom Modern Signoff");
      await customizeSection.getByRole("button", { name: "Save PDF appearance" }).click();
      await expect(customizeSection.getByText("Save the PDF appearance to include it in the issued version.")).toHaveCount(0);

      const [draftDownload] = await Promise.all([
        owner.page.waitForEvent("download"),
        customizeSection.getByRole("button", { name: "Download draft PDF" }).click(),
      ]);
      expect(draftDownload.suggestedFilename()).toBe(`draft-quotation-${q1Id}-r1.pdf`);
      const draftPath = await draftDownload.path();
      expect(draftPath).toBeTruthy();
      const draftBytes = readFileSync(draftPath!);
      const draftRaw = draftBytes.toString("latin1");
      const parsedDraftUi = inspectPdfBuffer(draftBytes);
      expect(parsedDraftUi.hasEof).toBe(true);
      expect(draftRaw).toContain("/MediaBox [0 0 595.28 841.89]");
      expect(draftRaw).toContain("Geist");
      expect(draftRaw).not.toContain("SourceSerif");
      expect(parsedDraftUi.imageCount).toBe(0);
      expect(parsedDraftUi.fullText).toContain("CL");
      expect(parsedDraftUi.fullText).toContain("DRAFT");
      expect(parsedDraftUi.fullText).toContain("Custom Modern Signoff");
      expect(parsedDraftUi.fullText).not.toContain("Here are the proposed services");
      // PDF09: Verify custom #7c3aed (124/255=0.48627..., 58/255=0.22745..., 237/255=0.92941...) DeviceRGB scn/SCN operator in decoded PDF stream
      expect(inflatePdfStreams(draftBytes)).toMatch(/\/DeviceRGB\s+(?:cs|CS)\s+0\.486\d*\s+0\.227\d*\s+0\.929\d*\s+(?:scn|SCN)/u);

      // Switch back to Elegant, inherit business colour, enable logo & introduction -> save appearance -> issue rev 1 -> one-click Download PDF
      await customizeSection.getByRole("radio", { name: "Elegant" }).check();
      await customizeSection.getByRole("button", { name: "Use business colour" }).click();
      await customizeSection.getByLabel("Business logo").check();
      await customizeSection.getByRole("checkbox", { name: "Introduction", exact: true }).check();
      await customizeSection.getByLabel("Introduction text").fill("Tailored London home care proposal.");
      await customizeSection.getByRole("button", { name: "Save PDF appearance" }).click();
      await expect(customizeSection.getByText("Save the PDF appearance to include it in the issued version.")).toHaveCount(0);

      await owner.page.getByRole("button", { name: "Approve and issue" }).click();
      const issuedSection = owner.page.getByRole("region", { name: "Quotation PDF" });
      await expect(issuedSection).toBeVisible();

      const [issuedDownload] = await Promise.all([
        owner.page.waitForEvent("download"),
        issuedSection.getByRole("button", { name: "Download PDF" }).click(),
      ]);
      expect(issuedDownload.suggestedFilename()).toBe(`quotation-${q1Id}-r1.pdf`);
      const issuedPath = await issuedDownload.path();
      expect(issuedPath).toBeTruthy();
      const issuedBytes = readFileSync(issuedPath!);
      const issuedRaw = issuedBytes.toString("latin1");
      const parsedIssued = inspectPdfBuffer(issuedBytes);

      // PDF02: Inherited serif fonts & exact 80x40 PNG logo XObject + watermark absence
      expect(parsedIssued.hasEof).toBe(true);
      expect(parsedIssued.imageCount).toBeGreaterThanOrEqual(1);
      expect(issuedRaw).toContain("/Width 80");
      expect(issuedRaw).toContain("/Height 40");
      expect(issuedRaw).toContain("SourceSerif");
      expect(issuedRaw).toContain("/MediaBox [0 0 595.28 841.89]");
      // PDF02: Verify inherited #14532d (20/255=0.07843..., 83/255=0.32549..., 45/255=0.17647...) DeviceRGB scn/SCN operator in decoded PDF stream
      const issuedStreams = inflatePdfStreams(issuedBytes);
      expect(issuedStreams).toMatch(/\/DeviceRGB\s+(?:cs|CS)\s+0\.078\d*\s+0\.325\d*\s+0\.176\d*\s+(?:scn|SCN)/u);

      // PDF03: Full business, industry & customer identity + absence of internal workspace/user IDs
      expect(parsedIssued.fullText).toContain("CleanCraft London Ltd");
      expect(parsedIssued.fullText).toContain("HOME CLEANING");
      expect(parsedIssued.fullText).toContain(owner.user.email);
      expect(parsedIssued.fullText).toContain("221B Baker Street, London NW1 6XE");
      expect(parsedIssued.fullText).toContain("https://cleancraft.example.test");
      expect(parsedIssued.fullText).toContain("Tax registration GB987654321");
      expect(parsedIssued.fullText).toContain("PREPARED FOR");
      expect(parsedIssued.fullText).toContain("Charlotte Bronte");
      expect(parsedIssued.fullText).toContain(q1CustomerEmail);
      expect(parsedIssued.fullText).not.toContain(workspace.id);
      expect(parsedIssued.fullText).not.toContain(owner.user.id);

      // PDF04 + PDF05: Line-by-line qty, unit price, line subtotal, Subtotal, Discount, Tax, Currency, Total
      expect(parsedIssued.pagesText[0]).toContain("DESCRIPTION");
      expect(parsedIssued.pagesText[0]).toContain("AMOUNT");
      expect(parsedIssued.fullText).toContain("Deep Kitchen Clean");
      expect(parsedIssued.fullText).toContain(`Qty 2 × ${formatMoney(12_550, "GBP", "en-GB")}`);
      expect(parsedIssued.fullText).toContain(formatMoney(25_100, "GBP", "en-GB"));
      expect(parsedIssued.fullText).toContain("Carpet Steam Treatment");
      expect(parsedIssued.fullText).toContain(`Qty 3 × ${formatMoney(4_500, "GBP", "en-GB")}`);
      expect(parsedIssued.fullText).toContain(formatMoney(13_500, "GBP", "en-GB"));
      expect(parsedIssued.fullText).toContain("Subtotal");
      expect(parsedIssued.fullText).toContain(formatMoney(q1Oracle.subtotalCents, "GBP", "en-GB"));
      expect(parsedIssued.fullText).toContain("Discount");
      expect(parsedIssued.fullText).toContain(formatMoney(-q1Oracle.discountCents, "GBP", "en-GB"));
      expect(parsedIssued.fullText).toContain("Tax");
      expect(parsedIssued.fullText).toContain(formatMoney(q1Oracle.taxCents, "GBP", "en-GB"));
      expect(parsedIssued.fullText).toContain("TOTAL QUOTATION");
      expect(parsedIssued.fullText).toContain("Currency: GBP");
      expect(parsedIssued.fullText).toContain(formatMoney(q1Oracle.totalCents, "GBP", "en-GB"));

      // PDF06: Quotation reference, revision, exact issued timestamp from DB, exact en-GB validity date, footer
      const issuedAtDb = harness.queryScalar(
        `select issued_at::text from public.workspace_quotation_versions where workspace_id = '${workspace.id}' and id = '${q1Id}' and revision = 1`,
      ).trim();
      const expectedIssuedDate = new Intl.DateTimeFormat("en-GB", {
        year: "numeric", month: "short", day: "numeric",
        hour: "numeric", minute: "2-digit", timeZoneName: "short",
        timeZone: "Europe/London",
      }).format(new Date(issuedAtDb));
      expect(parsedIssued.fullText).toContain("QUOTATION · VERSION 1");
      expect(parsedIssued.fullText).toContain(q1Id);
      expect(parsedIssued.fullText).toContain(`Issued ${expectedIssuedDate}`);
      expect(parsedIssued.fullText).toContain("Valid through 15 Nov 2099");
      expect(parsedIssued.fullText).toContain(`${q1Id} · V1`);
      expect(parsedIssued.fullText).toContain("Page 1 of 1");
      expect(parsedIssued.fullText).not.toContain("NOT ISSUED");

      // Appearance is revised in a draft and explicitly approved, leaving the issued PDF intact.
      const revisionDraft = await owner.api.createQuotationFromSource(workspace.id, { quotation: q1Id, revision: 1 });
      expect(revisionDraft.status()).toBe(200);
      const { id: revisionDraftId } = (await revisionDraft.json()) as { id: string };
      const record = await owner.api.getQuotationRecord(workspace.id, revisionDraftId);
      expect(record.status()).toBe(200);
      const { draft: revision, version: revisionVersion } = (await record.json()) as {
        draft: Record<string, unknown>; version: number;
      };
      expect((await owner.api.saveManualQuotation(workspace.id, revisionDraftId, {
        version: revisionVersion,
        draft: { ...revision, discountCents: 0, taxCents: 0, pdf: {
          version: 1, style: "modern", color: "#172554",
          showLogo: false, showIntroduction: false, showThankYou: false,
        } },
      })).status()).toBe(200);
      const reviewRevision = await owner.api.getQuotationDraftPreview(workspace.id, revisionDraftId);
      expect(reviewRevision.status()).toBe(200);
      const { version: reviewedVersion, review: revisionReview } = (await reviewRevision.json()) as {
        version: number; review: string;
      };
      expect((await owner.api.issueManualQuotation(workspace.id, revisionDraftId, reviewedVersion, revisionReview)).status()).toBe(201);

      const rev1Bytes = Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, q1Id, 1)).body());
      const rev1Preserved = inspectPdfBuffer(rev1Bytes);
      expect(rev1Preserved.imageCount).toBeGreaterThanOrEqual(1);
      expect(rev1Preserved.fullText).toContain("Tailored London home care proposal.");
      expect(rev1Preserved.fullText).toContain("QUOTATION · VERSION 1");
      expect(rev1Preserved.fullText).toContain(formatMoney(q1Oracle.totalCents, "GBP", "en-GB"));
      expect(rev1Preserved).toEqual(parsedIssued);
      // PDF02: Confirm decoded graphic streams (including color/layout operators) stayed unchanged across rev 2
      expect(inflatePdfStreams(rev1Bytes)).toBe(issuedStreams);

      const rev2Parsed = inspectPdfBuffer(Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, q1Id, 2)).body()));
      expect(rev2Parsed.imageCount).toBe(0);
      expect(rev2Parsed.fullText).toContain("QUOTATION · VERSION 2");
      expect(rev2Parsed.fullText).toContain(`${q1Id} · V2`);
      expect(rev2Parsed.fullText).not.toContain("Tailored London home care proposal.");
      expect(rev2Parsed.fullText).not.toContain("Custom Modern Signoff");
      expect(rev2Parsed.fullText).not.toContain("Thank you for choosing us.");

      // 2) Manager session checks KWD 3-decimal precision, $0.00 zero-total quotation & 30-item multi-page wrapped layout (PDF04, PDF05, PDF11, PDF12)
      const kwdItems = [{ label: "Kuwait Calibration Suite", quantity: 3, unitCents: 412 }];
      const kwdOracle = calculateItemizedQuotation({ items: kwdItems, discountCents: 200, taxCents: 52 });
      expect(kwdOracle.totalCents).toBe(1088);
      const kwdQuote = await createIssuedPrivateQuotation(manager.api, workspace.id, {
        currency: "KWD" as never,
        title: "KWD Precision Quotation",
        items: kwdItems,
        discountCents: kwdOracle.discountCents,
        taxCents: kwdOracle.taxCents,
      });
      const kwdParsed = inspectPdfBuffer(
        Buffer.from(await (await manager.api.getIssuedQuotationPdf(workspace.id, kwdQuote.quotationId, 1)).body()),
      );
      expect(kwdParsed.fullText).toContain("Currency: KWD");
      const kwdText = kwdParsed.fullText.replaceAll("\u00a0", " ");
      const kwdAmount = (minorUnits: number) => formatMoney(minorUnits, "KWD", "en-GB", 3).replaceAll("\u00a0", " ");
      expect(kwdText).toContain(`Qty 3 × ${kwdAmount(412)}`);
      expect(kwdText).toContain(`Subtotal ${kwdAmount(1236)}`);
      expect(kwdText).toContain(`Discount ${kwdAmount(-200)}`);
      expect(kwdText).toContain(`Tax ${kwdAmount(52)}`);
      expect(kwdText).toContain(`TOTAL QUOTATION Currency: KWD ${kwdAmount(1088)}`);

      const zeroItems = [{ label: "Credit-covered inspection", quantity: 1, unitCents: 5_000 }];
      const zeroOracle = calculateItemizedQuotation({ items: zeroItems, discountCents: 5_000, taxCents: 0 });
      expect(zeroOracle.totalCents).toBe(0);
      const zeroQuote = await createIssuedPrivateQuotation(manager.api, workspace.id, {
        currency: "USD",
        title: "Zero Total Credit Quote",
        items: zeroItems,
        discountCents: zeroOracle.discountCents,
        taxCents: 0,
      });
      const zeroParsed = inspectPdfBuffer(
        Buffer.from(await (await manager.api.getIssuedQuotationPdf(workspace.id, zeroQuote.quotationId, 1)).body()),
      );
      expect(zeroParsed.fullText).toContain("Currency: USD");
      expect(zeroParsed.fullText).toContain(`TOTAL QUOTATION Currency: USD ${formatMoney(zeroOracle.totalCents, "USD", "en-GB")}`);
      expect(zeroParsed.fullText).toContain(`Discount ${formatMoney(-zeroOracle.discountCents, "USD", "en-GB")}`);

      const multiId = randomUUID();
      const thirtyWrappedItems = Array.from({ length: 30 }, (_, idx) => {
        const tag = String(idx + 1).padStart(2, "0");
        return {
          label: `[ITEM-${tag}] Extended deep-restoration floor polishing, grout sealing & post-clean inspection [TAIL-${tag}]`,
          quantity: 2,
          unitCents: 2_500,
        };
      });
      const multiOracle = calculateItemizedQuotation({ items: thirtyWrappedItems, discountCents: 1_000, taxCents: 500 });
      expect(multiOracle.totalCents).toBe(149_500);
      const longTerms = `${"Detailed multi-page terms block ensuring clean pagination across page boundaries. ".repeat(16)}TERMS-END-MARKER`;
      const multiDraft = {
        ...buildManualQuotationPayload("GBP"),
        title: "Multi-Page Wrapping & Header Verification Quote",
        discountCents: multiOracle.discountCents,
        taxCents: multiOracle.taxCents,
        items: thirtyWrappedItems,
        terms: longTerms,
      };
      expect((await manager.api.saveManualQuotation(workspace.id, multiId, { version: 0, draft: multiDraft })).status()).toBe(201);
      const { review: multiReview } = (await (await manager.api.getQuotationDraftPreview(workspace.id, multiId)).json()) as {
        review: string;
      };
      expect((await manager.api.issueManualQuotation(workspace.id, multiId, 1, multiReview)).status()).toBe(201);

      // Browser multi-page toolbar preview & one-click download via Manager at 320px/1440px
      await manager.page.goto(`/app/quotations?quote=${multiId}`);
      const mgrPdfSection = manager.page.getByRole("region", { name: "Quotation PDF" });
      await mgrPdfSection.getByRole("button", { name: "Preview PDF" }).click();
      const nextPageBtn = mgrPdfSection.getByRole("button", { name: "Next PDF page" });
      const prevPageBtn = mgrPdfSection.getByRole("button", { name: "Previous PDF page" });
      await expect(nextPageBtn).toBeVisible();
      await expect(mgrPdfSection.getByText(/A4 · Page 1 of [2-9]/u)).toBeVisible();
      await nextPageBtn.click();
      await expect(mgrPdfSection.getByText(/A4 · Page 2 of [2-9]/u)).toBeVisible();
      await prevPageBtn.click();
      await expect(mgrPdfSection.getByText(/A4 · Page 1 of [2-9]/u)).toBeVisible();

      for (const viewport of [
        { width: 320, height: 700 },
        { width: 1440, height: 900 },
      ]) {
        await manager.page.setViewportSize(viewport);
        await assertNoHorizontalOverflow(manager.page);
        await assertInteractiveGeometryAndNoOverlap(mgrPdfSection, viewport.width);
      }

      const multiGenStarted = Date.now();
      const [multiDl] = await Promise.all([
        manager.page.waitForEvent("download"),
        mgrPdfSection.getByRole("button", { name: "Download PDF" }).click(),
      ]);
      const multiPath = await multiDl.path();
      const multiGenMs = Date.now() - multiGenStarted;
      expect(multiPath).toBeTruthy();
      const multiBytes = readFileSync(multiPath!);
      // PDF18: Local regression guardrails (NOT approved production performance criteria) over completed download
      expect(multiGenMs, `Local guardrail: 30-item completed PDF download took ${multiGenMs}ms`).toBeLessThan(15_000);
      expect(multiBytes.byteLength).toBeGreaterThan(0);
      expect(multiBytes.byteLength).toBeLessThan(2_000_000);
      const parsedMulti = inspectPdfBuffer(multiBytes);
      expect(parsedMulti.pageCount).toBeGreaterThanOrEqual(2);
      expect(parsedMulti.pagesText[0]).toContain("DESCRIPTION");
      expect(parsedMulti.pagesText[0]).toContain("AMOUNT");
      expect(parsedMulti.pagesText[1]).toContain("DESCRIPTION");
      expect(parsedMulti.pagesText[1]).toContain("AMOUNT");
      for (let pageIdx = 0; pageIdx < parsedMulti.pageCount; pageIdx += 1) {
        expect(parsedMulti.pagesText[pageIdx]).toContain(`Page ${pageIdx + 1} of ${parsedMulti.pageCount}`);
        expect(parsedMulti.pagesText[pageIdx]).toContain(`${multiId} · V1`);
        if (pageIdx > 0) {
          expect(parsedMulti.pagesText[pageIdx]).toContain("CleanCraft London Ltd");
        }
      }
      for (let idx = 1; idx <= 30; idx += 1) {
        const tag = String(idx).padStart(2, "0");
        expect(parsedMulti.fullText).toContain(`[ITEM-${tag}]`);
        expect(parsedMulti.fullText).toContain(`[TAIL-${tag}]`);
      }
      expect(parsedMulti.fullText).toContain("TERMS-END-MARKER");
      expect(parsedMulti.fullText).toContain(formatMoney(multiOracle.totalCents, "GBP", "en-GB"));

      // 3) PDF16 + PDF18: Paid Email Handoff (private link, zero raw attachments), Enquiry PDF Shared Engine, Revocation & Member RBAC
      const prefs = (await (await owner.api.getTransactionalEmail(workspace.id)).json()) as { version: number };
      expect(
        (
          await owner.api.putTransactionalEmail(workspace.id, {
            version: prefs.version,
            email: owner.user.email,
            enquiries: true,
            acceptances: true,
            bookings: true,
          })
        ).status(),
      ).toBe(200);

      const shareCreate = await owner.api.postQuotationShare(workspace.id, q1Id, { action: "create", generation: null });
      expect(shareCreate.status()).toBe(200);
      const { token: q1Token, generation: q1Gen } = (await shareCreate.json()) as { token: string; generation: string };

      const sendMailRes = await owner.api.postTransactionalEmail(workspace.id, { quote: q1Id, revision: 2 });
      expect(sendMailRes.status()).toBe(202);
      expect(await sendMailRes.json()).toEqual({ queued: true });
      const pdfHandoffState = () => harness.queryScalar(`select state from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' and record_id = '${q1Id}' and revision = 2 and kind = 'quotation-issued';`);
      expect(pdfHandoffState()).toBe("queued");
      await harness.runWorkspaceNotificationBatch(workspace.id);
      expect(pdfHandoffState()).toBe("captured");
      const sentMail = await harness.mailpit.waitForTransactionalEmail(q1CustomerEmail, "Your quotation is ready");
      expect(sentMail.Text).toContain("End of Tenancy Deep Clean");
      const aliasMatch = sentMail.Text.match(/\/quotation#([A-Za-z0-9_-]+)/u);
      expect(aliasMatch).not.toBeNull();
      const emailAliasToken = aliasMatch![1];
      expect(emailAliasToken).not.toBe("");
      const rawMailDetail = (await (
        await fetch(`${qaEnv.mailpitUrl}/api/v1/message/${encodeURIComponent(sentMail.ID)}`, {
          signal: AbortSignal.timeout(3000),
        })
      ).json()) as { Attachments?: unknown[] };
      expect(rawMailDetail.Attachments ?? []).toHaveLength(0);

      // Customer opens emailed private alias link across 390x844 mobile & 1440x900 desktop viewports, downloads PDF matching rev2
      const customer = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const customerQuote = new CustomerConversionPage(customer.page);
        await customerQuote.gotoQuotation(emailAliasToken);
        await expect(customerQuote.titleHeading).toContainText("End of Tenancy Deep Clean");
        for (const width of [320, 390, 1440]) {
          await customer.page.setViewportSize({ width, height: 850 });
          await assertNoHorizontalOverflow(customer.page);
          await assertInteractiveGeometryAndNoOverlap(customer.page.locator("main.private-quotation-shell"), width);
        }
        const [custDl] = await Promise.all([
          customer.page.waitForEvent("download"),
          customerQuote.downloadPdfButton.click(),
        ]);
        expect(inspectPdfBuffer(readFileSync((await custDl.path())!))).toEqual(rev2Parsed);

        // Revoking share link denies both shared token & email alias PDF access immediately while leaving owner rev2 intact
        expect(
          (await owner.api.postQuotationShare(workspace.id, q1Id, { action: "revoke", generation: q1Gen }, 2)).status(),
        ).toBe(200);
        expect([404, 410]).toContain((await customer.api.postPublicQuotationAccess({ token: q1Token, action: "pdf" })).status());
        expect([404, 410]).toContain((await customer.api.postPublicQuotationAccess({ token: emailAliasToken, action: "pdf" })).status());
      } finally {
        await customer.context.close();
      }

      // Enquiry-sourced quotation shares exact same quotation-download PDF engine + Member RBAC (403)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const formDraft = await readDraft(owner.api, workspace.id, form.id);
      const savedFormDraft = await saveDraftPatch(owner.api, workspace.id, form.id, formDraft.revision, {
        ...formDraft.configuration,
        pricingModel: undefined, conditions: undefined,
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const published = await publishForm(owner.api, workspace.id, form, savedFormDraft.revision);
      expect(published.status).toBe(200);
      const enqRes = await owner.api.submitPublicEnquiry(published.updatedForm.slug, {
        version: published.updatedForm.publishedVersion,
        submissionKey: randomUUID(),
        consent: true,
        name: "Enquiry PDF Client",
        email: syntheticEmail("enq-pdf"),
        answers: { rooms: "2" },
      });
      expect(enqRes.status()).toBe(201);
      const { receipt } = (await enqRes.json()) as { receipt: { reference: string } };
      const convRes = await owner.api.createEnquiryQuotation(workspace.id, receipt.reference, { validUntil: q1Draft.validUntil, terms: "" });
      expect(convRes.status()).toBe(201);
      const { quotation: convQuote } = (await convRes.json()) as { quotation: { id: string } };
      const enqPdf = await owner.api.getEnquiryQuotationPdf(workspace.id, receipt.reference);
      expect(enqPdf.status()).toBe(200);
      expect(inspectPdfBuffer(Buffer.from(await enqPdf.body()))).toEqual(
        inspectPdfBuffer(Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, convQuote.id, 1)).body())),
      );

      // Member role is forbidden (403) from issued quotation PDF endpoints
      expect((await member.api.getIssuedQuotationPdf(workspace.id, q1Id, 1)).status()).toBe(403);
      expect((await member.api.getEnquiryQuotationPdf(workspace.id, receipt.reference)).status()).toBe(403);

      // 4) PDF18 Concurrency burst protection in isolated starter workspace (concurrentLimit = 4 -> 6 parallel requests yield 200 PDF or 429 Retry-After, zero 500s)
      const { workspace: burstWs, owner: burstOwner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      const burstQuote = await createIssuedPrivateQuotation(burstOwner.api, burstWs.id, {
        currency: "USD",
        title: "Burst Engine Test Quote",
        items: [{ label: "Burst line", quantity: 1, unitCents: 10_000 }],
        discountCents: 0,
        taxCents: 0,
      });
      interface BurstSample {
        status: number;
        retryAfter: string | undefined;
        body: Buffer | undefined;
      }
      const burstResults = await runSynchronizedRace(
        Array.from({ length: 6 }, () => async (): Promise<BurstSample> => {
          const res = await burstOwner.api.getIssuedQuotationPdf(burstWs.id, burstQuote.quotationId, 1);
          return {
            status: res.status(),
            retryAfter: res.headers()["retry-after"],
            body: res.status() === 200 ? Buffer.from(await res.body()) : undefined,
          };
        }),
      );
      const fulfilledBurst = burstResults.filter(
        (result): result is PromiseFulfilledResult<BurstSample> => result.status === "fulfilled",
      );
      expect(fulfilledBurst).toHaveLength(6);
      expect(fulfilledBurst.some((item) => item.value.status === 200)).toBe(true);
      for (const { value } of fulfilledBurst) {
        expect([200, 429]).toContain(value.status);
        if (value.status === 429) {
          expect(Number(value.retryAfter)).toBeGreaterThanOrEqual(1);
        } else {
          expect(inspectPdfBuffer(value.body!).fullText).toContain("$100.00");
        }
      }
    },
  );
});
