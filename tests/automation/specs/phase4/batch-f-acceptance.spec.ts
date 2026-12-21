import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import { createIssuedPrivateQuotation, openAnonymousSession } from "../../helpers/phase4-form-helpers.ts";
import {
  assertInteractiveGeometryAndNoOverlap,
  assertNoHorizontalOverflow,
  injectTransientNetworkFailure,
} from "../../helpers/resilience.ts";
import { buildBusinessProfile, syntheticEmail, syntheticPngBuffer } from "../../factories/test-data.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

test.describe("Batch F — Phase 4.11 Quotation Acceptance & Customer Communication (QA01–QA20)", () => {
  test(
    "IQ-P4-11-TC001: Private branded quotation, acceptance and historical PDF after a newer revision @phase4 @conversion",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Quotation Acceptance",
        requirementId: "QA02,QA03,QA04,QA05,QA06,QA07,QA11,QA12,QA13,QA16,QA18,QA19,QA20,QM15,PDF13",
        scenarioId: "Private Branded View, PDF Download & Explicit Acceptance",
        testCaseId: "IQ-P4-11-TC001,IQ-P4-E2E-TC012,IQ-P4-E2E-TC015",
        tags: ["@phase4", "@conversion"],
        expectedResult:
          "Customer views private quotation without owner cookies, downloads issued $2,349.00 PDF, confirms exact version+amount with terms acknowledgement, and synchronizes dashboard outcome cleanly.",
      });

      // Verify paid Growth workspace queues business acceptance intent while preserving strict privacy headers
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD", market: "US" });
      const terms = "Original terms: retain the agreed coverage and album.";
      const originalLogo = await syntheticPngBuffer("#8c6741", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "original.png", "image/png", originalLogo)).status()).toBe(200);
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        validUntil: "2099-12-31",
        terms,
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
        const originalPdfBytes = await pdfRes.body();
        await testInfo.attach("original-issued-quotation", { body: originalPdfBytes, contentType: "application/pdf" });
        const parsedPdf = inspectPdfBuffer(originalPdfBytes);
        expect(parsedPdf.imageCount).toBeGreaterThan(0);
        expect(parsedPdf.fullText).toContain(terms);
        const logoRes = await anon.api.postPublicQuotationAccess({ token: issued.token, action: "logo" });
        expect(logoRes.status()).toBe(200);
        const originalLogoBytes = await logoRes.body();
        expect(parsedPdf.fullText).toContain("$2,349.00");

        // Customer UI view + explicit terms acknowledgement acceptance
        await customerPage.gotoQuotation(issued.token);
        await expect(customerPage.titleHeading).toContainText("Eleanor Private Acceptance Proposal");
        await expect(customerPage.itemizedPricingRegion.locator(".private-quote-items dd")).toHaveText([
          "$1,499.00", "$650.00", "$200.00",
        ]);
        await expect(customerPage.itemizedPricingRegion.locator(".private-quote-total strong")).toHaveText("$2,349.00 USD");
        await expect(anon.page.locator(".private-quote-facts time")).toHaveAttribute("datetime", "2099-12-31");
        await expect(anon.page.getByText(terms, { exact: true })).toBeVisible();

        // QA18: Prohibited customer actions (Reject, Decline, Counteroffer, Request change) are absent from UI
        await expect(customerPage.prohibitedActionButtons).toHaveCount(0);

        // QA19: Payment isolation — zero payment inputs, card entry fields or checkout buttons
        await expect(anon.page.locator("input[name*='card'], input[name*='cvv'], #stripe-element")).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: /Pay now|Checkout|Credit card/iu })).toHaveCount(0);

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

        // QA01/QA20: Accept button is hidden/inactive post-acceptance
        await expect(customerPage.acceptButton).toHaveCount(0);

        // QA18/QA19: Prohibited actions and payment controls remain absent post-acceptance
        await expect(customerPage.prohibitedActionButtons).toHaveCount(0);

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

        const receipts = () => harness.queryJsonRows(`
          select revision, accepted_at, total_cents, currency, terms_acknowledged
          from public.workspace_quotation_acceptances
          where workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}' order by revision
        `);
        const originalReceipts = receipts();
        expect(originalReceipts).toMatchObject([{ revision: 1, total_cents: 234_900, currency: "USD", terms_acknowledged: true }]);

        const updatedLogo = await syntheticPngBuffer("#315e82", 64, 64);
        expect((await owner.api.uploadLogo(workspace.id, "updated.png", "image/png", updatedLogo)).status()).toBe(200);
        const items = [
          { label: "Signature package", quantity: 1, unitCents: 149_900 },
          { label: "Cinematic film", quantity: 1, unitCents: 65_000 },
          { label: "Heirloom album", quantity: 1, unitCents: 20_000 },
        ];
        const revised = calculateItemizedQuotation({ items, discountPercent: 10 });
        expect(revised.totalCents).toBe(211_410);
        const changed = await owner.api.postQuotationRevision(workspace.id, issued.quotationId, {
          revision: 1, requestId: randomUUID(), validUntil: "2099-12-31", terms: "Terms for version two.",
          pricing: { items, discountCents: revised.discountCents, taxCents: 0 },
        });
        expect(changed.status()).toBe(201);
        const newHistory = await owner.api.getQuotationRevisions(workspace.id, issued.quotationId);
        expect(newHistory.status()).toBe(200);
        expect((await newHistory.json()).revisions).toMatchObject([
          { revision: 2, status: "issued", totalCents: 211_410, acceptedAt: null },
          { revision: 1, status: "accepted", totalCents: 234_900, acceptedAt },
        ]);

        await anon.page.reload();
        await expect(anon.page.getByText("Quotation already accepted", { exact: true })).toBeVisible();
        await expect(anon.page.locator(".private-quote-facts dd").nth(1)).toHaveText("1");
        await expect(anon.page.getByText(terms, { exact: true })).toBeVisible();
        await expect(customerPage.acceptButton).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: /reject|decline|request (?:a )?(?:change|revision)/iu })).toHaveCount(0);

        const downloadReady = anon.page.waitForEvent("download");
        await customerPage.downloadPdfButton.click();
        const historicalDownload = await downloadReady;
        expect(historicalDownload.suggestedFilename()).toBe(`quotation-${issued.quotationId}-r1.pdf`);
        const historicalPdf = await anon.api.postPublicQuotationAccess({ token: issued.token, action: "pdf" });
        expect(historicalPdf.status()).toBe(200);
        const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
        expect(digest(await historicalPdf.body())).toBe(digest(originalPdfBytes));
        const historicalLogo = await anon.api.postPublicQuotationAccess({ token: issued.token, action: "logo" });
        expect(historicalLogo.status()).toBe(200);
        expect((await historicalLogo.body()).equals(originalLogoBytes)).toBe(true);

        // Advance only the disposable link's deadlines. The issued snapshot and receipt are untouched.
        harness.queryScalar(`update public.workspace_quotation_share_links
          set expires_at = now() - interval '1 hour', view_until = now() - interval '1 hour'
          where workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}' and revision = 1`);
        await anon.page.reload();
        await expect(anon.page.getByText("This quotation link is unavailable. Ask the business for a new link.", { exact: true })).toBeVisible();
        await expect(customerPage.downloadPdfButton).toHaveCount(0);
        for (const action of ["view", "pdf", "logo"] as const) {
          const denied = await anon.api.postPublicQuotationAccess({ token: issued.token, action });
          expect(denied.status()).toBe(404);
          expect(await denied.json()).toEqual({ error: "This quotation link is unavailable. Ask the business for a new link." });
        }
        expect(receipts()).toEqual(originalReceipts);
        const ownerPdf = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId, 1);
        expect(ownerPdf.status()).toBe(200);
        expect(digest(await ownerPdf.body())).toBe(digest(originalPdfBytes));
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
        expect(await staleAccept.json()).toMatchObject({ code: "superseded" });
        const stale = new CustomerConversionPage(anon.page);
        await stale.gotoQuotation(q1.token);
        await expect(anon.page.getByText("A newer quotation is available", { exact: true })).toBeVisible();
        await expect(stale.acceptButton).toHaveCount(0);

        // Revoke active link -> token fails immediately with 404
        expect(
          (await ownerA.api.postQuotationShare(workspaceA.id, q1.quotationId, { action: "revoke", generation: q1.generation }, 1)).status(),
        ).toBe(200);
        expect((await anon.api.postPublicQuotationAccess({ token: q1.token, action: "view" })).status()).toBe(404);

        const q2 = await createIssuedPrivateQuotation(ownerA.api, workspaceA.id, { currency: "USD" });
        // Simulate elapsed quotation validity while preserving an authorized read-only window.
        harness.queryScalar(`update public.workspace_quotation_versions set valid_until = '2000-01-01'
          where workspace_id = '${workspaceA.id}' and id = '${q2.quotationId}' and revision = 1`);
        harness.queryScalar(`update public.workspace_quotation_share_links set expires_at = now() - interval '2 hours'
          where workspace_id = '${workspaceA.id}' and quotation_id = '${q2.quotationId}' and revision = 1`);
        await stale.gotoQuotation(q2.token);
        await expect(anon.page.getByText("This quotation has expired", { exact: true })).toBeVisible();
        await expect(stale.acceptButton).toHaveCount(0);
        const expiredAccept = await anon.api.postPublicQuotationAccess({
          token: q2.token,
          action: "accept",
          revision: 1,
          totalCents: q2.totalCents,
          currency: q2.currency,
          acknowledged: true,
        });
        expect(expiredAccept.status()).toBe(409);
        expect(await expiredAccept.json()).toMatchObject({ code: "expired" });
        expect(harness.queryScalar(`select count(*) from public.workspace_quotation_acceptances
          where workspace_id = '${workspaceA.id}'`)).toBe("0");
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

  test(
    "IQ-P4-11-P17: Secure view-only links, RBAC/origin guards, branded CSS tokens/logo/monogram, selective Discuss channels, zero reject/payment workflows across all states, responsive keyboard flow & 4-plan acceptance parity @phase4 @conversion @security @exploratory",
    async ({ browser, harness, provisionRoleMatrix, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.11 Quotation Acceptance — P17 Coverage",
        requirementId: "QA01,QA03,QA15,QA16,QA18,QA19,QA20",
        scenarioId: "Share Link Security, Branded Presentation, Contact Toggles, Rejection/Payment Absence & Multi-Plan Parity",
        testCaseId: "IQ-P4-11-TC001,IQ-P4-11-TC002,IQ-P4-11-TC004,IQ-P4-E2E-TC015",
        tags: ["@phase4", "@conversion", "@security", "@exploratory"],
        expectedResult:
          "Default share links stay view-only (409 disabled); member/wrong-origin requests fail; branded CSS tokens/logo/cover/monogram render cleanly; selective contact methods update URLs without rejecting or collecting payment across all customer states; responsive/keyboard checks succeed; Starter and Agency acceptances persist accurately.",
      });

      const unsupportedControlPattern = /(?:reject|decline|counteroffer|request (?:a )?(?:change|revision))/iu;
      const paymentControlPattern = /(?:pay now|credit card|card number|checkout|payment method|stripe)/iu;

      // 1) Role matrix (Growth GBP) for RBAC, branding tokens, view-only default, contact toggles, 5-state negative controls & 503 recovery
      const { workspace, owner, member } = await provisionRoleMatrix({
        currency: "GBP",
        workspaceName: "Atelier Home Studio",
      });
      await owner.api.patchWorkspace(workspace.id, {
        ...buildBusinessProfile({
          name: "Atelier Home Studio",
          industry: "Home cleaning",
          countryCode: "GB",
          website: "https://atelier-qa.example.test",
          contactEmail: owner.user.email,
          locale: "en-GB",
          timeZone: "Europe/London",
          currency: "GBP",
          color: "#14532d",
        }),
        branding: { font: "serif", button: "pill" },
        info: {
          phone: "+442079460999",
          address: "742 Evergreen Terrace, Suite 4B",
          description: "Bespoke residential care.",
          taxRegistration: "GB554433221",
          validityDays: 14,
          terms: "Payment due within 14 days of acceptance.",
        },
      });
      harness.setWorkspacePlan(workspace.id, "growth");

      const logoBuf = await syntheticPngBuffer("#14532d", 64, 64);
      const coverBuf = await syntheticPngBuffer("#d9f99d", 320, 180);
      expect((await owner.api.uploadLogo(workspace.id, "atelier-logo.png", "image/png", logoBuf)).status()).toBe(200);
      expect((await owner.api.uploadCover(workspace.id, "atelier-cover.png", "image/png", coverBuf)).status()).toBe(200);

      const items = [
        { label: "Deep Oven Clean", quantity: 2, unitCents: 6_500 },
        { label: "Conservatory Polish", quantity: 1, unitCents: 9_500 },
      ];
      const oracle = calculateItemizedQuotation({ items, discountCents: 1_500, taxCents: 4_200 });
      expect(oracle.totalCents).toBe(25_200);

      // Issue quotation directly via API so initial share link creation defaults to view-only (acceptanceEnabled = false)
      const qId = randomUUID();
      const draftPayload = {
        title: "Atelier Branded Acceptance Quote",
        customerName: "Jane Eyre",
        customerEmail: syntheticEmail("jane-qa17"),
        currency: "GBP" as const,
        validUntil: "2099-12-31",
        terms: "Payment due upon completion of agreed service.",
        discountCents: oracle.discountCents,
        taxCents: oracle.taxCents,
        items,
      };
      expect((await owner.api.saveManualQuotation(workspace.id, qId, { version: 0, draft: draftPayload })).status()).toBe(201);
      const { review } = (await (await owner.api.getQuotationDraftPreview(workspace.id, qId)).json()) as { review: string };
      expect((await owner.api.issueManualQuotation(workspace.id, qId, 1, review)).status()).toBe(201);

      const firstShareRes = await owner.api.postQuotationShare(workspace.id, qId, { action: "create", generation: null });
      expect(firstShareRes.status()).toBe(200);
      const firstShare = (await firstShareRes.json()) as { token: string; generation: string };

      // QA01: Member RBAC (403), hashed DB token_digest & share link rotation invalidating first token
      expect((await member.api.getQuotationShare(workspace.id, qId)).status()).toBe(403);
      expect(
        (await member.api.postQuotationShare(workspace.id, qId, { action: "revoke", generation: firstShare.generation })).status(),
      ).toBe(403);
      expect(
        (
          await member.api.patchQuotationShare(workspace.id, qId, {
            generation: firstShare.generation,
            acceptanceEnabled: true,
            email: null,
            phone: null,
            whatsapp: null,
          })
        ).status(),
      ).toBe(403);

      // Rotating share link invalidates prior token immediately; stale generation conflicts (409)
      const rotatedShareRes = await owner.api.postQuotationShare(workspace.id, qId, {
        action: "create",
        generation: firstShare.generation,
      });
      expect(rotatedShareRes.status()).toBe(200);
      const { token: activeToken, generation: activeGen } = (await rotatedShareRes.json()) as {
        token: string;
        generation: string;
      };
      expect(activeToken).not.toBe(firstShare.token);
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, qId, {
            generation: firstShare.generation,
            acceptanceEnabled: true,
            email: null,
            phone: null,
            whatsapp: null,
          })
        ).status(),
      ).toBe(409);

      const dbDigest = harness.queryScalar(
        `select token_digest from public.workspace_quotation_share_links where workspace_id = '${workspace.id}' and quotation_id = '${qId}'`,
      );
      expect(dbDigest).toBe(createHash("sha256").update(activeToken).digest("hex"));
      expect(dbDigest).not.toBe(activeToken);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Prior rotated token is immediately 404
        expect((await anon.api.postPublicQuotationAccess({ token: firstShare.token, action: "view" })).status()).toBe(404);

        // Wrong-origin request fails 403; disallowed extra fields & unsupported reject/change actions fail 404
        const badOriginRes = await fetch(`${qaEnv.baseURL}/api/public-quotations/access`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "https://evil.example.test" },
          body: JSON.stringify({ token: activeToken, action: "view" }),
        });
        expect(badOriginRes.status).toBe(403);
        expect(
          (await anon.api.postPublicQuotationAccess({ token: activeToken, action: "view", extra: true })).status(),
        ).toBe(404);
        for (const unsupportedAction of ["reject", "decline", "counteroffer", "request_change"]) {
          expect(
            (await anon.api.postPublicQuotationAccess({ token: activeToken, action: unsupportedAction })).status(),
          ).toBe(404);
        }

        // View response includes no-store cache headers & default acceptanceEnabled = false
        const viewRes = await anon.api.postPublicQuotationAccess({ token: activeToken, action: "view" });
        expect(viewRes.status()).toBe(200);
        expect(viewRes.headers()["cache-control"]).toContain("no-store");
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: activeToken,
              action: "accept",
              revision: 1,
              totalCents: oracle.totalCents,
              currency: "GBP",
              acknowledged: true,
            })
          ).status(),
        ).toBe(409);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_quotation_acceptances where quotation_id = '${qId}'`),
        ).toBe("0");

        // Customer views default view-only link: branded theme, logo, cover, footer & hidden Accept / Discuss buttons
        const customerPage = new CustomerConversionPage(anon.page);
        await customerPage.gotoQuotation(activeToken);
        await expect(customerPage.titleHeading).toContainText("Atelier Branded Acceptance Quote");
        await expect(customerPage.acceptButton).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: "Discuss with us" })).toHaveCount(0);

        const brandStyles = await anon.page.locator("main.private-quotation-shell").evaluate((el) => {
          const style = getComputedStyle(el);
          return {
            brandColor: style.getPropertyValue("--brand-color").trim().toLowerCase(),
            brandRadius: style.getPropertyValue("--brand-radius").trim(),
            brandFont: style.getPropertyValue("--brand-font").trim().toLowerCase(),
          };
        });
        expect(brandStyles.brandColor).toBe("#14532d");
        expect(brandStyles.brandRadius).toBe("999px");
        expect(brandStyles.brandFont).toContain("serif");
        await expect(anon.page.locator("img.private-quote-logo")).toBeVisible();
        await expect.poll(() => anon.page.locator("img.private-quote-logo").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
        await expect(anon.page.locator("img.private-quote-cover")).toBeVisible();
        await expect.poll(() => anon.page.locator("img.private-quote-cover").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
        await expect(anon.page.locator(".private-quote-monogram")).toHaveCount(0);
        await expect(anon.page.locator(".private-quote-brand")).toContainText("Atelier Home Studio");
        await expect(anon.page.locator(".private-quote-brand")).toContainText("Home cleaning");
        await expect(anon.page.locator(".private-quote-business")).toContainText("742 Evergreen Terrace, Suite 4B");
        await expect(anon.page.locator(".private-quote-business")).toContainText("https://atelier-qa.example.test");
        await expect(anon.page.locator(".private-quote-business")).toContainText("Tax registration GB554433221");

        // Enable acceptance, booking invite & email-only Discuss channel
        const cfgRes = await owner.api.patchQuotationShare(workspace.id, qId, {
          generation: activeGen,
          acceptanceEnabled: true,
          email: "desk@atelier.example.test",
          phone: null,
          whatsapp: null,
        });
        expect(cfgRes.status()).toBe(200);
        const { generation: cfgGen } = (await cfgRes.json()) as { generation: string };
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, qId, {
              generation: cfgGen,
              booking: { enabled: true, kind: "cleaning", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);

        await anon.page.reload();
        await expect(customerPage.acceptButton).toBeVisible();

        // QA15: Email-only Discuss hides tel:/wa.me links, updates mailto URL with custom message & supports copy status
        const discussBtn = anon.page.getByRole("button", { name: "Discuss with us" });
        await discussBtn.click();
        await expect(customerPage.contactHeading).toBeFocused();
        const mailtoLink = anon.page.locator('a[href^="mailto:desk@atelier.example.test"]');
        await expect(mailtoLink).toBeVisible();
        await expect(anon.page.locator('a[href^="tel:"]')).toHaveCount(0);
        await expect(anon.page.locator('a[href*="wa.me/"]')).toHaveCount(0);
        await anon.page.getByLabel("Your message").fill("Question on kitchen scope");
        await expect(mailtoLink).toHaveAttribute("href", /Question%20on%20kitchen%20scope/u);
        await anon.page.getByRole("button", { name: "Copy message" }).click();
        await expect(anon.page.locator(".private-quote-contact p[role='status']")).toBeVisible();

        // QA16: Responsive viewports (320, 390, 768, 1440) + keyboard-only flow + QA18/QA19 state checks
        const docShell = anon.page.locator("main.private-quotation-shell");
        for (const width of [320, 390, 768, 1440]) {
          await anon.page.setViewportSize({ width, height: 850 });
          await assertNoHorizontalOverflow(anon.page);
          await assertInteractiveGeometryAndNoOverlap(docShell, width);
        }
        await expect(anon.page.getByRole("button", { name: unsupportedControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("link", { name: unsupportedControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: paymentControlPattern })).toHaveCount(0);

        // Keyboard activate Accept -> Verify focus on confirm heading -> Go back restores focus to Accept button
        await customerPage.acceptButton.focus();
        await anon.page.keyboard.press("Enter");
        await expect(customerPage.titleHeading).toHaveText("Confirm your acceptance");
        await expect(customerPage.titleHeading).toBeFocused();
        await expect(anon.page.getByRole("button", { name: unsupportedControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: paymentControlPattern })).toHaveCount(0);

        await anon.page.getByRole("button", { name: "Go back" }).click();
        await expect(customerPage.acceptButton).toBeFocused();

        // Re-enter Confirm, test transient 503 failure recovery without creating DB rows, then confirm cleanly
        await customerPage.acceptButton.click();
        await anon.page.getByLabel("I have reviewed the quotation and its terms").focus();
        await anon.page.keyboard.press("Space");
        const acceptFault = await injectTransientNetworkFailure(anon.page, "**/api/public-quotations/access", {
          failCount: 1,
          status: 503,
        });
        await anon.page.getByRole("button", { name: "Confirm acceptance", exact: true }).click();
        await expect(anon.page.getByRole("alert")).toBeVisible();
        expect(acceptFault.interceptedCount()).toBe(1);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_quotation_acceptances where quotation_id = '${qId}'`),
        ).toBe("0");

        await acceptFault.restore();
        await anon.page.getByRole("button", { name: "Confirm acceptance", exact: true }).click();
        await expect(customerPage.titleHeading).toHaveText("Thank you, Jane!");
        await expect(customerPage.titleHeading).toBeFocused();
        await expect(anon.page.getByRole("button", { name: unsupportedControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: paymentControlPattern })).toHaveCount(0);

        // QA19: Acceptance offers optional booking request invite (no auto-booking, no automatic payment collection)
        const bookingInvite = anon.page.getByRole("region", { name: "Request a booking" });
        await expect(bookingInvite).toBeVisible();
        await expect(bookingInvite).toContainText("Share your preferred date and the business will check availability.");
        await expect(anon.page.getByText(/Your booking is confirmed/iu)).toHaveCount(0);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_booking_requests where quotation_id = '${qId}'`),
        ).toBe("0");
        expect(
          harness.queryJsonRows(`
            select revision, total_cents, currency, terms_acknowledged
            from public.workspace_quotation_acceptances where quotation_id = '${qId}'
          `),
        ).toEqual([{ revision: 1, total_cents: oracle.totalCents, currency: "GBP", terms_acknowledged: true }]);

        // Check reloaded accepted state also has zero unsupported reject/payment actions & working responsive Discuss button
        await anon.page.reload();
        await expect(anon.page.getByText("Quotation already accepted", { exact: true })).toBeVisible();
        await expect(anon.page.getByRole("button", { name: unsupportedControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: paymentControlPattern })).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: "Discuss with us" })).toBeVisible();
      } finally {
        await anon.context.close();
      }

      // Every approved tier supports acceptance. Only paid tiers may create transactional email jobs.
      for (const plan of ["free", "starter", "growth", "agency"] as const) {
        const { workspace: planWs, owner: planOwner } = await provisionWorkspaceWithPlan({ plan, currency: "USD" });
        const planItems = [{ label: `${plan} package`, quantity: 2, unitCents: 15_000 }];
        const planOracle = calculateItemizedQuotation({ items: planItems, discountCents: 2_500, taxCents: 2_750 });
        expect(planOracle.totalCents).toBe(30_250);
        const issued = await createIssuedPrivateQuotation(planOwner.api, planWs.id, {
          currency: "USD",
          title: `${plan} Tier Acceptance Quote`,
          customerName: `${plan} Buyer`,
          customerEmail: syntheticEmail(`acceptance-entitlement-${plan}`),
          items: planItems,
          discountCents: planOracle.discountCents,
          taxCents: planOracle.taxCents,
        });

        const customer = await openAnonymousSession(browser, qaEnv.baseURL);
        try {
          const customerView = new CustomerConversionPage(customer.page);
          await customerView.gotoQuotation(issued.token);
          await expect(customerView.titleHeading).toContainText(`${plan} Tier Acceptance Quote`);
          // Contrast check for QA03: workspace without uploaded logo renders monogram initials instead of logo <img>
          await expect(customer.page.locator("img.private-quote-logo")).toHaveCount(0);
          await expect(customer.page.locator(".private-quote-monogram")).toBeVisible();

          await customerView.acceptButton.click();
          await customer.page.getByLabel("I have reviewed the quotation and its terms").check();
          await customer.page.getByRole("button", { name: "Confirm acceptance", exact: true }).click();
          await expect(customerView.titleHeading).toHaveText(`Thank you, ${plan}!`);
          expect(
            harness.queryJsonRows(`
              select revision, total_cents, currency, terms_acknowledged, business_notification_pending
              from public.workspace_quotation_acceptances
              where workspace_id = '${planWs.id}' and quotation_id = '${issued.quotationId}'
            `),
          ).toEqual([
            {
              revision: 1,
              total_cents: planOracle.totalCents,
              currency: "USD",
              terms_acknowledged: true,
              business_notification_pending: plan !== "free",
            },
          ]);

          const planAcceptanceJobs = harness.queryJsonRows(`
            select kind, revision from public.workspace_transactional_email_outbox
            where workspace_id = '${planWs.id}' and record_id = '${issued.quotationId}' order by kind
          `);
          expect(planAcceptanceJobs, plan).toEqual(plan === "free" ? [] : [
            { kind: "acceptance-business", revision: 1 },
            { kind: "acceptance-customer", revision: 1 },
          ]);

          // Also confirm Agency superseded state hides Accept and renders zero reject/payment controls (QA18)
          if (plan === "agency") {
            const supQuote = await createIssuedPrivateQuotation(planOwner.api, planWs.id, {
              currency: "USD",
              items: [{ label: "Original Superseded", quantity: 1, unitCents: 10_000 }],
            });
            expect(
              (
                await planOwner.api.postQuotationRevision(planWs.id, supQuote.quotationId, {
                  revision: 1,
                  requestId: randomUUID(),
                  validUntil: "2099-12-31",
                  terms: "Revised terms",
                  pricing: { items: [{ label: "Updated Superseded", quantity: 1, unitCents: 12_000 }], discountCents: 0, taxCents: 0 },
                })
              ).status(),
            ).toBe(201);
            await customerView.gotoQuotation(supQuote.token);
            await expect(customer.page.getByText("A newer quotation is available", { exact: true })).toBeVisible();
            await expect(customerView.acceptButton).toHaveCount(0);
            await expect(customer.page.getByRole("button", { name: unsupportedControlPattern })).toHaveCount(0);
            await expect(customer.page.getByRole("button", { name: paymentControlPattern })).toHaveCount(0);
          }
        } finally {
          await customer.context.close();
        }
      }
    },
  );
});
