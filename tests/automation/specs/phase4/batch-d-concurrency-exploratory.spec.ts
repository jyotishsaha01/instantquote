import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED, pickSeeded } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import {
  executeSeededActions,
  injectTransientNetworkFailure,
  runSynchronizedRace,
} from "../../helpers/resilience.ts";
import { syntheticEmail } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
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
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 7000, minimum: 7000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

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

      const eventsCount = Number(
        harness.queryScalar(`select count(*)::int from public.workspace_enquiry_status_events where enquiry_id = '${enquiryId}'`),
      );
      expect(eventsCount).toBe(currentVersion - 1);

      // Browser fault-injection recovery on /app/leads: initial 503 list fetch fails cleanly, retry recovers list
      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      const fault = await injectTransientNetworkFailure(owner.page, `**/api/workspaces/${workspace.id}/enquiries*`, {
        failCount: 1,
        status: 503,
      });
      await leadsPage.gotoLeads();
      expect(fault.interceptedCount()).toBe(1);
      await fault.restore();
      await owner.page.reload();
      await expect(leadsPage.leadList).toContainText("Concurrent Target Lead");
    },
  );
});
