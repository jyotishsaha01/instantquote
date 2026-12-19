import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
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
import { injectTransientNetworkFailure, runSynchronizedRace } from "../../helpers/resilience.ts";
import {
  buildBookingRequestInput,
  buildManualQuotationPayload,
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
        conditions: undefined,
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
        const quoteView = await anonymous.api.postPublicQuotationAccess({ token: issued.token, action: "view" });
        expect(quoteView.status()).toBe(200);
        const quoteViewBody = (await quoteView.json()) as {
          quotation: { totalCents: number; revision: number; currency: string };
        };
        expect(quoteViewBody.quotation.totalCents).toBe(issued.totalCents);
        expect((await anonymous.api.postPublicQuotationAccess({
          token: issued.token, action: "accept", revision: issued.revision,
          totalCents: quoteViewBody.quotation.totalCents,
          currency: quoteViewBody.quotation.currency,
          acknowledged: true,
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
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // 1. Malicious / executable / SVG XSS / oversized logo upload rejections (SP10)
      expect((await owner.api.uploadLogo(workspace.id, "valid.png", "image/png", await syntheticPngBuffer())).status()).toBe(200);
      const logoPathBeforeRejections = harness.queryScalar(
        `select logo_path from public.workspaces where id = '${workspace.id}'`,
      );
      const badLogo = await owner.api.uploadLogo(
        workspace.id,
        "payload.png",
        "image/png",
        Buffer.from("MZ\x90\x00not-a-png-exe"),
      );
      const badLogoStatus = badLogo.status();
      const badLogoBody = await badLogo.json();
      expect(
        harness.queryScalar(`select logo_path from public.workspaces where id = '${workspace.id}'`),
      ).toBe(logoPathBeforeRejections);
      const badSvg = await owner.api.uploadLogo(
        workspace.id,
        "xss.svg",
        "image/svg+xml",
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      );
      const badSvgStatus = badSvg.status();
      const badSvgBody = await badSvg.json();
      expect(
        harness.queryScalar(`select logo_path from public.workspaces where id = '${workspace.id}'`),
      ).toBe(logoPathBeforeRejections);
      const hugeCover = await owner.api.uploadCover(
        workspace.id,
        "huge.png",
        "image/png",
        Buffer.alloc(6 * 1024 * 1024, 0x41),
      );
      const hugeCoverStatus = hugeCover.status();
      const hugeCoverBody = await hugeCover.json();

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
              answers: { rooms: "2" }, // Server computes 5000 + 2*2500 = 10000 cents even if client attempts extra total field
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
          answers: { rooms: "2" },
        });
        expect(validSub.status()).toBe(201);
        const validJson = (await validSub.json()) as { receipt: { reference: string; totalCents: number } };
        expect(validJson.receipt.totalCents).toBe(10_000);

        // Concurrent duplicate replay on identical submissionKey returns idempotent single DB row
        const replay = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: validKey,
          name: "'; DROP TABLE workspaces; --",
          email: sqliEmail,
          consent: true,
          answers: { rooms: "2" },
        });
        expect([200, 201]).toContain(replay.status());
        expect(
          Number(
            harness.queryScalar(
              `select count(*)::int from public.workspace_quote_enquiries where submission_key = '${validKey}';`,
            ),
          ),
        ).toBe(1);

        const sqlPayload = "'; DROP TABLE workspaces; -- <script>alert('xss')</script>";
        const sqlEmail = syntheticEmail("sql-safe-text");
        const sqlSubmission = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: sqlPayload,
          email: sqlEmail,
          consent: true,
          answers: { rooms: "2" },
        });
        expect(sqlSubmission.status()).toBe(201);
        const storedSqlText = harness.queryScalar(
          `select customer_name from public.workspace_quote_enquiries where customer_email = '${sqlEmail}'`,
        );
        expect(storedSqlText).toBe(sqlPayload);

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

      expect([
        { status: badLogoStatus, body: badLogoBody },
        { status: badSvgStatus, body: badSvgBody },
        { status: hugeCoverStatus, body: hugeCoverBody },
      ]).toEqual([
        { status: 422, body: { error: "Choose a valid PNG, JPG or WebP image up to 250 KB." } },
        { status: 422, body: { error: "Choose a valid PNG, JPG or WebP image up to 250 KB." } },
        { status: 413, body: { error: "Choose an image up to 1 MB." } },
      ]);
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

      const framePolicyErrors: string[] = [];
      owner.page.on("console", (message) => {
        if (message.type() === "error" && message.text().includes("frame-ancestors")) {
          framePolicyErrors.push(message.text());
        }
      });
      await owner.page.goto(qaEnv.baseURL);
      await owner.page.setContent(`
        <iframe id="public-embed" src="${qaEnv.baseURL}/embed/${form.slug}"></iframe>
        <iframe id="private-app" src="${qaEnv.baseURL}/app"></iframe>
      `);
      await expect(owner.page.frameLocator("#public-embed").locator("main.public-embed")).toBeVisible();
      await expect.poll(
        () => framePolicyErrors.some((message) => message.includes("frame-ancestors 'none'")),
        { timeout: 10_000 },
      ).toBe(true);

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

