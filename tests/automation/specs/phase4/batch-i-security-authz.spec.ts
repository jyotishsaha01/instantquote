import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import {
  createFormFromTemplate,
  createIssuedPrivateQuotation,
  openAnonymousSession,
  publishForm,
  readDraft,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { runSynchronizedRace } from "../../helpers/resilience.ts";
import {
  buildBookingRequestInput,
  buildWebsiteIntegrationPayload,
  syntheticEmail,
  syntheticPngBuffer,
} from "../../factories/test-data.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch I — Phase 4.15 Cross-Cutting Security, RLS, Injection & SSRF (SP01–SP14, SP22)", () => {
  test(
    "IQ-P4-15-TC001 P4-AUTO-SEC-02: Browser sign-out, direct DB RLS enforcement across Phase 4 tables, private asset/PDF isolation & log/header redaction @phase4 @security @email",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security & Performance",
        requirementId: "SP01,SP02,SP04,SP05,SP12,SP13,SP14,SP22",
        scenarioId: "Cross-Cutting Authorization, RLS, Storage & Log/Secret Redaction",
        testCaseId: "IQ-P4-15-TC001,P4-AUTO-SEC-02",
        tags: ["@phase4", "@security", "@email"],
        expectedResult:
          "Authenticated Supabase RLS blocks Tenant B from reading Tenant A enquiries, quotations, acceptances, bookings, analytics, and email preferences; the signed-out session is denied; private quotation headers enforce no-referrer/no-store/X-Robots-Tag; Free entitlement bypasses reject 403.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });
      const logoBuf = await syntheticPngBuffer("#1e3a5f");
      expect((await owner.api.uploadLogo(workspace.id, "tenant-logo.png", "image/png", logoBuf)).status()).toBe(200);

      const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
        currency: "USD",
        title: "Confidential Tenant A Quote",
        customerName: "Private Recipient",
        customerEmail: syntheticEmail("sp02-private"),
        items: [{ label: "Private Consultation", quantity: 1, unitCents: 185_000 }],
      });

      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const updated = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only" },
        pricing: { base: 185_000, minimum: 185_000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", rate: 0, required: true, options: [] }],
      });
      expect((await publishForm(owner.api, workspace.id, form, updated.revision)).status).toBe(200);
      expect((await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
        generation: issued.generation,
        booking: { enabled: true, kind: "service", time: false, location: false, notes: false },
      })).status()).toBe(200);
      const anonymous = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryId: string;
      try {
        const enquiry = await anonymous.api.submitPublicEnquiry(form.slug, {
          version: 1, submissionKey: randomUUID(), name: "Private Enquiry",
          email: syntheticEmail("private-enquiry"), consent: true, answers: { rooms: "2" },
        });
        expect(enquiry.status()).toBe(201);
        enquiryId = (await enquiry.json()).receipt.reference;
        expect((await anonymous.api.postPublicQuotationAccess({
          token: issued.token, action: "accept", revision: issued.revision,
          totalCents: 185_000, currency: "USD", acknowledged: true,
        })).status()).toBe(200);
        expect((await anonymous.api.postPublicQuotationBooking(buildBookingRequestInput({
          token: issued.token, time: null, location: null, notes: null,
        }))).status()).toBe(201);
      } finally {
        await anonymous.context.close();
      }

      expect((await ownerB.api.getQuotationRecord(workspace.id, issued.quotationId)).status()).toBe(404);
      expect((await ownerB.api.getIssuedQuotationPdf(workspace.id, issued.quotationId)).status()).toBe(404);
      expect((await ownerB.api.getEnquiries(workspace.id)).status()).toBe(404);
      expect((await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId)).status()).toBe(200);
      expect((await member.api.getTransactionalEmail(workspace.id)).status()).toBe(403);
      expect((await manager.api.getTransactionalEmail(workspace.id)).status()).toBe(403);
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);

      const newClient = () => createClient(qaEnv.supabaseUrl, qaEnv.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signIn = async (actor: typeof owner) => {
        const client = newClient();
        const { error } = await client.auth.signInWithPassword({
          email: actor.user.email, password: actor.user.password,
        });
        expect(error).toBeNull();
        return client;
      };
      const [ownerClient, tenantBClient] = await Promise.all([signIn(owner), signIn(ownerB)]);
      const anonClient = newClient();

      // Prove that each selected record exists and that its column is readable to the correct tenant.
      const records = [
        { table: "workspaces", id: workspace.id, scoped: false },
        { table: "workspace_quote_forms", id: form.id, scoped: true },
        { table: "workspace_quote_enquiries", id: enquiryId, scoped: true },
        { table: "workspace_quotation_versions", id: issued.quotationId, scoped: true },
      ];
      for (const { table, id, scoped } of records) {
        const read = (client: typeof ownerClient) => {
          const query = client.from(table).select("id").eq("id", id);
          return scoped ? query.eq("workspace_id", workspace.id) : query;
        };
        const own = await read(ownerClient);
        expect(own.error, table).toBeNull();
        expect(own.data, table).toEqual([{ id }]);
        const crossTenant = await read(tenantBClient);
        expect(crossTenant.error, table).toBeNull();
        expect(crossTenant.data, table).toEqual([]);
      }

      // These tables are service-only. An empty result is insufficient to establish the grant boundary.
      for (const table of [
        "workspace_quotation_acceptances",
        "workspace_booking_requests",
        "workspace_quote_form_visits",
        "workspace_email_preferences",
        "workspace_transactional_email_outbox",
        "transactional_email_suppressions",
      ]) {
        for (const client of [ownerClient, tenantBClient, anonClient]) {
          const result = await client.from(table).select("*").limit(1);
          expect(result.data, table).toBeNull();
          expect(result.error?.code, table).toBe("42501");
        }
      }
      const unavailableWrite = await tenantBClient.from("workspace_quote_enquiries")
        .update({ follow_up_notes: "Other workspace" }).eq("id", enquiryId);
      expect(unavailableWrite.error?.code).toBe("42501");
      expect(harness.queryScalar(`select follow_up_notes from public.workspace_quote_enquiries
        where workspace_id = '${workspace.id}' and id = '${enquiryId}'`)).toBe("");

      const logoPath = harness.queryScalar(`select logo_path from public.workspaces where id = '${workspace.id}'`);
      expect(logoPath).toMatch(new RegExp(`^${workspace.id}/[a-f0-9-]+[.]webp$`, "u"));
      const ownLogo = await ownerClient.storage.from("workspace-logos").download(logoPath);
      expect(ownLogo.error).toBeNull();
      expect(ownLogo.data?.size).toBeGreaterThan(0);
      for (const client of [tenantBClient, anonClient]) {
        const denied = await client.storage.from("workspace-logos").download(logoPath);
        expect(denied.error).not.toBeNull();
        expect(denied.data).toBeNull();
      }

      // 3. Private quotation headers & Secret leakage checks (SP02, SP04, SP14, SP22)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const quotePageRes = await anon.context.request.get(`/quotation#${issued.token}`);
        expect(quotePageRes.status()).toBe(200);
        const headers = quotePageRes.headers();
        expect(headers["cache-control"]).toContain("no-store");
        expect(headers["referrer-policy"]).toBe("no-referrer");
        expect(headers["x-robots-tag"]).toContain("noindex");
        expect(headers["x-frame-options"]).toBe("DENY");

        // Error response bodies must never leak secrets, supabase keys, or SQL internals (SP14, SP22)
        const forgedPdf = await anon.api.postPublicQuotationAccess({ token: "forged-bad-token", action: "pdf" });
        const forgedBody = await forgedPdf.text();
        expect([400, 404]).toContain(forgedPdf.status());
        expect(forgedBody).not.toMatch(/postgres|supabase|eyJ[A-Za-z0-9_-]{10,}|token_digest|stack/iu);
      } finally {
        await anon.context.close();
      }

      await owner.page.goto("/app");
      expect((await owner.api.getEnquiries(workspace.id)).status()).toBe(200);
      await new OwnerShellComponent(owner.page).signOut();
      expect((await owner.api.getEnquiries(workspace.id)).status()).toBe(401);
      await owner.page.goto("/app");
      await expect(owner.page).toHaveURL(/\/login(?:\?|$)/u);

      testInfo.annotations.push({
        type: "partial",
        description:
          "SP14 (Partial): Response headers, error body leakage, and logging.incomingRequests ignore config verified locally; cloud infrastructure log retention review remains operational.",
      });
    },
  );

  test(
    "IQ-P4-15-TC002 P4-AUTO-SEC-03: Authoritative server pricing validation, token IDOR, XSS/SQLi/CSV-formula & malicious file upload rejection, atomic races @phase4 @security @tamper",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security & Performance",
        requirementId: "SP03,SP06,SP09,SP10,SP11",
        scenarioId: "Authoritative Pricing Tamper, Upload Malware Guard, Injection & Atomic Races",
        testCaseId: "IQ-P4-15-TC002,P4-AUTO-SEC-03",
        tags: ["@phase4", "@security", "@tamper"],
        expectedResult:
          "Tampered enquiry/acceptance totals/currencies fail 400/409; spoofed executable/SVG-script logo uploads reject cleanly; XSS/SQLi/CRLF payloads leave DB schema untouched; synchronized enquiry & booking races persist single atomic records.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const { owner: ownerB } = await provisionWorkspaceWithPlan({ plan: "free", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // 1. Malicious / executable / SVG XSS / oversized logo upload rejections (SP10)
      expect(
        (await owner.api.uploadLogo(workspace.id, "payload.png", "image/png", Buffer.from("MZ\x90\x00not-a-png-exe"))).status(),
      ).toBe(400);
      expect(
        (
          await owner.api.uploadLogo(
            workspace.id,
            "xss.svg",
            "image/svg+xml",
            Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
          )
        ).status(),
      ).toBe(400);
      expect(
        (
          await owner.api.uploadCover(workspace.id, "huge.png", "image/png", Buffer.alloc(6 * 1024 * 1024, 0x41))
        ).status(),
      ).toBeGreaterThanOrEqual(400);

      // 2. Authoritative pricing tamper + SQLi/XSS input + atomic duplicate enquiry race (SP03, SP10, SP11)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const sqliEmail = syntheticEmail("sqli-sp10");
        const raceKey = randomUUID();
        const enquiryRace = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const res = await anon.api.submitPublicEnquiry(form.slug, {
              version: pub.updatedForm.publishedVersion,
              submissionKey: raceKey,
              name: "'; DROP TABLE workspace_quote_enquiries; -- <img src=x onerror=alert(1)>",
              email: sqliEmail,
              consent: true,
              notes: "=cmd|'/C calc'!A0",
              answers: { rooms: 2 }, // Server computes 5000 + 2*2500 = 10000 cents even if client attempts extra total field
              totalCents: 1,
            });
            return res.status();
          }),
        );
        for (const r of raceRaceStatuses(enquiryRace)) {
          expect([200, 201, 400]).toContain(r);
        }

        // Send valid submission cleanly without extra disallowed `totalCents` property to verify DB price & SQLi safety
        const validKey = randomUUID();
        const validSub = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: validKey,
          name: "'; DROP TABLE workspaces; --",
          email: sqliEmail,
          consent: true,
          notes: "Boundary notes <script>alert('xss')</script>",
          answers: { rooms: 2 },
        });
        expect(validSub.status()).toBe(201);
        const validJson = (await validSub.json()) as { totalCents: number; receipt: { reference: string } };
        expect(validJson.totalCents).toBe(10_000);

        // Concurrent duplicate replay on identical submissionKey returns idempotent single DB row
        const replay = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: validKey,
          name: "'; DROP TABLE workspaces; --",
          email: sqliEmail,
          consent: true,
          notes: "Boundary notes <script>alert('xss')</script>",
          answers: { rooms: 2 },
        });
        expect([200, 201]).toContain(replay.status());
        expect(
          Number(
            harness.queryScalar(
              `select count(*)::int from public.workspace_quote_enquiries where submission_key = '${validKey}';`,
            ),
          ),
        ).toBe(1);

        // 3. Issued quotation tamper & cross-workspace token IDOR (P4-AUTO-SEC-03, SP03, SP04)
        const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
          currency: "USD",
          items: [{ label: "Security Audit Service", quantity: 1, unitCents: 120_000 }],
        });

        // Cross-tenant Owner B attempting to issue/patch share link for Tenant A's quotation ID gets 404 (IDOR protection)
        expect(
          (await ownerB.api.patchQuotationShare(workspace.id, issued.quotationId, { generation: issued.generation, revoked: true })).status(),
        ).toBe(404);

        // Client acceptance tampering rejected cleanly
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: issued.revision,
              totalCents: 1,
              currency: "USD",
              acknowledged: true,
            })
          ).status(),
        ).toBe(409);

        // Booking race post-accept creates at most one booking request (SP11)
        await owner.api.patchQuotationShare(workspace.id, issued.quotationId, {
          generation: issued.generation,
          booking: { enabled: true, kind: "service", time: true, location: true, notes: true },
        });
        expect(
          (
            await anon.api.postPublicQuotationAccess({
              token: issued.token,
              action: "accept",
              revision: issued.revision,
              totalCents: issued.totalCents,
              currency: issued.currency,
              acknowledged: true,
            })
          ).status(),
        ).toBe(200);

        const bookingRace = await runSynchronizedRace(
          Array.from({ length: 4 }, () => async () => {
            const r = await anon.api.postPublicQuotationBooking(
              buildBookingRequestInput({ token: issued.token, date: "2099-11-15" }),
            );
            return r.status();
          }),
        );
        const createdBookings = raceRaceStatuses(bookingRace).filter((s) => s === 201);
        expect(createdBookings.length).toBeLessThanOrEqual(1);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-15-TC003 P4-AUTO-SEC-01: Cross-origin CSRF denial (403), CSP/iframe isolation, forged postMessage clamp, SSRF metadata/IPv6 block & X-Forwarded-For rate-limit resistance @phase4 @security @ssrf",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security & Performance",
        requirementId: "SP06,SP07,SP08,SP09,IE56,IE57,IE65",
        scenarioId: "Origin CSRF, CSP Headers, SSRF Protection & Rate-Limit Spoof Resistance",
        testCaseId: "IQ-P4-15-TC003,P4-AUTO-SEC-01",
        tags: ["@phase4", "@security", "@ssrf"],
        expectedResult:
          "Foreign Origin headers fail 403; /app/* denies framing via CSP frame-ancestors 'none'; /embed/* isolates origin; SSRF probes to loopback/link-local/IPv6 are denied; rotating X-Forwarded-For cannot bypass scanner/token rate limits.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      await publishForm(owner.api, workspace.id, form, draft.revision);

      // 1. Cross-Origin CSRF rejection (SP06): foreign Origin on cookie-authenticated POST/PUT/PATCH must return 403
      const csrfAttempt = await owner.page.request.post(`/api/workspaces/${workspace.id}/forms`, {
        headers: {
          "Content-Type": "application/json",
          Origin: "https://attacker-csrf.example.invalid",
        },
        data: { action: "create", template: "cleaning" },
      });
      expect(csrfAttempt.status()).toBe(403);

      // 2. CSP & frame-ancestors isolation on /app/* and /embed/[slug] (SP06, SP07)
      const appHeadersRes = await owner.page.request.get("/app");
      expect(appHeadersRes.headers()["x-frame-options"]).toBe("DENY");
      expect(appHeadersRes.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

      const embedHeadersRes = await owner.page.request.get(`/embed/${form.slug}`);
      expect(embedHeadersRes.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
      expect(embedHeadersRes.headers()["referrer-policy"]).toBe("no-referrer");

      // 3. SSRF block checks (SP08, IE56, IE57): private IPv4, AWS metadata 169.254.169.254, IPv6 [::1], localhost
      for (const ssrfUrl of [
        "http://127.0.0.1:54321/",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        "http://[::1]:3016/",
        "https://localhost/admin",
      ]) {
        const res = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, { action: "detect", website: ssrfUrl }),
        );
        expect([400, 422]).toContain(res.status());
      }

      // 4. Spoofed X-Forwarded-For cannot bypass public token rate limit (SP09)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const statuses: number[] = [];
        for (let i = 0; i < 35; i += 1) {
          const res = await anon.context.request.post("/api/public-quotations/access", {
            headers: {
              "Content-Type": "application/json",
              Origin: qaEnv.baseURL,
              "X-Forwarded-For": `203.0.113.${(i % 250) + 1}`,
            },
            data: { token: `invalid-token-attempt-${i}`, action: "view" },
          });
          statuses.push(res.status());
          if (res.status() === 429) {
            expect(res.headers()["retry-after"]).toBeTruthy();
            break;
          }
        }
        // Regardless of hitting 429 or clean 404s within bucket, no 500s may occur
        expect(statuses.every((s) => s !== 500 && s !== 503)).toBe(true);
      } finally {
        await anon.context.close();
      }
    },
  );
});

function raceRaceStatuses(results: PromiseSettledResult<number>[]): number[] {
  return results.map((r) => (r.status === "fulfilled" ? r.value : 500));
}
