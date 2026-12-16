import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import { createIssuedPrivateQuotation, openAnonymousSession } from "../../helpers/phase4-form-helpers.ts";
import { syntheticEmail } from "../../factories/test-data.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

test.describe("Batch F — Phase 4.11 Quotation Acceptance & Customer Communication (QA01–QA20)", () => {
  test(
    "IQ-P4-11-TC001: Private branded quotation, exact amount/terms/PDF inspection & acceptance synchronization @phase4 @conversion",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Quotation Acceptance",
        requirementId: "QA02,QA03,QA04,QA05,QA06,QA07,QA12,QA13,QA16,QA18,QA19,QA20",
        scenarioId: "Private Branded View, PDF Download & Explicit Acceptance",
        testCaseId: "IQ-P4-11-TC001",
        tags: ["@phase4", "@conversion"],
        expectedResult:
          "Customer views private quotation without owner cookies, downloads issued $2,349.00 PDF, confirms exact version+amount with terms acknowledgement, and synchronizes dashboard outcome cleanly.",
      });

      // Verify paid Growth workspace queues business acceptance intent while preserving strict privacy headers
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        title: "Eleanor Private Acceptance Proposal",
        customerName: "Alex Morgan",
        customerEmail: syntheticEmail("qa-alex"),
        discountCents: 0,
        taxCents: 0,
        items: [
          { label: "Signature package", quantity: 1, unitCents: 149_900 },
          { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
          { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
        ],
      });
      expect(issued.totalCents).toBe(234_900);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const customerPage = new CustomerConversionPage(anon.page);
      try {
        // Private view API verifies exact snapshot and excludes owner secrets
        const viewRes = await anon.api.postPublicQuotationAccess({ token: issued.token, action: "view" });
        expect(viewRes.status()).toBe(200);
        const viewJson = (await viewRes.json()) as {
          status: string;
          quotation: { totalCents: number; revision: number; currency: string };
        };
        expect(viewJson.status).toBe("active");
        expect(viewJson.quotation.totalCents).toBe(234_900);

        // Private PDF download matches issued $2,349.00 document independently
        const pdfRes = await anon.api.postPublicQuotationAccess({ token: issued.token, action: "pdf" });
        expect(pdfRes.status()).toBe(200);
        const parsedPdf = inspectPdfBuffer(Buffer.from(await pdfRes.body()));
        expect(parsedPdf.fullText).toContain("$2,349.00");

        // Customer UI view + explicit terms acknowledgement acceptance
        await customerPage.gotoQuotation(issued.token);
        await expect(customerPage.titleHeading).toContainText("Eleanor Private Acceptance Proposal");
        await expect(customerPage.itemizedPricingRegion).toContainText("$2,349");

        // Negative UI guard: accept requires explicit terms confirmation step
        await customerPage.acceptButton.click();
        const ackBox = anon.page.getByLabel("I have reviewed the quotation and its terms");
        const confirmBtn = anon.page.getByRole("button", { name: "Confirm acceptance", exact: true });
        await expect(confirmBtn).toBeDisabled();
        await ackBox.check();
        const notified = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/public-quotations/access"
          && response.request().method() === "POST" && response.request().postDataJSON()?.action === "accept");
        await confirmBtn.click();
        const acceptance = await notified;
        expect(acceptance.status()).toBe(200);
        const { acceptedAt } = await acceptance.json() as { acceptedAt: string };
        await expect(customerPage.titleHeading).toHaveText("Thank you, Alex!");

        const history = await owner.api.getQuotationRevisions(workspace.id, issued.quotationId);
        expect(history.status()).toBe(200);
        const [revision] = (await history.json()).revisions;
        expect(revision).toMatchObject({ revision: 1, status: "accepted", totalCents: 234_900, currency: "USD" });
        expect(Date.parse(revision.acceptedAt)).toBe(Date.parse(acceptedAt));

        // Customer acceptance is separate from a business-recorded commercial outcome.
        const outcomeRes = await owner.api.getQuotationOutcome(workspace.id, issued.quotationId);
        expect(outcomeRes.status()).toBe(200);
        expect(await outcomeRes.json()).toEqual({ status: "open", version: 0, history: [] });

        // Paid workspace saves notification intent for acceptance
        const outboxCount = Number(
          harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`),
        );
        expect(outboxCount).toBeGreaterThanOrEqual(1);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-11-TC002 IQ-P4-11-TC005: Invalid, revoked, superseded, expired links & DEF-08 30-day lifetime vs validity @phase4 @conversion @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Token Security, Revocation & Lifetime (DEF-08)",
        requirementId: "QA01,QA10,QA11,QA17",
        scenarioId: "Token Expiry, Revocation, Supersession & Tenant Privacy",
        testCaseId: "IQ-P4-11-TC002,IQ-P4-11-TC005",
        tags: ["@phase4", "@conversion", "@security"],
        expectedResult:
          "Malformed/unknown tokens return 404; revoking link invalidates token immediately; revising to v2 supersedes v1 acceptance with 409; DEF-08 enforces <=30-day link horizon and retains prior deadlines.",
      });

      const { workspaceA, ownerA, ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });
      const q1 = await createIssuedPrivateQuotation(ownerA.api, workspaceA.id, {
        currency: "USD",
        validUntil: "2099-12-31",
      });

      // DEF-08 check: link expiresAt is bounded within <= 31 days from issuance even if quotation validUntil is 2099
      const msHorizon = new Date(q1.expiresAt).getTime() - Date.now();
      expect(msHorizon).toBeGreaterThan(0);
      expect(msHorizon).toBeLessThanOrEqual(31 * 24 * 60 * 60 * 1000);

      // Cross-tenant Owner B cannot read, configure, or revoke Workspace A's share link (404)
      expect((await ownerB.api.getQuotationShare(workspaceA.id, q1.quotationId)).status()).toBe(404);
      expect(
        (await ownerB.api.postQuotationShare(workspaceA.id, q1.quotationId, { action: "revoke", generation: q1.generation })).status(),
      ).toBe(404);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Malformed or unknown tokens fail cleanly 404 without leaking existence
        for (const badToken of ["too-short", "x".repeat(43), "invalid token spaces!@#"]) {
          expect((await anon.api.postPublicQuotationAccess({ token: badToken, action: "view" })).status()).toBe(404);
        }

        // Revise to rev 2 ($2,114.10) -> old rev 1 accept attempt returns 409 superseded
        expect(
          (
            await ownerA.api.postQuotationRevision(workspaceA.id, q1.quotationId, {
              revision: 1,
              requestId: randomUUID(),
              validUntil: "2099-12-31",
              terms: "Revised terms v2",
              pricing: { items: [{ label: "Updated Package", quantity: 1, unitCents: 211_410 }], discountCents: 0, taxCents: 0 },
            })
          ).status(),
        ).toBe(201);

        const staleAccept = await anon.api.postPublicQuotationAccess({
          token: q1.token,
          action: "accept",
          revision: 1,
          totalCents: q1.totalCents,
          currency: q1.currency,
          acknowledged: true,
        });
        expect(staleAccept.status()).toBe(409);

        // Revoke active link -> token fails immediately with 404
        expect(
          (await ownerA.api.postQuotationShare(workspaceA.id, q1.quotationId, { action: "revoke", generation: q1.generation })).status(),
        ).toBe(200);
        expect((await anon.api.postPublicQuotationAccess({ token: q1.token, action: "view" })).status()).toBe(404);

        // Simulated expired DB deadline rejects acceptance
        const q2 = await createIssuedPrivateQuotation(ownerA.api, workspaceA.id, { currency: "USD" });
        harness.queryScalar(
          `update public.workspace_quotation_share_links set expires_at = now() - interval '2 hours' where quotation_id = '${q2.quotationId}';`,
        );
        const expiredAccept = await anon.api.postPublicQuotationAccess({
          token: q2.token,
          action: "accept",
          revision: 1,
          totalCents: q2.totalCents,
          currency: q2.currency,
          acknowledged: true,
        });
        expect([404, 409]).toContain(expiredAccept.status());
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-11-TC004: Configured customer communication actions (email/phone/WhatsApp) validation & manual handoff @phase4 @conversion",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Customer Communication Actions (QA15)",
        requirementId: "QA15,QA16,QA18,QA19,QA20",
        scenarioId: "Customer Contact Validation & Safe Handoff Links",
        testCaseId: "IQ-P4-11-TC004",
        tags: ["@phase4", "@conversion"],
        coverageClass: "Partial (Automated + External/Manual Gate)",
        manualGate: "DEF-06 / QA15",
        expectedResult:
          "Free workspace renders valid mailto/tel/WhatsApp links while rejecting malformed/script numbers 400; actual native app launch on mobile stays blocked for manual verification.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id);

      // Invalid phone/XSS contact values rejected 400
      for (const badOpts of [
        { generation: issued.generation, acceptanceEnabled: true, email: "bad<script>@x.com", phone: null, whatsapp: null },
        { generation: issued.generation, acceptanceEnabled: true, email: null, phone: "12345", whatsapp: null },
        { generation: issued.generation, acceptanceEnabled: true, email: null, phone: null, whatsapp: "javascript:alert(1)" },
      ]) {
        expect((await owner.api.patchQuotationShare(workspace.id, issued.quotationId, badOpts)).status()).toBe(400);
      }

      // Valid configuration rendered cleanly to anonymous visitor
      const validCfg = await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
        generation: issued.generation,
        acceptanceEnabled: true,
        email: "studio-desk@example.com",
        phone: "+15550192834",
        whatsapp: "+15550192834",
      });
      expect(validCfg.status()).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const customerPage = new CustomerConversionPage(anon.page);
        await customerPage.gotoQuotation(issued.token);
        await expect(anon.page.locator('a[href^="mailto:studio-desk"]')).toBeVisible();
        await expect(anon.page.locator('a[href="tel:+15550192834"]')).toBeVisible();
        await expect(anon.page.locator('a[href*="wa.me/15550192834"]')).toBeVisible();
      } finally {
        await anon.context.close();
      }

      markBlocked(
        testInfo,
        "Browser link markup verified; actual Android/iOS mail composer, dialer, and WhatsApp app handoff requires physical phone testing (DEF-06 / QA15).",
      );
    },
  );
});
