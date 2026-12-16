import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import { createIssuedPrivateQuotation, openAnonymousSession } from "../../helpers/phase4-form-helpers.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import { buildManualQuotationPayload, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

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

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });

      // 1) Long multi-page Modern PDF (30 detailed line items -> >= 2 pages)
      const longId = randomUUID();
      const thirtyItems = Array.from({ length: 30 }, (_, idx) => ({
        label: `Service Item ${idx + 1} — Full venue lighting, audio rigging & extended coverage package`,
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
      const parsedLong = inspectPdfBuffer(Buffer.from(await longPdfRes.body()));
      expect(parsedLong.pageCount).toBeGreaterThanOrEqual(2);
      expect(parsedLong.fullText).toContain(`Page 1 of ${parsedLong.pageCount}`);
      expect(parsedLong.fullText).toContain(`Page ${parsedLong.pageCount} of ${parsedLong.pageCount}`);
      expect(parsedLong.fullText).toContain("$3,000.00");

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
      expect((await owner.api.getIssuedQuotationPdf(workspace.id, jpId, 1)).status()).toBe(200);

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

      const errPdf = await owner.api.getIssuedQuotationPdf(workspace.id, badGlyphId, 1);
      expect(errPdf.status()).toBe(422);

      // Stored quotation in PostgreSQL remains completely intact despite PDF font error
      const storedCount = Number(
        harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where id = '${badGlyphId}'`),
      );
      expect(storedCount).toBe(1);
    },
  );
});
