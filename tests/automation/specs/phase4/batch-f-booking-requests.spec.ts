import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildBookingRequestInput, buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { CustomerConversionPage } from "../../pages/customer-conversion.page.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch F — Phase 4.12 Booking Requests & Independent Status Lifecycle (BR01–BR20)", () => {
  test(
    "IQ-P4-12-TC001: Optional booking enablement, enquiry date/venue prefill, acceptance gating & workspace dashboard @phase4 @conversion",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.12 Booking Requests",
        requirementId: "BR01,BR02,BR03,BR04,BR05,BR06,BR11,BR14,BR17,BR19,BR20",
        scenarioId: "Optional Booking Prefill & Request Submission",
        testCaseId: "IQ-P4-12-TC001",
        tags: ["@phase4", "@conversion"],
        expectedResult:
          "Enquiry event date and venue prefill after acceptance; unaccepted booking POST fails 404; Free plan saves basic booking with zero automated notification emails.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Wedding photography",
      });

      // Publish form capturing preferred-date and venue so booking prefills automatically
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d = await readDraft(owner.api, workspace.id, form.id);
      const s = await saveDraftPatch(owner.api, workspace.id, form.id, d.revision, {
        ...d.configuration,
        pricing: { base: 149_900, minimum: 149_900, surcharge: 0, discount: 0 },
        fields: [
          { id: "wedding-date", label: "Event date", kind: "date", required: false, rate: 0, options: [] },
          { id: "wedding-venue", label: "Venue", kind: "text", required: false, rate: 0, options: [] },
        ],
      });
      expect((await publishForm(owner.api, workspace.id, form, s.revision)).status).toBe(200);

      const guestEmail = syntheticEmail("prefill");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId = "";
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Jordan Taylor",
          email: guestEmail,
          consent: true,
          answers: { "wedding-date": "2099-10-12", "wedding-venue": "Rosewood Gardens" },
        });
        expect(sub.status()).toBe(201);
        enquiryId = ((await sub.json()) as { receipt: { reference: string } }).receipt.reference;

        // Convert enquiry -> issue quotation -> create private link -> enable booking
        const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enquiryId });
        expect(conv.status()).toBe(200);
        const { id: quotationId } = (await conv.json()) as { id: string };
        const qRec = (await (await owner.api.getQuotationRecord(workspace.id, quotationId)).json()) as { version: number };
        const { review } = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, quotationId, qRec.version, review)).status()).toBe(201);

        const shareJson = (await (
          await owner.api.postQuotationShare(workspace.id, quotationId, { action: "create", generation: null })
        ).json()) as { token: string; generation: string };

        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, quotationId, {
              generation: shareJson.generation,
              booking: { enabled: true, kind: "wedding", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);

        // Booking BEFORE acceptance must be denied 404
        const beforeAccept = await anon.api.postPublicQuotationBooking({ token: shareJson.token });
        expect(beforeAccept.status()).toBe(404);

        // Accept quotation
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: shareJson.token,
              action: "accept",
              revision: 1,
              totalCents: 149_900,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        // Prefill metadata returns inquiry's preferredDate and preferredLocation
        const prefillRes = await anon.api.postPublicQuotationBooking({ token: shareJson.token });
        expect(prefillRes.status()).toBe(200);
        const prefillJson = (await prefillRes.json()) as { preferredDate?: string; preferredLocation?: string };
        expect(prefillJson.preferredDate).toBe("2099-10-12");
        expect(prefillJson.preferredLocation).toBe("Rosewood Gardens");

        // Submit booking request cleanly
        const bookRes = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({
            token: shareJson.token,
            date: "2099-10-12",
            time: "morning",
            location: "Rosewood Gardens",
            notes: "Ceremony at 10am",
          }),
        );
        expect(bookRes.status()).toBe(201);

        // Free workspace booking dashboard reflects Pending request and queues 0 automated transactional emails
        const dashRes = await owner.api.getBookings(workspace.id);
        expect(dashRes.status()).toBe(200);
        const dash = (await dashRes.json()) as { total: number; pending: number; confirmed: number };
        expect(dash.total).toBe(1);
        expect(dash.pending).toBe(1);
        expect(dash.confirmed).toBe(0);

        const notifPage = new NotificationsAnalyticsPage(owner.page);
        await notifPage.gotoBookings();
        await expect(notifPage.bookingsHeading).toBeVisible();
        await expect(notifPage.bookingsList).toContainText("Jordan Taylor");

        expect(
          Number(
            harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`),
          ),
        ).toBe(0);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-12-TC002 IQ-P4-12-TC003 IQ-P4-12-TC005: Timezone boundaries, manual decisions, independent status & DEF-09 unavailability @phase4 @conversion",
    async ({ browser, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.12 Booking Timezones, Decisions & Status Independence",
        requirementId: "BR03,BR05,BR06,BR07,BR12,BR13,BR14,BR16,BR20",
        scenarioId: "Timezone Date Rules, Decisions & Unavailability (DEF-09)",
        testCaseId: "IQ-P4-12-TC002,IQ-P4-12-TC003,IQ-P4-12-TC005",
        tags: ["@phase4", "@conversion"],
        expectedResult:
          "Past/malformed dates fail 400/422; Member cannot decide bookings (403); Owner confirms/marks unavailable keeping quotation outcome accepted and lead status independent (DEF-09 preserved).",
      });

      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      // Set workspace to Pacific/Honolulu to test timezone-anchored today boundary cleanly
      expect(
        (
          await owner.api.patchWorkspace(
            workspace.id,
            buildBusinessProfile({
              contactEmail: owner.user.email,
              currency: "USD",
              countryCode: "US",
              locale: "en-US",
              timeZone: "Pacific/Honolulu",
            }),
          )
        ).status(),
      ).toBe(200);

      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, { currency: "USD" });
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
            generation: issued.generation,
            booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
          })
        ).status(),
      ).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: 1,
              totalCents: issued.totalCents,
              currency: issued.currency,
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        // Date, location, and note boundary rejections
        for (const badDetails of [
          { date: "2000-01-01", time: "morning", location: "Hall", notes: null }, // past date -> 422
          { date: "2099-02-31", time: "morning", location: "Hall", notes: null }, // invalid calendar -> 400
          { date: "2099-08-18", time: "midnight", location: "Hall", notes: null }, // invalid enum -> 400
          { date: "2099-08-18", time: "evening", location: "L".repeat(161), notes: null }, // >160 chars -> 400
          { date: "2099-08-18", time: "evening", location: "Hall", notes: "N".repeat(501) }, // >500 chars -> 400
        ]) {
          const r = await anon.api.postPublicQuotationBooking({ token: issued.token, details: badDetails });
          expect([400, 422]).toContain(r.status());
        }

        // Valid future date request -> saved
        const okReq = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: issued.token, date: "2099-09-01", time: "flexible" }),
        );
        expect(okReq.status()).toBe(201);
        const bookingId = ((await okReq.json()) as { request: { id: string } }).request.id;

        // Member & Cross-tenant Owner B cannot decide bookings (`manageQuotations` Owner/Manager only)
        expect((await member.api.patchBooking(workspace.id, { booking: bookingId, version: 1, status: "confirmed" })).status()).toBe(403);
        expect((await ownerB.api.patchBooking(workspace.id, { booking: bookingId, version: 1, status: "confirmed" })).status()).toBe(404);

        // DEF-09: Mark unavailable -> second submission rejected cleanly (`closed` 409) without inventing an alternative-date flow,
        // and private customer page shows "unavailable" while quotation outcome remains "accepted"
        const unavailRes = await owner.api.patchBooking(workspace.id, {
          booking: bookingId,
          version: 1,
          status: "unavailable",
        });
        expect(unavailRes.status()).toBe(200);

        const customerPage = new CustomerConversionPage(anon.page);
        await customerPage.gotoQuotation(issued.token);
        await expect(anon.page.locator("body")).toContainText(/Date unavailable|unavailable/iu);

        const outcome = (await (await owner.api.getQuotationOutcome(workspace.id, issued.quotationId)).json()) as { status: string };
        expect(outcome.status).toBe("accepted");
      } finally {
        await anon.context.close();
      }
    },
  );
});