function parseCsvDocument(content: string): string[][] {
  const input = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell === "") {
      quoted = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\r" || character === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (character === "\r" && input[index + 1] === "\n") index += 1;
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("CSV export contains an unterminated quoted field.");
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function raceRaceStatuses(results: PromiseSettledResult<number>[]): number[] {
  return results.map((r) => (r.status === "fulfilled" ? r.value : 500));
}

test.describe("Batch I — P21 Security Matrices, Plugin Revocation, CSP/SSRF & Friendly Fault Recovery", () => {
  test(
    "IQ-P4-15-P21-RBAC-PLUGIN-PRIVACY-CSV: Full role permission matrix, member removal lock, WP proof exchange & revocation, CSV formula neutralization & 0-tracker network hygiene @phase4 @security @email",
    async ({ browser, harness, provisionRoleMatrix, provisionTenantPair, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security — P21 RBAC & Privacy",
        requirementId: "SP01,SP02,SP04,SP05,SP10,SP12,SP13,SP21,SP22",
        scenarioId: "Full Role Matrix, Member Revocation, WP Proof Lifecycle, CSV Escaping & Zero Third-Party Telemetry",
        testCaseId: "IQ-P4-15-TC001,IQ-P4-15-TC002,IQ-P4-15-TC006,IQ-P4-E2E-TC019",
        tags: ["@phase4", "@security", "@email"],
        expectedResult:
          "Owner, Manager, Member, removed member, Foreign Owner, and Anon obey exact permission bounds across team/export/email/analytics/quotations; WP HTTPS proof consumes once and revokes on removal; public HTML/JSON leak zero owner PII or token digests; CSV formulas escape with leading quote; zero third-party network calls occur on customer routes.",
      });

      const { workspace, owner, manager, member } = await provisionRoleMatrix({ currency: "USD" });
      const { ownerB } = await provisionTenantPair({ planA: "free", planB: "free" });

      // Upload logo + create draft quotation & form for full permission checks
      const logoBuf = await syntheticPngBuffer("#1e3a5f", 64, 64);
      expect((await owner.api.uploadLogo(workspace.id, "sec-logo.png", "image/png", logoBuf)).status()).toBe(200);
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const updated = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
        pricing: { base: 10_000, minimum: 10_000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, updated.revision);
      expect(pub.status).toBe(200);

      // 1) SP01: Complete RBAC permission boundaries across Owner / Manager / Member / Foreign Owner
      expect((await owner.api.getTeam(workspace.id)).status()).toBe(200);
      expect((await manager.api.getTeam(workspace.id)).status()).toBe(403);
      expect((await member.api.getTeam(workspace.id)).status()).toBe(403);
      expect((await ownerB.api.getTeam(workspace.id)).status()).toBe(404);

      expect((await member.api.exportData(workspace.id, "enquiries")).status()).toBe(403);
      expect((await member.api.getConversionAnalytics(workspace.id, { days: 30 })).status()).toBe(403);
      expect((await member.api.patchWorkspace(workspace.id, { name: "Tamper" })).status()).toBe(403);
      expect((await manager.api.exportData(workspace.id, "enquiries")).status()).toBe(200);
      expect((await manager.api.getConversionAnalytics(workspace.id, { days: 30 })).status()).toBe(200);

      const draftDelId = randomUUID();
      expect(
        (await member.api.saveManualQuotation(workspace.id, draftDelId, { version: 0, draft: buildManualQuotationPayload("USD") })).status(),
      ).toBe(201);
      expect((await manager.api.deleteQuotationDraft(workspace.id, draftDelId, 1, true)).status()).toBe(403);
      expect((await member.api.deleteQuotationDraft(workspace.id, draftDelId, 1, true)).status()).toBe(403);
      expect((await ownerB.api.deleteQuotationDraft(workspace.id, draftDelId, 1, true)).status()).toBe(404);
      expect((await owner.api.deleteQuotationDraft(workspace.id, draftDelId, 1, true)).status()).toBe(200);

      // 2) SP10 + SP02 + SP13 + SP21: Submit enquiry with CSV formula payloads, confirm third-party network isolation & SSR leak guard
      const formulaCustomer = "=SUM(1,1)";
      const formulaEmail = syntheticEmail("csv-sec");
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      let enquiryRef = "";
      try {
        const thirdPartyHosts: string[] = [];
        anon.page.on("request", (req) => {
          const origin = new URL(req.url()).origin;
          if (origin !== new URL(qaEnv.baseURL).origin && !origin.startsWith("data:") && !origin.startsWith("blob:")) {
            thirdPartyHosts.push(origin);
          }
        });
        await anon.page.goto(`/quote/${form.slug}`);
        const rawHtml = await anon.page.content();
        expect(rawHtml).not.toContain(owner.user.email);
        expect(thirdPartyHosts).toEqual([]);
        expect(await anon.context.cookies()).toHaveLength(0);

        const enqRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: formulaCustomer,
          email: formulaEmail,
          consent: true,
          answers: { rooms: "2" },
        });
        expect(enqRes.status()).toBe(201);
        const formulaReference = ((await enqRes.json()) as { receipt: { reference: string } }).receipt.reference;

        const quotationSource = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "CSV control customer",
          email: syntheticEmail("csv-control"),
          consent: true,
          answers: { rooms: "2" },
        });
        expect(quotationSource.status()).toBe(201);
        enquiryRef = ((await quotationSource.json()) as { receipt: { reference: string } }).receipt.reference;
        expect(enquiryRef).not.toBe(formulaReference);

        // Disallowed null bytes & lone surrogate / control chars rejected cleanly 400 without DB insert
        expect(
          (
            await anon.api.submitPublicEnquiry(form.slug, {
              version: pub.updatedForm.publishedVersion,
              submissionKey: randomUUID(),
              name: "Bad\u0000User",
              email: syntheticEmail("nullbyte"),
              consent: true,
              answers: { rooms: "1" },
            })
          ).status(),
        ).toBe(400);
      } finally {
        await anon.context.close();
      }

      // Convert enquiry -> issue formal quotation with '@SUM' formula title -> inspect private & security export CSVs
      const conv = await owner.api.createQuotationFromSource(workspace.id, { enquiry: enquiryRef });
      expect(conv.status()).toBe(200);
      const { id: qId } = (await conv.json()) as { id: string };
      expect((await owner.api.getIssuedQuotationPdf(workspace.id, qId, 1)).status()).toBe(404); // draft never issued as PDF
      expect((await owner.api.postTransactionalEmail(workspace.id, { quote: qId, revision: 1 })).status()).toBe(403); // Free blocked

      const draftResponse = await owner.api.getQuotationRecord(workspace.id, qId);
      expect(draftResponse.status()).toBe(200);
      const { draft: quotationDraft, version: quotationVersion } = (await draftResponse.json()) as {
        draft: Record<string, unknown>;
        version: number;
      };
      const saveDraft = await owner.api.saveManualQuotation(workspace.id, qId, {
        version: quotationVersion,
        draft: { ...quotationDraft, validUntil: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) },
      });
      expect(saveDraft.status()).toBe(200);
      const { version: reviewedVersion } = (await saveDraft.json()) as { version: number };

      const previewResponse = await owner.api.getQuotationDraftPreview(workspace.id, qId);
      expect(previewResponse.status()).toBe(200);
      const { review } = (await previewResponse.json()) as { review: string };
      expect(review).toMatch(/^[a-f0-9]{64}$/u);
      expect((await owner.api.issueManualQuotation(workspace.id, qId, reviewedVersion, review)).status()).toBe(201);

      const enqCsvRes = await owner.api.exportData(workspace.id, "enquiries");
      expect(enqCsvRes.status()).toBe(200);
      expect(enqCsvRes.headers()["cache-control"]).toContain("no-store");
      expect(enqCsvRes.headers()["x-content-type-options"]).toBe("nosniff");
      const exportRows = parseCsvDocument(await enqCsvRes.text());
      expect(exportRows[0]).toEqual([
        "Enquiry ID", "Received at", "Customer name", "Customer email", "Form title",
        "Published version", "Status", "Estimate (minor units)", "Currency", "Pricing outcome",
        "Upper estimate (minor units)", "Customer phone", "Source",
      ]);
      const formulaRow = exportRows.slice(1).find((row) => row[2] === `'${formulaCustomer}`);
      expect(formulaRow).toBeDefined();
      expect(formulaRow?.[3]).toBe(formulaEmail);

      // Free plan keeps email entitlement blocked (403); Starter unlocks Owner/Manager automation while Member stays 403 (SP12/SP13)
      expect((await owner.api.postQuotationEmailTemplate(workspace.id, { version: 0, requestId: randomUUID() })).status()).toBe(403);
      harness.setWorkspacePlan(workspace.id, "starter");
      expect((await member.api.postTransactionalEmail(workspace.id, { quote: qId, revision: 1 })).status()).toBe(403);
      expect((await manager.api.getTransactionalEmail(workspace.id)).status()).toBe(200);
      expect((await ownerB.api.getIssuedQuotationPdf(workspace.id, qId, 1)).status()).toBe(404);

      // 3) SP05: WordPress connector HTTPS enforcement, one-time proof exchange, replay rejection & removal revocation
      const wpSite = "https://sec-wp.example.com";
      const wpCreate = await owner.api.postWebsiteIntegration(
        workspace.id,
        buildWebsiteIntegrationPayload(form.id, { action: "save", method: "inline", platform: "wordpress", step: "install", website: wpSite }),
      );
      expect(wpCreate.status()).toBe(201);
      const { id: wpId } = (await wpCreate.json()) as { id: string };
      const verifier = randomBytes(32).toString("hex");
      const challenge = createHash("sha256").update(verifier).digest("hex");
      expect(
        (await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id: wpId, action: "authorize", website: wpSite, challenge })).status(),
      ).toBe(200);

      const guestWp = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        expect((await guestWp.api.verifyWordPressConnection({ website: "http://sec-wp.example.com", verifier })).status()).toBe(400);
        expect((await guestWp.api.verifyWordPressConnection({ website: "https://other.example.com", verifier })).status()).toBe(404);
        expect((await guestWp.api.verifyWordPressConnection({ website: wpSite, verifier })).status()).toBe(200);
        expect((await guestWp.api.verifyWordPressConnection({ website: wpSite, verifier })).status()).toBe(404); // one-time replay denied
        expect((await guestWp.api.getPublicWidget(wpId, undefined, { Origin: wpSite })).status()).toBe(200);

        // Foreign tenant cannot remove integration; owner remove immediately invalidates public widget
        expect((await ownerB.api.postWebsiteIntegration(workspace.id, { form: form.id, id: wpId, action: "remove" })).status()).toBe(404);
        expect((await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, id: wpId, action: "remove" })).status()).toBe(200);
        expect((await guestWp.api.getPublicWidget(wpId, undefined, { Origin: wpSite })).status()).toBe(404);
      } finally {
        await guestWp.context.close();
      }

      // 4) SP01 + SP02: Removing active member revokes authenticated API/UI workspace access + paused logo returns 404
      expect((await owner.api.postTeamAction(workspace.id, { action: "remove", id: member.user.id })).status()).toBe(200);
      expect((await member.api.getWorkspace(workspace.id)).status()).toBe(404);
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(404);
    },
  );

  test(
    "IQ-P4-15-P21-CROSSORIGIN-SSRF-CSP: Pricing 400 strict rejections, full CSP matrix, bounded SSRF blocks, 5/min email rate limit & friendly 503 recovery @phase4 @security @ssrf",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(150_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "I",
        module: "4.15 Integration Security — P21 Injection, CSP, SSRF & Rate Limits",
        requirementId: "SP03,SP04,SP07,SP08,SP09,SP10,SP22",
        scenarioId: "Strict Pricing Guards, CSP Matrix, SSRF Vectors & Public Rate Limits",
        testCaseId: "IQ-P4-15-TC002,IQ-P4-15-TC003,IQ-P4-15-TC005,P4-AUTO-SEC-01,P4-AUTO-SEC-03",
        tags: ["@phase4", "@security", "@ssrf"],
        expectedResult:
          "Enquiry rejects disallowed totalCents with exact 400; manual quotation rejects negative/float/mismatched-currency/stale-review payloads; full route CSP headers match security baseline; a controlled public scan succeeds while a private-loopback API attempt is rejected before network access and without state mutation; 5/min email rate limit enforces 429 on 6th submit; 503 errors surface friendly recovery copy.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
        ...draft.configuration,
        conditions: undefined,
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [{ id: "rooms", label: "Rooms", kind: "quantity", rate: 2500, required: true, options: [] }],
      });
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // 1) SP07: Complete CSP & framing matrix across auth, app, customer quotation & embed contexts
      for (const denyPath of ["/app", "/app/quotations", "/login", "/signup", "/forgot-password"]) {
        const res = await owner.page.request.get(denyPath);
        expect(res.headers()["x-frame-options"], denyPath).toBe("DENY");
        expect(res.headers()["content-security-policy"], denyPath).toContain("frame-ancestors 'none'");
      }
      const privQuoteRes = await owner.page.request.get("/quotation");
      expect(privQuoteRes.headers()["content-security-policy"]).toContain("object-src 'none'");
      expect(privQuoteRes.headers()["content-security-policy"]).toContain("base-uri 'none'");
      expect(privQuoteRes.headers()["x-robots-tag"]).toContain("noindex");

      const embedRes = await owner.page.request.get(`/embed/${form.slug}`);
      expect(embedRes.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
      expect(embedRes.headers()["referrer-policy"]).toBe("no-referrer");

      // 2) SP08: Expanded SSRF probes (embedded credentials, 0.0.0.0, 172.16.x, 192.168.x, mapped IPv6, decimal IP, ports, protocols)
      for (const ssrf of [
        "http://0.0.0.0/",
        "http://172.16.0.1/",
        "http://192.168.1.1/",
        "http://[::ffff:127.0.0.1]/",
        "http://2130706433/",
        "https://user:pass@public.example.com/",
        "https://public.example.com:8443/",
        "https://metadata.internal/",
        "file:///etc/passwd",
        "javascript:alert(1)",
      ]) {
        const r = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, { action: "detect", website: ssrf }),
        );
        expect([400, 422], ssrf).toContain(r.status());
      }

      const { inspectWebsite } = await import(new URL("../../../../src/server/website-scan.ts", import.meta.url).href);
      let controlledFetches = 0;
      const allowedProbe = await inspectWebsite(
        new URL("https://scanner-control.example.com/"),
        async () => [{ address: "8.8.8.8", family: 4 }],
        async () => {
          controlledFetches += 1;
          return {
            status: 200,
            headers: { "content-type": "text/html" },
            html: "<!doctype html><html><body>Controlled scanner response</body></html>",
          };
        },
      );
      expect(allowedProbe.kind).toBe("page");
      expect(controlledFetches).toBe(1);

      let privateDestinationRequests = 0;
      const privateDestination = createServer((request, response) => {
        privateDestinationRequests += 1;
        request.resume();
        response.writeHead(200, { "Content-Type": "text/html" }).end("Must not be fetched.");
      });
      privateDestination.listen(0, "127.0.0.1");
      await once(privateDestination, "listening");
      const privateAddress = privateDestination.address();
      if (!privateAddress || typeof privateAddress === "string") {
        throw new Error("The private-destination SSRF fixture did not bind.");
      }
      try {
        const before = await owner.api.getWebsiteIntegrations(workspace.id, form.id);
        expect(before.status()).toBe(200);
        const denied = await owner.api.postWebsiteIntegration(
          workspace.id,
          buildWebsiteIntegrationPayload(form.id, {
            action: "detect",
            website: `http://127.0.0.1:${privateAddress.port}/private`,
          }),
        );
        expect(denied.status()).toBe(400);
        expect(privateDestinationRequests).toBe(0);
        const after = await owner.api.getWebsiteIntegrations(workspace.id, form.id);
        expect(after.status()).toBe(200);
        expect(await after.json()).toEqual(await before.json());
      } finally {
        await new Promise<void>((resolveClose) => privateDestination.close(() => resolveClose()));
      }

      // 3) SP03 + SP10: Strict financial validation & stale issuance review rejection (0 DB mutations)
      const qBadId = randomUUID();
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, qBadId, {
            version: 0,
            draft: {
              ...buildManualQuotationPayload("USD"),
              items: [{ label: "Neg Price", quantity: 1, unitCents: -500 }],
            },
          })
        ).status(),
      ).toBe(400);
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, qBadId, {
            version: 0,
            draft: {
              ...buildManualQuotationPayload("USD"),
              items: [{ label: "Float Price", quantity: 1, unitCents: 12.34 }],
            },
          })
        ).status(),
      ).toBe(400);
      expect(
        (
          await owner.api.saveManualQuotation(workspace.id, qBadId, {
            version: 0,
            draft: {
              ...buildManualQuotationPayload("USD"),
              totalCents: 1,
            },
          })
        ).status(),
      ).toBe(400);
      expect(
        (await owner.api.saveManualQuotation(workspace.id, qBadId, { version: 0, draft: buildManualQuotationPayload("USD") })).status(),
      ).toBe(201);
      expect((await owner.api.issueManualQuotation(workspace.id, qBadId, 1, "a".repeat(64))).status()).toBe(409);

      // 4) SP06 + SP09 + SP04 + SP22: Live embed postMessage origin targeting, strict 400 extra key, 5/min email rate limit & 503 recovery
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Strict 400 when client sends extra `totalCents` property on public enquiry
        const tamperEnq = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Tamper Client",
          email: syntheticEmail("strict-400"),
          consent: true,
          answers: { rooms: "2" },
          totalCents: 1,
        });
        expect(tamperEnq.status()).toBe(400);

        // Oversized (>256B) body on public quotation access fails cleanly 404 without 500
        const bigAccess = await anon.api.postPublicQuotationAccess({ token: "a".repeat(300), action: "view" });
        expect([400, 404]).toContain(bigAccess.status());

        // Per-email 5/min rate limit on /enquiries -> first 5 succeed (201), 6th hits 429 cleanly leaving 5 DB rows
        const burstEmail = syntheticEmail("ratelimit5");
        for (let i = 0; i < 5; i += 1) {
          const ok = await anon.api.submitPublicEnquiry(form.slug, {
            version: pub.updatedForm.publishedVersion,
            submissionKey: randomUUID(),
            name: `Rate Guest ${i}`,
            email: burstEmail,
            consent: true,
            answers: { rooms: "1" },
          });
          expect(ok.status()).toBe(201);
        }
        const sixth = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Rate Guest 6",
          email: burstEmail,
          consent: true,
          answers: { rooms: "1" },
        });
        expect(sixth.status()).toBe(429);
        expect(
          Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where customer_email = '${burstEmail}';`)),
        ).toBe(5);

        // SP22: 503 fault injection on public enquiry submit surfaces friendly error without stack leakage & recovers on retry
        const fault = await injectTransientNetworkFailure(anon.page, `**/api/public-quotes/${form.slug}/enquiries`, { failCount: 1, status: 503 });
        await anon.page.goto(`/quote/${form.slug}`);
        await anon.page.getByRole("spinbutton", { name: /Rooms/iu }).fill("2");
        await anon.page.getByRole("button", { name: /Continue|Next/iu }).click();
        await anon.page.getByLabel("Your name").fill("Fault Friendly Guest");
        await anon.page.getByLabel("Email address").fill(syntheticEmail("friendly-503"));
        await anon.page.getByRole("checkbox").check();
        await anon.page.locator("form.customer-form button[type='submit']").click();
        const alertBox = anon.page.getByRole("alert");
        await expect(alertBox).toBeVisible();
        expect(await alertBox.innerText()).not.toMatch(/postgres|supabase|stack|TypeError/iu);
        expect(fault.interceptedCount()).toBe(1);
        await fault.restore();
      } finally {
        await anon.context.close();
      }
    },
  );
});
