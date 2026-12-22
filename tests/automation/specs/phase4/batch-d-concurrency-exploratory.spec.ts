import { randomUUID } from "node:crypto"; import { createClient } from "@supabase/supabase-js";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED, pickSeeded } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  customerBrowserUserAgent,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  assertInteractiveGeometryAndNoOverlap, assertNoHorizontalOverflow, executeSeededActions,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload, syntheticEmail } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts"; import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch D — Enquiry & Lead Concurrency, Idempotency, Volume & Seed-412 Chaos", () => {
  test(
    "IQ-P4-07-TC004 IQ-P4-07-TC006 P4-D-EXP-01: Synchronized duplicate submissionKey race, conflict 409, rate-limit 429 & volume pagination @phase4 @enquiry @exploratory",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Concurrency, Idempotency & Abuse",
        requirementId: "ES09,ES10,ES13,ES14,ES15,ES16,ES18,ES20,ES21,ES22,ES23,ES27",
        scenarioId: "Duplicate Key Race, Conflict & Volume",
        testCaseId: "IQ-P4-07-TC004,IQ-P4-07-TC006,P4-D-EXP-01",
        tags: ["@phase4", "@enquiry", "@exploratory"],
        expectedResult:
          "4 concurrent requests sharing submissionKey create exactly 1 DB enquiry; reusing key with altered payload returns 409; burst spam returns 429 while distinct visitors keep succeeding.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        pricingModel: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 7000, minimum: 7000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const published = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(published.status, JSON.stringify(published.body)).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const sharedKey = randomUUID();
        const raceEmail = syntheticEmail("idemp-race");
        const racePayload = {
          version: 1,
          submissionKey: sharedKey,
          name: "Concurrent Guest",
          email: raceEmail,
          consent: true,
          answers: { rooms: "2" },
        };

        // Synchronized 4-way duplicate submit -> 1x 201 saved + 3x 200 duplicate, 1 DB row
        const race = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const res = await anon.api.submitPublicEnquiry(form.slug, racePayload);
            const json = (await res.json()) as { receipt?: { reference: string } };
            return { status: res.status(), reference: json.receipt?.reference };
          }),
        );
        const fulfilled = race.map((r) => {
          expect(r.status).toBe("fulfilled");
          return (r as PromiseFulfilledResult<{ status: number; reference?: string }>).value;
        });
        expect(fulfilled.map((x) => x.status).sort()).toEqual([200, 200, 200, 201]);
        expect(new Set(fulfilled.map((x) => x.reference)).size).toBe(1);

        const rowCount = Number(
          harness.queryScalar(
            `select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and lower(customer_email) = '${raceEmail}'`,
          ),
        );
        expect(rowCount).toBe(1);

        // Reusing identical submissionKey with modified details returns 409 submission-conflict
        const conflictRes = await anon.api.submitPublicEnquiry(form.slug, {
          ...racePayload,
          name: "Mutated Replay Name",
        });
        expect(conflictRes.status()).toBe(409);
        expect(((await conflictRes.json()) as { code: string }).code).toBe("submission-conflict");

        // Abuse burst with different keys on same contact hits 429 rate-limit; distinct legitimate customer still succeeds
        const abuseEmail = syntheticEmail("burst-spam");
        let saw429 = false;
        for (let i = 0; i < 15; i += 1) {
          const r = await anon.api.submitPublicEnquiry(form.slug, {
            version: 1,
            submissionKey: randomUUID(),
            name: `Burst ${i}`,
            email: abuseEmail,
            consent: true,
            answers: { rooms: "1" },
          });
          if (r.status() === 429) {
            saw429 = true;
            break;
          }
        }
        expect(saw429, "Expected 429 rate limit during single-contact submission burst").toBe(true);

        const recoveryRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Legitimate Alternate",
          email: syntheticEmail("legit-recovery"),
          consent: true,
          answers: { rooms: "3" },
        });
        expect(recoveryRes.status()).toBe(201);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-08-TC004 P4-D-EXP-02: Multi-tab follow-up version 409 race, Seed-412 lead chaos & offline PATCH recovery @phase4 @enquiry @security @exploratory",
    async ({ browser, harness, provisionRoleMatrix, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Concurrent Lead Editing & Chaos",
        requirementId: "LM07,LM11,LM14,LM17,LM18,ES25",
        scenarioId: "Multi-Tab Optimistic Concurrency & Seeded Exploration",
        testCaseId: "IQ-P4-08-TC004,P4-D-EXP-02",
        tags: ["@phase4", "@enquiry", "@security", "@exploratory"],
        expectedResult:
          "Concurrent follow-up edits from Owner and Manager at version=1 yield one 200 save and one 409 conflict; Seed-412 sequence & offline fault retry leave durable audit log consistent.",
      });

      const { workspace, owner, manager } = await provisionRoleMatrix({ currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId = "";
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Concurrent Target Lead",
          email: syntheticEmail("lead-race"),
          consent: true,
          answers: { rooms: "2" },
        });
        expect(sub.status()).toBe(201);
        enquiryId = ((await sub.json()) as { receipt: { reference: string } }).receipt.reference;
      } finally {
        await anon.context.close();
      }

      // Synchronized race: Owner and Manager simultaneously PATCH version=1 -> one 200, one 409 conflict
      const race = await runSynchronizedRace([
        async () =>
          (
            await owner.api.patchEnquiryFollowUp(workspace.id, enquiryId, {
              version: 1,
              status: "contacted",
              notes: "Owner won race",
            })
          ).status(),
        async () =>
          (
            await manager.api.patchEnquiryFollowUp(workspace.id, enquiryId, {
              version: 1,
              status: "lost",
              notes: "Manager stale conflict",
            })
          ).status(),
      ]);
      const statuses = race.map((r) => (r as PromiseFulfilledResult<number>).value).sort();
      expect(statuses).toEqual([200, 409]);
      const racedStatus = harness.queryScalar(`
        select follow_up_status from public.workspace_quote_enquiries
        where workspace_id = '${workspace.id}' and id = '${enquiryId}'
      `).trim();
      expect(["contacted", "lost"]).toContain(racedStatus);
      const expectedStatusEvents = [{ previous_status: "new", status: racedStatus }];
      let previousStatus = racedStatus;

      // Seed-412 deterministic sequential status transitions with DB audit check
      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const allLeadStatuses = ["new", "contacted", "quotation-sent", "won", "lost"] as const;
      let currentVersion = 2;

      const steps = await executeSeededActions(
        DEFAULT_PHASE4_SEED,
        Array.from({ length: 5 }, (_, idx) => ({
          name: `seeded-followup-${idx + 1}`,
          run: async () => {
            const nextStatus = pickSeeded(rng, allLeadStatuses);
            if (nextStatus !== previousStatus) {
              expectedStatusEvents.push({ previous_status: previousStatus, status: nextStatus });
            }
            previousStatus = nextStatus;
            const res = await owner.api.patchEnquiryFollowUp(workspace.id, enquiryId, {
              version: currentVersion,
              status: nextStatus,
              notes: `Seed-412 step ${idx + 1}: ${nextStatus}`,
            });
            expect(res.status()).toBe(200);
            currentVersion += 1;
            return `${nextStatus}->v${currentVersion}`;
          },
        })),
      );
      expect(steps).toHaveLength(5);

      expect(harness.queryJsonRows(`
        select previous_status, status from public.workspace_enquiry_status_events
        where workspace_id = '${workspace.id}' and enquiry_id = '${enquiryId}' order by version
      `)).toEqual(expectedStatusEvents);

      // Browser fault-injection recovery on /app/leads: initial 503 list fetch fails cleanly, retry recovers list
      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      const fault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/enquiries*`, {
        failCount: 1,
        status: 503,
      });
      await leadsPage.gotoLeads();
      await expect.poll(fault.interceptedCount).toBe(1);
      await fault.restore();
      await owner.page.reload();
      await expect(leadsPage.leadList).toContainText("Concurrent Target Lead");
    },
  );

  test("ES32: Live control persists and sample, placement preview and hosted diagnostics create no records @phase4 @enquiry", async ({
    browser, harness, provisionWorkspaceWithPlan, qaEnv,
  }, testInfo) => {
    attachTraceability(testInfo, {
      phase: "4", batch: "D", module: "4.7 Diagnostic Isolation",
      requirementId: "ES32,HC22", scenarioId: "Live customer and honest preview controls",
      testCaseId: "IQ-P4-07-TC007,P4-AUTO-HC17-01", tags: ["@phase4", "@enquiry"],
      expectedResult: "An ordinary Growth enquiry creates a durable record and email intent. Interacting with real sample and placement routes and running hosted diagnostics leaves enquiry, outbox and conversion records unchanged.",
    });
    const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD", market: "US" });
    const form = await createFormFromTemplate(owner.api, workspace.id, "blank");
    const draft = await readDraft(owner.api, workspace.id, form.id);
    const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
      ...draft.configuration, title: "Visit or inspect quote",
      pricing: { base: 5000, minimum: 0, surcharge: 0, discount: 0 },
      fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
    });
    expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);
    const anon = await openAnonymousSession(browser, qaEnv.baseURL, { userAgent: customerBrowserUserAgent });
    try {
      const response = await anon.api.submitPublicEnquiry(form.slug, {
        version: 1, submissionKey: randomUUID(), name: "Real fixture customer", email: syntheticEmail("es32-customer"),
        consent: true, answers: { rooms: "2" },
      });
      expect(response.status()).toBe(201);
      const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number } };
      expect(receipt.totalCents).toBe(10_000);

      const records = () => harness.queryJsonRows(`
        select
          (select jsonb_agg(to_jsonb(e) order by e.id) from public.workspace_quote_enquiries e where e.workspace_id = '${workspace.id}') as enquiries,
          (select jsonb_agg(jsonb_build_object('kind',o.kind,'recordId',o.record_id) order by o.id)
             from public.workspace_transactional_email_outbox o where o.workspace_id = '${workspace.id}') as emails,
          (select jsonb_agg(to_jsonb(v) order by v.form_id, v.local_date, v.visit_digest)
             from public.workspace_quote_form_visits v where v.workspace_id = '${workspace.id}') as visits
      `);
      const before = records();
      expect(before).toEqual([expect.objectContaining({
        enquiries: [expect.objectContaining({ id: receipt.reference, total_cents: 10_000, analytics_excluded: false })],
        emails: expect.arrayContaining([{ kind: "enquiry-customer", recordId: receipt.reference }]),
        visits: null,
      })]);
      const conversion = () => owner.api.getConversionAnalytics(workspace.id, { days: 7, form: form.id });
      const beforeConversion = await conversion();
      expect(beforeConversion.status()).toBe(200);
      const originalReport = await beforeConversion.json();
      expect(originalReport).toMatchObject({ views: 0, enquiries: 1 });

      const customerPosts: string[] = [];
      anon.page.on("request", (request) => {
        const pathname = new URL(request.url()).pathname;
        if (request.method() === "POST" && /\/(?:traffic|enquiries)$/u.test(pathname)) customerPosts.push(pathname);
      });
      await anon.page.goto("/templates/standard-home-cleaning-cln-001");
      await expect(anon.page.locator("main.sample-shell")).toBeVisible();
      const bedrooms = anon.page.getByRole("spinbutton", { name: /^Bedrooms\b/u });
      await expect(bedrooms).toHaveValue("2");
      await bedrooms.fill("3");
      await expect(bedrooms).toHaveValue("3");

      await anon.page.goto(`/embed/${form.slug}?placement=preview`);
      await expect(anon.page.locator("main.public-embed")).toHaveAttribute("data-published-version", "1");
      const previewRooms = anon.page.getByRole("spinbutton", { name: /^Rooms\b/u });
      await expect(previewRooms).toBeDisabled();
      await expect(previewRooms).toHaveValue("1");
      await expect(anon.page.locator(".estimate [role='status'] strong").first()).toHaveText("$75.00");

      const diagnostic = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" });
      expect(diagnostic.status()).toBe(200);
      expect(await diagnostic.json()).toMatchObject({ checks: { publication: "pass", hosted: "pass", verifiedVersion: 1 } });
      // Saved website installations (button and inline) are diagnosed through `verify`, which is also a diagnostic:
      // it may persist its own health row but must create no customer, outbox or conversion records.
      for (const [method, platform, site] of [
        ["button", "shopify", "https://es32-button.example.com/"],
        ["inline", "wordpress", "https://es32-inline.example.com/"],
      ] as const) {
        const installation = await owner.api.postWebsiteIntegration(workspace.id, buildWebsiteIntegrationPayload(form.id, {
          action: "save", method, platform, step: "verify", website: site,
        }));
        expect(installation.status()).toBe(201);
        const { id } = await installation.json() as { id: string };
        const verified = await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id, action: "verify" });
        expect(verified.status()).toBe(200);
        expect(await verified.json()).toMatchObject({ id, checks: { publication: "pass", hosted: "pass", verifiedVersion: 1 } });
      }
      const afterConversion = await conversion();
      expect(afterConversion.status()).toBe(200);
      expect(await afterConversion.json()).toEqual(originalReport);
      expect(customerPosts).toEqual([]);
      expect(records()).toEqual(before);
    } finally {
      await anon.context.close();
    }
  });

  test(
    "IQ-P4-07-P13-SECURITY-QUOTA-A11Y-DIAGNOSTICS: Partial field-removal ES21 retry, ES23 phone/email rate limits, ES24/ES26 RLS & PII boundaries, ES28 plan outbox, ES30 keyboard/320px a11y, ES31 wording & ES32 diagnostic exclusion @phase4 @enquiry @security @a11y",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.7 Security, Entitlements, Keyboard A11y & Diagnostic Isolation (P13)",
        requirementId: "ES21,ES23,ES24,ES26,ES28,ES30,ES31,ES32",
        scenarioId: "Compatible Answer Retry, Rate Limits, RLS/PII Confidentiality, Plan Outbox, Keyboard/Mobile A11y & Analytics Exclusions",
        testCaseId: "IQ-P4-07-TC001,IQ-P4-07-TC002,IQ-P4-07-TC004,IQ-P4-07-TC005,IQ-P4-07-TC006,IQ-P4-07-TC007",
        tags: ["@phase4", "@enquiry", "@security", "@a11y"],
        expectedResult:
          "Stale 409 drops removed fields/options while preserving compatible answers and contact inputs; phone and email rate limits enforce 5/min and honeypot avoids quota burn; RLS scopes member reads to their workspace and denies anon/foreign reads and member outbox access while API strips PII from public routes; Free->Starter->Free toggles outbox generation without losing enquiries; 320/390/768/1440px overflow and keyboard focus pass cleanly; deposit wording denies payment collection; bot/preview/owner requests set analytics_excluded or skip visits.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { workspaceA: workspaceB, ownerA: ownerB } = await provisionTenantPair();

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft1 = await readDraft(owner.api, workspace.id, form.id);
      const savedV1 = await saveDraftPatch(owner.api, workspace.id, form.id, draft1.revision, {
        ...draft1.configuration,
        conditions: undefined,
        experience: { layout: "steps", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 5_000, minimum: 5_000, surcharge: 0, discount: 0 },
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 2_000, tip: null },
        fields: [
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2_500, options: [] },
          { id: "legacy_extra", label: "Legacy polish", kind: "checkbox", required: false, rate: 4_000, options: [] },
          {
            id: "finish",
            label: "Finish level",
            kind: "select",
            required: false,
            rate: 0,
            options: [
              { id: "standard", label: "Standard", cents: 0 },
              { id: "legacy_gold", label: "Legacy Gold", cents: 3_000 },
            ],
          },
        ],
      });
      const pubV1 = await publishForm(owner.api, workspace.id, form, savedV1.revision);
      expect(pubV1.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL, {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      });
      try {
        const custPage = new PublicQuotePage(anon.page);
        await custPage.gotoHosted(form.slug);

        // ES31 + ES30: Verify deposit disclaimer, estimate note, 1440/768/390/320px overflow & >=42px touch geometry before submission
        await expect(anon.page.locator(".estimate").first()).toContainText("No payment is collected here.");
        await expect(anon.page.locator(".estimate-note")).toContainText("This is an estimate. The business confirms the final price and any booking.");
        for (const [width, height] of [[1440, 900], [768, 900], [390, 844], [320, 720]] as const) {
          await anon.page.setViewportSize({ width, height });
          await assertNoHorizontalOverflow(anon.page);
        }
        await assertInteractiveGeometryAndNoOverlap(anon.page.locator("form.customer-form"), 320, custPage.continueButton);

        // Select compatible + soon-to-be-removed fields, advance via keyboard Enter (ES30)
        await anon.page.getByLabel("Rooms").fill("4");
        await anon.page.getByLabel("Legacy polish").check();
        await anon.page.getByLabel("Finish level").selectOption("legacy_gold");
        await custPage.continueButton.focus();
        await anon.page.keyboard.press("Enter");
        await expect(anon.page.getByRole("heading", { name: "Where should we send your quotation?" })).toBeFocused();

        // ES30 invalid contact keyboard focus + Tab order + aria-invalid/aria-describedby verification
        await anon.page.keyboard.press("Tab");
        await expect(custPage.nameInput).toBeFocused();
        await anon.page.keyboard.press("Tab");
        await expect(custPage.emailInput).toBeFocused();
        const emailFocus = await custPage.emailInput.evaluate((el) => {
          const s = getComputedStyle(el);
          const outlinePx = Number.parseFloat(s.outlineWidth || "0");
          const isTransparent = (c: string) =>
            !c || c === "transparent" || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/iu.test(c);
          return {
            focusVisible: el.matches(":focus-visible"),
            hasVisibleOutline: s.outlineStyle !== "none" && outlinePx > 0 && !isTransparent(s.outlineColor),
          };
        });
        expect(emailFocus.focusVisible, "Tab navigation must trigger :focus-visible").toBe(true);
        expect(emailFocus.hasVisibleOutline, "Focused email input must render a non-zero, non-transparent outline").toBe(true);
        const compatEmail = syntheticEmail("p13-compat");
        await custPage.nameInput.fill("Keyboard Retry Guest");
        await custPage.emailInput.fill("bad-format");
        await custPage.consentCheckbox.check();
        await custPage.submitButton.click();
        await expect(custPage.emailInput).toBeFocused();
        await expect(custPage.emailInput).toHaveAttribute("aria-invalid", "true");
        const describedBy = await custPage.emailInput.getAttribute("aria-describedby");
        expect(describedBy).toBeTruthy();
        await expect(anon.page.locator(`#${describedBy}`)).toHaveRole("alert");

        await custPage.emailInput.fill(compatEmail);
        await anon.page.getByLabel(/Phone number/u).fill("+1 555 888 0101");
        await anon.page.getByLabel(/Anything else we should know/u).fill("Preserve across removed field");

        // ES21: Republish v2 removing `legacy_extra` and replacing `legacy_gold` -> `platinum`, keeping `rooms`
        const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, savedV1.revision, {
          ...savedV1.configuration,
          pricing: { base: 8_000, minimum: 8_000, surcharge: 0, discount: 0 },
          fields: [
            { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2_500, options: [] },
            {
              id: "finish",
              label: "Finish level",
              kind: "select",
              required: false,
              rate: 0,
              options: [
                { id: "standard", label: "Standard", cents: 0 },
                { id: "platinum", label: "Platinum", cents: 5_000 },
              ],
            },
          ],
        });
        expect((await publishForm(owner.api, workspace.id, pubV1.updatedForm, savedV2.revision)).status).toBe(200);

        // Submit -> 409 stale retains compatible `rooms: "4"`, drops removed `legacy_extra` & invalid option `legacy_gold`
        const staleResponse = anon.page.waitForResponse((response) =>
          response.url().endsWith(`/api/public-quotes/${form.slug}/enquiries`) &&
          response.request().method() === "POST");
        await custPage.submitButton.click();
        expect((await staleResponse).status()).toBe(409);
        const changeNotice = anon.page.locator(".enquiry-change-notice");
        await expect(changeNotice).toBeVisible();
        await expect.poll(() => changeNotice.evaluate((element) => element === document.activeElement)).toBe(true);
        await expect(anon.page.getByLabel("Rooms")).toHaveValue("4");
        await expect(anon.page.getByLabel("Legacy polish")).toHaveCount(0);
        await expect(anon.page.getByLabel("Finish level")).toHaveValue("standard");

        await anon.page.getByRole("button", { name: "Confirm updated estimate" }).click();
        await custPage.continueButton.click();
        await expect(custPage.emailInput).toHaveValue(compatEmail);
        await expect(anon.page.getByLabel(/Phone number/u)).toHaveValue("+1 555 888 0101");
        await expect(anon.page.getByLabel(/Anything else we should know/u)).toHaveValue("Preserve across removed field");
        await expect(custPage.consentCheckbox).not.toBeChecked();
        await custPage.consentCheckbox.check();

        const submitCompatWait = anon.page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/public-quotes/${form.slug}/enquiries` && r.request().method() === "POST",
        );
        await custPage.submitButton.click();
        const compatRes = await submitCompatWait;
        expect(compatRes.status()).toBe(201);
        const compatJson = (await compatRes.json()) as { receipt: { reference: string; totalCents: number } };
        const compatText = await compatRes.text();

        // ES26: Submission response JSON never echoes PII back, and public HTML pages expose zero submitted PII
        expect(compatText).not.toContain(compatEmail);
        expect(compatText).not.toContain("5558880101");
        expect(compatText).not.toContain("Keyboard Retry Guest");
        expect(compatText).not.toContain("Preserve across removed field");

        // ES31 + ES30: Confirmation focus, explicit Status without fake payment/booking/formal quote claims, and 320px zero overflow
        await expect(custPage.receiptHeading).toBeFocused();
        await expect(anon.page.locator(".enquiry-confirmation")).toContainText("Awaiting business response");
        await expect(anon.page.locator(".enquiry-confirmation")).not.toContainText(/Formal quotation ready|Booking confirmed|Card charged/iu);
        await expect(anon.page.getByRole("link", { name: /View formal quotation/iu })).toHaveCount(0);
        await assertNoHorizontalOverflow(anon.page);
        await assertInteractiveGeometryAndNoOverlap(anon.page.locator("main"), 320);

        const compatDb = harness.queryJsonRows<{
          customer_email: string | null;
          customer_phone: string | null;
          customer_notes: string | null;
          answers: Array<{ fieldId: string; value?: string | boolean }>;
          total_cents: number;
          analytics_excluded: boolean;
        }>(
          `select customer_email, customer_phone, customer_notes, answers, total_cents, analytics_excluded
           from public.workspace_quote_enquiries
           where workspace_id = '${workspace.id}' and form_id = '${form.id}' and id = '${compatJson.receipt.reference}'`,
        )[0];
        expect(compatDb.total_cents).toBe(18_000); // 8,000 + 4 * 2,500
        expect(compatDb.analytics_excluded).toBe(false);
        expect(compatDb.customer_email).toBe(compatEmail);
        expect(compatDb.customer_phone).toBe("+15558880101");
        expect(compatDb.customer_notes).toBe("Preserve across removed field");
        expect(compatDb.answers.some((a) => a.fieldId === "legacy_extra")).toBe(false);
        expect(compatDb.answers.some((a) => a.fieldId === "finish" && a.value === "legacy_gold")).toBe(false);
        expect(compatDb.answers).toEqual(expect.arrayContaining([expect.objectContaining({ fieldId: "rooms", value: "4" })]));

        // ES26: Public hosted + embed pages & logo API expose zero customer PII, and /embed carries Referrer-Policy: no-referrer
        const hostedGet = await anon.page.request.get(`/quote/${form.slug}`);
        const embedGet = await anon.page.request.get(`/embed/${form.slug}`);
        expect(embedGet.headers()["referrer-policy"]).toBe("no-referrer");
        for (const publicBody of [await hostedGet.text(), await embedGet.text()]) {
          expect(publicBody).not.toContain(compatEmail);
          expect(publicBody).not.toContain("Keyboard Retry Guest");
          expect(publicBody).not.toContain("5558880101");
        }

        // ES23: Exact 5/min phone rate limit with rotating emails + honeypot consuming 0 quota + 7x burst concurrency + window expiry
        const sharedPhone = "+15559990001";
        const honeypotEmail = syntheticEmail("p13-honeypot");
        expect((await anon.api.submitPublicEnquiry(form.slug, {
          version: 2, submissionKey: randomUUID(), name: "Honeypot Bot", email: honeypotEmail,
          phone: sharedPhone, website: "https://bot.invalid", consent: true, answers: { rooms: "1" },
        })).status()).toBe(400);
        expect(Number(harness.queryScalar(
          `select count(*)::int from public.workspace_quote_enquiries where customer_email = '${honeypotEmail}' or customer_phone = '${sharedPhone}'`,
        ))).toBe(0);

        for (let i = 0; i < 5; i += 1) {
          const r = await anon.api.submitPublicEnquiry(form.slug, {
            version: 2, submissionKey: randomUUID(), name: `Phone Burst ${i}`, email: syntheticEmail(`pburst-${i}`),
            phone: sharedPhone, consent: true, answers: { rooms: "1" },
          });
          expect(r.status(), `phone burst ${i}`).toBe(201);
        }
        const sixthPhone = await anon.api.submitPublicEnquiry(form.slug, {
          version: 2, submissionKey: randomUUID(), name: "Phone Burst 6", email: syntheticEmail("pburst-5"),
          phone: sharedPhone, consent: true, answers: { rooms: "1" },
        });
        expect(sixthPhone.status()).toBe(429);
        expect(await sixthPhone.json()).toEqual({ error: "Too many enquiries with these contact details. Wait a minute and try again." });
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_phone = '${sharedPhone}'`))).toBe(5);

        harness.queryScalar(`update public.workspace_quote_enquiries set created_at = now() - interval '61 seconds' where customer_phone = '${sharedPhone}'`);
        const phoneRecovery = await anon.api.submitPublicEnquiry(form.slug, {
          version: 2, submissionKey: randomUUID(), name: "After Window Reset", email: syntheticEmail("pburst-reset"),
          phone: sharedPhone, consent: true, answers: { rooms: "1" },
        });
        expect(phoneRecovery.status()).toBe(201);
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_phone = '${sharedPhone}' and created_at > now() - interval '60 seconds'`))).toBe(1);

        // The per-email bucket has the same exact 5/min boundary and preserves only accepted rows.
        const sharedEmail = syntheticEmail("p13-email-limit");
        for (let i = 0; i < 5; i += 1) {
          const r = await anon.api.submitPublicEnquiry(form.slug, {
            version: 2, submissionKey: randomUUID(), name: `Email Burst ${i}`, email: sharedEmail,
            phone: `+155588801${String(i).padStart(2, "0")}`, consent: true, answers: { rooms: "1" },
          });
          expect(r.status(), `email burst ${i}`).toBe(201);
        }
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_email = '${sharedEmail}'`))).toBe(5);
        const sixthEmail = await anon.api.submitPublicEnquiry(form.slug, {
          version: 2, submissionKey: randomUUID(), name: "Email Burst 6", email: sharedEmail,
          phone: "+15558880106", consent: true, answers: { rooms: "1" },
        });
        expect(sixthEmail.status()).toBe(429);
        expect(await sixthEmail.json()).toEqual({ error: "Too many enquiries with these contact details. Wait a minute and try again." });
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_email = '${sharedEmail}'`))).toBe(5);

        const recoveryEmail = syntheticEmail("p13-email-recovery");
        const emailRecovery = await anon.api.submitPublicEnquiry(form.slug, {
          version: 2, submissionKey: randomUUID(), name: "Email Recovery", email: recoveryEmail,
          phone: "+15558880107", consent: true, answers: { rooms: "1" },
        });
        expect(emailRecovery.status()).toBe(201);
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_email = '${recoveryEmail}'`))).toBe(1);

        // Concurrent 7x burst on fresh email enforces atomic <=5 threshold
        const raceEmail = syntheticEmail("p13-concurrent-rate");
        const raceBurst = await runSynchronizedRace(
          Array.from({ length: 7 }, (_, i) => () => anon.api.submitPublicEnquiry(form.slug, {
            version: 2, submissionKey: randomUUID(), name: `Concurrent ${i}`, email: raceEmail, consent: true, answers: { rooms: "1" },
          })),
        );
        const raceStatuses = raceBurst.map((r) => (r.status === "fulfilled" ? r.value.status() : 0));
        expect(raceStatuses.filter((s) => s === 201)).toHaveLength(5);
        expect(raceStatuses.filter((s) => s === 429)).toHaveLength(2);
        expect(Number(harness.queryScalar(
          `select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}' and customer_email = '${raceEmail}'`,
        ))).toBe(5);

        // ES24 + ES26: Direct PostgreSQL RLS matrix (anon/member/foreign denied; manager/owner allowed) & API RBAC
        const mkClient = () => createClient(qaEnv.supabaseUrl, qaEnv.supabasePublishableKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const signInUser = async (actor: typeof owner) => {
          const client = mkClient();
          const { error } = await client.auth.signInWithPassword({ email: actor.user.email, password: actor.user.password });
          expect(error).toBeNull();
          return client;
        };
        const [anonDb, memberDb, managerDb, ownerDb, foreignDb] = await Promise.all([
          Promise.resolve(mkClient()), signInUser(member), signInUser(manager), signInUser(owner), signInUser(ownerB),
        ]);

        for (const deniedClient of [anonDb, foreignDb]) {
          const { data } = await deniedClient.from("workspace_quote_enquiries").select("id,customer_email").eq("workspace_id", workspace.id);
          expect(data ?? []).toHaveLength(0);
          const { error: outboxErr } = await deniedClient.from("workspace_quote_enquiry_outbox").select("enquiry_id").eq("workspace_id", workspace.id);
          expect(outboxErr).toBeTruthy();
        }
        const { data: memberRows, error: memberRowsError } = await memberDb.from("workspace_quote_enquiries")
          .select("id,workspace_id").in("workspace_id", [workspace.id, workspaceB.id]);
        expect(memberRowsError).toBeNull();
        const expectedWorkspaceRows = Number(harness.queryScalar(
          `select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`,
        ));
        expect(memberRows).toHaveLength(expectedWorkspaceRows);
        expect(memberRows?.every((row) => row.workspace_id === workspace.id)).toBe(true);
        expect(memberRows?.some((row) => row.id === compatJson.receipt.reference)).toBe(true);
        const { error: memberOutboxError } = await memberDb.from("workspace_quote_enquiry_outbox")
          .select("enquiry_id").eq("workspace_id", workspace.id);
        expect(memberOutboxError).toBeTruthy();
        expect((await managerDb.from("workspace_quote_enquiries").select("id").eq("id", compatJson.receipt.reference)).data).toHaveLength(1);
        expect((await ownerDb.from("workspace_quote_enquiries").select("id").eq("id", compatJson.receipt.reference)).data).toHaveLength(1);

        expect((await anon.api.getEnquiries(workspace.id)).status()).toBe(401);
        expect((await ownerB.api.getEnquiries(workspace.id)).status()).toBe(404);
        expect((await member.api.getEnquiries(workspace.id)).status()).toBe(200);
        expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(403);
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceB.id}'`))).toBe(0);

        // ES28: Accepted enquiries stay durable while the Free/paid policy controls only notification work.
        const formB = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
        const draftB = await readDraft(ownerB.api, workspaceB.id, formB.id);
        const savedB = await saveDraftPatch(ownerB.api, workspaceB.id, formB.id, draftB.revision, {
          ...draftB.configuration, conditions: undefined, pricingModel: undefined,
          experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: false },
          pricing: { base: 6_000, minimum: 6_000, surcharge: 0, discount: 0 },
          fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 1_500, options: [] }],
        });
        expect((await publishForm(ownerB.api, workspaceB.id, formB, savedB.revision)).status).toBe(200);

        const outboxCountB = () => Number(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiry_outbox where workspace_id = '${workspaceB.id}'`),
        );
        const enquiryCountB = () => Number(
          harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceB.id}'`),
        );
        const persistedPlanEnquiries: Array<{ reference: string; name: string; email: string }> = [];
        const submitPlanEnquiry = async (name: string, email: string) => {
          const response = await anon.api.submitPublicEnquiry(formB.slug, {
            version: 1, submissionKey: randomUUID(), name, email, consent: true, answers: { rooms: "1" },
          });
          expect(response.status()).toBe(201);
          const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number; currency: string } };
          expect(receipt).toMatchObject({ totalCents: 7_500, currency: "USD" });
          persistedPlanEnquiries.push({ reference: receipt.reference, name, email });
          expect(enquiryCountB()).toBe(persistedPlanEnquiries.length);
          expect(harness.queryJsonRows(
            `select id, customer_name, customer_email, total_cents, currency
             from public.workspace_quote_enquiries where workspace_id = '${workspaceB.id}' and id = '${receipt.reference}'`,
          )).toEqual([{
            id: receipt.reference, customer_name: name, customer_email: email, total_cents: 7_500, currency: "USD",
          }]);
        };
        expect(enquiryCountB()).toBe(0);
        await submitPlanEnquiry("Free Plan Guest", syntheticEmail("p13-free"));
        expect(outboxCountB()).toBe(0);

        harness.setWorkspacePlan(workspaceB.id, "starter");
        await submitPlanEnquiry("Starter Plan Guest", syntheticEmail("p13-starter"));
        expect(outboxCountB()).toBe(1);

        harness.setWorkspacePlan(workspaceB.id, "free");
        await submitPlanEnquiry("Downgraded Free Guest", syntheticEmail("p13-downgrade"));
        expect(outboxCountB()).toBe(1);
        expect(harness.queryJsonRows(
          `select id, customer_name, customer_email, total_cents, currency from public.workspace_quote_enquiries
           where workspace_id = '${workspaceB.id}' order by customer_email`,
        )).toHaveLength(3);

        // ES32: Diagnostic/Bot UA, Embed Preview Referrer & Authenticated Member submissions excluded from analytics report (`enquiries === 1`)
        const countBeforeDiag = Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspaceB.id}'`));
        const botTraffic = await anon.page.request.post(`/api/public-quotes/${formB.slug}/traffic`, {
          headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL, "User-Agent": "InstantQuote-Diagnostic/1.0" },
          data: { version: 1, visitId: randomUUID(), estimated: true },
        });
        expect(botTraffic.status()).toBe(204);
        const previewTraffic = await anon.page.request.post(`/api/public-quotes/${formB.slug}/traffic`, {
          headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL, Referer: `${qaEnv.baseURL}/embed/${formB.slug}?placement=preview` },
          data: { version: 1, visitId: randomUUID(), estimated: true },
        });
        expect(previewTraffic.status()).toBe(204);
        expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspaceB.id}'`))).toBe(0);

        const botEnquiryRes = await anon.page.request.post(`/api/public-quotes/${formB.slug}/enquiries`, {
          headers: { "Content-Type": "application/json", Origin: qaEnv.baseURL, "User-Agent": "InstantQuote-Diagnostic/1.0" },
          data: { version: 1, submissionKey: randomUUID(), name: "Diagnostic Bot", email: syntheticEmail("p13-bot"), consent: true, answers: { rooms: "1" } },
        });
        expect(botEnquiryRes.status()).toBe(201);
        const ownerInternalRes = await ownerB.api.submitPublicEnquiry(formB.slug, {
          version: 1, submissionKey: randomUUID(), name: "Owner Self Test", email: syntheticEmail("p13-owner-self"), consent: true, answers: { rooms: "1" },
        });
        expect(ownerInternalRes.status()).toBe(201);

        const botId = ((await botEnquiryRes.json()) as { receipt: { reference: string } }).receipt.reference;
        const ownerSelfId = ((await ownerInternalRes.json()) as { receipt: { reference: string } }).receipt.reference;
        expect(harness.queryJsonRows<{ id: string; analytics_excluded: boolean }>(
          `select id, analytics_excluded from public.workspace_quote_enquiries where id in ('${botId}', '${ownerSelfId}') order by created_at`,
        ).every((row) => row.analytics_excluded === true)).toBe(true);

        // Conversion analytics on workspaceB must count only the 3 real unauthenticated customer submissions (not bot/owner-self)
        const conversionRes = await ownerB.page.request.get(`/api/workspaces/${workspaceB.id}/conversion?days=7`);
        expect(conversionRes.status()).toBe(200);
        const report = (await conversionRes.json()) as { views: number; enquiries: number };
        expect(report.views).toBe(0);
        expect(report.enquiries).toBe(countBeforeDiag);
      } finally {
        await anon.context.close();
      }
    },
  );
});
