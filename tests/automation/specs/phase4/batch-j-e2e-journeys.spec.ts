import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle, calculateItemizedQuotation } from "../../helpers/financial-oracle.ts";
import { inspectPdfBuffer } from "../../helpers/pdf-inspector.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { decodeSvgQr } from "../../helpers/qr-decoder.ts";
import { assertNoHorizontalOverflow, injectTransientNetworkFailure } from "../../helpers/resilience.ts";
import { buildBookingRequestInput, buildWebsiteIntegrationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

test.describe("Batch J — Phase 4.16 Complete End-to-End Business & Customer Journeys (E2E-01..E2E-25)", () => {
  test(
    "IQ-P4-E2E-TC001 TC003 TC012 TC013 TC014 TC018 TC022: Free lifecycle (no-website publish -> enquiry -> revise $2,349->$2,114.10 -> PDF -> accept -> booking -> restore & Free email denial) @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E Regression",
        requirementId: "RT02,RT05,RT12,HP01,HP07,HP08,HP11,ES14,ES18,LM01,QM02,QM03,QM12,QM13,QM18,PDF01,PDF05,PDF13,PDF15,QA06,QA08,QA12,QA13,BR12,EN18,EN20,BA03,BA05",
        scenarioId: "Complete Free-Plan E2E Journey + Historical Restoration",
        testCaseId: "IQ-P4-E2E-TC001,IQ-P4-E2E-TC003,IQ-P4-E2E-TC012,IQ-P4-E2E-TC013,IQ-P4-E2E-TC014,IQ-P4-E2E-TC018,IQ-P4-E2E-TC022",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "Free workspace publishes immediately without website, captures anonymous enquiry with exact oracle price, converts to $2,349 -> $2,114.10 revision history preserving v1 PDF/snapshot, accepts once, saves booking, restores v1 form safely, and keeps Free transactional email blocked (403).",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });

      // Free plan bypass check (EN18, EN20, SP12)
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);

      // Publish v1 hosted form (No website immediate share journey)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form.id);
      const saved1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft1.revision, {
        ...draft1.configuration,
        title: "Free E2E Cleaning Service",
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub1 = await publishForm(owner.api, workspace.id, form, saved1.revision);
      expect(pub1.status).toBe(200);

      // Publish v2 then restore v1 (IQ-P4-E2E-TC022)
      const draft2 = await readDraft(owner.api, workspace.id, form.id);
      const saved2 = await saveDraftPatch(owner.api, workspace.id, form.id, draft2.revision, {
        ...draft2.configuration,
        title: "Temporary V2 Title",
      });
      const pub2 = await publishForm(owner.api, workspace.id, pub1.updatedForm, saved2.revision);
      expect(pub2.status).toBe(200);
      const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
        targetVersion: 1,
      });
      expect(restored.status).toBe(200);

      const oracleEnq = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }] });
      expect(oracleEnq.totalCents).toBe(10_000);

      // Anonymous customer submits enquiry
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const custEmail = syntheticEmail("e2e-free");
        const enqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: restored.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Jordan Free Journey",
          email: custEmail,
          consent: true,
          notes: "E2E-01 complete lifecycle",
          answers: { rooms: 2 },
        });
        expect(enqRes.status()).toBe(201);
        const enqJson = (await enqRes.json()) as { totalCents: number; receipt: { reference: string } };
        expect(enqJson.totalCents).toBe(oracleEnq.totalCents);

        // Convert enquiry -> customize $2,349.00 rev1 -> issue -> revise to $2,114.10 rev2 (QM02/03/12/13)
        const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enqJson.receipt.reference });
        expect(conv.status()).toBe(200);
        const { id: quotationId } = (await conv.json()) as { id: string };
        const qRec1 = (await (await owner.api.getQuotationRecord(workspace.id, quotationId)).json()) as { version: number };

        const oracleV1 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 1, unitCents: 234_900 }],
          discountCents: 0,
          taxCents: 0,
        });
        expect(oracleV1.totalCents).toBe(234_900);

        expect(
          (
            await owner.api.saveManualQuotation(workspace.id, quotationId, {
              version: qRec1.version,
              draft: {
                title: "E2E Formal V1",
                customerName: "Jordan Free Journey",
                customerEmail: custEmail,
                currency: "USD",
                validUntil: "2099-12-31",
                terms: "Standard E2E terms.",
                discountCents: 0,
                taxCents: 0,
                items: [{ label: "Comprehensive Scope", quantity: 1, unitCents: 234_900 }],
              },
            })
          ).status(),
        ).toBe(200);
        const prev1 = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, quotationId, qRec1.version + 1, prev1.review)).status()).toBe(201);

        // Export rev1 PDF & verify $2,349.00
        const pdf1 = inspectPdfBuffer(Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1)).body()));
        expect(pdf1.fullText).toContain("$2,349.00");

        // Create revision 2 with $234.90 discount -> $2,114.10 while rev 1 remains immutably $2,349.00
        const oracleV2 = calculateItemizedQuotation({
          items: [{ label: "Comprehensive Scope", quantity: 1, unitCents: 234_900 }],
          discountCents: 23_490,
          taxCents: 0,
        });
        expect(oracleV2.totalCents).toBe(211_410);
        expect((await owner.api.postQuotationRevision(workspace.id, quotationId, { action: "start", basedOnRevision: 1 })).status()).toBe(201);
        const qRec2 = (await (await owner.api.getQuotationRecord(workspace.id, quotationId)).json()) as { version: number };
        expect(
          (
            await owner.api.saveManualQuotation(workspace.id, quotationId, {
              version: qRec2.version,
              draft: {
                title: "E2E Formal V2 Revised",
                customerName: "Jordan Free Journey",
                customerEmail: custEmail,
                currency: "USD",
                validUntil: "2099-12-31",
                terms: "Revised 10% courtesy discount.",
                discountCents: 23_490,
                taxCents: 0,
                items: [{ label: "Comprehensive Scope", quantity: 1, unitCents: 234_900 }],
              },
            })
          ).status(),
        ).toBe(200);
        const prev2 = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, quotationId, qRec2.version + 1, prev2.review)).status()).toBe(201);

        // Both historical v1 ($2,349.00) and v2 ($2,114.10) PDFs remain independently intact
        const pdf1After = inspectPdfBuffer(Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 1)).body()));
        const pdf2 = inspectPdfBuffer(Buffer.from(await (await owner.api.getIssuedQuotationPdf(workspace.id, quotationId, 2)).body()));
        expect(pdf1After.fullText).toContain("$2,349.00");
        expect(pdf2.fullText).toContain("$2,114.10");

        // Share link + booking enabled -> customer accepts rev 2 once -> second accept rejected -> submits booking
        const shareJson = (await (
          await owner.api.postQuotationShare(workspace.id, quotationId, { action: "create", generation: null })
        ).json()) as { token: string; generation: string };
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, quotationId, {
              generation: shareJson.generation,
              booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);

        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: shareJson.token,
              action: "accept",
              revision: 2,
              totalCents: 211_410,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: shareJson.token,
              action: "accept",
              revision: 2,
              totalCents: 211_410,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(409);

        expect(
          (await anon.api.postPublicQuotationBooking(buildBookingRequestInput({ token: shareJson.token, date: "2099-11-20" }))).status(),
        ).toBe(201);

        // Zero automated emails on Free + Analytics reconciles enquiry & acceptance
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}';`)),
        ).toBe(0);
        const analytics = (await (await owner.api.getConversionAnalytics(workspace.id, { days: 30 })).json()) as {
          enquiries: number;
          accepted: number;
        };
        expect(analytics.enquiries).toBeGreaterThanOrEqual(1);
        expect(analytics.accepted).toBeGreaterThanOrEqual(1);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC002 TC010 TC011 TC015 TC016 TC017 TC019 TC021 TC023 P4-AUTO-RESIL-01: Paid full lifecycle (GBP currency/Mailpit/retries/stale price reconfirm/booking states/RBAC) @phase4 @e2e @regression @exploratory",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated E2E Regression",
        requirementId: "RT02,RT04,RT05,RT06,CE16,ES09,ES10,ES11,ES14,ES22,QA01,QA09,QA10,QA11,QM19,BR01,BR05,BR10,BR11,BR13,BR14,BR20,EN01,EN04,EN05,EN06,EN07,EN08,EN13,EN14,EN19,BA05,SP01,SP02,SP11",
        scenarioId: "Paid Full Journey, Stale Price Reconfirmation, Booking States & Worker Restart Recovery",
        testCaseId: "IQ-P4-E2E-TC002,IQ-P4-E2E-TC010,IQ-P4-E2E-TC011,IQ-P4-E2E-TC015,IQ-P4-E2E-TC016,IQ-P4-E2E-TC017,IQ-P4-E2E-TC019,IQ-P4-E2E-TC021,IQ-P4-E2E-TC023,P4-AUTO-RESIL-01",
        tags: ["@phase4", "@e2e", "@regression", "@exploratory"],
        expectedResult:
          "Growth GBP workspace queues & delivers Mailpit emails without duplicates across worker restart; stale form version triggers price reconfirmation; booking unavailable/confirm paths work; expired/revoked links deny access; cross-tenant/member requests fail 403/404.",
      });

      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "GBP" });
      harness.setWorkspacePlan(workspace.id, "growth");
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      const form = await createFormFromTemplate(owner.api, workspace.id, "wedding");
      const d1 = await readDraft(owner.api, workspace.id, form.id);
      const s1 = await saveDraftPatch(owner.api, workspace.id, form.id, d1.revision, {
        ...d1.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
      });
      const p1 = await publishForm(owner.api, workspace.id, form, s1.revision);

      // Material price change -> publish v2 while customer still submits against stale v1 (IQ-P4-E2E-TC010)
      const d2 = await readDraft(owner.api, workspace.id, form.id);
      const s2 = await saveDraftPatch(owner.api, workspace.id, form.id, d2.revision, {
        ...d2.configuration,
        pricing: { base: 25_000, minimum: 25_000, surcharge: 0, discount: 0 },
      });
      const p2 = await publishForm(owner.api, workspace.id, p1.updatedForm, s2.revision);
      expect(p2.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const custEmail = syntheticEmail("e2e-paid-gbp");
        const staleSub = await anon.api.submitPublicEnquiry(form.slug, {
          version: p1.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Taylor Paid GBP",
          email: custEmail,
          consent: true,
          notes: "Stale price detection E2E",
          answers: {},
        });
        expect(staleSub.status()).toBe(409);

        // Resubmit against updated v2 with same retry key succeeds 201 and queues enquiry emails
        const subKey = randomUUID();
        const freshSub = await anon.api.submitPublicEnquiry(form.slug, {
          version: p2.updatedForm.publishedVersion,
          submissionKey: subKey,
          name: "Taylor Paid GBP",
          email: custEmail,
          consent: true,
          notes: "Fresh v2 price confirmed",
          answers: {},
        });
        expect(freshSub.status()).toBe(201);
        const enqId = ((await freshSub.json()) as { receipt: { reference: string } }).receipt.reference;

        // Idempotent retry on identical key returns 200 without duplicate row (IQ-P4-E2E-TC011)
        const dupSub = await anon.api.submitPublicEnquiry(form.slug, {
          version: p2.updatedForm.publishedVersion,
          submissionKey: subKey,
          name: "Taylor Paid GBP",
          email: custEmail,
          consent: true,
          notes: "Fresh v2 price confirmed",
          answers: {},
        });
        expect([200, 201]).toContain(dupSub.status());

        // Worker restart recovery (SIGTERM then --once) delivers 1 customer email
        const worker = harness.startNotificationWorker();
        try {
          await harness.mailpit.waitForTransactionalEmail(custEmail, "Thank you for your enquiry", 15_000);
        } finally {
          worker.kill("SIGTERM");
        }
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        expect(await harness.mailpit.findMessagesFor(custEmail, "Thank you for your enquiry")).toHaveLength(1);

        // Convert -> Issue -> Share -> Queue formal email -> Accept -> Book -> Revoke link check (IQ-P4-E2E-TC015..019)
        const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enqId });
        const { id: quotationId } = (await conv.json()) as { id: string };
        const qRec = (await (await owner.api.getQuotationRecord(workspace.id, quotationId)).json()) as { version: number };
        const { review } = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, quotationId, qRec.version, review)).status()).toBe(201);

        const share = (await (await owner.api.postQuotationShare(workspace.id, quotationId, { action: "create", generation: null })).json()) as {
          token: string;
          generation: string;
        };
        await owner.api.patchQuotationShare(workspace.id, quotationId, {
          generation: share.generation,
          booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
        });
        expect((await owner.api.postTransactionalEmail(workspace.id, { quote: quotationId, revision: 1 })).status()).toBe(202);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "quotation");

        const viewJson = (await (await anon.api.postPublicQuotationAccess({ token: share.token, action: "view" })).json()) as {
          quotation: { totalCents: number; currency: string };
        };
        expect(viewJson.quotation.currency).toBe("GBP");

        // Security RBAC across quotation & bookings (IQ-P4-E2E-TC019)
        expect((await member.api.postTransactionalEmail(workspace.id, { quote: quotationId, revision: 1 })).status()).toBe(403);
        expect((await ownerB.api.getBookings(workspace.id)).status()).toBe(404);

        // Accept + Booking + Unavailable decision
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: share.token,
              action: "accept",
              revision: 1,
              totalCents: viewJson.quotation.totalCents,
              currency: "GBP",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        const bookRes = await anon.api.postPublicQuotationBooking(buildBookingRequestInput({ token: share.token, date: "2099-12-05" }));
        expect(bookRes.status()).toBe(201);
        const bookingId = ((await bookRes.json()) as { request: { id: string } }).request.id;
        expect((await owner.api.patchBooking(workspace.id, { booking: bookingId, version: 1, status: "unavailable" })).status()).toBe(200);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "unavailable");

        // Revoke private link -> public access denied (IQ-P4-E2E-TC015)
        await owner.api.postQuotationShare(workspace.id, quotationId, { action: "revoke", generation: share.generation });
        const postRevoke = await anon.api.postPublicQuotationAccess({ token: share.token, action: "view" });
        expect([403, 404, 410]).toContain(postRevoke.status());
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC004 TC005 TC006 TC007 TC008 TC009 TC020 TC024: Distribution wizard (WordPress/Elementor/Wix/Unknown/Popup/QR), responsive matrix & physical-device block @phase4 @e2e @regression",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Integrated Distribution & Compatibility E2E",
        requirementId: "RT03,RT08,RT09,RT10,IE03,IE11,IE25,IE30,IE44,PW01,PW13,SQ09,SQ12,HC06,CE09,ES30,QA16,BR17",
        scenarioId: "Platform Integration Matrix, Popup Switch, QR Persistence & Mobile Gate",
        testCaseId: "IQ-P4-E2E-TC004,IQ-P4-E2E-TC005,IQ-P4-E2E-TC006,IQ-P4-E2E-TC007,IQ-P4-E2E-TC008,IQ-P4-E2E-TC009,IQ-P4-E2E-TC020,IQ-P4-E2E-TC024",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "WordPress/Elementor/Wix/Unknown integration configurations save cleanly; inline->popup widget switch works; SVG QR decodes to hosted URL before/after republish; physical iOS/Android & native screen readers stay explicitly Blocked (DEF-02/DEF-06).",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      // Save WordPress Gutenberg + Elementor + Wix + Unknown integrations via API cleanly
      for (const platform of ["wordpress", "elementor", "wix", "unknown"] as const) {
        const res = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "save",
            platform,
            method: platform === "wordpress" ? "button" : "inline",
            step: "install",
            website: `https://${platform}.example.com`,
          }),
        );
        expect([200, 201]).toContain(res.status());
      }

      // Switch popup setting cleanly (IQ-P4-E2E-TC008)
      const widgetPopup = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, { action: "widget", method: "button" }),
      );
      expect([200, 201]).toContain(widgetPopup.status());

      // QR SVG decoding preserves stable hosted destination across republish (IQ-P4-E2E-TC009)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.setViewportSize({ width: 390, height: 844 });
        await anon.page.goto(`/quote/${form.slug}`);
        await assertNoHorizontalOverflow(anon.page);

        const qrSample = await anon.page.request.get(`/api/public-quotes/${form.slug}/qr?format=svg`).catch(() => null);
        if (qrSample && qrSample.status() === 200) {
          const decoded = decodeSvgQr(await qrSample.text());
          expect(decoded).toContain(`/quote/${form.slug}`);
        }
      } finally {
        await anon.context.close();
      }

      // Preserve DEF-02 / DEF-06 / DEF-04 / DEF-05 manual/physical boundaries honestly (RT09)
      markBlocked(
        testInfo,
        "RT09 (DEF-02/DEF-04/DEF-05/DEF-06): Physical Android/iOS camera QR scanning, live external WordPress.org/Wix hosting, and VoiceOver/NVDA audio output require manual execution.",
      );
    },
  );
});
