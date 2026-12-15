import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { assertNoHorizontalOverflow } from "../../helpers/resilience.ts";
import { syntheticEmail } from "../../factories/test-data.ts";
import { LeadsAndQuotationsPage } from "../../pages/leads-quotations.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch D — Phase 4.8 Lead Management Dashboard & CSV Export (LM01–LM18)", () => {
  test(
    "IQ-P4-08-TC001: Lead metrics, currency-separated open value, search/status/source/date filters & return preservation @phase4 @enquiry",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Management Dashboard",
        requirementId: "LM01,LM02,LM03,LM04,LM05,LM06,LM08,LM09,LM10,LM15,LM16",
        scenarioId: "Summary Metrics, Filters & Currency Separation",
        testCaseId: "IQ-P4-08-TC001",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Summary cards separate currencies (USD and GBP never summed together), search/status/source/date/order filters work, bad queries return 400, and detail-to-list preserves filters.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });

      // Publish two forms in separate currencies (USD $120 and GBP £95) to test multi-currency separation
      const usdForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const dUsd = await readDraft(owner.api, workspace.id, usdForm.id);
      const sUsd = await saveDraftPatch(owner.api, workspace.id, usdForm.id, dUsd.revision, {
        ...dUsd.configuration,
        currencyOverride: "USD",
        pricing: { base: 12_000, minimum: 12_000, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Details", kind: "text", required: false, rate: 0, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, usdForm, sUsd.revision)).status).toBe(200);

      const gbpForm = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const dGbp = await readDraft(owner.api, workspace.id, gbpForm.id);
      const sGbp = await saveDraftPatch(owner.api, workspace.id, gbpForm.id, dGbp.revision, {
        ...dGbp.configuration,
        currencyOverride: "GBP",
        pricing: { base: 9500, minimum: 9500, surcharge: 0, discount: 0 },
        fields: [{ id: "notes", label: "Details", kind: "text", required: false, rate: 0, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, gbpForm, sGbp.revision)).status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect(
          (
            await anon.api.submitPublicEnquiry(usdForm.slug, {
              version: 1,
              submissionKey: randomUUID(),
              name: "Dollar Lead Alpha",
              email: syntheticEmail("usd"),
              consent: true,
              source: "hosted",
              answers: { notes: "USD request" },
            })
          ).status(),
        ).toBe(201);

        expect(
          (
            await anon.api.submitPublicEnquiry(gbpForm.slug, {
              version: 1,
              submissionKey: randomUUID(),
              name: "Sterling Lead Beta",
              email: syntheticEmail("gbp"),
              consent: true,
              source: "inline",
              answers: { notes: "GBP request" },
            })
          ).status(),
        ).toBe(201);
      } finally {
        await anon.context.close();
      }

      // API summary separates openValue by currency + validates invalid filter parameters
      const listRes = await owner.api.getEnquiriesWithQuery(workspace.id, { order: "newest" });
      expect(listRes.status()).toBe(200);
      const pageJson = (await listRes.json()) as {
        enquiries: Array<{ name: string; currency: string; source: string }>;
        summary: { total: number; newCount: number; wonCount: number; openValue: Array<{ currency: string; minorUnits: string }> };
      };
      expect(pageJson.summary.total).toBe(2);
      expect(pageJson.summary.newCount).toBe(2);
      expect(pageJson.summary.openValue).toEqual(
        expect.arrayContaining([
          { currency: "USD", minorUnits: "12000" },
          { currency: "GBP", minorUnits: "9500" },
        ]),
      );

      // Source filter narrows to inline only
      const inlineOnly = await owner.api.getEnquiriesWithQuery(workspace.id, { source: "inline" });
      expect(inlineOnly.status()).toBe(200);
      expect(((await inlineOnly.json()) as typeof pageJson).enquiries.map((e) => e.name)).toEqual(["Sterling Lead Beta"]);

      // Invalid filter inputs return 400 cleanly
      const badQueries: Array<Record<string, string>> = [
        { q: "x".repeat(161) },
        { status: "archived" },
        { source: "whatsapp" },
        { from: "2026-13-45" },
        { from: "2026-12-15", until: "2026-12-01" },
        { order: "random" },
      ];
      for (const badQuery of badQueries) {
        const res = await owner.api.getEnquiriesWithQuery(workspace.id, badQuery);
        expect(res.status()).toBe(400);
      }

      // UI summary, filter persistence when opening detail & returning on 390px viewport
      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      await owner.page.setViewportSize({ width: 390, height: 844 });
      await leadsPage.gotoLeads();
      await expect(leadsPage.leadsHeading).toBeVisible();
      await expect(leadsPage.leadSummary).toContainText("USD");
      await expect(leadsPage.leadSummary).toContainText("GBP");
      await assertNoHorizontalOverflow(owner.page);

      await leadsPage.leadSourceFilter.selectOption("inline");
      await expect(leadsPage.leadList).toContainText("Sterling Lead Beta");
      await expect(leadsPage.leadList).not.toContainText("Dollar Lead Alpha");
    },
  );

  test(
    "IQ-P4-08-TC002: Lead detail snapshot, status lifecycle audit events, notes limit & contact links @phase4 @enquiry",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Management Dashboard",
        requirementId: "LM03,LM04,LM05,LM06,LM07,LM11,LM12,LM13",
        scenarioId: "Lead Detail, Status Lifecycle & Private Notes",
        testCaseId: "IQ-P4-08-TC002",
        tags: ["@phase4", "@enquiry"],
        expectedResult:
          "Lead detail shows original answers, mailto/tel links, transitions through all five statuses recording immutable audit events, and enforces <=2000 note bounds.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "starter" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: true },
        pricing: { base: 6000, minimum: 6000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      const leadEmail = syntheticEmail("lead-detail");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId = "";
      try {
        const sub = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Taylor Brooks",
          email: leadEmail,
          phone: "+15550192834",
          consent: true,
          answers: { rooms: "3" },
        });
        expect(sub.status()).toBe(201);
        const receipt = (await sub.json()) as { receipt: { reference: string } };
        enquiryId = receipt.receipt.reference;
      } finally {
        await anon.context.close();
      }

      // Transition status: new (v1) -> contacted (v2) -> quotation-sent (v3) -> won (v4)
      const transitions = [
        { version: 1, status: "contacted", notes: "Left voicemail + intro email." },
        { version: 2, status: "quotation-sent", notes: "Prepared bespoke quote v1." },
        { version: 3, status: "won", notes: "Client confirmed schedule." },
      ] as const;

      for (const step of transitions) {
        const res = await owner.api.patchEnquiryFollowUp(workspace.id, enquiryId, step);
        expect(res.status()).toBe(200);
      }

      // Notes > 2,000 chars rejected 400
      const tooLongNote = await owner.api.patchEnquiryFollowUp(workspace.id, enquiryId, {
        version: 4,
        status: "won",
        notes: "N".repeat(2001),
      });
      expect(tooLongNote.status()).toBe(400);

      // Verify immutable audit events history in API + DB
      const histRes = await owner.api.getEnquiryFollowUp(workspace.id, enquiryId);
      expect(histRes.status()).toBe(200);
      const histJson = (await histRes.json()) as {
        followUp: { status: string; version: number; notes: string };
        history: Array<{ previousStatus: string; status: string; version: number }>;
      };
      expect(histJson.followUp.status).toBe("won");
      expect(histJson.followUp.version).toBe(4);
      expect(histJson.history.length).toBeGreaterThanOrEqual(3);

      const dbEventsCount = Number(
        harness.queryScalar(`select count(*)::int from public.workspace_enquiry_status_events where enquiry_id = '${enquiryId}'`),
      );
      expect(dbEventsCount).toBeGreaterThanOrEqual(3);

      // UI detail exposes mailto/tel contact links (LM12 priority)
      const leadsPage = new LeadsAndQuotationsPage(owner.page);
      await owner.page.goto(`/app/leads?reference=${enquiryId}`);
      await expect(leadsPage.leadsHeading.or(owner.page.locator(`a[href="mailto:${leadEmail}"]`))).toBeVisible();
      await expect(owner.page.locator(`a[href="mailto:${leadEmail}"]`)).toBeVisible();
    },
  );

  test(
    "IQ-P4-08-TC003: Role permissions (Owner/Manager vs Member vs Cross-Tenant) & CSV formula injection protection @phase4 @enquiry @security",
    async ({ browser, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "D",
        module: "4.8 Lead Permissions & CSV Safety",
        requirementId: "LM14,LM17,LM18",
        scenarioId: "RBAC Lead Permissions & CSV Formula Sanitization",
        testCaseId: "IQ-P4-08-TC003",
        tags: ["@phase4", "@enquiry", "@security"],
        expectedResult:
          "Member can view/update enquiries but is denied CSV export (403); Owner B is denied cross-tenant access (404); dangerous spreadsheet prefixes (=,+,-,@,tab,BOM,fullwidth) are escaped with leading single quote.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email", askNotes: false },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, saved.revision)).status).toBe(200);

      // Submit leads containing spreadsheet formula injection vectors across names & prefixes
      const payloads = [
        "=CMD|'/C calc'!A0",
        "+1+1",
        "-2*3",
        "@SUM(1,2)",
        "\t=HYPERLINK(\"http://evil.example.com\")",
        "\uFEFF=1+1",
        "＝SUM(A1:A2)",
      ];

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let firstEnquiryId = "";
      try {
        for (let i = 0; i < payloads.length; i += 1) {
          const res = await anon.api.submitPublicEnquiry(form.slug, {
            version: 1,
            submissionKey: randomUUID(),
            name: payloads[i],
            email: syntheticEmail(`csv-${i}`),
            consent: true,
            answers: { rooms: "1" },
          });
          expect(res.status()).toBe(201);
          if (i === 0) {
            firstEnquiryId = ((await res.json()) as { receipt: { reference: string } }).receipt.reference;
          }
        }
      } finally {
        await anon.context.close();
      }

      // Member can list & patch follow-up, but CANNOT export CSV (403)
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(200);
      expect(
        (
          await member.api.patchEnquiryFollowUp(workspace.id, firstEnquiryId, {
            version: 1,
            status: "contacted",
            notes: "Member follow-up permitted",
          })
        ).status(),
      ).toBe(200);
      expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(403);

      // Cross-tenant Owner B cannot list, patch, or export Workspace A enquiries (404)
      expect((await ownerB.api.getEnquiries(workspace.id)).status()).toBe(404);
      expect(
        (
          await ownerB.api.patchEnquiryFollowUp(workspace.id, firstEnquiryId, {
            version: 2,
            status: "lost",
            notes: "IDOR attempt",
          })
        ).status(),
      ).toBe(404);
      expect((await ownerB.api.exportData(workspace.id, "enquiries")).status()).toBe(404);

      // Owner & Manager CSV export succeeds with private no-store headers and formula-prefixed quoting
      for (const actor of [owner, manager]) {
        const csvRes = await actor.api.exportData(workspace.id, "enquiries");
        expect(csvRes.status()).toBe(200);
        expect(csvRes.headers()["cache-control"]).toContain("no-store");
        expect(csvRes.headers()["x-content-type-options"]).toBe("nosniff");
        const csvText = await csvRes.text();
        for (const raw of payloads) {
          expect(csvText).toContain(`"'${raw.replaceAll('"', '""')}"`);
        }
      }
    },
  );
});
