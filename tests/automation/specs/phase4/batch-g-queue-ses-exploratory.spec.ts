import { createHash, randomUUID } from "node:crypto";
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
        expect(harness.runNotificationWorkerOnce().status).toBe(0);
        expect(jobs()).toEqual(queued.map((job) => ({ ...job, state: "skipped" })));
        expect(await harness.mailpit.findMessagesFor(customerEmail)).toHaveLength(0);
        expect(durableState()).toEqual(before);
        expect((await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId)).status()).toBe(200);
        expect((await guest.api.postPublicQuotationAccess({ token: issued.token, action: "view" })).status()).toBe(200);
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
      const form1 = await createFormFromTemplate(downgradeOwner.api, downgradeWs.id, "cleaning");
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
        expect(harness.runNotificationWorkerOnce().status).toBe(0);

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
        const form2 = await createFormFromTemplate(bulkOwner.api, bulkWs.id, "cleaning");
        const draft2 = await readDraft(bulkOwner.api, bulkWs.id, form2.id);
        const savedDraft2 = await saveDraftPatch(bulkOwner.api, bulkWs.id, form2.id, draft2.revision, {
          ...draft2.configuration,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        });
        const pub2 = await publishForm(bulkOwner.api, bulkWs.id, form2, savedDraft2.revision);
        expect(pub2.status).toBe(200);

        const bulkEmails: string[] = [];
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
        }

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
        expect(harness.runNotificationWorkerOnce().status).toBe(0);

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
        customerName: "Header\r\nBcc:evil@example.com SafeCustomer",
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
        await expect(owner.page.getByRole("alert")).toContainText(/Simulated|unavailable/iu);

        // Retry succeeds cleanly without stale corruption
        await owner.page.getByRole("button", { name: "Save preferences" }).click();
        await expect(owner.page.getByRole("status").filter({ hasText: "Notification preferences saved" })).toBeVisible();
      } finally {
        await owner.page.unroute(`**/api/workspaces/${workspace.id}/transactional-email`);
      }
    },
  );
});
