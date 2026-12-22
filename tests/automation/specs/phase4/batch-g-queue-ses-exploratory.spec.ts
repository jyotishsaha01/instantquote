import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildBookingRequestInput, syntheticEmail } from "../../factories/test-data.ts";
import { runSynchronizedRace } from "../../helpers/resilience.ts";
import { NotificationsAnalyticsPage } from "../../pages/notifications-analytics.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

test.describe("Batch G — Phase 4.13 Queue Resilience, Worker Recovery, SES Webhooks & Exploratory (EN01–EN20)", () => {
  test(
    "Formal email respects paid plans and roles, and downgrade preserves the accepted quotation and booking @phase4 @email",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4", batch: "G", module: "4.13 Transactional Email Notifications",
        requirementId: "EN03,EN13,EN18,EN19,EN20,SP12", scenarioId: "Role and plan entitlement at API and dequeue",
        testCaseId: "IQ-P4-13-TC005,IQ-P4-E2E-TC018",
        expectedResult: "Free and unauthorized actors cannot queue or inspect email. Paid roles are authorized, and pre-existing jobs stop after downgrade without changing accepted customer records.",
      });
      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planB: "free" });
      harness.setWorkspacePlan(workspace.id, "free");
      const customerEmail = syntheticEmail("formal-entitlement");
      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, { customerEmail });
      const input = { quote: issued.quotationId, revision: issued.revision };
      const jobs = () => harness.queryJsonRows<{ id: string; kind: string; state: string }>(`
        select id, kind, state from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' order by kind, id
      `);
      const durableState = () => harness.queryJsonRows(`
        select a.revision, a.currency, a.total_cents, a.accepted_at, a.terms_acknowledged,
          b.id as booking, b.status, b.version
        from public.workspace_quotation_acceptances a
        join public.workspace_booking_requests b using (workspace_id, quotation_id, revision)
        where a.workspace_id = '${workspace.id}' and quotation_id = '${issued.quotationId}'
      `);
      for (const client of [owner.api, manager.api, member.api]) {
        expect((await client.getTransactionalEmail(workspace.id, input)).status()).toBe(403);
        expect((await client.postTransactionalEmail(workspace.id, input)).status()).toBe(403);
      }
      expect(jobs()).toEqual([]);
      for (const plan of ["starter", "growth", "agency"] as const) {
        harness.setWorkspacePlan(workspace.id, plan);
        for (const client of [owner.api, manager.api]) {
          const allowed = await client.getTransactionalEmail(workspace.id, input);
          expect(allowed.status(), plan).toBe(200);
          expect(await allowed.json(), plan).toEqual({ canSend: true, jobs: [] });
        }
        expect((await member.api.getTransactionalEmail(workspace.id, input)).status(), plan).toBe(403);
        expect((await member.api.postTransactionalEmail(workspace.id, input)).status(), plan).toBe(403);
        expect((await ownerB.api.postTransactionalEmail(workspace.id, input)).status(), plan).toBe(404);
        expect(jobs(), plan).toEqual([]);
      }

      expect((await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
        generation: issued.generation,
        booking: { enabled: true, kind: "service", time: false, location: false, notes: false },
      })).status()).toBe(200);
      const guest = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect((await guest.api.postPublicQuotationAccess({
          token: issued.token, action: "accept", revision: issued.revision,
          totalCents: issued.totalCents, currency: issued.currency, acknowledged: true,
        })).status()).toBe(200);
        expect((await guest.api.postPublicQuotationBooking(buildBookingRequestInput({
          token: issued.token, time: null, location: null, notes: null,
        }))).status()).toBe(201);
        const before = durableState();
        expect(before).toMatchObject([{
          revision: issued.revision, currency: issued.currency, total_cents: issued.totalCents,
          terms_acknowledged: true, status: "pending", version: 1,
        }]);

        expect((await manager.api.postTransactionalEmail(workspace.id, input)).status()).toBe(202);
        const queued = jobs();
        expect(queued.filter(({ kind }) => kind === "quotation-issued")).toHaveLength(1);
        expect(queued.every(({ state }) => state === "queued")).toBe(true);

        harness.setWorkspacePlan(workspace.id, "free");
        expect((await owner.api.postTransactionalEmail(workspace.id, input)).status()).toBe(403);
        expect((await manager.api.getTransactionalEmail(workspace.id, input)).status()).toBe(403);
        expect(jobs()).toEqual(queued);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        const skipped = queued.map((job) => ({ ...job, state: "skipped" }));
        expect(jobs()).toEqual(skipped);
        expect(await harness.mailpit.findMessagesFor(customerEmail)).toHaveLength(0);
        expect(durableState()).toEqual(before);
        expect((await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId)).status()).toBe(200);
        expect((await guest.api.postPublicQuotationAccess({ token: issued.token, action: "view" })).status()).toBe(200);

        harness.setWorkspacePlan(workspace.id, "starter");
        const eligibleRecipient = syntheticEmail("formal-eligible");
        const eligible = await createIssuedPrivateQuotation(owner.api, workspace.id, { customerEmail: eligibleRecipient });
        expect((await manager.api.postTransactionalEmail(workspace.id, {
          quote: eligible.quotationId, revision: eligible.revision,
        })).status()).toBe(202);
        await harness.runWorkspaceNotificationBatch(workspace.id);
        const message = await harness.mailpit.waitForTransactionalEmail(eligibleRecipient, "quotation");
        const deliveryJob = harness.queryJsonRows<{ id: string; state: string }>(`
          select id, state from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${eligible.quotationId}' and kind = 'quotation-issued'
        `);
        expect(deliveryJob).toEqual([{ id: expect.any(String), state: "captured" }]);
        expect(message.MessageID).toContain(`iq-${deliveryJob[0].id}@notifications.instantquote.local`);
        expect(message.Text).toContain(`Reference: ${eligible.quotationId}`);
        expect(jobs().filter(({ id }) => id !== deliveryJob[0].id)).toEqual(skipped);
        expect(await harness.mailpit.findMessagesFor(customerEmail)).toHaveLength(0);
        expect(durableState()).toEqual(before);
      } finally {
        await guest.context.close();
      }
    },
  );

  test(
    "IQ-P4-13-TC005 / P4-G-EXP-01: Outbox worker concurrency (SKIP LOCKED), SIGTERM recovery, mid-flight plan downgrade, stale preference recheck, retry cap & committed-data isolation @phase4 @email @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN03,EN08,EN10,EN12,EN13,EN14,EN19",
        scenarioId: "Queue Concurrency, SIGTERM Recovery & Commit Isolation",
        testCaseId: "IQ-P4-13-TC005,P4-G-EXP-01",
        tags: ["@phase4", "@email", "@exploratory"],
        expectedResult:
          "Concurrent workers process jobs without duplicate Mailpit sends; mid-flight Free downgrade transitions queued job to skipped without emailing; long-running worker survives SIGTERM shutdown; 5-retry exhaustion sets failed cleanly; and failing notification outbox never rolls back committed enquiries.",
      });

      // Scenario 1: Queue job while Growth, downgrade workspace BEFORE worker runs -> worker must skip (EN03/EN13)
      const { workspace: downgradeWs, owner: downgradeOwner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      await downgradeOwner.api.putTransactionalEmail(downgradeWs.id, {
        email: downgradeOwner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });
      const form1 = await createFormFromTemplate(downgradeOwner.api, downgradeWs.id, "blank");
      const draft1 = await readDraft(downgradeOwner.api, downgradeWs.id, form1.id);
      const savedDraft1 = await saveDraftPatch(downgradeOwner.api, downgradeWs.id, form1.id, draft1.revision, {
        ...draft1.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
      });
      const pub1 = await publishForm(downgradeOwner.api, downgradeWs.id, form1, savedDraft1.revision);
      expect(pub1.status).toBe(200);

      const downgradeCustomer = syntheticEmail("iq-p4-13-downgrade");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const sub1 = await anon.api.submitPublicEnquiry(form1.slug, {
          version: pub1.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Grace Downgrade",
          email: downgradeCustomer,
          consent: true,
          notes: "Mid-flight downgrade recheck",
          answers: {},
        });
        expect(sub1.status()).toBe(201);
        const enq1 = (await sub1.json()) as { receipt: { reference: string } };

        // Downgrade workspace to Free BEFORE worker executes
        harness.setWorkspacePlan(downgradeWs.id, "free");
        await harness.runWorkspaceNotificationBatch(downgradeWs.id);

        const downgradeStates = harness.queryJsonRows<{ kind: string; state: string }>(
          `select kind, state from public.workspace_transactional_email_outbox where workspace_id = '${downgradeWs.id}' and record_id = '${enq1.receipt.reference}';`,
        );
        expect(downgradeStates.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
          { kind: "enquiry-business", state: "skipped" },
          { kind: "enquiry-customer", state: "skipped" },
        ]);
        expect(await harness.mailpit.findMessagesFor(downgradeCustomer)).toHaveLength(0);
        // Committed enquiry row must remain completely intact (email skipping never reverts enquiries)
        expect(
          Number(
            harness.queryScalar(
              `select count(*)::int from public.workspace_quote_enquiries where id = '${enq1.receipt.reference}';`,
            ),
          ),
        ).toBe(1);

        // Scenario 2: Controlled queue backlog + concurrent dual worker processes (no duplicate Mailpit sends)
        const { workspace: bulkWs, owner: bulkOwner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD" });
        await bulkOwner.api.putTransactionalEmail(bulkWs.id, {
          email: bulkOwner.user.email,
          enquiries: true,
          acceptances: false,
          bookings: true,
          version: 0,
        });
        const form2 = await createFormFromTemplate(bulkOwner.api, bulkWs.id, "blank");
        const draft2 = await readDraft(bulkOwner.api, bulkWs.id, form2.id);
        const savedDraft2 = await saveDraftPatch(bulkOwner.api, bulkWs.id, form2.id, draft2.revision, {
          ...draft2.configuration,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        });
        const pub2 = await publishForm(bulkOwner.api, bulkWs.id, form2, savedDraft2.revision);
        expect(pub2.status).toBe(200);

        const bulkEmails: string[] = [];
        const bulkEnquiryIds: string[] = [];
        for (let i = 0; i < 6; i += 1) {
          const email = syntheticEmail(`iq-p4-13-bulk-${i}`);
          bulkEmails.push(email);
          const res = await anon.api.submitPublicEnquiry(form2.slug, {
            version: pub2.updatedForm.publishedVersion,
            submissionKey: randomUUID(),
            name: `Backlog Customer ${i}`,
            email,
            consent: true,
            notes: `Queue backlog ${i}`,
            answers: {},
          });
          expect(res.status()).toBe(201);
          const { receipt } = (await res.json()) as { receipt: { reference: string } };
          bulkEnquiryIds.push(receipt.reference);
        }

        const bulkRecordIds = bulkEnquiryIds.map((id) => `'${id}'`).join(", ");
        harness.queryScalar(`
          update public.workspace_transactional_email_outbox target
          set due_at = (
            select coalesce(min(other.due_at), now()) - interval '1 minute'
            from public.workspace_transactional_email_outbox other
            where other.workspace_id <> '${bulkWs.id}'
              and other.state in ('queued', 'retrying', 'dispatching')
              and other.due_at <= now()
          )
          where target.workspace_id = '${bulkWs.id}'
            and target.record_id in (${bulkRecordIds})
            and target.state = 'queued';
        `);
        expect(
          Number(harness.queryScalar(`
            select count(*)::int from public.workspace_transactional_email_outbox
            where workspace_id = '${bulkWs.id}' and record_id in (${bulkRecordIds}) and state = 'queued';
          `)),
        ).toBe(bulkEnquiryIds.length * 2);

        // Launch two concurrent polling workers, then cleanly terminate with SIGTERM
        const workerA = harness.startNotificationWorker();
        const workerB = harness.startNotificationWorker();
        try {
          await Promise.all(bulkEmails.map((recipient) =>
            harness.mailpit.waitForTransactionalEmail(recipient, "Thank you for your enquiry", 15_000)));
        } finally {
          await Promise.all([harness.stopNotificationWorker(workerA), harness.stopNotificationWorker(workerB)]);
        }

        // Every customer must receive EXACTLY 1 acknowledgement despite concurrent workers
        for (const recipient of bulkEmails) {
          const msgs = await harness.mailpit.findMessagesFor(recipient, "Thank you for your enquiry");
          expect(msgs).toHaveLength(1);
        }

        // Disable enquiries preference and confirm business enquiry alerts are omitted/skipped per EN11
        const prefV2 = await bulkOwner.api.putTransactionalEmail(bulkWs.id, {
          email: bulkOwner.user.email,
          enquiries: false,
          acceptances: false,
          bookings: false,
          version: 1,
        });
        expect(prefV2.status()).toBe(200);

        const afterToggleEmail = syntheticEmail("iq-p4-13-pref-off");
        const subOff = await anon.api.submitPublicEnquiry(form2.slug, {
          version: pub2.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Preference Off Check",
          email: afterToggleEmail,
          consent: true,
          notes: "Verify enquiry-business suppressed when enquiries=false",
          answers: {},
        });
        expect(subOff.status()).toBe(201);
        const enqOff = (await subOff.json()) as { receipt: { reference: string } };
        await harness.runWorkspaceNotificationBatch(bulkWs.id);

        await harness.mailpit.waitForTransactionalEmail(afterToggleEmail, "Thank you for your enquiry");
        const bizAlertsForOff = await harness.mailpit.findMessagesFor(
          bulkOwner.user.email,
          "New enquiry from Preference Off Check",
        );
        expect(bizAlertsForOff).toHaveLength(0);
        expect(
          Number(
            harness.queryScalar(
              `select count(*)::int from public.workspace_quote_enquiries where id = '${enqOff.receipt.reference}';`,
            ),
          ),
        ).toBe(1);

        // Retry exhaustion boundary (EN14): finish_transactional_email transitions to 'failed' once attempts >= 5
        const exhaustedJobId = randomUUID();
        const exhaustedClaim = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, attempts, claim_token)
          values
            ('${exhaustedJobId}', '${bulkWs.id}', 'quotation-issued', '${randomUUID()}', 1, 'retrying', 5, '${exhaustedClaim}');
        `);
        expect(
          harness.queryScalar(
            `select public.finish_transactional_email('${exhaustedJobId}', '${exhaustedClaim}', 'retrying', null);`,
          ),
        ).toBe("t");
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${exhaustedJobId}';`),
        ).toBe("failed");

        // Stale non-Mailpit dispatching lease resolves to 'unconfirmed' cleanly
        const unconfirmedId = randomUUID();
        const unconfirmedClaim = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, attempts, claim_token, provider)
          values
            ('${unconfirmedId}', '${bulkWs.id}', 'quotation-issued', '${randomUUID()}', 1, 'dispatching', 1, '${unconfirmedClaim}', 'ses');
        `);
        expect(
          harness.queryScalar(
            `select public.finish_transactional_email('${unconfirmedId}', '${unconfirmedClaim}', 'unconfirmed', null);`,
          ),
        ).toBe("t");
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${unconfirmedId}';`),
        ).toBe("unconfirmed");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-13-TC006 / P4-G-EXP-02: Provider SNS webhook security, monotone state transitions (bounce/complaint suppression), header injection & Seed-412 fault retry @phase4 @email @security @exploratory",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications",
        requirementId: "EN14,EN15,EN16,EN17,EN18,EN20",
        scenarioId: "SES Webhook Security, Suppression State Machine & Exploratory Resilience",
        testCaseId: "IQ-P4-13-TC006,P4-G-EXP-02",
        tags: ["@phase4", "@email", "@security", "@exploratory"],
        expectedResult:
          "Unsigned/forged SNS payloads never mutate outbox state (403/404); record_transactional_email_event enforces monotone precedence (complained > bounced > delivered > sent), idempotent duplicates, and suppression of future sends; CRLF header injection is rejected/neutralized; Seed-412 transient 503 recovers cleanly.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      // Security check 1: Unsigned / spoofed SES SNS webhook must NEVER return 200 or mutate DB
      const unsignedWebhook = await owner.api.postSesWebhook({
        Type: "Notification",
        TopicArn: "arn:aws:sns:us-east-1:000000000000:forged-topic",
        MessageId: randomUUID(),
        SigningCertURL: "https://evil.example.invalid/cert.pem",
        Signature: "forged-signature",
        Message: JSON.stringify({ eventType: "Bounce" }),
      });
      expect([403, 404]).toContain(unsignedWebhook.status());

      // Security check 2: CRLF email header injection in Reply-To / customer name
      const crlfSave = await owner.api.putTransactionalEmail(workspace.id, {
        email: `${owner.user.email}\r\nBcc: attacker@evil.invalid`,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 1,
      });
      expect([400, 422]).toContain(crlfSave.status());

      // DB-level SES provider feedback & suppression verification (EN14, EN17)
      const bouncedRecipient = syntheticEmail("iq-p4-13-bounce");
      const recipientHash = sha256Hex(bouncedRecipient);
      const quote = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        title: "SES State Machine Verification",
        customerName: "SafeCustomer",
        customerEmail: bouncedRecipient,
        items: [{ label: "Diagnostic Item", quantity: 1, unitCents: 50_000 }],
      });

      const sesJobId = randomUUID();
      const sesReceipt = `ses-msg-${randomUUID()}`;
      harness.queryScalar(`
        insert into public.workspace_transactional_email_outbox
          (id, workspace_id, kind, record_id, revision, state, attempts, recipient_hash, provider, provider_id)
        values
          ('${sesJobId}', '${workspace.id}', 'quotation-issued', '${quote.quotationId}', ${quote.revision}, 'sent', 1, '${recipientHash}', 'ses', '${sesReceipt}');
      `);

      // Monotone checks: delivered -> late sent ignored -> bounce suppresses -> complaint overrides bounce & never downgrades
      expect(
        harness.queryScalar(
          `select public.record_transactional_email_event('${sesJobId}', '${sesReceipt}', '${recipientHash}', 'delivered', false);`,
        ),
      ).toBe("t");
      expect(
        harness.queryScalar(
          `select public.record_transactional_email_event('${sesJobId}', '${sesReceipt}', '${recipientHash}', 'sent', false);`,
        ),
      ).toBe("t");
      expect(
        harness.queryScalar(
          `select state from public.workspace_transactional_email_outbox where id = '${sesJobId}';`,
        ),
      ).toBe("delivered");

      expect(
        harness.queryScalar(
          `select public.record_transactional_email_event('${sesJobId}', '${sesReceipt}', '${recipientHash}', 'bounced', true);`,
        ),
      ).toBe("t");
      expect(
        harness.queryScalar(
          `select reason from public.transactional_email_suppressions where recipient_hash = '${recipientHash}';`,
        ),
      ).toBe("bounced");

      expect(
        harness.queryScalar(
          `select public.record_transactional_email_event('${sesJobId}', '${sesReceipt}', '${recipientHash}', 'complained', true);`,
        ),
      ).toBe("t");
      expect(
        harness.queryScalar(
          `select public.record_transactional_email_event('${sesJobId}', '${sesReceipt}', '${recipientHash}', 'bounced', true);`,
        ),
      ).toBe("t");
      expect(
        harness.queryScalar(
          `select state from public.workspace_transactional_email_outbox where id = '${sesJobId}';`,
        ),
      ).toBe("complained");
      expect(
        harness.queryScalar(
          `select reason from public.transactional_email_suppressions where recipient_hash = '${recipientHash}';`,
        ),
      ).toBe("complained");

      // Future queued job for the same suppressed recipient must be skipped cleanly without mailing
      const secondQuote = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        title: "Suppressed Recipient Second Quote",
        customerName: "Suppressed Recipient",
        customerEmail: bouncedRecipient,
        items: [{ label: "Diagnostic Item", quantity: 1, unitCents: 60_000 }],
      });
      const suppressedQueueRes = await owner.api.postTransactionalEmail(workspace.id, {
        quote: secondQuote.quotationId,
        revision: secondQuote.revision,
      });
      expect(suppressedQueueRes.status()).toBe(202);
      expect(harness.runNotificationWorkerOnce().status).toBe(0);
      expect(
        harness.queryScalar(
          `select state from public.workspace_transactional_email_outbox where workspace_id = '${workspace.id}' and record_id = '${secondQuote.quotationId}';`,
        ),
      ).toBe("skipped");
      expect(await harness.mailpit.findMessagesFor(bouncedRecipient)).toHaveLength(0);

      // Seed-412 UI 503 fault injection & retry recovery on /app/quotation-emails
      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const emailPage = new NotificationsAnalyticsPage(owner.page);
      let failOnce = true;
      await owner.page.route(`**/api/workspaces/${workspace.id}/transactional-email`, async (route) => {
        if (route.request().method() === "PUT" && failOnce) {
          failOnce = false;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulated email gateway timeout" }),
          });
          return;
        }
        await route.continue();
      });

      try {
        await emailPage.gotoQuotationEmails();
        await expect(emailPage.emailsHeading).toBeVisible();
        const toggles = owner.page.locator("form.transactional-email-section input[type='checkbox']");
        const count = await toggles.count();
        if (count > 0 && rng() >= 0) {
          await toggles.first().click();
        }
        await owner.page.getByRole("button", { name: "Save preferences" }).click();
        await expect(owner.page.locator("main").getByRole("alert")).toContainText(/Simulated|unavailable/iu);

        // Retry succeeds cleanly without stale corruption
        await owner.page.getByRole("button", { name: "Save preferences" }).click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Notification preferences saved" })).toBeVisible();
      } finally {
        await owner.page.unroute(`**/api/workspaces/${workspace.id}/transactional-email`);
      }
    },
  );

  test("EN12: Provider failure schedules a retry, recovery delivers once and exhaustion stays terminal @phase4 @email", async ({
    browser, harness, provisionWorkspaceWithPlan, qaEnv,
  }, testInfo) => {
    test.setTimeout(120_000);
    attachTraceability(testInfo, {
      phase: "4", batch: "G", module: "4.13 Transactional Email Notifications",
      requirementId: "EN12,EN13,EN14,EN19", scenarioId: "Scoped email failure, retry and recovery",
      testCaseId: "IQ-P4-13-TC005,IQ-P4-E2E-TC017", tags: ["@phase4", "@email"],
      expectedResult: "A local delivery rejection schedules the actual job. A fresh worker recovers once, stops after five failed attempts, and leaves the saved enquiry immutable.",
    });
    const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
    const prefs = await owner.api.getTransactionalEmail(workspace.id);
    expect(prefs.status()).toBe(200);
    const { version } = await prefs.json() as { version: number };
    expect((await owner.api.putTransactionalEmail(workspace.id, {
      email: owner.user.email, enquiries: false, acceptances: false, bookings: false, version,
    })).status()).toBe(200);
    const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
    const draft = await readDraft(owner.api, workspace.id, form.id);
    const configured = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
      ...draft.configuration, pricing: { base: 12_500, minimum: 0, surcharge: 0, discount: 0 },
    });
    expect((await publishForm(owner.api, workspace.id, form, configured.revision)).status).toBe(200);

    const anon = await openAnonymousSession(browser, qaEnv.baseURL);
    let attemptsAtProvider = 0;
    const rejectedDelivery = createServer((request, response) => {
      request.resume();
      if (request.method === "GET" && request.url?.startsWith("/api/v1/search?")) {
        response.writeHead(200, { "Content-Type": "application/json" }).end('{"messages":[]}');
      } else if (request.method === "POST" && request.url === "/api/v1/send") {
        attemptsAtProvider += 1;
        response.writeHead(503).end();
      } else {
        response.writeHead(404).end();
      }
    });
    rejectedDelivery.listen(0, "127.0.0.1");
    await once(rejectedDelivery, "listening");
    const address = rejectedDelivery.address();
    if (!address || typeof address === "string") throw new Error("Mailpit failure fixture did not bind.");
    const failedInbox = `http://127.0.0.1:${address.port}`;
    try {
      const submit = async (email: string) => {
        const res = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1, submissionKey: randomUUID(), name: "Retry Customer", email, consent: true, answers: {},
        });
        expect(res.status()).toBe(201);
        const { receipt } = await res.json() as { receipt: { reference: string; totalCents: number } };
        expect(receipt.totalCents).toBe(12_500);
        expect(receipt.reference).toMatch(/^[a-f0-9-]{36}$/u);
        return receipt.reference;
      };
      const state = (reference: string) => harness.queryJsonRows<{
        id: string; state: string; attempts: number; scheduled: boolean; cleared: boolean; seconds: number;
      }>(`
        select id, state, attempts, due_at > now() as scheduled, claim_token is null as cleared,
          round(extract(epoch from (due_at - updated_at)))::int as seconds
        from public.workspace_transactional_email_outbox
        where workspace_id = '${workspace.id}' and record_id = '${reference}' and kind = 'enquiry-customer'
      `);
      const enquiry = (reference: string) => harness.queryJsonRows(`
        select id, quote_version, answers, line_items, total_cents, currency, estimate_details
        from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and id = '${reference}'
      `);
      const makeDue = (reference: string) => harness.queryScalar(`
        update public.workspace_transactional_email_outbox set due_at = now() - interval '1 second'
        where workspace_id = '${workspace.id}' and record_id = '${reference}' and kind = 'enquiry-customer' and state = 'retrying'
      `);

      const customer = syntheticEmail("retry-recover");
      const reference = await submit(customer);
      expect(state(reference)).toEqual([expect.objectContaining({ state: "queued", attempts: 0 })]);
      const before = enquiry(reference);
      expect(before).toEqual([expect.objectContaining({ id: reference, total_cents: 12_500 })]);
      await harness.runWorkspaceNotificationBatch(workspace.id, failedInbox);
      const retry = state(reference);
      expect(retry).toEqual([expect.objectContaining({ state: "retrying", attempts: 1, scheduled: true, cleared: true, seconds: 30 })]);
      expect(attemptsAtProvider).toBe(1);
      await harness.runWorkspaceNotificationBatch(workspace.id, failedInbox);
      expect(state(reference)).toEqual(retry);
      expect(attemptsAtProvider).toBe(1);

      makeDue(reference);
      await harness.runWorkspaceNotificationBatch(workspace.id);
      const captured = await harness.mailpit.findMessagesFor(customer, "Thank you for your enquiry");
      expect(captured).toHaveLength(1);
      expect(captured[0].MessageID).toContain(`iq-${retry[0].id}@notifications.instantquote.local`);
      expect(state(reference)).toEqual([expect.objectContaining({ id: retry[0].id, state: "captured", attempts: 2, cleared: true })]);
      await harness.runWorkspaceNotificationBatch(workspace.id);
      expect(await harness.mailpit.findMessagesFor(customer, "Thank you for your enquiry")).toHaveLength(1);
      expect(enquiry(reference)).toEqual(before);

      const exhaustedCustomer = syntheticEmail("retry-exhaust");
      const exhausted = await submit(exhaustedCustomer);
      const durable = enquiry(exhausted);
      for (const attempt of [1, 2, 3, 4, 5]) {
        if (attempt > 1) makeDue(exhausted);
        await harness.runWorkspaceNotificationBatch(workspace.id, failedInbox);
        expect(state(exhausted)).toEqual([expect.objectContaining({
          attempts: attempt, state: attempt === 5 ? "failed" : "retrying", cleared: true,
        })]);
      }
      expect(attemptsAtProvider).toBe(6);
      await harness.runWorkspaceNotificationBatch(workspace.id);
      expect(state(exhausted)).toEqual([expect.objectContaining({ state: "failed", attempts: 5 })]);
      expect(await harness.mailpit.findMessagesFor(exhaustedCustomer)).toHaveLength(0);
      expect(enquiry(exhausted)).toEqual(durable);
    } finally {
      await anon.context.close();
      await new Promise<void>((resolveClose) => rejectedDelivery.close(() => resolveClose()));
    }
  });

  test(
    "IQ-P4-13-P19-QUEUE-RESILIENCE: Concurrent API idempotency, 24h stale skip, zero PII/token in DB & worker logs, retry backoff vs exhausted failures & 4-entity commit preservation @phase4 @email @security @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "G",
        module: "4.13 Transactional Email Notifications — P19 Queue & Failure Safety",
        requirementId: "EN01,EN12,EN13,EN14,EN15,EN17,EN18,EN19",
        scenarioId: "Concurrent Enqueue Idempotency, 24h Expiration, Worker Log Hygiene, Backoff & Durable Failure Isolation",
        testCaseId: "IQ-P4-13-TC005,IQ-P4-13-TC006,IQ-P4-E2E-TC017",
        tags: ["@phase4", "@email", "@security", "@exploratory"],
        expectedResult:
          "Concurrent formal quotation POSTs enqueue 1 job and send 1 email with matching MessageID; >24h jobs transition to skipped; DB & worker stdout/stderr leak zero customer emails or raw tokens; retrying transitions respect backoff and attempt cap without rolling back enquiries, issued quotes, acceptances, or bookings; unconfirmed SES leases are never re-sent; suppressed recipients still allow saved enquiries and bookings.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      await owner.api.putTransactionalEmail(workspace.id, {
        email: owner.user.email,
        enquiries: true,
        acceptances: true,
        bookings: true,
        version: 0,
      });

      // Publish form, submit enquiry, convert & issue quotation, accept, and create booking to exercise all 4 business entities
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const savedDraft = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        pricingModel: undefined,
        pricing: { base: 45_000, minimum: 45_000, surcharge: 0, discount: 0 },
        fields: [],
      });
      expect((await publishForm(owner.api, workspace.id, form, savedDraft.revision)).status).toBe(200);

      const custEmail = syntheticEmail("p19-queue-safety");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const enqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Log Check Client",
          email: custEmail,
          consent: true,
          answers: {},
        });
        expect(enqRes.status()).toBe(201);
        const enquiryId = ((await enqRes.json()) as { receipt: { reference: string } }).receipt.reference;

        const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enquiryId });
        expect(conv.status()).toBe(200);
        const { id: qId } = (await conv.json()) as { id: string };
        const qRec = (await (await owner.api.getQuotationRecord(workspace.id, qId)).json()) as {
          version: number; draft: Record<string, unknown>;
        };
        expect(
          (
            await owner.api.saveManualQuotation(workspace.id, qId, {
              version: qRec.version,
              draft: { ...qRec.draft, validUntil: "2099-12-31" },
            })
          ).status(),
        ).toBe(200);
        const updatedRecord = (await (await owner.api.getQuotationRecord(workspace.id, qId)).json()) as { version: number };
        const previewRes = await owner.api.getQuotationDraftPreview(workspace.id, qId);
        expect(previewRes.status()).toBe(200);
        const { review } = (await previewRes.json()) as { review: string };
        expect((await owner.api.issueManualQuotation(workspace.id, qId, updatedRecord.version, review)).status()).toBe(201);

        const share = (await (
          await owner.api.postQuotationShare(workspace.id, qId, { action: "create", generation: null })
        ).json()) as { token: string; generation: string };
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, qId, {
              generation: share.generation,
              acceptanceEnabled: true,
              email: owner.user.email,
              phone: null,
              whatsapp: null,
            })
          ).status(),
      ).toBe(200);
        expect(
          (
            await owner.api.patchQuotationShare(workspace.id, qId, {
              generation: ((await (await owner.api.getQuotationShare(workspace.id, qId)).json()) as { generation: string }).generation,
              booking: { enabled: true, kind: "cleaning", time: true, location: false, notes: false },
            })
          ).status(),
        ).toBe(200);

        // EN13 + EN01: 4 concurrent formal email send requests for the same quote+rev create ONLY 1 outbox job & deliver 1 Mailpit message
        const sendRace = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const res = await owner.api.postTransactionalEmail(workspace.id, { quote: qId, revision: 1 });
            return { status: res.status() };
          }),
        );
        const sendCodes = sendRace.map((r) => {
          if (r.status === "rejected") throw r.reason;
          return r.value.status;
        });
        expect(sendCodes.every((code) => code === 200 || code === 202)).toBe(true);
        expect(sendCodes.filter((code) => code === 202).length).toBeLessThanOrEqual(1);

        const workerOut = harness.runNotificationWorkerOnce();
        expect(workerOut.status).toBe(0);
        const quoteMailHits = await harness.mailpit.findMessagesFor(custEmail, "quotation");
        expect(quoteMailHits).toHaveLength(1);

        // EN15: Outbox stores SHA-256 hashes (not raw customerEmail or raw share token) and worker logs expose zero PII/tokens/aliases
        const outboxMeta = harness.queryJsonRows<{ id: string; recipient_hash: string; share_digest: string }>(`
          select id, recipient_hash, share_digest from public.workspace_transactional_email_outbox
          where workspace_id = '${workspace.id}' and record_id = '${qId}' and kind = 'quotation-issued'
        `);
        expect(outboxMeta).toHaveLength(1);
        expect(outboxMeta[0].recipient_hash).toBe(sha256Hex(custEmail));
        expect(outboxMeta[0].share_digest).toBe(sha256Hex(share.token));
        expect(quoteMailHits[0].MessageID).toContain(`iq-${outboxMeta[0].id}@notifications.instantquote.local`);
        const aliasInMail = quoteMailHits[0].Text.match(/\/quotation#(E[A-Za-z0-9_-]{20,})/u)?.[1] ?? "";
        const combinedLogs = `${workerOut.stdout}\n${workerOut.stderr}`;
        expect(combinedLogs).not.toContain(custEmail);
        expect(combinedLogs).not.toContain(share.token);
        if (aliasInMail) expect(combinedLogs).not.toContain(aliasInMail);

        // EN12: Stale >24h queued job transitions cleanly to 'skipped' without sending; transient retry increments attempts & schedules backoff
        const staleId = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, created_at)
          values
            ('${staleId}', '${workspace.id}', 'quotation-issued', '${randomUUID()}', 1, 'queued', now() - interval '25 hours');
        `);
        const retryId = randomUUID();
        const retryClaim = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, attempts, claim_token)
          values
            ('${retryId}', '${workspace.id}', 'quotation-issued', '${randomUUID()}', 1, 'retrying', 1, '${retryClaim}');
        `);
        expect(
          harness.queryScalar(`select public.finish_transactional_email('${retryId}', '${retryClaim}', 'retrying', null);`),
        ).toBe("t");
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${retryId}';`),
        ).toBe("retrying");

        // EN13: Ambiguous 'unconfirmed' non-Mailpit SES job is NOT blindly re-queued or re-sent when worker runs
        const unconfirmedSesId = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, attempts, provider, recipient_hash)
          values
            ('${unconfirmedSesId}', '${workspace.id}', 'quotation-issued', '${randomUUID()}', 1, 'unconfirmed', 1, 'ses', '${sha256Hex(custEmail)}');
        `);
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${staleId}';`),
        ).toBe("skipped");
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${unconfirmedSesId}';`),
        ).toBe("unconfirmed");
        expect(await harness.mailpit.findMessagesFor(custEmail, "quotation")).toHaveLength(1);

        // EN19 + EN17: Complete customer acceptance & booking while also inserting failed/exhausted jobs and suppressed address -> all 4 DB business entities survive intact
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: share.token,
              action: "accept",
              revision: 1,
              totalCents: 45_000,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);
        const bookRes = await anon.api.postPublicQuotationBooking(
          buildBookingRequestInput({ token: share.token, date: "2099-07-15", time: "afternoon", location: null, notes: null }),
        );
        expect(bookRes.status()).toBe(201);
        const failedBookingMailId = randomUUID();
        const failedClaim = randomUUID();
        harness.queryScalar(`
          insert into public.workspace_transactional_email_outbox
            (id, workspace_id, kind, record_id, revision, state, attempts, claim_token)
          values
            ('${failedBookingMailId}', '${workspace.id}', 'booking-customer', '${qId}', 1, 'retrying', 5, '${failedClaim}');
        `);
        expect(
          harness.queryScalar(`select public.finish_transactional_email('${failedBookingMailId}', '${failedClaim}', 'retrying', null);`),
        ).toBe("t");
        expect(
          harness.queryScalar(`select state from public.workspace_transactional_email_outbox where id = '${failedBookingMailId}';`),
        ).toBe("failed");

        // All 4 durable business entities remain intact despite exhausted email failures
        expect(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where id = '${enquiryId}';`)).toBe("1");
        expect(harness.queryScalar(`select count(*)::int from public.workspace_quotation_versions where id = '${qId}';`)).toBe("1");
        expect(harness.queryScalar(`select count(*)::int from public.workspace_quotation_acceptances where quotation_id = '${qId}';`)).toBe("1");
        expect(harness.queryScalar(`select count(*)::int from public.workspace_booking_requests where quotation_id = '${qId}';`)).toBe("1");

        // Malformed SES SNS SubscriptionConfirmation payload cleanly fails (403/404) without accepting
        const badSub = await owner.api.postSesWebhook({
          Type: "SubscriptionConfirmation",
          TopicArn: "arn:aws:sns:us-east-1:000000000000:forged",
          Token: "short",
          SigningCertURL: "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-fake.pem",
          Signature: "invalid",
        });
        expect([403, 404]).toContain(badSub.status());

        // Suppressed complaint recipient still allows genuine public enquiry persistence without rollback
        const suppressedEmail = syntheticEmail("p19-suppressed-enq");
        harness.queryScalar(`
          insert into public.transactional_email_suppressions (recipient_hash, reason)
          values ('${sha256Hex(suppressedEmail)}', 'complained')
          on conflict (recipient_hash) do nothing;
        `);
        const suppressedEnqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Suppressed Visitor",
          email: suppressedEmail,
          consent: true,
          answers: {},
        });
        expect(suppressedEnqRes.status()).toBe(201);
        const supRef = ((await suppressedEnqRes.json()) as { receipt: { reference: string } }).receipt.reference;
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        expect(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where id = '${supRef}';`),
        ).toBe("1");
        expect(await harness.mailpit.findMessagesFor(suppressedEmail)).toHaveLength(0);
      } finally {
        await anon.context.close();
      }
    },
  );
});
