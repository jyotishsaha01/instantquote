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
import { buildBookingRequestInput, buildBusinessProfile, buildManualQuotationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { observeSubmission } from "../../helpers/submission-observation.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";
import { formatMoney } from "../../../../src/domain/currency.ts";

test.describe("Batch G — Phase 4.13 Transactional Email Notifications & Templates (EN01–EN20)", () => {
  test(
    "IQ-P4-13-TC001: Paid vs Free enquiry notification queueing, branded customer/business Mailpit HTML & plain text, and Free essential auth isolation @phase4 @email @e2e",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN01,EN02,EN03,EN09,EN10,EN11,EN19,EN20",
        scenarioId: "Paid enquiry email and Free account recovery and manual sharing",
        testCaseId: "IQ-P4-13-TC001,IQ-P4-13-TC007,IQ-P4-E2E-TC018",
        tags: ["@phase4", "@email", "@e2e"],
        expectedResult:
          "Growth delivers customer and business receipts through local Mailpit. Free saves enquiries without automated mail, retains the manual email handoff and receives a working account recovery link.",
      });

      const { workspace: growthWs, owner: growthOwner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD", market: "US" });
      const { workspace: freeWs, owner: freeOwner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD", market: "US" });

      // Configure verified Reply-To preferences on paid Growth workspace
      const initialPrefsRes = await growthOwner.api.getTransactionalEmail(growthWs.id);
      expect(initialPrefsRes.status()).toBe(200);
      const initialPrefs = (await initialPrefsRes.json()) as {
        email: string;
        verifiedAccountEmail: string;
        verified: boolean;
        version: number;
      };
      expect(initialPrefs.verifiedAccountEmail.toLowerCase()).toBe(growthOwner.user.email.toLowerCase());

      const savePrefsRes = await growthOwner.api.putTransactionalEmail(growthWs.id, {
        email: growthOwner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: initialPrefs.version,
      });
      expect(savePrefsRes.status()).toBe(200);

      // Publish hosted form on Growth and submit anonymous enquiry
      const growthForm = await createFormFromTemplate(growthOwner.api, growthWs.id, "TPL-EVT-002");
      const growthDraft = await readDraft(growthOwner.api, growthWs.id, growthForm.id);
      const savedGrowthDraft = await saveDraftPatch(growthOwner.api, growthWs.id, growthForm.id, growthDraft.revision, {
        ...growthDraft.configuration,
        title: "Wedding photography enquiry",
        currencyOverride: "USD",
        fields: [], conditions: undefined,
        pricing: { base: 12_500, minimum: 0, surcharge: 0, discount: 0 },
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, deposit: 0, tip: null, taxes: [], rules: [] },
        experience: { layout: "single", summary: "breakdown", contactMethod: "either", askNotes: true },
      });
      const growthPub = await publishForm(growthOwner.api, growthWs.id, growthForm, savedGrowthDraft.revision);
      expect(growthPub.status).toBe(200);

      const customerEmail = syntheticEmail("iq-p4-13-enq-cust");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const submitGrowth = await anon.api.submitPublicEnquiry(growthForm.slug, {
          version: growthPub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Morgan Hayes",
          email: customerEmail,
          consent: true,
          notes: "Enquiry transactional email verification",
          answers: {},
        });
        expect(submitGrowth.status()).toBe(201);
        const growthEnq = (await submitGrowth.json()) as { receipt: { reference: string; currency: string; totalCents: number } };
        expect(growthEnq.receipt).toMatchObject({ totalCents: 12_500, currency: "USD" });
        const enquiryJobs = (reference = growthEnq.receipt.reference) => harness.queryJsonRows(`
          select kind, state from public.workspace_transactional_email_outbox
          where workspace_id = '${growthWs.id}' and record_id = '${reference}' order by kind
        `);
        expect(enquiryJobs()).toEqual([
          { kind: "enquiry-business", state: "queued" }, { kind: "enquiry-customer", state: "queued" },
        ]);

        // Worker processes outbox into local Mailpit
        await harness.runWorkspaceNotificationBatch(growthWs.id);

        const custMail = await harness.mailpit.waitForTransactionalEmail(customerEmail, "Thank you for your enquiry");
        expect(custMail.Text).toContain("Morgan Hayes");
        expect(custMail.Text).toContain("Powered by InstantQuote");
        expect(custMail.HTML).toContain("<!doctype html>");
        expect(custMail.HTML).toContain("Thank you for considering us");
        expect(custMail.Text.replaceAll("\u00a0", " ")).toContain("Estimated amount: USD 125.00");
        expect(custMail.ReplyTo?.map((recipient) => recipient.Address.toLowerCase())).toEqual([growthOwner.user.email.toLowerCase()]);

        const bizMail = await harness.mailpit.waitForTransactionalEmail(
          growthOwner.user.email,
          "New enquiry from Morgan Hayes",
        );
        expect(bizMail.Text).toContain(`/app/leads?reference=${growthEnq.receipt.reference}`);
        expect(bizMail.HTML).toContain("Review the customer");
        expect(enquiryJobs()).toEqual([
          { kind: "enquiry-business", state: "captured" }, { kind: "enquiry-customer", state: "captured" },
        ]);
        const activePrefs = await growthOwner.api.getTransactionalEmail(growthWs.id);
        expect(activePrefs.status()).toBe(200);
        const { version } = await activePrefs.json() as { version: number };
        const disableBusiness = await growthOwner.api.putTransactionalEmail(growthWs.id, {
          email: growthOwner.user.email, enquiries: false, acceptances: true, bookings: true, version,
        });
        expect(disableBusiness.status()).toBe(200);
        const contactCases = [
          { name: "Phone contact only", phone: "+15550101501", email: undefined, jobs: [] },
          {
            name: "Customer email only", email: syntheticEmail("paid-preference"), phone: undefined,
            jobs: [{ kind: "enquiry-customer", state: "queued" }],
          },
        ] as const;
        for (const { jobs, ...contact } of contactCases) {
          const res = await anon.api.submitPublicEnquiry(growthForm.slug, {
            ...contact, version: growthPub.updatedForm.publishedVersion, submissionKey: randomUUID(), consent: true, answers: {},
          });
          expect(res.status()).toBe(201);
          const { receipt } = await res.json() as { receipt: { reference: string; totalCents: number } };
          expect(receipt.totalCents).toBe(12_500);
          expect(harness.queryJsonRows(`
            select total_cents, customer_email, customer_phone from public.workspace_quote_enquiries
            where workspace_id = '${growthWs.id}' and id = '${receipt.reference}'
          `)).toEqual([{ total_cents: 12_500, customer_email: contact.email ?? null, customer_phone: contact.phone ?? null }]);
          expect(enquiryJobs(receipt.reference)).toEqual(jobs);
        }

        // Free workspace: transactional API returns 403 and public enquiry creates 0 outbox jobs
        const freePrefsRes = await freeOwner.api.getTransactionalEmail(freeWs.id);
        expect(freePrefsRes.status()).toBe(403);

        const freeForm = await createFormFromTemplate(freeOwner.api, freeWs.id, "cleaning");
        const freeDraft = await readDraft(freeOwner.api, freeWs.id, freeForm.id);
        const savedFreeDraft = await saveDraftPatch(freeOwner.api, freeWs.id, freeForm.id, freeDraft.revision, {
          ...freeDraft.configuration,
          title: "Cleaning estimate",
          currencyOverride: "USD",
          fields: [], conditions: undefined, pricingModel: undefined,
          pricing: { base: 7500, minimum: 0, surcharge: 0, discount: 0 },
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        });
        const freePub = await publishForm(freeOwner.api, freeWs.id, freeForm, savedFreeDraft.revision);
        expect(freePub.status).toBe(200);

        const freeCustomerEmail = syntheticEmail("iq-p4-13-free-cust");
        const submitFree = await anon.api.submitPublicEnquiry(freeForm.slug, {
          version: freePub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Taylor Free",
          email: freeCustomerEmail,
          consent: true,
          notes: "Free plan should remain manual-only",
          answers: {},
        });
        expect(submitFree.status()).toBe(201);
        const { receipt: freeReceipt } = await submitFree.json() as { receipt: { reference: string; totalCents: number; currency: string } };
        expect(freeReceipt).toMatchObject({ totalCents: 7500, currency: "USD" });
        expect(harness.queryJsonRows(`
          select total_cents, currency from public.workspace_quote_enquiries
          where workspace_id = '${freeWs.id}' and form_id = '${freeForm.id}' and id = '${freeReceipt.reference}'
        `)).toEqual([{ total_cents: 7500, currency: "USD" }]);
        await harness.runWorkspaceNotificationBatch(freeWs.id);

        const freeOutboxCount = Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${freeWs.id}';`,
          ),
        );
        expect(freeOutboxCount).toBe(0);
        expect(await harness.mailpit.findMessagesFor(freeCustomerEmail)).toHaveLength(0);

        const sharePage = new WebsiteIntegrationPage(freeOwner.page);
        await sharePage.goto({ form: freeForm.id, share: true });
        const sharePanel = freeOwner.page.getByRole("tabpanel", { name: "Share link", exact: true });
        const emailLink = sharePanel.getByRole("link", { name: "Email", exact: true });
        const shareHref = await emailLink.getAttribute("href");
        expect(shareHref).toMatch(/^mailto:/u);
        const mail = new URL(shareHref!);
        expect(mail.searchParams.get("subject")).toBe("Cleaning estimate");
        const sharedUrl = new URL(`/quote/${freeForm.slug}?via=shared`, qaEnv.baseURL);
        expect(mail.searchParams.get("body")?.split("\r\n").at(-1)).toBe(sharedUrl.href);
        await emailLink.evaluate((element) => element.addEventListener("click", (event) => event.preventDefault(), { once: true }));
        await emailLink.click();
        await expect(sharePanel.getByText("If your email app didn’t open, copy your message and link.")).toBeVisible();

        await anon.page.goto("/forgot-password");
        await anon.page.getByLabel("Email address").fill(freeOwner.user.email);
        const resetResponse = await observeSubmission(anon.page,
          anon.page.getByRole("button", { name: "Send reset link", exact: true }),
          "/auth/session", "password-reset", testInfo);
        expect(resetResponse.status()).toBe(303);
        await expect(anon.page).toHaveURL(/\/forgot-password\?notice=check-reset$/u);
        const recovery = await harness.mailpit.waitForLink(freeOwner.user.email, "recovery");
        expect(recovery.origin).toBe(new URL(qaEnv.baseURL).origin);
        expect(recovery.pathname).toBe("/auth/confirm");
        expect(recovery.searchParams.get("type")).toBe("recovery");
        await anon.page.goto(recovery.href);
        await expect(anon.page).toHaveURL(/\/reset-password$/u);
        await expect(anon.page.getByRole("button", { name: "Update password", exact: true })).toBeVisible();
        expect(await harness.mailpit.findMessagesFor(freeCustomerEmail)).toHaveLength(0);
        expect(harness.queryJsonRows(`
          select id from public.workspace_transactional_email_outbox where workspace_id = '${freeWs.id}'
        `)).toEqual([]);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-13-TC002 & TC004: Owner formal quotation email delivery, template [Test] preview, secure email alias #url & link revocation @phase4 @email @e2e",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN04,EN08,EN09,EN10,EN11,EN15",
        scenarioId: "E2E-17 Issued Quotation Delivery, Preview Test & Alias Revocation",
        testCaseId: "IQ-P4-13-TC002,IQ-P4-13-TC004",
        tags: ["@phase4", "@email", "@e2e"],
        expectedResult:
          "Owner saves custom quotation email template, sends [Test] preview to Mailpit, explicitly triggers quotation-issued email after confirmation, email contains dedicated #alias resolving quotation cleanly, and revoking share link invalidates the emailed alias.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter", currency: "USD" });
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      // Save quotation email template (version 0 -> 1) and send [Test] preview
      const tplGet = await owner.api.getQuotationEmailTemplate(workspace.id);
      expect(tplGet.status()).toBe(200);
      const tplBody = (await tplGet.json()) as { version: number; subject: string; body: string };

      const tplPut = await owner.api.putQuotationEmailTemplate(workspace.id, {
        version: tplBody.version,
        subject: "Proposal for {{customer_name}} — {{quotation_title}}",
        body: "Hello {{customer_name}},\n\nReview {{quotation_total}} at {{quotation_link}}.",
      });
      expect([200, 201]).toContain(tplPut.status());
      const savedTpl = (await tplPut.json()) as { version: number };

      const testSendRes = await owner.api.postQuotationEmailTemplate(workspace.id, {
        version: savedTpl.version,
        requestId: randomUUID(),
      });
      expect(testSendRes.status()).toBe(201);
      const testMail = await harness.mailpit.waitForTransactionalEmail(owner.user.email, "[Test]");
      expect(testMail.Text).toContain("fictional quotation details");

      // Issue formal quotation ($2,349.00) and require explicit owner send
      const customerEmail = syntheticEmail("iq-p4-13-quote-cust");
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        title: "Starter Studio Proposal",
        customerName: "Casey Lin",
        customerEmail,
        discountCents: 0,
        taxCents: 0,
        items: [{ label: "Portrait Collection", quantity: 1, unitCents: 234_900 }],
      });

      // EN04: An existing draft must not produce a delivery job.
      const draftId = randomUUID();
      const draft = await owner.api.saveManualQuotation(workspace.id, draftId, {
        version: 0, draft: buildManualQuotationPayload("USD"),
      });
      expect(draft.status()).toBe(201);
      const draftSendRes = await owner.api.postTransactionalEmail(workspace.id, { quote: draftId, revision: 1 });
      expect([404, 409]).toContain(draftSendRes.status());
      expect(harness.queryJsonRows(`
        select id from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' and record_id = '${draftId}'
      `)).toEqual([]);

      // Before explicit confirmation send, 0 quotation-issued jobs exist
      const beforeJobs = await owner.api.getTransactionalEmail(workspace.id, {
        quote: issued.quotationId,
        revision: issued.revision,
      });
      expect(beforeJobs.status()).toBe(200);
      const beforeJson = (await beforeJobs.json()) as { canSend: boolean; jobs: unknown[] };
      expect(beforeJson.canSend).toBe(true);
      expect(beforeJson.jobs).toHaveLength(0);

      // Trigger explicit delivery and run worker
      const queueRes = await owner.api.postTransactionalEmail(workspace.id, {
        quote: issued.quotationId,
        revision: issued.revision,
      });
      expect(queueRes.status()).toBe(202);
      expect(harness.runNotificationWorkerOnce().status).toBe(0);

      const quoteMail = await harness.mailpit.waitForTransactionalEmail(customerEmail, "quotation");
      expect(quoteMail.Text).toContain("2,349");
      expect(quoteMail.HTML).toContain('meta name="viewport"');

      // Mailpit returns the normalized Message-ID without the SMTP header brackets.
      const deliveredJobs = harness.queryJsonRows<{ id: string }>(`
        select id from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' and record_id = '${issued.quotationId}' and kind = 'quotation-issued'
      `);
      expect(deliveredJobs).toHaveLength(1);
      expect(quoteMail.MessageID).toBe(`iq-${deliveredJobs[0].id}@notifications.instantquote.local`);

      // Extract dedicated email #alias URL from email and verify it does NOT equal raw UI share token
      const aliasMatch = quoteMail.Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u);
      expect(aliasMatch, "Email should contain dedicated #E... alias URL").toBeTruthy();
      const emailAlias = aliasMatch![1];
      expect(emailAlias).not.toBe(issued.token);

      // Open private quotation via emailed alias anonymously
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const aliasView = await anon.api.postPublicQuotationAccess({ token: emailAlias, action: "view" });
        expect(aliasView.status()).toBe(200);

        // Revoke primary share link -> emailed alias is immediately invalidated (EN08/EN15)
        const revokeRes = await owner.api.postQuotationShare(workspace.id, issued.quotationId, {
          action: "revoke",
          generation: issued.generation,
        });
        expect(revokeRes.status()).toBe(200);

        const postRevokeView = await anon.api.postPublicQuotationAccess({ token: emailAlias, action: "view" });
        expect([403, 404, 410]).toContain(postRevokeView.status());

        // Attempting to queue formal quotation email without active link returns 409 or already-sent 200
        const secondRev = await owner.api.postTransactionalEmail(workspace.id, {
          quote: issued.quotationId,
          revision: issued.revision,
        });
        expect([200, 409]).toContain(secondRev.status());
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-13-TC003: All 10 email variants coverage — enquiry, quotation-issued, acceptance (customer/business) & full booking decision matrix @phase4 @email @e2e",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN05,EN06,EN07,EN09,EN19",
        scenarioId: "E2E-18 Acceptance & All Booking Notification Variants",
        testCaseId: "IQ-P4-13-TC003",
        tags: ["@phase4", "@email", "@e2e"],
        expectedResult:
          "Acceptance queues acceptance-customer and acceptance-business; booking submit + confirmed + unavailable + cancelled produce distinct branded Mailpit messages covering all remaining variants of the 10-kind matrix.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Flow A: Accept quotation + request booking + confirm booking + cancel booking
        const custEmailA = syntheticEmail("iq-p4-13-all10-a");
        const quoteA = await createIssuedPrivateQuotation(owner.api, workspace.id, {
          title: "Flow A Confirmed Booking",
          customerName: "Jordan Confirmed",
          customerEmail: custEmailA,
          items: [{ label: "Service A", quantity: 1, unitCents: 120_000 }],
        });
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, quoteA.quotationId, {
              generation: quoteA.generation,
              booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);

        const accA = await anon.api.postPublicQuotationAccess({
          token: quoteA.token,
          action: "accept",
          revision: quoteA.revision,
          totalCents: quoteA.totalCents,
          currency: quoteA.currency,
          acknowledged: true,
        });
        expect(accA.status()).toBe(200);

        const bookA = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: quoteA.token, date: "2099-09-10", time: "morning" }),
        );
        expect(bookA.status()).toBe(201);
        const bookAId = ((await bookA.json()) as { request: { id: string } }).request.id;
        expect(harness.runNotificationWorkerOnce().status).toBe(0);

        await harness.mailpit.waitForTransactionalEmail(custEmailA, "Thank you for accepting your quotation");
        await harness.mailpit.waitForTransactionalEmail(owner.user.email, "Jordan Confirmed accepted your quotation");
        await harness.mailpit.waitForTransactionalEmail(custEmailA, "We received your booking request");
        await harness.mailpit.waitForTransactionalEmail(owner.user.email, "New booking request from Jordan Confirmed");

        // Manager confirms booking A -> booking-confirmed email (version 1 -> 2)
        expect((await owner.api.patchBooking(workspace.id, { booking: bookAId, status: "confirmed", version: 1 })).status()).toBe(200);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmailA, "Your booking is confirmed!");

        // Then cancel booking A -> booking-cancelled email (version 2 -> 3)
        expect((await owner.api.patchBooking(workspace.id, { booking: bookAId, status: "cancelled", version: 2 })).status()).toBe(200);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmailA, "Your booking was cancelled");

        // Flow B: Separate quotation booking marked unavailable -> booking-unavailable email
        const custEmailB = syntheticEmail("iq-p4-13-all10-b");
        const quoteB = await createIssuedPrivateQuotation(owner.api, workspace.id, {
          title: "Flow B Unavailable Date",
          customerName: "Sam Unavailable",
          customerEmail: custEmailB,
          items: [{ label: "Service B", quantity: 1, unitCents: 90_000 }],
        });
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, quoteB.quotationId, {
              generation: quoteB.generation,
              booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: quoteB.token,
              action: "accept",
              revision: quoteB.revision,
              totalCents: quoteB.totalCents,
              currency: quoteB.currency,
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        const bookB = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: quoteB.token, date: "2099-09-18", time: "afternoon" }),
        );
        expect(bookB.status()).toBe(201);
        const bookBId = ((await bookB.json()) as { request: { id: string } }).request.id;
        expect((await owner.api.patchBooking(workspace.id, { booking: bookBId, status: "unavailable", version: 1 })).status()).toBe(200);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        await harness.mailpit.waitForTransactionalEmail(custEmailB, "Your preferred booking date is unavailable");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-13-TC007 & TC008: Email settings UI toggles, Reply-To mismatch 422, role RBAC (Member 403 / cross-tenant 404), and DEF-03 live Amazon SES gate @phase4 @email @security",
    async ({ harness, provisionWorkspaceWithPlan, signInActor }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN10,EN11,EN16,EN18,EN20",
        scenarioId: "UI Settings, Verified Reply-To, RBAC & Live SES Gate",
        testCaseId: "IQ-P4-13-TC007,IQ-P4-13-TC008",
        tags: ["@phase4", "@email", "@security"],
        expectedResult:
          "UI displays sandboxed preview iframe and saves toggles; unverified Reply-To email fails 422; Member gets 403 and cross-tenant Owner gets 404; live SES production delivery remains explicitly blocked under DEF-03.",
      });

      const { workspace: growthWs, owner: growthOwner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const { owner: tenantB } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const memberUser = await harness.createConfirmedUser({ email: syntheticEmail("member-email-qa") });
      harness.addMembership(growthWs.id, memberUser.id, "member");
      const member = await signInActor(memberUser);

      // Negative Reply-To mismatch (422)
      const mismatchRes = await growthOwner.api.putTransactionalEmail(growthWs.id, {
        email: "unverified-spoof@example.invalid",
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });
      expect(mismatchRes.status()).toBe(422);

      // Role-based access and cross-tenant isolation
      expect((await member.api.getTransactionalEmail(growthWs.id)).status()).toBe(403);
      expect(
        (
          await member.api.putTransactionalEmail(growthWs.id, {
            email: member.user.email,
            enquiries: true,
            acceptances: true,
            bookings: true,
            version: 0,
          })
        ).status(),
      ).toBe(403);
      expect((await tenantB.api.getTransactionalEmail(growthWs.id)).status()).toBe(404);

      // UI /app/quotation-emails loads sandboxed iframe preview and saves notification toggle
      const emailPage = new NotificationsAnalyticsPage(growthOwner.page);
      await emailPage.gotoQuotationEmails();
      await expect(emailPage.emailsHeading).toBeVisible();
      await expect(growthOwner.page.locator("iframe[sandbox]").first()).toBeVisible();
      await growthOwner.page.getByRole("button", { name: "Save preferences" }).click();
      await expect(growthOwner.page.getByRole("status").filter({ hasText: "Notification preferences saved" })).toBeVisible();

      // Explicit release-gate record for live AWS SES production sender/domain (EN16 / DEF-03)
      if (process.env.INSTANTQUOTE_EMAIL_PROVIDER !== "ses") {
        markBlocked(
          testInfo,
          "EN16 (DEF-03): Live Amazon SES production domain/sender & real ISP delivery are deferred external release prerequisites. Local QA verifies Mailpit + DB outbox + SES webhook contract only.",
        );
      }
    },
  );

  test(
    "IQ-P4-13-P19-BRANDING-PLANS: Shared MessageID engine, 4-plan UI gating & upgrade, draft/missing-link 404/409, branded HTML/plain-text escaping, rev1/rev2 alias isolation & booking preference toggles @phase4 @email @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications — P19 Content & Plans",
        requirementId: "EN01,EN04,EN06,EN07,EN08,EN09,EN10,EN15,EN18",
        scenarioId: "All-Plan Email UI, Free->Starter Upgrade, Branding Tokens, XSS Escaping & Formal/Booking Variants",
        testCaseId: "IQ-P4-13-TC002,IQ-P4-13-TC003,IQ-P4-13-TC004,IQ-P4-13-TC007,IQ-P4-13-TC008,IQ-P4-E2E-TC002,IQ-P4-E2E-TC018",
        tags: ["@phase4", "@email", "@security"],
        expectedResult:
          "Free hides paid notification preferences UI and unlocks them after Starter upgrade; Starter/Growth/Agency render sandboxed previews cleanly at 320/1440; draft/unlinked formal email sends fail safely; captured Mailpit HTML/plain-text emails match unified MessageID format, brand styles, escaped user input, zero attachments, historical rev1 preservation, and bookings preference suppression.",
      });

      // 1) Free UI hides paid notification controls, then unlocking Starter exposes Notification preferences & Email preview without retroactive sends
      const { workspace: freeWs, owner: freeOwner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const freeEmailPage = new NotificationsAnalyticsPage(freeOwner.page);
      await freeEmailPage.gotoQuotationEmails();
      await expect(freeOwner.page.getByRole("heading", { name: "Notification preferences" })).toHaveCount(0);
      await expect(freeOwner.page.getByRole("button", { name: "Save preferences" })).toHaveCount(0);
      await expect(freeOwner.page.locator("iframe[sandbox]")).toHaveCount(0);

      harness.setWorkspacePlan(freeWs.id, "starter");
      await freeOwner.page.reload();
      await expect(freeOwner.page.getByRole("heading", { name: "Notification preferences" })).toBeVisible();
      await expect(freeOwner.page.getByRole("button", { name: "Save preferences" })).toBeVisible();
      await expect(freeOwner.page.locator("iframe[sandbox]").first()).toBeVisible();
      await freeOwner.page.getByRole("button", { name: "Save preferences" }).click();
      await expect(freeOwner.page.getByRole("status").filter({ hasText: "Notification preferences saved" })).toBeVisible();
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${freeWs.id}'`)),
      ).toBe(0);

      // Verify all three paid tiers (Starter above + Growth + Agency) render interactive preferences + responsive previews at 320px/1440px
      for (const tier of ["growth", "agency"] as const) {
        const { workspace: tierWs, owner: tierOwner } = await provisionWorkspaceWithPlan({ plan: tier, currency: "USD" });
        const tierEmailPage = new NotificationsAnalyticsPage(tierOwner.page);
        await tierEmailPage.gotoQuotationEmails();
        await expect(tierOwner.page.getByRole("heading", { name: "Notification preferences" })).toBeVisible();
        await tierOwner.page.getByLabel("New customer enquiries").uncheck();
        await tierOwner.page.getByRole("button", { name: "Save preferences" }).click();
        await expect(tierOwner.page.getByRole("status").filter({ hasText: "Notification preferences saved" })).toBeVisible();
        await tierOwner.page.reload();
        await expect(tierOwner.page.getByLabel("New customer enquiries")).not.toBeChecked();

        await tierOwner.page.getByLabel("Email type").selectOption("quotation");
        await expect(tierOwner.page.locator(".transactional-email-metadata")).toContainText("Your quotation is ready");
        for (const width of [320, 1440]) {
          await tierOwner.page.setViewportSize({ width, height: 850 });
          await assertNoHorizontalOverflow(tierOwner.page);
        }
        expect((await tierOwner.api.getTransactionalEmail(tierWs.id)).status()).toBe(200);
      }

      // 2) EN01 + EN04 + EN08 + EN09 + EN15: Draft block, unlinked 409, branded HTML tokens, XSS escaping & rev1/rev2 alias isolation
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "GBP" });
      expect(
        (
          await owner.api.patchWorkspace(workspace.id, {
            ...buildBusinessProfile({
              name: "Atelier Studio & <Sparks>",
              industry: "Home cleaning",
              countryCode: "GB",
              website: "https://atelier-email.example.test",
              contactEmail: owner.user.email,
              locale: "en-GB",
              timeZone: "Europe/London",
              currency: "GBP",
              color: "#14532d",
            }),
            branding: { font: "serif", button: "pill" },
          })
        ).status(),
      ).toBe(200);
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: false, // verify business bookings preference suppression while customer alerts still send (EN06/EN07)
        version: 0,
      });

      // Unissued draft NEVER triggers formal quotation email
      const unissuedDraftId = randomUUID();
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, unissuedDraftId, {
            version: 0,
            draft: {
              title: "Mutable Draft Never Mailed",
              customerName: "Draft Only",
              customerEmail: syntheticEmail("draft-only"),
              currency: "GBP",
              validUntil: "2099-12-31",
              terms: "Draft terms",
              discountCents: 0,
              taxCents: 0,
              items: [{ label: "Draft line", quantity: 1, unitCents: 10_000 }],
            },
          })
        ).status(),
      ).toBe(201);
      expect((await owner.api.getTransactionalEmail(workspace.id, { quote: unissuedDraftId, revision: 1 })).status()).toBe(404);
      const sendDraftRes = await owner.api.postTransactionalEmail(workspace.id, { quote: unissuedDraftId, revision: 1 });
      expect([404, 409]).toContain(sendDraftRes.status());
      expect(
        Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}' and record_id = '${unissuedDraftId}'`,
          ),
        ),
      ).toBe(0);

      // Issued quotation without active share link rejects 409 and returns canSend: false
      const noLinkId = randomUUID();
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, noLinkId, {
            version: 0,
            draft: {
              title: "Issued Without Share Link",
              customerName: "No Link Buyer",
              customerEmail: syntheticEmail("nolink-buyer"),
              currency: "GBP",
              validUntil: "2099-12-31",
              terms: "Payment due in 14 days.",
              discountCents: 0,
              taxCents: 0,
              items: [{ label: "Window clean", quantity: 1, unitCents: 15_000 }],
            },
          })
        ).status(),
      ).toBe(201);
      const { review: noLinkRev } = (await (await owner.api.getQuotationDraftPreview(workspace.id, noLinkId)).json()) as {
        review: string;
      };
      expect((await owner.api.issueManualQuotation(workspace.id, noLinkId, 1, noLinkRev)).status()).toBe(201);
      const noLinkStatus = (await (await owner.api.getTransactionalEmail(workspace.id, { quote: noLinkId, revision: 1 })).json()) as {
        canSend: boolean;
      };
      expect(noLinkStatus.canSend).toBe(false);
      expect((await owner.api.postTransactionalEmail(workspace.id, { quote: noLinkId, revision: 1 })).status()).toBe(409);

      // Issued rev 1 with XSS/Unicode customer & business names + booking confirmation/unavailable alerts
      const custEmail = syntheticEmail("p19-unicode-xss");
      const q1 = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "GBP",
        title: "Seasonal Manor Care",
        customerName: "Élodie <script>alert(1)</script> 田中",
        customerEmail: custEmail,
        terms: "Payment within 14 days <img src=x onerror=alert(1)>.",
        items: [{ label: "Manor Deep Clean", quantity: 2, unitCents: 50_000 }],
      });
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, q1.quotationId, {
            generation: q1.generation,
            booking: { enabled: true, kind: "cleaning", time: true, location: true, notes: false },
          })
        ).status(),
      ).toBe(200);
      expect((await owner.api.postTransactionalEmail(workspace.id, { quote: q1.quotationId, revision: 1 })).status()).toBe(202);
      await harness.runWorkspaceNotificationBatch(workspace.id);

      const deliveredOutboxV1 = harness.queryJsonRows<{ id: string; state: string; provider: string; attempts: number }>(`
        select id, state, provider, attempts from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' and record_id = '${q1.quotationId}' and kind = 'quotation-issued'
      `);
      expect(deliveredOutboxV1).toHaveLength(1);
      expect(deliveredOutboxV1[0]).toMatchObject({ state: "captured", provider: "mailpit", attempts: 1 });
      const outboxV1Id = deliveredOutboxV1[0].id;
      const sentV1 = await harness.mailpit.waitForTransactionalEmail(custEmail, "Your quotation is ready");
      const expectedV1Amount = formatMoney(q1.totalCents, q1.currency, "en-GB", "code");
      // EN01: Verify exact shared Message-ID format matching outbox job UUID + sender identity
      expect(sentV1.MessageID).toContain(`iq-${outboxV1Id}@notifications.instantquote.local`);
      expect(sentV1.From?.Address).toBe("notifications@instantquote.local");

      // EN08 + EN09 + EN15: Brand colors/fonts, viewport meta, max-width 600px table layout, semantic headings/th, XSS escaping & zero raw attachments
      expect(sentV1.HTML).toContain("<!doctype html>");
      expect(sentV1.HTML).toContain('<meta name="viewport"');
      expect(sentV1.HTML).toContain("max-width:600px");
      expect(sentV1.HTML).toContain("overflow-wrap:anywhere");
      expect(sentV1.HTML).toContain("<h1");
      expect(sentV1.HTML).toContain('<th scope="row"');
      expect(sentV1.HTML).toContain("#14532d");
      expect(sentV1.HTML).toContain("Atelier Studio &amp; &lt;Sparks&gt;");
      expect(sentV1.HTML).toContain("Élodie &lt;script&gt;alert(1)&lt;/script&gt; 田中");
      expect(sentV1.HTML).toContain("Seasonal Manor Care");
      expect(sentV1.HTML).toContain(expectedV1Amount);
      expect(sentV1.HTML).toContain("View quotation");
      expect(sentV1.HTML).not.toContain("<script>alert(1)</script>");
      expect(sentV1.HTML).not.toContain("<img src=x");
      expect(sentV1.Text).toContain("Seasonal Manor Care");
      expect(sentV1.Text).toContain(expectedV1Amount);
      expect(sentV1.Text).toContain("Quotation version: 1");
      expect(sentV1.Text).toContain("Powered by InstantQuote");
      expect(sentV1.ReplyTo?.map((r) => r.Address.toLowerCase())).toEqual([owner.user.email.toLowerCase()]);

      const rawV1 = (await (await fetch(`${qaEnv.mailpitUrl}/api/v1/message/${encodeURIComponent(sentV1.ID)}`)).json()) as {
        Attachments?: unknown[];
      };
      expect(rawV1.Attachments ?? []).toHaveLength(0);

      const aliasV1 = sentV1.Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u)?.[1];
      expect(aliasV1).toBeTruthy();
      const expectedOrigin = new URL(qaEnv.baseURL).origin;
      const assertEmailCtaAndContrast = (html: string, expectedAlias: string) => {
        const ctaMatch = html.match(/<td\b[^>]*bgcolor="(#[0-9a-f]{6})"[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*style="[^"]*color:(#[0-9a-f]{6})[^"]*"[^>]*>View quotation<\/a>/iu);
        expect(ctaMatch, "Email HTML must contain View quotation CTA anchor with bgcolor and text color").not.toBeNull();
        const ctaUrl = new URL(ctaMatch![2]);
        expect(ctaUrl.origin).toBe(expectedOrigin);
        expect(ctaUrl.pathname).toBe("/quotation");
        expect(ctaUrl.hash).toBe(`#${expectedAlias}`);

        const cardMatch = html.match(/style="background:(#[0-9a-f]{6});color:(#[0-9a-f]{6});border:1px solid/iu);
        expect(cardMatch, "Email HTML must contain summary card background and text colors").not.toBeNull();
        const luminance = (hex: string) => {
          const [r, g, b] = [1, 3, 5].map((i) => {
            const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const contrastRatio = (hexA: string, hexB: string) => {
          const [la, lb] = [luminance(hexA), luminance(hexB)];
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        };
        expect(contrastRatio(ctaMatch![1], ctaMatch![3]), "CTA button contrast must meet WCAG AA >= 4.5:1").toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(cardMatch![1], cardMatch![2]), "Summary card text contrast must meet WCAG AA >= 4.5:1").toBeGreaterThanOrEqual(4.5);
      };
      assertEmailCtaAndContrast(sentV1.HTML, aliasV1!);

      // EN04 + EN08: Workspace rebranding must not mutate an issued quotation's versioned appearance.
      // Revision 2 keeps that snapshot while updating its terms and private alias.
      expect(
        (
          await owner.api.patchWorkspace(workspace.id, {
            ...buildBusinessProfile({
              name: "Rebranded Studio Ltd",
              industry: "Interior design",
              countryCode: "GB",
              website: "https://rebranded.example.test",
              contactEmail: owner.user.email,
              locale: "en-GB",
              timeZone: "Europe/London",
              currency: "GBP",
              color: "#7c3aed",
            }),
            branding: { font: "sans", button: "rounded" },
          })
        ).status(),
      ).toBe(200);
      expect(
        (
          await owner.api.postQuotationRevision(workspace.id, q1.quotationId, {
            revision: 1,
            requestId: randomUUID(),
            validUntil: "2099-12-31",
            terms: "Updated terms v2",
            pricing: { items: [{ label: "Manor Deep Clean", quantity: 1, unitCents: 90_000 }], discountCents: 0, taxCents: 0 },
          })
        ).status(),
      ).toBe(201);
      const rev2Share = (await (
        await owner.api.postQuotationShare(workspace.id, q1.quotationId, { action: "create", generation: null })
      ).json()) as { token: string; generation: string };
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, q1.quotationId, {
            generation: rev2Share.generation,
            acceptanceEnabled: true,
            email: owner.user.email,
            phone: null,
            whatsapp: null,
          })
        ).status(),
      ).toBe(200);
      expect(
        (
          await owner.api.patchQuotationShare(workspace.id, q1.quotationId, {
            generation: ((await (await owner.api.getQuotationShare(workspace.id, q1.quotationId)).json()) as { generation: string }).generation,
            booking: { enabled: true, kind: "cleaning", time: true, location: true, notes: false },
          })
        ).status(),
      ).toBe(200);

      expect((await owner.api.postTransactionalEmail(workspace.id, { quote: q1.quotationId, revision: 2 })).status()).toBe(202);
      await harness.runWorkspaceNotificationBatch(workspace.id);
      const allMsgsV2 = await harness.mailpit.findMessagesFor(custEmail, "Your quotation is ready");
      const sentV2 = allMsgsV2.find((m) => m.Text.includes("Quotation version: 2"));
      expect(sentV2).toBeDefined();
      const expectedV2Amount = formatMoney(90_000, "GBP", "en-GB", "code");
      expect(sentV2!.HTML).toContain('<meta name="viewport"');
      expect(sentV2!.HTML).toContain("#14532d");
      expect(sentV2!.HTML).toContain("Atelier Studio &amp; &lt;Sparks&gt;");
      expect(sentV2!.HTML).toContain("Seasonal Manor Care");
      expect(sentV2!.HTML).toContain(expectedV2Amount);
      expect(sentV2!.HTML).toContain("Updated terms v2");
      expect(sentV2!.HTML).not.toContain("#7c3aed");
      expect(sentV2!.HTML).not.toContain("Rebranded Studio Ltd");
      expect(sentV2!.HTML).not.toContain(expectedV1Amount);
      expect(sentV2!.HTML).not.toContain(aliasV1!);
      expect(sentV2!.Text).toContain("Seasonal Manor Care");
      expect(sentV2!.Text).toContain("Quotation version: 2");
      expect(sentV2!.Text).toContain(expectedV2Amount);
      expect(sentV2!.Text).toContain("Updated terms v2");
      expect(sentV2!.Text).not.toContain(expectedV1Amount);
      expect(sentV2!.Text).not.toContain(aliasV1!);
      const aliasV2 = sentV2!.Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u)?.[1];
      expect(aliasV2).toBeTruthy();
      expect(aliasV2).not.toBe(aliasV1);
      assertEmailCtaAndContrast(sentV2!.HTML, aliasV2!);

      // EN06 + EN07: With bookings:false, booking-business stays suppressed while booking-customer/unavailable deliver with working #alias & zero Free sends
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: rev2Share.token,
              action: "accept",
              revision: 2,
              totalCents: 90_000,
              currency: "GBP",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        const bookRes = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: rev2Share.token, date: "2099-08-20", time: "morning", location: "West Wing", notes: null }),
        );
        expect(bookRes.status()).toBe(201);
        const bookingId = ((await bookRes.json()) as { request: { id: string } }).request.id;
        await harness.runWorkspaceNotificationBatch(workspace.id);
        await harness.mailpit.waitForTransactionalEmail(custEmail, "We received your booking request");
        expect(await harness.mailpit.findMessagesFor(owner.user.email, "New booking request")).toHaveLength(0);

        expect((await owner.api.patchBooking(workspace.id, { booking: bookingId, status: "unavailable", version: 1 })).status()).toBe(200);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        const unavailMail = await harness.mailpit.waitForTransactionalEmail(custEmail, "Your preferred booking date is unavailable");
        expect(unavailMail.Text).toContain(`Reference: ${bookingId}`);
        const bookAlias = unavailMail.Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u)?.[1];
        expect(bookAlias).toBeTruthy();
        const checkAlias = await anon.api.postPublicQuotationAccess({ token: bookAlias!, action: "view" });
        expect(checkAlias.status()).toBe(200);
        expect(((await checkAlias.json()) as { quotation: { revision: number } }).quotation.revision).toBe(2);
      } finally {
        await anon.context.close();
      }
    },
  );
});
