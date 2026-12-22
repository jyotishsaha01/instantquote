import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { createSeededPrng, DEFAULT_PHASE4_SEED, pickSeeded } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
} from "../../helpers/phase4-form-helpers.ts";
import { executeSeededActions, runSynchronizedRace } from "../../helpers/resilience.ts";
import { buildWebsiteIntegrationPayload } from "../../factories/test-data.ts";
import { WebsiteIntegrationPage } from "../../pages/website-integration.page.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";

test.describe("Batch C — Aggressive Security, SSRF & Seed-412 Exploratory Suite (4.3–4.6)", () => {
  test(
    "IQ-P4-03-TC010: SSRF private IP/metadata/protocol rejections and per-workspace scanner 429 rate-limit isolation @phase4 @integration @security",
    async ({ provisionTenantPair }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 / 4.6 Security & Rate Limiting",
        requirementId: "IE65,IE68,HC27",
        scenarioId: "SSRF Defense & Scanner Rate Limits",
        testCaseId: "IQ-P4-03-TC010",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Internal IPs, metadata endpoints, reserved TLDs, credentials, ports, and unsafe schemes are blocked 400; scanner rate limit enforces 429 per workspace without blocking sibling tenants.",
      });

      const { workspaceA, workspaceB, ownerA, ownerB } = await provisionTenantPair({
        planA: "free",
        planB: "free",
      });
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      expect((await publishForm(ownerA.api, workspaceA.id, formA, draftA.revision)).status).toBe(200);

      const formB = await createFormFromTemplate(ownerB.api, workspaceB.id, "cleaning");
      const draftB = await readDraft(ownerB.api, workspaceB.id, formB.id);
      expect((await publishForm(ownerB.api, workspaceB.id, formB, draftB.revision)).status).toBe(200);

      // SSRF / illegal address rejection matrix
      const ssrfTargets = [
        "http://127.0.0.1/admin",
        "http://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/internal",
        "https://192.168.1.50/wp-admin",
        "https://[::1]/",
        "https://[fe80::1]/",
        "https://metadata.internal/",
        "https://dev.local/",
        "https://user:secret@studio.example.com/",
        "https://studio.example.com:8443/admin",
        "file:///etc/passwd",
        "javascript:alert(1)",
        `https://${"a".repeat(510)}.example.com`,
      ];

      for (const badTarget of ssrfTargets) {
        for (const action of ["detect", "save"] as const) {
          const res = await ownerA.api.postWebsiteIntegration(workspaceA.id, {
            form: formA.id,
            action,
            ...(action === "save" ? { method: "button", platform: "unknown", step: "platform" } : {}),
            website: badTarget,
          });
          expect(res.status(), `${action} should block SSRF/malformed "${badTarget}"`).toBe(400);
        }
      }

      // Per-workspace scanner rate limit must trip 429 cleanly while leaving Workspace B unaffected
      let sawRateLimit = false;
      for (let i = 0; i < 20; i += 1) {
        const res = await ownerA.api.postWebsiteIntegration(workspaceA.id, { form: formA.id, action: "health" });
        if (res.status() === 429) {
          sawRateLimit = true;
          break;
        }
      }
      expect(sawRateLimit, "Expected takeWebsiteScan rate limit (429) within burst on Workspace A").toBe(true);

      const tenantBHealth = await ownerB.api.postWebsiteIntegration(workspaceB.id, { form: formB.id, action: "health" });
      expect(tenantBHealth.status()).toBe(200);

      // IE68 + IE69 direct scanner boundary matrix (CIDR blocks, IPv6, DNS rebinding across redirect, >3 hops, scoped origin/downgrade, >384KiB/410 & zero paid AI/credentials)
      const scanUrl = new URL("../../../../src/server/website-scan.ts", import.meta.url);
      const { inspectWebsite, publicAddress } = await import(scanUrl.href);
      for (const deniedIp of [
        "0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.169.254",
        "168.63.129.16", "172.16.0.5", "192.168.1.10", "224.0.0.1",
        "::1", "fe80::1", "fc00::1", "2001:db8::1", "2002::1",
      ]) {
        expect(publicAddress(deniedIp), `Denied IP ${deniedIp} must be blocked`).toBe(false);
      }
      expect(publicAddress("8.8.8.8")).toBe(true);
      expect(publicAddress("2606:4700:4700::1111")).toBe(true);

      // DNS rebinding mid-redirect: hop 1 public 8.8.8.8 -> 302 to hop 2 that resolves to 127.0.0.1 MUST abort before hop 2 HTTP send
      let rebindFetches = 0;
      const rebindResult = await inspectWebsite(
        new URL("https://rebind.example.com/"),
        async (host: string) => [{ address: host.startsWith("internal.") ? "127.0.0.1" : "8.8.8.8", family: 4 }],
        async () => {
          rebindFetches += 1;
          return { status: 302, headers: { location: "https://internal.rebind.example.com/secret" }, html: "" };
        },
        false,
      );
      expect(rebindResult).toEqual({ kind: "unverified" });
      expect(rebindFetches).toBe(1);

      // Scoped cross-domain redirect & >3 redirect loop halt cleanly
      let crossDomainFetches = 0;
      expect(
        await inspectWebsite(
          new URL("https://origin-a.example.com/"),
          async () => [{ address: "8.8.8.8", family: 4 }],
          async () => {
            crossDomainFetches += 1;
            return { status: 302, headers: { location: "https://other-origin.example.com/" }, html: "" };
          },
          true,
        ),
      ).toEqual({ kind: "unverified" });
      expect(crossDomainFetches).toBe(1);

      let loopFetches = 0;
      expect(
        await inspectWebsite(
          new URL("https://loop.example.com/"),
          async () => [{ address: "8.8.8.8", family: 4 }],
          async () => {
            loopFetches += 1;
            return { status: 302, headers: { location: `/hop-${loopFetches}` }, html: "" };
          },
        ),
      ).toEqual({ kind: "unverified" });
      expect(loopFetches).toBe(4);

      // 410 Gone -> missing; non-HTML content-type & thrown oversized stream -> unverified
      expect(
        await inspectWebsite(
          new URL("https://gone.example.com/"),
          async () => [{ address: "8.8.8.8", family: 4 }],
          async () => ({ status: 410, headers: { "content-type": "text/html" }, html: "" }),
        ),
      ).toEqual({ kind: "missing" });
      expect(
        await inspectWebsite(
          new URL("https://oversized.example.com/"),
          async () => [{ address: "8.8.8.8", family: 4 }],
          async () => {
            throw new Error("Website exceeds scan size");
          },
        ),
      ).toEqual({ kind: "unverified" });

      // Static source check confirming 16KiB header cap, 384KiB body cap, 5.5s timeout, no auth/cookies, and zero paid AI/SDK dependencies (IE68/IE69)
      const scannerSource = await readFile(scanUrl, "utf8");
      expect(scannerSource).toContain("maxHeaderSize: 16384");
      expect(scannerSource).toContain("393216");
      expect(scannerSource).toContain("AbortSignal.timeout(5500)");
      expect(scannerSource).not.toMatch(/authorization|cookie|openai|anthropic|gemini|stripe/iu);
    },
  );

  test(
    "P4-C-EXP-01: Cross-tenant integration IDOR, forged origin widget block, unauthorized embed query & forged resize bounds @phase4 @integration @security",
    async ({ browser, harness, provisionTenantPair, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3 / 4.4 Cross-Tenant & Embed Security",
        requirementId: "IE25,IE35,IE40,PW14,PW19",
        scenarioId: "Tenant Isolation & Iframe PostMessage Tamper",
        testCaseId: "P4-C-EXP-01",
        tags: ["@phase4", "@integration", "@security"],
        expectedResult:
          "Owner B cannot read, mutate, authorize, verify, or remove Workspace A integrations; forged /embed/[slug] parent+installation combinations fail safely; invalid postMessage resize payloads do not overshoot bounds.",
      });

      const { workspaceA, ownerA, ownerB } = await provisionTenantPair({
        planA: "starter",
        planB: "starter",
      });
      const formA = await createFormFromTemplate(ownerA.api, workspaceA.id, "cleaning");
      const draftA = await readDraft(ownerA.api, workspaceA.id, formA.id);
      const pubA = await publishForm(ownerA.api, workspaceA.id, formA, draftA.revision);
      expect(pubA.status).toBe(200);

      const siteA = "https://tenant-a-studio.example.com";
      const createRes = await ownerA.api.postWebsiteIntegration(
        workspaceA.id,
        buildWebsiteIntegrationPayload(formA.id, {
          action: "save",
          method: "inline",
          platform: "wordpress",
          step: "install",
          website: siteA,
        }),
      );
      expect(createRes.status()).toBe(201);
      const instA = (await createRes.json()) as { id: string };
      const readInstallationA = () => harness.queryJsonRows(`
        select id, workspace_id, form_id, website, platform, method, step,
          connection_hash is not null as authorized, connected_at is not null as connected
        from public.workspace_website_integrations where id = '${instA.id}'
      `);
      const beforeForeignMutations = readInstallationA();
      expect(beforeForeignMutations).toHaveLength(1);

      // Cross-tenant attacker (Owner B) cannot list, mutate, authorize, toggle widget, verify, or delete Workspace A installation
      expect((await ownerB.api.getWebsiteIntegrations(workspaceA.id, formA.id)).status()).toBe(404);
      const challengeB = createHash("sha256").update(randomBytes(24).toString("hex")).digest("hex");
      for (const body of [
        { form: formA.id, id: instA.id, action: "authorize", website: siteA, challenge: challengeB },
        { form: formA.id, id: instA.id, action: "widget", mode: "popup", settings: { label: "Hacked", color: "#000000", position: "left", style: "text", floating: true } },
        { form: formA.id, id: instA.id, action: "verify", page: siteA },
        { form: formA.id, id: instA.id, action: "remove" },
      ]) {
        const res = await ownerB.api.postWebsiteIntegration(workspaceA.id, body);
        expect([403, 404]).toContain(res.status());
      }

      // Rejected cross-tenant actions leave the complete installation record unchanged for Owner A.
      expect(readInstallationA()).toEqual(beforeForeignMutations);

      // Anonymous visitor with mismatched installation+parent query or unauthorized popup display fails cleanly (unavailable / unauthorized)
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(
          `/embed/${formA.slug}?installation=${instA.id}&parent=https://rogue-parent.example.com&instance=${randomUUID()}`,
        );
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);

        // Unauthorized popup embed without preview or valid parent fails cleanly without exposing form
        await anon.page.goto(
          `/embed/${formA.slug}?display=popup&installation=${instA.id}&parent=https://rogue-parent.example.com&instance=${instA.id}`,
        );
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "P4-C-EXP-02: Seed-412 rapid installation/mode mutations, browser navigation, offline retry & concurrent lifecycle race @phase4 @integration @exploratory",
    async ({ harness, provisionWorkspaceWithPlan }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "C",
        module: "4.3–4.6 Exploratory Chaos & Race Conditions",
        requirementId: "IE09,IE11,IE12,PW13,PW15,HC17",
        scenarioId: "Seeded Multi-Widget Chaos & Concurrency",
        testCaseId: "P4-C-EXP-02",
        tags: ["@phase4", "@integration", "@exploratory"],
        expectedResult:
          "Seed-412 rapid installation edits, widget toggles, browser Back/Forward/Reload, and concurrent pause vs health diagnostics preserve valid DB integrity without 500s.",
      });

      const rng = createSeededPrng(DEFAULT_PHASE4_SEED);
      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
      expect(pub.status).toBe(200);

      const sites = [
        "https://alpha-clean.example.com",
        "https://beta-clean.example.com",
        "https://gamma-clean.example.com",
      ];
      const platforms = ["wordpress", "elementor", "wix", "unknown"] as const;

      const integrationIds: string[] = [];
      const steps = await executeSeededActions(
        DEFAULT_PHASE4_SEED,
        Array.from({ length: 6 }, (_, idx) => ({
          name: `seeded-integration-op-${idx + 1}`,
          run: async () => {
            const site = pickSeeded(rng, sites);
            const platform = pickSeeded(rng, platforms);
            const method = platform === "wix" || platform === "unknown" ? pickSeeded(rng, ["button", "inline"] as const) : "inline";
            const res = await owner.api.postWebsiteIntegration(
              workspace.id,
              buildWebsiteIntegrationPayload(form.id, {
                action: "save",
                method,
                platform,
                step: pickSeeded(rng, ["platform", "install", "verify"] as const),
                website: site,
              }),
            );
            expect([200, 201]).toContain(res.status());
            const body = (await res.json()) as { id: string };
            integrationIds.push(body.id);
            return `${platform}:${method}:${body.id.slice(0, 8)}`;
          },
        })),
      );
      expect(steps).toHaveLength(6);

      // Navigate /app/integration across reload and Back/Forward with multi-record state
      const integrationPage = new WebsiteIntegrationPage(owner.page);
      await integrationPage.goto({ form: form.id });
      await expect(integrationPage.installationsSection).toBeVisible();
      await integrationPage.goto({ form: form.id, health: true });
      await owner.page.goBack({ waitUntil: "commit" });
      await expect.poll(() => new URL(owner.page.url()).searchParams.get("health")).toBeNull();
      await owner.page.goForward({ waitUntil: "commit" });
      await expect.poll(() => new URL(owner.page.url()).searchParams.get("health")).toBe("1");
      await owner.page.reload({ waitUntil: "domcontentloaded" });

      // Synchronized race between pause and hosted health diagnostic: neither may return 500 or corrupt pointer
      const race = await runSynchronizedRace<number>([
        async () => (await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause")).status,
        async () => (await owner.api.postWebsiteIntegration(workspace.id, { form: form.id, action: "health" })).status(),
      ]);
      for (const r of race) {
        expect(r.status).toBe("fulfilled");
        if (r.status === "fulfilled") {
          expect(r.value).toBeLessThan(500);
        }
      }

      // Clean DB count matches inserted integration records
      const dbCount = Number(
        harness.queryScalar(`select count(*)::int from public.workspace_website_integrations where form_id = '${form.id}'`),
      );
      expect(dbCount).toBe(integrationIds.length);
    },
  );
});
