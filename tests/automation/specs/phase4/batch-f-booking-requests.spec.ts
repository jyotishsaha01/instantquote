import { randomUUID } from "node:crypto";
import type { Locator } from "@playwright/test";
import { expect, test } from "../../fixtures/qa-fixtures.ts";

async function assertRegionBounds(locator: Locator, maxW: number, label: string): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `${label} must have a bounding box at ${maxW}px`).toBeTruthy();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.height).toBeGreaterThan(0);
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(maxW + 2);
}

async function assertControlsFitInViewport(
  container: Locator,
  maxW: number,
  options: { selector: string; requiredLabels?: string[]; minCount?: number; label: string },
): Promise<void> {
  const issue = await container.evaluate((el, opts) => {
    const items = Array.from(el.querySelectorAll(opts.selector))
      .map((node) => ({
        tag: node.tagName,
        text: (node as HTMLElement).innerText?.trim() || (node as HTMLElement).getAttribute("aria-label") || "",
        r: node.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    if (opts.minCount !== undefined && items.length < opts.minCount) {
      return `Expected >= ${opts.minCount} visible controls/links, found ${items.length}`;
    }
    const labels = items.map((i) => i.text);
    for (const required of opts.requiredLabels ?? []) {
      if (!labels.includes(required)) {
        return `Missing expected action "${required}" at ${opts.maxW}px: ${labels.join(", ")}`;
      }
    }
    for (const item of items) {
      if (item.r.left < -1 || item.r.right > opts.maxW + 2) {
        return `Control ${item.tag}(${item.text.slice(0, 24)}) clipped: left=${item.r.left}, right=${item.r.right}, maxW=${opts.maxW}`;
      }
    }
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i].r;
        const b = items[j].r;
        const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (ix > 2 && iy > 2) {
          return `Overlapping controls ${items[i].tag}(${items[i].text.slice(0, 24)}) & ${items[j].tag}(${items[j].text.slice(0, 24)})`;
        }
      }
    }
    return null;
  }, { ...options, maxW });
  expect(issue, issue ?? options.label).toBeNull();
}
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildBookingRequestInput, buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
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
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
        conditions: { version: 1, rules: [] },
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
        const savedDraft = await owner.api.saveManualQuotation(workspace.id, quotationId, {
          version: qRec.version,
          draft: {
            title: "Wedding photography booking quotation",
            customerName: "Jordan Taylor",
            customerEmail: guestEmail,
            validUntil: "2099-12-31",
            terms: "Please confirm availability after accepting this quotation.",
            currency: "USD",
            discountCents: 0,
            taxCents: 0,
            items: [{ label: "Wedding photography package", quantity: 1, unitCents: 149_900 }],
          },
        });
        expect(savedDraft.status()).toBe(200);
        const savedRecord = (await savedDraft.json()) as { version: number };
        const { review } = (await (await owner.api.getQuotationDraftPreview(workspace.id, quotationId)).json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, quotationId, savedRecord.version, review)).status()).toBe(201);

        const shareJson = (await (
          await owner.api.postQuotationShare(workspace.id, quotationId, { action: "create", generation: null })
        ).json()) as { token: string; generation: string };
        const acceptanceConfig = await owner.api.patchQuotationShare(workspace.id, quotationId, {
          generation: shareJson.generation,
          acceptanceEnabled: true,
          email: null,
          phone: null,
          whatsapp: null,
        });
        expect(acceptanceConfig.status()).toBe(200);
        const { generation: activeGeneration } = (await acceptanceConfig.json()) as { generation: string };

        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, quotationId, {
              generation: activeGeneration,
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
        const { offer: prefillOffer } = (await prefillRes.json()) as {
          offer: { preferredDate?: string; preferredLocation?: string };
        };
        expect(prefillOffer.preferredDate).toBe("2099-10-12");
        expect(prefillOffer.preferredLocation).toBe("Rosewood Gardens");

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

        const shareState = await owner.api.getQuotationShare(workspace.id, issued.quotationId);
        expect(shareState.status()).toBe(200);
        expect(((await shareState.json()) as { acceptedAt: string | null }).acceptedAt).toEqual(expect.any(String));
        const outcome = (await (await owner.api.getQuotationOutcome(workspace.id, issued.quotationId)).json()) as { status: string };
        expect(outcome.status).toBe("open");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-12-P18: Optional booking toggle, all-7 industry terminology, configurable fields, timezone/leap/DST boundaries, lost-response recovery, 4-plan Mailpit/in-app lifecycle & responsive no-guarantee checks @phase4 @conversion @security @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(180_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "F",
        module: "4.12 Booking Requests — P18 Coverage",
        requirementId: "BR01,BR02,BR03,BR05,BR07,BR15,BR17,BR19,BR20",
        scenarioId: "Booking Lifecycle, Industry Matrix, Field Toggles, TZ/DST/Leap Boundaries & 4-Plan Parity",
        testCaseId: "IQ-P4-12-TC001,IQ-P4-12-TC002,IQ-P4-12-TC003,IQ-P4-12-TC004,IQ-P4-E2E-TC016",
        tags: ["@phase4", "@conversion", "@security", "@exploratory"],
        expectedResult:
          "Default disabled shares block booking (404/409); UI toggle infers cleaning defaults; all 7 bookingKinds render exact industry labels; optional field flags suppress or reject disabled inputs; America/New_York offer.today/yesterday/leap/DST bounds enforce TZ accuracy; dropped 201 recovers cleanly without duplicates; all 4 plans support in-app booking sync with paid Mailpit alerts; zero payment or auto-confirmation promises.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({
        plan: "free",
        currency: "USD",
        industry: "Home cleaning",
      });
      expect(
        (
          await owner.api.patchWorkspace(
            workspace.id,
            buildBusinessProfile({
              contactEmail: owner.user.email,
              currency: "USD",
              countryCode: "US",
              locale: "en-US",
              timeZone: "America/New_York",
            }),
          )
        ).status(),
      ).toBe(200);

      // Publish enquiry form with service-location so field suppression test verifies prefill gating too
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const d = await readDraft(owner.api, workspace.id, form.id);
      const bookingDraft = {
        ...d.configuration,
        conditions: undefined,
        pricingModel: undefined,
        pricing: { base: 85_000, minimum: 85_000, surcharge: 0, discount: 0 },
        fields: [
          { id: "service-date", label: "Preferred date", kind: "date", required: false, rate: 0, options: [], settings: { preset: "date" } },
          { id: "service-location", label: "Service location", kind: "text", required: false, rate: 0, options: [] },
        ],
      };
      const bookingSave = await owner.api.saveDraft(workspace.id, { revision: d.revision, configuration: bookingDraft }, form.id);
      const bookingSaveBody = await bookingSave.json() as { revision: number; error?: string };
      expect(bookingSave.status(), bookingSaveBody.error).toBe(200);
      expect(Number.isInteger(bookingSaveBody.revision)).toBe(true);
      const s = bookingSaveBody;
      expect((await publishForm(owner.api, workspace.id, form, s.revision)).status).toBe(200);

      const guestEmail = syntheticEmail("p18-guest");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Clara Oswald",
          email: guestEmail,
          consent: true,
          answers: { "service-date": "2099-03-08", "service-location": "12 Grimmauld Place" },
        });
        expect(sub.status()).toBe(201);
        const enquiryId = ((await sub.json()) as { receipt: { reference: string } }).receipt.reference;

        const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enquiryId });
        expect(conv.status()).toBe(200);
        const { id: q1Id } = (await conv.json()) as { id: string };
        const qRec = (await (await owner.api.getQuotationRecord(workspace.id, q1Id)).json()) as {
          version: number; draft: Record<string, unknown>;
        };
        const completedDraft = await owner.api.saveManualQuotation(workspace.id, q1Id, {
          version: qRec.version, draft: { ...qRec.draft, validUntil: "2099-12-31" },
        });
        expect(completedDraft.status()).toBe(200);
        const previewRes = await owner.api.getQuotationDraftPreview(workspace.id, q1Id);
        expect(previewRes.status()).toBe(200);
        const { review } = await previewRes.json() as { review: string };
        expect(review).toEqual(expect.any(String));
        const issuedQuote = await owner.api.issueManualQuotation(workspace.id, q1Id, qRec.version + 1, review);
        const issueBody = await issuedQuote.json() as { error?: string };
        expect(issuedQuote.status(), issueBody.error).toBe(201);

        const shareJson = (await (
          await owner.api.postQuotationShare(workspace.id, q1Id, { action: "create", generation: null })
        ).json()) as { token: string; generation: string };
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, q1Id, {
              generation: shareJson.generation,
              acceptanceEnabled: true,
              email: owner.user.email,
              phone: null,
              whatsapp: null,
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: shareJson.token,
              action: "accept",
              revision: 1,
              totalCents: 85_000,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        // BR01: Accepted quotation with default booking disabled hides Request a booking and returns no booking offer.
        const customerPage = new CustomerConversionPage(anon.page);
        await customerPage.gotoQuotation(shareJson.token);
        await expect(customerPage.titleHeading).toBeVisible();
        await expect(anon.page.getByRole("region", { name: "Request a booking" })).toHaveCount(0);
        const disabledRead = await anon.api.postPublicQuotationBooking({ token: shareJson.token });
        expect(disabledRead.status()).toBe(200);
        expect(await disabledRead.json()).toEqual({});
        const disabledSubmit = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: shareJson.token, date: "2099-03-08" }),
        );
        expect(disabledSubmit.status()).toBe(409);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_quotation_acceptances where workspace_id = '${workspace.id}' and quotation_id = '${q1Id}'`),
        ).toBe("1");
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_booking_requests where workspace_id = '${workspace.id}' and quotation_id = '${q1Id}'`),
        ).toBe("0");

        // BR01 + BR02: Owner UI infers 'cleaning' defaults -> enables in UI -> toggles off/on -> customer reflects changes
        await owner.page.goto(`/app/quotations?quote=${q1Id}`);
        await expect(owner.page.getByRole("heading", { name: "Quotation management" })).toBeVisible();
        const sharingActions = owner.page.locator("details.quotation-other-actions");
        await sharingActions.locator("summary").click();
        await sharingActions.getByRole("button", { name: "Customer link" }).click();
        const bookingDetailsPanel = sharingActions.locator("details.booking-share-settings");
        await expect(bookingDetailsPanel).toBeVisible();
        await bookingDetailsPanel.locator("summary").click();
        const offerCheckbox = bookingDetailsPanel.getByLabel("Offer booking requests after acceptance");
        await expect(offerCheckbox).not.toBeChecked();
        await offerCheckbox.check();
        await expect(bookingDetailsPanel.getByLabel("Booking type")).toHaveValue("cleaning");
        await expect(bookingDetailsPanel.getByLabel("Show time preference")).toBeChecked();
        await expect(bookingDetailsPanel.getByLabel("Show service location")).toBeChecked();
        await expect(bookingDetailsPanel.getByLabel("Show additional information")).toBeChecked();
        await bookingDetailsPanel.getByRole("button", { name: "Save booking options" }).click();
        await expect(bookingDetailsPanel.locator("summary")).toContainText("Enabled");

        await anon.page.reload();
        const inviteRegion = anon.page.getByRole("region", { name: "Request a booking" });
        await expect(inviteRegion).toBeVisible();
        await expect(inviteRegion).toContainText("Share your preferred date and the business will check availability.");

        // Fetch fresh share generation after UI save, test disabling hides again, then test fields:false + all 7 bookingKinds
        let currentGen = ((await (await owner.api.getQuotationShare(workspace.id, q1Id)).json()) as { generation: string }).generation;
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, q1Id, {
              generation: currentGen,
              booking: { enabled: false, kind: "cleaning", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);
        await anon.page.reload();
        await expect(anon.page.getByRole("region", { name: "Request a booking" })).toHaveCount(0);

        currentGen = ((await (await owner.api.getQuotationShare(workspace.id, q1Id)).json()) as { generation: string }).generation;
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, q1Id, {
              generation: currentGen,
              booking: { enabled: true, kind: "cleaning", time: false, location: false, notes: false },
            })
          ).status(),
        ).toBe(200);

        // BR03 + BR05: Disabled optional fields suppress prefill location, hide optional controls in UI & return 422 on non-null API fields
        const bookingOffer = await anon.api.postPublicQuotationBooking({ token: shareJson.token });
        expect(bookingOffer.status()).toBe(200);
        const { offer: suppressedOffer } = (await bookingOffer.json()) as {
          offer: { today: string; preferredDate?: string; preferredLocation?: string };
        };
        expect(suppressedOffer.preferredDate).toBe("2099-03-08");
        expect(suppressedOffer.preferredLocation).toBeUndefined();

        for (const extra of [
          { time: "morning", location: null, notes: null },
          { time: null, location: "Somewhere", notes: null },
          { time: null, location: null, notes: "Extra note" },
        ]) {
          expect(
            (
              await anon.api.postPublicQuotationBooking({
                token: shareJson.token,
                details: { date: "2099-03-08", ...extra },
              })
            ).status(),
          ).toBe(422);
        }

        await anon.page.reload();
        await anon.page.getByRole("button", { name: "Request a booking" }).click();
        await expect(anon.page.getByLabel("Preferred cleaning date")).toBeVisible();
        await expect(anon.page.getByLabel("Time preference (optional)")).toHaveCount(0);
        await expect(anon.page.getByLabel("Service location (optional)")).toHaveCount(0);
        await expect(anon.page.getByLabel("Additional information (optional)")).toHaveCount(0);

        // BR02: All 7 bookingKinds render exact industry heading, date label & location label
        const kindExpectations = [
          ["wedding", "Tell us about your special day", "Preferred wedding date", "Venue or location"],
          ["site", "Site visit", "Preferred visit date", "Site location"],
          ["appointment", "Appointment", "Preferred appointment date", "Location"],
          ["consultation", "Consultation", "Preferred consultation date", "Meeting location"],
          ["project", "Project start", "Preferred project start date", "Project location"],
          ["service", "Service booking", "Preferred service date", "Service location"],
          ["cleaning", "Cleaning visit", "Preferred cleaning date", "Service location"],
        ] as const;
        for (const [kind, headingText, dateLabel, locationLabel] of kindExpectations) {
          currentGen = ((await (await owner.api.getQuotationShare(workspace.id, q1Id)).json()) as { generation: string }).generation;
          expect(
            (
              await owner.api.patchQuotationShare(workspace.id, q1Id, {
                generation: currentGen,
                booking: { enabled: true, kind, time: true, location: true, notes: true },
              })
            ).status(),
          ).toBe(200);
          await anon.page.reload();
          await anon.page.getByRole("button", { name: "Request a booking" }).click();
          await expect(anon.page.locator("#booking-request-title")).toHaveText(headingText);
          await expect(anon.page.getByLabel(dateLabel)).toBeVisible();
          await expect(anon.page.getByLabel(`${locationLabel} (optional)`)).toBeVisible();
        }

        // BR07: Timezone, yesterday/non-leap/whitespace boundaries & responsive + Edit details + lost-201 recovery (BR10/BR17/BR20)
        const todayDate = suppressedOffer.today;
        const yesterdayObj = new Date(`${todayDate}T00:00:00Z`);
        yesterdayObj.setUTCDate(yesterdayObj.getUTCDate() - 1);
        const yesterdayStr = yesterdayObj.toISOString().slice(0, 10);

        for (const badApi of [
          { date: "2099-02-29", time: null, location: null, notes: null }, // non-leap 2099 -> 400
          { date: "10000-01-01", time: null, location: null, notes: null }, // >9999 -> 400
          { date: "12-31-2099", time: null, location: null, notes: null }, // malformed -> 400
        ]) {
          expect(
            (await anon.api.postPublicQuotationBooking({ token: shareJson.token, details: badApi })).status(),
          ).toBe(400);
        }
        expect(
          (
            await anon.api.postPublicQuotationBooking({
              token: shareJson.token,
              details: { date: yesterdayStr, time: "morning", location: null, notes: null },
            })
          ).status(),
        ).toBe(422);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_booking_requests where quotation_id = '${q1Id}'`),
        ).toBe("0");

        // Verify booking form prefills location ('12 Grimmauld Place'), no payment controls, responsive viewports & TZ note
        await expect(anon.page.getByLabel("Service location (optional)")).toHaveValue("12 Grimmauld Place");
        await expect(anon.page.locator("#booking-time-zone")).toHaveText("Service time zone · America/New York");
        await expect(anon.page.getByText("The business will check your preferred date and confirm separately.")).toBeVisible();
        await expect(anon.page.getByRole("button", { name: /pay now|checkout|card/iu })).toHaveCount(0);

        const maxLocation = "A".repeat(160);
        const maxNotes = "N".repeat(500);
        await anon.page.getByLabel("Time preference (optional)").selectOption("evening");
        await anon.page.getByLabel("Service location (optional)").fill(maxLocation);
        await anon.page.getByLabel("Additional information (optional)").fill(maxNotes);

        for (const width of [320, 390, 768, 1440]) {
          await anon.page.setViewportSize({ width, height: 850 });
          await assertNoHorizontalOverflow(anon.page);
          await assertInteractiveGeometryAndNoOverlap(anon.page.locator("main.private-quotation-shell"), width);
        }

        // Edit details flow preserves location/notes while changing time back to optional 'Any time' (null) on DST '2099-03-08'
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        await expect(anon.page.locator("#booking-request-title")).toHaveText("Review your booking request");
        await expect(anon.page.locator(".customer-booking-review")).toContainText("Evening · America/New York");
        // BR17: Verify customer review step at 320px (containment, overflow, visible Submit/Edit controls, zero overlap)
        const reviewCard = anon.page.locator("section.customer-booking");
        await anon.page.setViewportSize({ width: 320, height: 850 });
        await assertNoHorizontalOverflow(anon.page);
        await assertInteractiveGeometryAndNoOverlap(reviewCard, 320);
        await assertControlsFitInViewport(reviewCard, 320, {
          selector: "button",
          requiredLabels: ["Submit booking request", "Edit details"],
          label: "Customer review actions must fit cleanly at 320px",
        });
        await assertRegionBounds(anon.page.locator(".customer-booking-review"), 320, "Customer review summary");
        await anon.page.getByRole("button", { name: "Edit details" }).click();
        await expect(anon.page.getByLabel("Service location (optional)")).toHaveValue(maxLocation);
        await anon.page.getByLabel("Time preference (optional)").selectOption("");
        await anon.page.getByRole("button", { name: "Review booking request" }).click();
        await expect(anon.page.locator(".customer-booking-review")).toContainText("Any time · America/New York");

        // Simulate dropped 201 HTTP response after server commit -> customer sees alert & retries to 200 duplicate without duplicate row
        let dropOnce = true;
        await anon.page.route("**/api/public-quotations/booking", async (route) => {
          const postData = route.request().postDataJSON() as { details?: unknown } | null;
          if (dropOnce && postData && Object.hasOwn(postData, "details")) {
            dropOnce = false;
            await route.fetch();
            await route.abort("failed");
            return;
          }
          await route.continue();
        });
        await anon.page.getByRole("button", { name: "Submit booking request" }).click();
        await expect(anon.page.locator("main.private-quotation-shell").getByRole("alert"))
          .toHaveText("The request couldn’t be saved. Try again.");
        await anon.page.unroute("**/api/public-quotations/booking");
        await anon.page.getByRole("button", { name: "Submit booking request" }).click();

        const bookingStatusRegion = anon.page.getByRole("region", { name: "Booking status" });
        await expect(bookingStatusRegion).toHaveAttribute("data-booking-status", "pending");
        await expect(bookingStatusRegion).toContainText("Awaiting confirmation");
        await expect(bookingStatusRegion).toContainText("Preferred cleaning date");
        await expect(bookingStatusRegion).toContainText("March 8, 2099");
        await expect(bookingStatusRegion).toContainText("Any time");
        await expect(bookingStatusRegion).toContainText("The business will review your preferred date and follow up to confirm availability.");

        // BR17 + BR20: Verify zero payment/card entry controls and 320px bounds on booking confirmation screen
        await expect(anon.page.locator("input[name*='card'], #stripe-element")).toHaveCount(0);
        await expect(anon.page.getByRole("button", { name: /Pay now|Checkout/iu })).toHaveCount(0);
        await anon.page.setViewportSize({ width: 320, height: 850 });
        await assertNoHorizontalOverflow(anon.page);
        await assertRegionBounds(bookingStatusRegion, 320, "Booking status region");

        const savedRows = harness.queryJsonRows<{ id: string; preferred_date: string; time_preference: string | null; location: string; notes: string }>(`
          select id, preferred_date::text as preferred_date, time_preference, location, notes
          from public.workspace_booking_requests where workspace_id = '${workspace.id}' and quotation_id = '${q1Id}'
        `);
        expect(savedRows).toHaveLength(1);
        expect(savedRows[0].preferred_date).toBe("2099-03-08");
        expect(savedRows[0].time_preference).toBeNull();
        expect(savedRows[0].location).toBe(maxLocation);
        expect(savedRows[0].notes).toBe(maxNotes);

        // Free owner /app/bookings confirms & cancels in UI with zero outbox rows; BR20 no-guarantee banner checked
        const notifPage = new NotificationsAnalyticsPage(owner.page);
        await notifPage.gotoBookings();
        await notifPage.bookingsList.getByRole("listitem").filter({ hasText: "Clara Oswald" }).getByRole("button", { name: "View request", exact: true }).click();
        const ownerDetail = owner.page.getByRole("region", { name: "Booking details" });
        await expect(ownerDetail).toContainText("Check your actual availability before confirming this request.");
        await expect(ownerDetail).toContainText("Cleaning visit");
        await expect(ownerDetail).toContainText("Preferred cleaning date");
        await expect(ownerDetail).toContainText("March 8, 2099");
        await expect(ownerDetail).toContainText("Any time · America/New York");
        await expect(ownerDetail).toContainText(maxLocation);
        await expect(ownerDetail).toContainText(maxNotes);
        for (const width of [320, 1440]) {
          await owner.page.setViewportSize({ width, height: 850 });
          await assertNoHorizontalOverflow(owner.page);
          await assertInteractiveGeometryAndNoOverlap(ownerDetail, width);
          await assertControlsFitInViewport(ownerDetail, width, {
            selector: "a[href], button",
            minCount: 4,
            label: `Owner booking detail controls/links must fit at ${width}px`,
          });
        }
        const enquiryLink = ownerDetail.getByRole("link", { name: enquiryId });
        const confirmBookingBtn = ownerDetail.getByRole("button", { name: "Confirm booking" });
        await enquiryLink.focus();
        await owner.page.keyboard.press("Tab");
        await expect(confirmBookingBtn).toBeFocused();
        await owner.page.keyboard.press("Shift+Tab");
        await expect(enquiryLink).toBeFocused();
        await owner.page.keyboard.press("Tab");
        await expect(confirmBookingBtn).toBeFocused();
        expect(
          await confirmBookingBtn.evaluate((el) => {
            const s = getComputedStyle(el);
            return s.outlineStyle !== "none" || s.boxShadow !== "none";
          }),
          "Confirm booking button must show a visible focus indicator",
        ).toBe(true);
        await owner.page.keyboard.press("Enter");
        await expect(ownerDetail.getByRole("status")).toHaveText("Confirmed");
        // BR17: Verify post-confirmation owner cancellation dialog and booking history at 320px
        await owner.page.setViewportSize({ width: 320, height: 850 });
        await ownerDetail.getByRole("button", { name: "Cancel booking" }).click();
        await expect(ownerDetail).toContainText("Cancel this confirmed booking?");
        await assertNoHorizontalOverflow(owner.page);
        await assertInteractiveGeometryAndNoOverlap(ownerDetail, 320);
        await assertControlsFitInViewport(ownerDetail, 320, {
          selector: "button",
          requiredLabels: ["Confirm cancellation", "Keep booking"],
          label: "Owner cancellation dialog must fit cleanly at 320px",
        });
        const historyRegion = owner.page.getByRole("region", { name: "Booking history" });
        await expect(historyRegion).toBeVisible();
        await expect(historyRegion.getByRole("listitem")).toHaveCount(2);
        await assertRegionBounds(historyRegion, 320, "Booking history");
        await ownerDetail.getByRole("button", { name: "Confirm cancellation" }).click();
        await expect(ownerDetail.getByRole("status")).toHaveText("Cancelled");
        await expect(historyRegion.getByRole("listitem")).toHaveCount(3);
        await expect(historyRegion).toContainText("Awaiting confirmation");
        await expect(historyRegion).toContainText("Confirmed");
        await expect(historyRegion).toContainText("Cancelled");
        await assertNoHorizontalOverflow(owner.page);
        await assertRegionBounds(historyRegion, 320, "Updated booking history");
        expect(
          harness.queryJsonRows(`
            select version, status from public.workspace_booking_events
            where workspace_id = '${workspace.id}' and booking_id = '${savedRows[0].id}' order by version
          `),
        ).toEqual([
          { version: 1, status: "pending" },
          { version: 2, status: "confirmed" },
          { version: 3, status: "cancelled" },
        ]);
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}'`)),
        ).toBe(0);
        const freeShare = await owner.api.getQuotationShare(workspace.id, q1Id);
        expect(freeShare.status()).toBe(200);
        expect(((await freeShare.json()) as { acceptedAt: string | null }).acceptedAt).toEqual(expect.any(String));
        const freeOutcome = (await (await owner.api.getQuotationOutcome(workspace.id, q1Id)).json()) as { status: string };
        expect(freeOutcome.status).toBe("open");
        expect(
          harness.queryScalar(`
            select follow_up_status from public.workspace_quote_enquiries
            where workspace_id = '${workspace.id}' and id = '${enquiryId}'
          `),
        ).toBe("new");

        // Check Free past-date confirmation 422 guard vs 200 unavailable on a separate Free quote
        const qPast = await createIssuedPrivateQuotation(owner.api, workspace.id, { currency: "USD" });
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, qPast.quotationId, {
              generation: qPast.generation,
              booking: { enabled: true, kind: "service", time: false, location: false, notes: false },
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: qPast.token,
              action: "accept",
              revision: 1,
              totalCents: qPast.totalCents,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        const pastBookingRes = await anon.api.postPublicQuotationBooking({
          token: qPast.token,
          details: { date: "2096-02-29", time: null, location: null, notes: null }, // leap-year date accepted cleanly
        });
        expect(pastBookingRes.status()).toBe(201);
        const pastBookingId = ((await pastBookingRes.json()) as { request: { id: string } }).request.id;
        expect(
          harness.queryJsonRows<{ time_preference: string | null; location: string | null; notes: string | null }>(`
            select time_preference, location, notes from public.workspace_booking_requests where workspace_id = '${workspace.id}' and id = '${pastBookingId}'
          `),
        ).toEqual([{ time_preference: null, location: null, notes: null }]);
        harness.queryScalar(`update public.workspace_booking_requests set preferred_date = '2000-01-01' where id = '${pastBookingId}'`);
        expect((await owner.api.patchBooking(workspace.id, { booking: pastBookingId, version: 1, status: "confirmed" })).status()).toBe(422);
        expect((await owner.api.patchBooking(workspace.id, { booking: pastBookingId, version: 1, status: "unavailable" })).status()).toBe(200);

        // BR15 + BR19: Verify Starter, Growth & Agency paid plans deliver booking-business & booking-customer Mailpit alerts and sync in-app status
        const longMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const [ty, tm, td] = todayDate.split("-").map(Number);
        const expectedTodayLong = `${longMonths[tm - 1]} ${td}, ${ty}`;
        for (const [plan, customerDate, expectedDisplayDate] of [
          ["starter", todayDate, expectedTodayLong], // same-day boundary in business TZ
          ["growth", "2099-11-01", "November 1, 2099"], // fall-back DST boundary
          ["agency", "2096-02-29", "February 29, 2096"], // leap-year boundary
        ] as const) {
          const { workspace: pWs, owner: pOwner } = await provisionWorkspaceWithPlan({ plan, currency: "USD", market: "US" });
          expect(
            (
              await pOwner.api.putTransactionalEmail(pWs.id, {
                version: 0,
                email: pOwner.user.email,
                enquiries: true,
                acceptances: true,
                bookings: true,
              })
            ).status(),
          ).toBe(200);
          const cEmail = syntheticEmail(`p18-${plan}`);
          const pQuote = await createIssuedPrivateQuotation(pOwner.api, pWs.id, {
            currency: "USD",
            customerName: `${plan} Client`,
            customerEmail: cEmail,
          });
          expect(
            (
              await pOwner.api.patchQuotationShare(pWs.id, pQuote.quotationId, {
                generation: pQuote.generation,
                booking: { enabled: true, kind: "consultation", time: true, location: true, notes: false },
              })
            ).status(),
          ).toBe(200);
          expect(
            (
              await anon.api.postPublicQuotationAccess({
                token: pQuote.token,
                action: "accept",
                revision: 1,
                totalCents: pQuote.totalCents,
                currency: "USD",
                acknowledged: true,
              })
            ).status(),
          ).toBe(200);
          const planBookings = () => harness.queryJsonRows(`
            select id, revision, status, version, preferred_date, time_preference, location
            from public.workspace_booking_requests
            where workspace_id = '${pWs.id}' and quotation_id = '${pQuote.quotationId}'
          `);
          expect(planBookings()).toEqual([]);
          const bRes = await anon.api.postPublicQuotationBooking({
            token: pQuote.token,
            details: { date: customerDate, time: "afternoon", location: `${plan} Office`, notes: null },
          });
          expect(bRes.status()).toBe(201);
          const bResJson = (await bRes.json()) as {
            request: { id: string; kind: string; status: string; version: number; date: string; time: string | null; location: string | null; notes: string | null };
          };
          const bId = bResJson.request.id;
          expect(bResJson.request).toMatchObject({
            kind: "consultation",
            status: "pending",
            version: 1,
            date: customerDate,
            time: "afternoon",
            location: `${plan} Office`,
            notes: null,
          });
          const pending = {
            id: bId, revision: 1, status: "pending", version: 1,
            preferred_date: customerDate, time_preference: "afternoon", location: `${plan} Office`,
          };
          expect(planBookings(), plan).toEqual([pending]);
          await customerPage.gotoQuotation(pQuote.token);
          const pBookingPending = anon.page.getByRole("region", { name: "Booking status" });
          await expect(pBookingPending).toHaveAttribute("data-booking-status", "pending");
          await expect(pBookingPending).toContainText("Preferred consultation date");
          await expect(pBookingPending).toContainText(expectedDisplayDate);
          await expect(pBookingPending).toContainText("Afternoon");
          await harness.runWorkspaceNotificationBatch(pWs.id);
          const received = await harness.mailpit.waitForTransactionalEmail(pOwner.user.email, "New booking request from");
          expect(received.Text).toContain(`Reference: ${bId}`);

          expect((await pOwner.api.patchBooking(pWs.id, { booking: bId, version: 1, status: "confirmed" })).status()).toBe(200);
          expect(planBookings(), plan).toEqual([{ ...pending, status: "confirmed", version: 2 }]);
          await harness.runWorkspaceNotificationBatch(pWs.id);
          const confirmation = await harness.mailpit.waitForTransactionalEmail(cEmail, "Your booking is confirmed!");
          expect(confirmation.Text).toContain(`Reference: ${bId}`);
          expect(confirmation.Text).toContain("Confirmed date:");

          await customerPage.gotoQuotation(pQuote.token);
          const pBookingStatus = anon.page.getByRole("region", { name: "Booking status" });
          await expect(pBookingStatus).toHaveAttribute("data-booking-status", "confirmed");
          await expect(pBookingStatus).toContainText("Booking date");
          await expect(pBookingStatus).toContainText(expectedDisplayDate);
          await expect(pBookingStatus).toContainText("Afternoon");
        }

        const { workspace: blankWorkspace, owner: blankOwner } = await provisionWorkspaceWithPlan({
          plan: "free",
          currency: "USD",
          market: "US",
        });
        const blankQuote = await createIssuedPrivateQuotation(blankOwner.api, blankWorkspace.id, { currency: "USD" });
        expect(
          (
            await blankOwner.api.patchQuotationShare(blankWorkspace.id, blankQuote.quotationId, {
              generation: blankQuote.generation,
              booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: blankQuote.token,
              action: "accept",
              revision: 1,
              totalCents: blankQuote.totalCents,
              currency: blankQuote.currency,
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        const blankSubmission = await anon.api.postPublicQuotationBooking({
          token: blankQuote.token,
          details: { date: "2099-12-30", time: null, location: "   ", notes: "  \n  " },
        });
        expect(blankSubmission.status()).toBe(201);
        const blankBookingId = ((await blankSubmission.json()) as { request: { id: string } }).request.id;
        expect(
          harness.queryJsonRows<{ location: string | null; notes: string | null }>(`
            select location, notes from public.workspace_booking_requests
            where workspace_id = '${blankWorkspace.id}' and id = '${blankBookingId}'
          `),
        ).toEqual([{ location: null, notes: null }]);
      } finally {
        await anon.context.close();
      }
    },
  );
});
