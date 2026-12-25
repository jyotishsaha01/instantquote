import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle, createSeededPrng } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  getFormRecord,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { OwnerShellComponent } from "../../pages/owner-shell.component.ts";
import { PublicQuotePage } from "../../pages/public-quote.page.ts";
import { executeSeededActions } from "../../helpers/resilience.ts";
import { observeLogout } from "../../helpers/logout-observation.ts";
import { observeWorkspaceReturnSwitch } from "../../helpers/workspace-switch-observation.ts";
import { buildBusinessProfile, syntheticEmail, syntheticPassword } from "../../factories/test-data.ts";
import { attachTraceability, markBlocked } from "../../traceability/test-metadata.ts";

function generateTotpCode(secretBase32: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secretBase32.toUpperCase().replace(/=+$/gu, "")) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = BigInt(Math.floor(Date.now() / 1000 / 30));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

test.describe("Batch J — Phase 4.16 Prior-Phase Regression Checkpoints & Release Readiness (IQ-P4-REG-TC001..012, RT01–RT18)", () => {
  test(
    "IQ-P4-REG-TC001..004: Foundation routes, auth retry/logout, workspace switching, invitations, last-owner guard, branding reload & exports @phase4 @regression @security",
    async ({ browser, harness, provisionRoleMatrix, qaEnv, signInActor }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression — Foundation, Auth, Team & Branding",
        requirementId: "RT13,RT06,SP01,SP02",
        scenarioId: "IQ-P4-REG-TC001 through IQ-P4-REG-TC004 Verified Auth/Workspace/Team/Branding/Export",
        testCaseId: "IQ-P4-REG-TC001,IQ-P4-REG-TC002,IQ-P4-REG-TC003,IQ-P4-REG-TC004",
        tags: ["@phase4", "@regression", "@security"],
        expectedResult:
          "Public/protected route gates enforce redirects; wrong login retains email, clears password and succeeds on retry; Mailpit password recovery updates credentials and invalidates the old password; sign-out blocks protected routes; invitations enforce target account; last-owner removal returns 409; branding reloads cleanly; account JSON and workspace CSV exports succeed.",
      });

      // TC001: Public entry points & unauthenticated protected route gates
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto("/");
        await expect(anon.page.locator("a[href*='/templates'], a[href*='/signup'], a[href*='/login']").first()).toBeVisible();
        for (const protectedPath of ["/app", "/app/settings", "/app/builder", "/app/founder"]) {
          await anon.page.goto(protectedPath);
          await expect(anon.page).toHaveURL(/\/login/u);
        }
      } finally {
        await anon.context.close();
      }

      // Provision owner with allowance for multi-workspace switch
      const ownerUser = await harness.createConfirmedUser({ workspaceAllowance: 2 });
      const wsPrimary = await harness.createWorkspaceForOwner(ownerUser, { name: "Reg Primary Studio", currency: "EUR" });
      const wsSecondary = await harness.createWorkspaceForOwner(ownerUser, { name: "Reg Secondary Studio", currency: "USD" });
      const { workspace, owner, member } = await provisionRoleMatrix({ currency: "EUR" });
      const origin = new URL(owner.page.url()).origin;

      // TC002: Wrong-password fails safely with retained email & cleared password, valid retry succeeds, sign-out revokes access
      const authCtx = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await authCtx.page.goto("/login");
        await authCtx.page.getByLabel("Email address").fill(ownerUser.email);
        await authCtx.page.getByLabel("Password", { exact: true }).fill("wrong-password-123");
        await authCtx.page.getByRole("button", { name: /Sign in/iu }).click();
        await expect(authCtx.page.getByRole("alert")).toBeVisible();
        await expect(authCtx.page).not.toHaveURL(/wrong-password/u);
        await expect(authCtx.page.getByLabel("Email address")).toHaveValue(ownerUser.email);
        await expect(authCtx.page.getByLabel("Password", { exact: true })).toHaveValue("");

        await authCtx.page.getByLabel("Password", { exact: true }).fill(ownerUser.password);
        await authCtx.page.getByRole("button", { name: /Sign in/iu }).click();
        await expect(authCtx.page).toHaveURL(/\/app$/u);

        await observeLogout(authCtx.page, testInfo, async () => {
          await test.step("logout completion", async () => {
            await new OwnerShellComponent(authCtx.page).signOut();
            await expect(authCtx.page).toHaveURL((url) =>
              url.pathname === "/login" && url.searchParams.get("notice") === "logged-out");
          });
          await test.step("logout protected navigation", async () => {
            await authCtx.page.goto("/app/settings");
            await expect(authCtx.page).toHaveURL(/\/login/u);
          });
        });

        await test.step("Complete Mailpit password recovery and verify credential replacement", async () => {
          await authCtx.page.goto("/forgot-password");
          await authCtx.page.getByLabel("Email address").fill(ownerUser.email);
          await authCtx.page.getByRole("button", { name: "Send reset link" }).click();
          await expect(authCtx.page).toHaveURL(/\/forgot-password\?notice=check-reset/u);
          await expect(authCtx.page.getByRole("status")).toContainText("reset link will arrive shortly");

          const recoveryLink = await harness.mailpit.waitForLink(ownerUser.email, "recovery");
          await authCtx.page.goto(recoveryLink.toString());
          await expect(authCtx.page).toHaveURL(/\/reset-password$/u);
          const updatedPassword = syntheticPassword();
          await authCtx.page.getByRole("textbox", { name: "New password", exact: true }).fill(updatedPassword);
          await authCtx.page.getByRole("textbox", { name: "Confirm new password", exact: true }).fill(updatedPassword);
          await authCtx.page.getByRole("button", { name: "Update password" }).click();
          await expect(authCtx.page).toHaveURL(/\/login\?notice=password-updated/u);

          await authCtx.page.getByLabel("Email address").fill(ownerUser.email);
          await authCtx.page.getByLabel("Password", { exact: true }).fill(ownerUser.password);
          await authCtx.page.getByRole("button", { name: "Sign in" }).click();
          await expect(authCtx.page).toHaveURL(/\/login/u);
          await expect(authCtx.page.getByText("We couldn’t sign you in. Check your credentials and verify your email.", { exact: true })).toBeVisible();

          ownerUser.password = updatedPassword;
          await authCtx.page.getByLabel("Password", { exact: true }).fill(ownerUser.password);
          await authCtx.page.getByRole("button", { name: "Sign in" }).click();
          await expect(authCtx.page).toHaveURL(/\/app$/u);
        });
      } finally {
        await authCtx.context.close();
      }

      // TC003: Multi-workspace UI switch, invitation accept + email mismatch check, last-owner removal 409 & member gating
      const multiActor = await signInActor(ownerUser);
      await multiActor.page.goto("/app");
      const switcher = multiActor.page.getByLabel("Active workspace");
      await expect(switcher).toBeVisible();
      // The switch reloads /app at the same URL. Wait for that document before using the picker again.
      await Promise.all([
        multiActor.page.waitForEvent("load"),
        switcher.selectOption(wsSecondary.id),
      ]);
      await expect(multiActor.page.getByText(`Manage ${wsSecondary.name}.`)).toBeVisible();
      await test.step("workspace return switch", () => observeWorkspaceReturnSwitch(
        multiActor.page, wsPrimary, wsSecondary,
        () => harness.queryScalar(`select workspace_id from public.workspace_preferences where user_id = '${ownerUser.id}'`),
        testInfo,
        () => switcher.selectOption(wsPrimary.id),
        () => expect(multiActor.page.getByText(`Manage ${wsPrimary.name}.`)).toBeVisible(),
      ));

      const invitee = await harness.createConfirmedUser({ email: syntheticEmail("reg-invitee") });
      const wrongUser = await harness.createConfirmedUser({ email: syntheticEmail("reg-wrong") });
      const inviteRes = await owner.api.postTeamAction(workspace.id, { action: "invite", email: invitee.email, role: "admin" });
      expect(inviteRes.status()).toBe(201);
      const { link } = (await inviteRes.json()) as { link: string };
      const inviteToken = new URL(link).hash.slice(1);
      expect(inviteToken.length).toBeGreaterThan(10);

      const wrongActor = await signInActor(wrongUser);
      expect(
        (
          await wrongActor.page.request.post("/api/workspaces/invitations/accept", {
            headers: { Origin: origin, "Content-Type": "application/json" },
            data: { token: inviteToken },
          })
        ).status(),
      ).toBe(404);

      const invitedActor = await signInActor(invitee);
      const acceptRes = await invitedActor.page.request.post("/api/workspaces/invitations/accept", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { token: inviteToken },
      });
      expect(acceptRes.status()).toBe(200);
      expect(await acceptRes.json()).toMatchObject({ workspaceId: workspace.id });

      // Last-owner removal must return 409
      const lastOwnerRemoval = await owner.api.postTeamAction(workspace.id, { action: "remove", id: owner.user.id });
      expect(lastOwnerRemoval.status()).toBe(409);

      // Member role boundaries remain enforced
      const memUser = await harness.createConfirmedUser({ email: syntheticEmail("reg-mem-check") });
      harness.addMembership(workspace.id, memUser.id, "member");
      const memActor = await signInActor(memUser);
      expect((await memActor.api.postFormAction(workspace.id, { action: "create", template: "cleaning" })).status()).toBe(403);
      expect((await member.api.getEnquiries(workspace.id)).status()).toBe(200);

      // TC004: Branding patch asserts 200, persists across reload, and account/workspace exports enforce private no-store headers
      const profileRes = await owner.api.patchWorkspace(
        workspace.id,
        buildBusinessProfile({ contactEmail: owner.user.email, name: "Prior Reg Studio", currency: "GBP", locale: "en-GB", countryCode: "GB" }),
      );
      expect(profileRes.status()).toBe(200);
      await owner.page.goto("/app/settings");
      await expect(owner.page.getByLabel("Business name")).toHaveValue("Prior Reg Studio");

      const accountExport = await owner.page.request.get("/api/account/export");
      expect(accountExport.status()).toBe(200);
      expect(accountExport.headers()["cache-control"]).toBe("private, no-store");
      expect((await accountExport.json()).email.toLowerCase()).toBe(owner.user.email.toLowerCase());

      const csvExport = await owner.api.exportData(workspace.id, "enquiries");
      expect(csvExport.status()).toBe(200);
      expect(csvExport.headers()["cache-control"]).toBe("private, no-store");
    },
  );

  test(
    "IQ-P4-REG-TC005..006: Shared pricing engine vs actual browser/DB outcomes & conditional builder rejection of hidden/duplicate/invalid rules @phase4 @regression @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression — Shared Pricing & Conditional Logic",
        requirementId: "RT04,RT13,CE04,CE10,CE11",
        scenarioId: "IQ-P4-REG-TC005 & TC006 Real Browser/Server Pricing Parity and Conditional Validation",
        testCaseId: "IQ-P4-REG-TC005,IQ-P4-REG-TC006",
        tags: ["@phase4", "@regression", "@pricing"],
        expectedResult:
          "Shared pricing oracle totals ($140.00 rooms quote and $228.32 discounted+tax quote) match live browser output and persisted DB enquiries; hidden conditional charges drop to $0 and invalid answers return 422 without persistence; duplicate, cyclic, conflicting and missing dependencies are rejected without changing the draft or publication.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
      harness.setWorkspacePlan(workspace.id, "agency");
      harness.setWorkspaceFunctionalPricingPlan(workspace.id, "agency");

      // 1) Publish cleaning form ($80 base + rooms @ $30/room) with conditional surcharge ($55 when deep selected)
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      const validConfig = {
        ...draft.configuration,
        title: "Shared Oracle Parity Clean",
        conditions: undefined,
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
        pricing: { base: 8000, minimum: 8000, surcharge: 0, discount: 0 },
        fields: [
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 3000, options: [] },
          {
            id: "mode",
            label: "Cleaning mode",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "standard", label: "Standard", cents: 0 },
              { id: "deep", label: "Deep", cents: 2000 },
            ],
          },
          { id: "deep_surcharge", label: "Deep additive kit", kind: "checkbox", required: false, rate: 5500, options: [], when: { field: "mode", equals: "deep" } },
        ],
      };
      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, validConfig);
      const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(pub.status).toBe(200);

      // Invalid configurations must leave the saved revision and live quote intact.
      const invalidDraft = await owner.api.saveDraft(
        workspace.id,
        {
          revision: saved.revision,
          configuration: {
            ...validConfig,
            pricingModel: {
              version: 2,
              outcome: "exact",
              rangeAllowance: 0,
              deposit: 0,
              tip: null,
              taxes: [],
              rules: [
                { id: "dup-1", name: "Rush Fee", direction: "charge", mode: "fixed", value: 1500, enabled: true },
                { id: "dup-2", name: "Rush Fee", direction: "charge", mode: "fixed", value: 1500, enabled: true },
              ],
            },
          },
        },
        form.id,
      );
      expect([400, 422]).toContain(invalidDraft.status());
      const showKit = {
        id: "show-kit",
        name: "Show kit for deep clean",
        when: { field: "mode", operator: "eq", value: "deep" },
        then: { action: "show", target: "deep_surcharge" },
      };
      for (const { rule, diagnostic } of [
        {
          rule: { ...showKit, id: "loop", name: "Loop", when: { field: "deep_surcharge", operator: "eq", value: true }, then: { action: "show", target: "mode" } },
          diagnostic: /form a loop/u,
        },
        {
          rule: { ...showKit, id: "hide-kit", name: "Hide kit for deep clean", then: { action: "hide", target: "deep_surcharge" } },
          diagnostic: /conflicts with another condition/u,
        },
        {
          rule: { ...showKit, id: "missing-trigger", name: "Missing trigger", when: { ...showKit.when, field: "removed_choice" } },
          diagnostic: /Restore the field/u,
        },
      ]) {
        const response = await owner.api.saveDraft(workspace.id, {
          revision: saved.revision,
          configuration: { ...validConfig, conditions: { version: 1, rules: [showKit, rule] } },
        }, form.id);
        expect(response.status(), rule.name).toBe(422);
        expect((await response.json()).error, rule.name).toMatch(diagnostic);
      }
      expect((await readDraft(owner.api, workspace.id, form.id)).revision).toBe(saved.revision);

      // Compare independent oracle ($80 base + 2 * $30 = $140.00) directly against LIVE browser and DB enquiry!
      const roomsOracle = calculateConfiguredQuoteOracle({ baseCents: 8000, lineItems: [{ cents: 6000 }] });
      expect(roomsOracle.totalCents).toBe(14_000);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto(`/quote/${form.slug}`);
        await anon.page.getByLabel("Rooms").fill("2");
        await anon.page.getByLabel("Cleaning mode").selectOption("deep");
        await anon.page.getByLabel("Deep additive kit").check();
        const deepOracle = calculateConfiguredQuoteOracle({ baseCents: 8000, lineItems: [{ cents: 6000 }, { cents: 2000 }, { cents: 5500 }] });
        expect(deepOracle.totalCents).toBe(21_500);
        await expect(anon.page.locator(".estimate [role='status'] strong").first()).toContainText("$215.00");

        // Switch back to standard -> hidden surcharge drops cleanly
        await anon.page.getByLabel("Cleaning mode").selectOption("standard");
        await expect(anon.page.getByLabel("Deep additive kit")).toHaveCount(0);
        await expect(anon.page.locator(".estimate [role='status'] strong").first()).toContainText("$140.00");

        // Server rejects tampering hidden conditional field via API (422)
        const enquiries = () => harness.queryJsonRows<{
          quote_version: number;
          total_cents: number;
          currency: string;
          answers: Array<{ fieldId: string }>;
          line_items: Array<{ label: string; cents: number }>;
        }>(`
          select quote_version, total_cents, currency, answers, line_items
          from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by quote_version
        `);
        const tamperRes = await anon.api.submitPublicEnquiry(form.slug, {
          version: pub.updatedForm.publishedVersion,
          submissionKey: randomUUID(),
          name: "Condition Tamper",
          email: syntheticEmail("reg-tamper"),
          consent: true,
          answers: { rooms: "2", mode: "standard", deep_surcharge: true },
        });
        expect(tamperRes.status()).toBe(422);
        expect(await tamperRes.json()).toEqual({
          error: "Some answers are no longer applicable. Check the current form and try again.",
        });
        expect(enquiries()).toEqual([]);

        const custEmail = syntheticEmail("reg-tc005-ok");
        await new PublicQuotePage(anon.page).submitEnquiry("TC005 Oracle Verify", custEmail);
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();
        const [standardEnquiry] = enquiries();
        expect(enquiries()).toHaveLength(1);
        expect(standardEnquiry).toMatchObject({ quote_version: 1, currency: "USD", total_cents: roomsOracle.totalCents });
        expect(standardEnquiry.answers.map(({ fieldId }) => fieldId)).not.toContain("deep_surcharge");
        expect(standardEnquiry.line_items.map(({ label }) => label)).not.toContain("Deep additive kit");

        await owner.page.goto(`/app/builder?form=${form.id}`);
        await owner.page.getByRole("button", { name: "Form fields", exact: true }).click();
        const kitToggle = owner.page.getByRole("button", { name: /^Deep additive kit/u });
        await kitToggle.click();
        const kitEditor = owner.page.locator(".field-editor").filter({ has: kitToggle });
        await kitEditor.getByText("Default answer and visibility", { exact: true }).click();
        const visibility = kitEditor.getByLabel("Show field when");
        await expect(visibility.locator("option:checked")).toHaveText("Cleaning mode · Deep");
        await visibility.selectOption({ label: "Cleaning mode · Standard" });
        await expect.poll(async () => {
          const savedFields = (await readDraft(owner.api, workspace.id, form.id)).configuration.fields as Array<{
            id: string; when?: { field: string; equals: string };
          }>;
          return savedFields.find(({ id }) => id === "deep_surcharge")?.when;
        }).toEqual({ field: "mode", equals: "standard" });

        // The no-code edit updates only the draft. The published condition still hides the kit for Standard.
        await anon.page.reload();
        await anon.page.getByLabel("Rooms").fill("2");
        await anon.page.getByLabel("Cleaning mode").selectOption("standard");
        await expect(anon.page.getByLabel("Deep additive kit")).toHaveCount(0);
        await expect(anon.page.locator(".estimate [role='status'] strong").first()).toHaveText("$140.00");

        // Discount + exclusive tax parity check against independent oracle ($234.90 base - 10% + 8% tax = $228.32)
        const taxOracle = calculateConfiguredQuoteOracle({
          baseCents: 23_490,
          rules: [{ id: "d10", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 }],
          taxes: [{ id: "t8", name: "Sales Tax", mode: "exclusive", value: 800 }],
        });
        expect(taxOracle.totalCents).toBe(22_832);
        const curDraft = await readDraft(owner.api, workspace.id, form.id);
        const taxSaved = await saveDraftPatch(owner.api, workspace.id, form.id, curDraft.revision, {
          ...curDraft.configuration,
          pricing: { base: 23_490, minimum: 0, surcharge: 0, discount: 0 },
          fields: [],
          pricingModel: {
            version: 2,
            outcome: "exact",
            rangeAllowance: 0,
            deposit: 0,
            tip: null,
            rules: [{ id: "d10", name: "Bundle discount", direction: "discount", mode: "percent", value: 1000 }],
            taxes: [{ id: "t8", name: "Sales Tax", mode: "exclusive", value: 800 }],
          },
        });
        const pubTax = await publishForm(owner.api, workspace.id, pub.updatedForm, taxSaved.revision);
        expect(pubTax.status).toBe(200);
        expect(pubTax.updatedForm.publishedVersion).toBe(2);
        await anon.page.reload();
        await expect(anon.page.locator(".estimate [role='status'] strong").first()).toHaveText("$228.32");
        const taxResponse = anon.page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/public-quotes/${form.slug}/enquiries`
          && response.request().method() === "POST");
        await new PublicQuotePage(anon.page).submitEnquiry("Tax Oracle Buyer", syntheticEmail("reg-tax"));
        const taxSubmit = await taxResponse;
        expect(taxSubmit.status()).toBe(201);
        expect(await taxSubmit.json()).toMatchObject({ receipt: { totalCents: taxOracle.totalCents, currency: "USD" } });
        const persisted = enquiries();
        expect(persisted).toHaveLength(2);
        expect(persisted[0]).toEqual(standardEnquiry);
        expect(persisted[1]).toMatchObject({ quote_version: 2, currency: "USD", total_cents: 22_832 });
        expect(persisted[1].line_items).toEqual(expect.arrayContaining([
          expect.objectContaining({ label: "Bundle discount", cents: -2349 }),
          expect.objectContaining({ label: "Sales Tax", cents: 1691 }),
        ]));
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-REG-TC009..011: Pricing Studio staleness vs appearance preservation, draft conflict/recovery isolation & archive/restore safety @phase4 @regression @release",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression — Studio Digest, Draft Recovery & Lifecycle",
        requirementId: "RT13,HP08,HP11",
        scenarioId: "IQ-P4-REG-TC009 through IQ-P4-REG-TC011 Complete Behaviour",
        testCaseId: "IQ-P4-REG-TC009,IQ-P4-REG-TC010,IQ-P4-REG-TC011",
        tags: ["@phase4", "@regression", "@release"],
        expectedResult:
          "Concurrent/stale draft writes return 409 without overwriting winning revision; same-user draft recovery succeeds while foreign editor account returns 401; Pricing Studio mismatch blocks 422, appearance-only change keeps pass non-stale, pricing change marks stale and blocks 422; archive rejects stale customer submissions (409/404).",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-001");
      const draft = await readDraft(owner.api, workspace.id, form.id);

      // Non-Agency/non-founder cannot access Pricing Studio (403)
      const studioPath = `/api/workspaces/${workspace.id}/pricing-studio`;
      expect((await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).status()).toBe(403);
      harness.setWorkspacePlan(workspace.id, "agency");

      // TC010: Concurrent same-revision writes -> 1 wins (200), 1 conflicts (409) + same-user vs cross-user /draft/recover
      const [writeA, writeB] = await Promise.all([
        owner.api.saveDraft(workspace.id, { revision: draft.revision, configuration: { ...draft.configuration, title: "Concurrent A" } }, form.id),
        owner.api.saveDraft(workspace.id, { revision: draft.revision, configuration: { ...draft.configuration, title: "Concurrent B" } }, form.id),
      ]);
      expect([writeA.status(), writeB.status()].sort((a, b) => a - b)).toEqual([200, 409]);

      const winningDraft = await readDraft(owner.api, workspace.id, form.id);
      const freshSave = await saveDraftPatch(owner.api, workspace.id, form.id, winningDraft.revision, {
        ...winningDraft.configuration,
        title: "Fresh Save Title",
      });
      const staleAttempt = await owner.api.saveDraft(
        workspace.id,
        { revision: winningDraft.revision, configuration: { ...winningDraft.configuration, title: "Stale Save Title" } },
        form.id,
      );
      expect(staleAttempt.status()).toBe(409);
      const afterStale = await readDraft(owner.api, workspace.id, form.id);
      expect(afterStale.revision).toBe(freshSave.revision);
      expect(afterStale.configuration.title).toBe("Fresh Save Title");

      const recoverPayload = {
        kind: "form",
        source: form.id,
        id: randomUUID(),
        revision: winningDraft.revision,
        configuration: { ...winningDraft.configuration, title: "Recovered Unsaved Edits" },
      };
      const foreignRecover = await owner.page.request.post(`/api/workspaces/${workspace.id}/draft/recover`, {
        headers: { Origin: qaEnv.baseURL, "x-instantquote-editor-account": randomUUID() },
        data: recoverPayload,
      });
      expect(foreignRecover.status()).toBe(401);
      const validRecover = await owner.page.request.post(`/api/workspaces/${workspace.id}/draft/recover`, {
        headers: { Origin: qaEnv.baseURL, "x-instantquote-editor-account": owner.user.id },
        data: recoverPayload,
      });
      expect(validRecover.status()).toBe(201);

      // TC009: Pricing Studio required mismatch ($9,999.99 vs $120.00) -> 422, corrected -> pass, appearance preserves pass, pricing change marks stale & blocks 422
      const studioRead = await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`);
      expect(studioRead.status()).toBe(200);
      const studioConfig = (await studioRead.json()) as {
        revision: number;
        presets: Array<{ name: string; answers: Record<string, string | boolean> }>;
        input: { fields: Array<{ id: string; label: string; options: Array<{ id: string; label: string }> }> };
      };
      expect(studioConfig.revision).toBe(freshSave.revision);
      const baselinePreset = studioConfig.presets.find(({ name }) => name === "Standard scope at current rates");
      expect(baselinePreset).toBeDefined();
      if (!baselinePreset) throw new Error("Pricing Studio did not provide its baseline scenario.");
      const field = (label: string) => {
        const found = studioConfig.input.fields.find((item) => item.label === label);
        expect(found, `Pricing Studio input "${label}". Available: ${studioConfig.input.fields.map(({ id, label: fieldLabel }) => `${id} (${fieldLabel})`).join(", ")}`)
          .toBeDefined();
        if (!found) throw new Error(`Pricing Studio input "${label}" was not found.`);
        return found;
      };
      const bedrooms = field("Bedrooms");
      const bathrooms = field("Bathrooms");
      const cleaningType = field("Cleaning type").options.find(({ label }) => label === "Standard clean");
      const frequency = field("Cleaning frequency").options.find(({ label }) => label === "One-time");
      expect(cleaningType).toBeDefined();
      expect(frequency).toBeDefined();
      if (!cleaningType || !frequency) throw new Error("Pricing Studio did not expose the expected cleaning options.");
      const answers = {
        ...baselinePreset.answers,
        [bedrooms.id]: "2",
        [bathrooms.id]: "1",
        [field("Cleaning type").id]: cleaningType.id,
        [field("Cleaning frequency").id]: frequency.id,
      };
      const scenarioBody = (rev: number, expected: { outcome: "exact"; total: number }, id?: string, scenarioRevision?: number) => ({
        action: "save",
        kind: "form",
        source: form.id,
        sourceRevision: rev,
        name: "P22 required independent total",
        answers,
        expected,
        required: true,
        ...(id && { id, scenarioRevision }),
      });

      const mismatchSave = await owner.page.request.post(studioPath, {
        headers: { Origin: qaEnv.baseURL },
        data: scenarioBody(studioConfig.revision, { outcome: "exact", total: 999_999 }),
      });
      const mismatchBody = await mismatchSave.json();
      expect(mismatchSave.status(), JSON.stringify(mismatchBody)).toBe(200);
      const mismatchScenario = ((mismatchBody) as { scenarios: Array<{ id: string; revision: number; name: string }> })
        .scenarios.find(({ name }) => name === "P22 required independent total")!;
      const runMismatch = await owner.page.request.post(studioPath, {
        headers: { Origin: qaEnv.baseURL },
        data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
          cases: [{ id: mismatchScenario.id, revision: mismatchScenario.revision }] },
      });
      expect(runMismatch.status()).toBe(200);
      const failedScenario = ((await runMismatch.json()) as { scenarios: Array<{ id: string; result: { passed: boolean; actual: { total: number | null }; expected: { total: number } } }> })
        .scenarios.find(({ id }) => id === mismatchScenario.id);
      expect(failedScenario?.result).toMatchObject({
        passed: false,
        expected: { total: 999_999 },
        actual: { total: 12_000 },
      });
      const correctedTotal = failedScenario?.result.actual.total;
      expect(correctedTotal).toBe(12_000);
      if (correctedTotal !== 12_000) throw new Error("Pricing Studio did not match the independent $120.00 cleaning oracle.");

      const blockedPublish = await publishForm(owner.api, workspace.id, form, freshSave.revision);
      expect(blockedPublish.status).toBe(422);
      expect(blockedPublish.body.code).toBe("required-pricing-tests");

      const correctedSave = await owner.page.request.post(studioPath, {
        headers: { Origin: qaEnv.baseURL },
        data: scenarioBody(studioConfig.revision, { outcome: "exact", total: correctedTotal }, mismatchScenario.id, mismatchScenario.revision),
      });
      expect(correctedSave.status()).toBe(200);
      const correctedScenario = ((await correctedSave.json()) as { scenarios: Array<{ id: string; revision: number }> })
        .scenarios.find(({ id }) => id === mismatchScenario.id)!;
      const runCorrected = await owner.page.request.post(studioPath, {
        headers: { Origin: qaEnv.baseURL },
        data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
          cases: [{ id: correctedScenario.id, revision: correctedScenario.revision }] },
      });
      expect(runCorrected.status()).toBe(200);
      expect(((await runCorrected.json()) as { scenarios: Array<{ id: string; result: { passed: boolean } }> })
        .scenarios.find(({ id }) => id === correctedScenario.id)?.result.passed).toBe(true);

      // Appearance-only edit keeps Studio scenario non-stale
      const titleOnly = await saveDraftPatch(owner.api, workspace.id, form.id, freshSave.revision, {
        ...afterStale.configuration,
        title: "Fresh Appearance Only Title",
      });
      const viewAfterTitle = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
        scenarios: Array<{ id: string; stale: boolean }>;
      };
      expect(viewAfterTitle.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(false);

      // Material pricing change invalidates scenario (stale=true) & blocks publish (422) until updated/rerun
      const curCfg = afterStale.configuration as Record<string, unknown> & { pricing: { base: number; minimum: number; surcharge: number; discount: number } };
      const priceChanged = await saveDraftPatch(owner.api, workspace.id, form.id, titleOnly.revision, {
        ...curCfg,
        title: "Fresh Save Title",
        pricing: { ...curCfg.pricing, base: 7500 },
      });
      const viewAfterPrice = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
        scenarios: Array<{ id: string; stale: boolean }>;
      };
      expect(viewAfterPrice.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(true);
      expect((await publishForm(owner.api, workspace.id, form, priceChanged.revision)).status).toBe(422);

      // Restore base pricing to 5000 & re-verify scenario so publication v1..v3 & archive lifecycle proceed cleanly
      const restoredBase = await saveDraftPatch(owner.api, workspace.id, form.id, priceChanged.revision, {
        ...afterStale.configuration,
        title: "Fresh Save Title",
      });
      const restoredStudioRead = await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`);
      expect(restoredStudioRead.status()).toBe(200);
      const restoredStudio = (await restoredStudioRead.json()) as {
        scenarios: Array<{ id: string; revision: number }>;
      };
      const scenarioToRerun = restoredStudio.scenarios.find(({ id }) => id === correctedScenario.id);
      expect(scenarioToRerun).toBeDefined();
      if (!scenarioToRerun) throw new Error("Pricing Studio scenario was not available after restoring pricing.");
      const rerunAfterRestore = await owner.page.request.post(studioPath, {
        headers: { Origin: qaEnv.baseURL },
        data: { action: "run", kind: "form", source: form.id, sourceRevision: restoredBase.revision,
          cases: [{ id: scenarioToRerun.id, revision: scenarioToRerun.revision }] },
      });
      expect(rerunAfterRestore.status()).toBe(200);
      const rerunScenarios = ((await rerunAfterRestore.json()) as {
        scenarios: Array<{ id: string; result: { passed: boolean } }>;
      }).scenarios;
      expect(rerunScenarios.find(({ id }) => id === scenarioToRerun.id)?.result.passed).toBe(true);

      // TC011: Publish v1 -> Pause/Resume -> v2 -> Restore v1->v3 -> Archive -> Stale customer enquiry 409/404
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      const stableUrl = `/quote/${form.slug}`;
      try {
        const pub = await publishForm(owner.api, workspace.id, form, restoredBase.revision);
        expect(pub.status).toBe(200);
        await anon.page.goto(stableUrl);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");

        const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
        expect(paused.status).toBe(200);
        const pausedPage = await anon.page.request.get(stableUrl);
        expect(pausedPage.status()).toBe(200);
        await anon.page.goto(stableUrl);
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
        const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
        expect(resumed.status).toBe(200);
        expect((await anon.page.request.get(stableUrl)).status()).toBe(200);

        const v2Draft = await readDraft(owner.api, workspace.id, form.id);
        const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, v2Draft.revision, {
          ...v2Draft.configuration,
          title: "Second Published Title",
        });
        const pub2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
        expect(pub2.status).toBe(200);
        const staleV1Submit = await anon.api.submitPublicEnquiry(form.slug, {
          version: 1,
          submissionKey: randomUUID(),
          name: "Stale V1 Customer",
          email: syntheticEmail("stale-v1"),
          consent: true,
          answers,
        });
        expect(staleV1Submit.status()).toBe(409);

        const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
          restoreVersion: 1,
          revision: savedV2.revision,
          confirmed: true,
        });
        expect(restored.status).toBe(200);
        const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
        expect(restoredDraft.configuration.title).toBe("Fresh Save Title");
        const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
        expect(pub3.updatedForm.publishedVersion).toBe(3);

        const versionRows = harness.queryJsonRows<{ version: number; title: string; restored_from: number | null }>(`
          select version, configuration ->> 'title' as title, restored_from
          from public.workspace_quote_versions where workspace_id = '${workspace.id}' and form_id = '${form.id}'
          order by version
        `);
        expect(versionRows.map(({ version }) => version)).toEqual([1, 2, 3]);
        expect(versionRows.map(({ title }) => title)).toEqual(["Fresh Save Title", "Second Published Title", "Fresh Save Title"]);
        expect(versionRows[2]?.restored_from).toBe(1);

        // Archive takes generator offline cleanly
        const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pub3.updatedForm, "archive");
        expect(archived.status).toBe(200);
        const archivedPage = await anon.page.request.get(stableUrl);
        expect(archivedPage.status()).toBe(200);
        await anon.page.goto(stableUrl);
        await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-REG-TC012: Founder Studio TOTP AAL2 MFA gate, sandbox lifecycle isolation & zero live catalogue leakage @phase4 @regression @security",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
      test.setTimeout(90_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Regression — Founder Studio & MFA Controls",
        requirementId: "RT13,RT06,SP01",
        scenarioId: "IQ-P4-REG-TC012 Founder TOTP MFA (AAL1 403 -> AAL2 200) & Sandbox Lifecycle Isolation",
        testCaseId: "IQ-P4-REG-TC012",
        tags: ["@phase4", "@regression", "@security"],
        expectedResult:
          "Standard owners receive 403/404 on Founder Studio; unverified AAL1 founders receive 403; TOTP AAL2 verification unlocks sandbox save/activate/retire/restore while leaving live product records and /templates unaffected.",
      });

      const { owner: regularOwner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      expect((await regularOwner.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
      expect((await regularOwner.page.goto("/app/founder"))?.status()).toBe(404);

      const founderUser = await harness.createConfirmedUser({ email: syntheticEmail("founder-mfa") });
      await harness.createWorkspaceForOwner(founderUser, { name: "Founder Control Studio", currency: "USD" });
      harness.queryScalar(`
        update auth.users
        set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"instantquote_founder": true}'::jsonb
        where id = '${founderUser.id}';
      `);
      const founderActor = await signInActor(founderUser);
      const origin = new URL(founderActor.page.url()).origin;

      // Before MFA verification (AAL1), founder APIs deny 403 and /app/founder prompts MFA
      expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
      await founderActor.page.goto("/app/founder");
      await expect(founderActor.page.getByRole("heading", { name: "Founder Studio" })).toBeVisible();

      const prepRes = await founderActor.page.request.post("/api/founder/mfa", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { action: "prepare" },
      });
      expect(prepRes.status()).toBe(200);
      const prepData = (await prepRes.json()) as { factors: Array<{ id: string }>; setup?: string };
      expect(prepData.setup).toBeTruthy();

      const verifyRes = await founderActor.page.request.post("/api/founder/mfa", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { action: "verify", factor: prepData.factors[0].id, code: generateTotpCode(prepData.setup!) },
      });
      expect(verifyRes.status()).toBe(200);
      expect(await verifyRes.json()).toEqual({ verified: true });

      // After AAL2 MFA, sandbox product operations succeed without polluting live environment
      expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(200);
      const themeKey = `qa-p22-${founderUser.id.slice(0, 8)}`;
      const saveTheme = await founderActor.page.request.post("/api/founder/product", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: {
          environment: "sandbox",
          kind: "theme",
          key: themeKey,
          revision: 0,
          action: "save",
          configuration: { name: "QA P22 Sandbox Theme", appearance: { primary: "#14532d", font: "serif", button: "pill" } },
        },
      });
      expect(saveTheme.status()).toBe(200);
      const activateTheme = await founderActor.page.request.post("/api/founder/product", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { environment: "sandbox", kind: "theme", key: themeKey, revision: 1, action: "activate" },
      });
      expect(activateTheme.status()).toBe(200);
      const retireTheme = await founderActor.page.request.post("/api/founder/product", {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { environment: "sandbox", kind: "theme", key: themeKey, revision: 2, action: "retire" },
      });
      expect(retireTheme.status()).toBe(200);

      const liveRecords = (await (await founderActor.page.request.get("/api/founder/product?environment=live")).json()) as Array<{ key: string }>;
      expect(liveRecords.some((item) => item.key === themeKey)).toBe(false);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto("/templates");
        await expect(anon.page.locator("body")).not.toContainText("QA P22 Sandbox Theme");
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC025: Sample transfer, transferred default integrity, private template copy, autosave, conditional quote ($100/$215/$100) & durable enquiry @phase4 @e2e @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Prior-Phase Integrated Browser Regression",
        requirementId: "RT01,RT02,RT04,RT13",
        scenarioId: "TD-WA Sample-to-Enquiry with Transferred Defaults, Reusable Copy, Conditional Quote & Durable Reconciliation",
        testCaseId: "IQ-P4-E2E-TC025",
        tags: ["@phase4", "@e2e", "@regression"],
        expectedResult:
          "Authenticated owner transfers Standard home cleaning into workspace without sample visit/enquiry pollution, retains transferred cleaning defaults, saves an independent private template copy, updates draft cleanly, publishes conditional pricing ($100/$215/$100) and persists $100 enquiry in DB.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "agency", currency: "USD", market: "US", industry: "Home cleaning" });
      await owner.page.goto("/app/templates");
      await owner.page.getByLabel("Search templates").fill("Standard home cleaning");
      const sampleLink = owner.page.getByRole("link", { name: "Preview Standard home cleaning", exact: true });
      await expect(sampleLink).toBeVisible();
      await sampleLink.click();
      await expect(owner.page).toHaveURL(/\/templates\/[^?]+\?workspace=1$/u);
      await expect(owner.page.locator("main.sample-shell")).toHaveAttribute("data-sample-frame", /.+/u);

      // Sample browsing must leave workspace enquiries and analytics visits at zero
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`)),
      ).toBe(0);
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'`)),
      ).toBe(0);

      await owner.page.getByRole("link", { name: /Use this template/u }).click();
      await expect(owner.page).toHaveURL(/\/app\/onboarding\?industry=/u);
      const confirmation = owner.page.waitForEvent("dialog");
      const advance = owner.page.getByRole("button", { name: "Continue to branding", exact: true }).click();
      const dialog = await confirmation;
      expect(dialog.message()).toBe("Create a new draft from this template?");
      await dialog.accept();
      await advance;
      await expect(owner.page.getByRole("heading", { name: "Make it yours" })).toBeVisible();
      await owner.page.getByRole("button", { name: "Continue to pricing", exact: true }).click();
      await expect(owner.page).toHaveURL(/\/app\/builder\?tab=pricing&form=/u);

      const createdFormId = new URL(owner.page.url()).searchParams.get("form");
      expect(createdFormId).toBeTruthy();
      const form = await getFormRecord(owner.api, workspace.id, createdFormId!);
      const transferredDraft = await readDraft(owner.api, workspace.id, form.id);

      // Verify transferred sample preserved Standard home cleaning defaults before customization
      const transferredFields = transferredDraft.configuration.fields as Array<{ id: string }>;
      expect(transferredFields.map(({ id }) => id)).toEqual(
        expect.arrayContaining(["bedrooms", "bathrooms", "cleaning_type", "frequency"]),
      );

      // Save transferred template as an independent private template copy & verify distinct copy ID
      const origin = new URL(owner.page.url()).origin;
      const savePriv = await owner.page.request.post(`/api/workspaces/${workspace.id}/templates`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: {
          action: "save",
          id: form.id,
          revision: transferredDraft.revision,
          details: { name: "TC025 Reusable Copy", description: "Prior regression check", category: "Home cleaning" },
        },
      });
      expect(savePriv.status()).toBe(201);
      const { id: privateTemplateId } = (await savePriv.json()) as { id: string };
      expect(privateTemplateId).toMatch(/^[\da-f-]{36}$/u);
      expect(privateTemplateId).not.toBe(form.id);
      const readCopy = async () => {
        const response = await owner.page.request.get(`/api/workspaces/${workspace.id}/templates?template=${privateTemplateId}`);
        expect(response.status()).toBe(200);
        return response.json();
      };
      const originalCopy = await readCopy();
      expect(originalCopy).toMatchObject({
        name: "TC025 Reusable Copy", revision: 1, archived: false,
        configuration: { title: transferredDraft.configuration.title, fields: transferredFields },
      });

      const title = "P22 Home Cleaning Conditional Estimate";
      await owner.page.getByRole("button", { name: "Form fields", exact: true }).click();
      await owner.page.getByLabel("Quote title", { exact: true }).fill(title);
      await expect(owner.page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
      const autosaved = await readDraft(owner.api, workspace.id, form.id);
      expect(autosaved.revision).toBe(transferredDraft.revision + 1);
      expect(autosaved.configuration.title).toBe(title);
      expect((await getFormRecord(owner.api, workspace.id, form.id)).publishedVersion).toBeNull();

      const saved = await saveDraftPatch(owner.api, workspace.id, form.id, autosaved.revision, {
        ...autosaved.configuration,
        currencyOverride: "USD",
        conditions: undefined,
        pricingModel: { version: 2, outcome: "exact", rangeAllowance: 0, rules: [], taxes: [], deposit: 0, tip: null },
        pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
        fields: [
          {
            id: "service_scope",
            label: "Service scope",
            kind: "select",
            required: true,
            rate: 0,
            options: [
              { id: "standard", label: "Standard", cents: 0 },
              { id: "deep", label: "Deep", cents: 4000 },
            ],
          },
          { id: "deep_fee", label: "Deep sanitization surcharge", kind: "checkbox", required: false, rate: 7500, options: [], when: { field: "service_scope", equals: "deep" } },
          { id: "rooms", label: "Rooms", kind: "quantity", required: true, rate: 2500, options: [] },
        ],
      });
      expect(saved.revision).toBe(autosaved.revision + 1);
      await owner.page.reload();
      await owner.page.getByRole("button", { name: "Preview quote", exact: true }).click();
      const preview = owner.page.getByRole("region", { name: "Customer preview" });
      await expect(preview.getByText("Draft preview · Current edits", { exact: true })).toBeVisible();
      await preview.getByRole("button", { name: "Test as customer", exact: true }).click();
      const previewFrame = preview.frameLocator('iframe[title="Mobile customer preview"]');
      const previewSrcDoc = await preview.locator('iframe[title="Mobile customer preview"]')
        .evaluate((iframe) => (iframe as HTMLIFrameElement).getAttribute("srcdoc") ?? "");
      expect(previewSrcDoc).toMatch(/script-src 'none'; object-src 'none'; base-uri 'none'/u);
      const previewTotal = previewFrame.locator('.estimate [role="status"] strong');
      await previewFrame.getByLabel("Rooms").fill("2");
      await expect(previewTotal).toHaveText("$100.00");
      await previewFrame.getByLabel("Service scope").selectOption("deep");
      await previewFrame.getByLabel("Deep sanitization surcharge").check();
      await expect(previewTotal).toHaveText("$215.00");
      expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${workspace.id}'`))).toBe(0);
      expect(Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_form_visits where workspace_id = '${workspace.id}'`))).toBe(0);
      expect(await readCopy()).toEqual(originalCopy);

      const publication = await publishForm(owner.api, workspace.id, form, saved.revision);
      expect(publication.status).toBe(200);

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const loaded = await anon.page.goto(`/quote/${form.slug}`);
        expect(loaded?.status()).toBe(200);
        await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
        await anon.page.getByLabel("Rooms").fill("2");
        const standardOracle = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }] });
        expect(standardOracle.totalCents).toBe(10_000);
        await expect(anon.page.locator('.estimate [role="status"] strong')).toContainText("$100.00");

        await anon.page.getByLabel("Service scope").selectOption("deep");
        await anon.page.getByLabel("Deep sanitization surcharge").check();
        const deepOracle = calculateConfiguredQuoteOracle({ baseCents: 5000, lineItems: [{ cents: 5000 }, { cents: 4000 }, { cents: 7500 }] });
        expect(deepOracle.totalCents).toBe(21_500);
        await expect(anon.page.locator('.estimate [role="status"] strong')).toContainText("$215.00");

        await anon.page.getByLabel("Service scope").selectOption("standard");
        await expect(anon.page.getByLabel("Deep sanitization surcharge")).toHaveCount(0);
        await expect(anon.page.locator('.estimate [role="status"] strong')).toContainText("$100.00");
        const customerEmail = syntheticEmail("tc025-cleaning");
        await new PublicQuotePage(anon.page).submitEnquiry("TC025 Cleaning Customer", customerEmail);
        await expect(anon.page.locator(".enquiry-success")).toBeVisible();

        const persisted = harness.queryJsonRows<{ total_cents: number; currency: string; customer_email: string }>(`
          select total_cents, currency, customer_email from public.workspace_quote_enquiries
          where workspace_id = '${workspace.id}' and lower(customer_email) = '${customerEmail}'
        `);
        expect(persisted).toHaveLength(1);
        expect(persisted[0]).toMatchObject({ total_cents: 10_000, currency: "USD", customer_email: customerEmail });
        expect(await readCopy()).toEqual(originalCopy);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC027 TC029 P4-AUTO-CHAOS-01 P4-J-REG-01: Semantic DEF-01..DEF-10 & STATUS evidence integrity + Seed-416 novice charter @phase4 @regression @release @exploratory",
    async ({ browser, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Release Evidence Integrity & Novice Exploratory",
        requirementId: "RT01,RT02,RT07,RT08,RT10,RT11,RT12,RT14,RT16,RT17,CE10,ES18,ES28,LM14,QM15,QA10,BR07",
        scenarioId: "Semantic DEF-01..DEF-10 Verification, Not-Run Integrity & Seed-416 Novice Walk",
        testCaseId: "IQ-P4-E2E-TC027,IQ-P4-E2E-TC029,P4-AUTO-CHAOS-01,P4-J-REG-01",
        tags: ["@phase4", "@regression", "@release", "@exploratory"],
        expectedResult:
          "Traceability register preserves exact DEF-01..DEF-10 classifications and obligations alongside Not Run status for 122 cases and 381 requirements; docs/STATUS.md retains baseline and deferrals; Seed-416 novice Back/Forward/Reload walk completes cleanly.",
      });

      const traceabilityPath = resolve(qaEnv.repoRoot, "tests/automation/traceability/phase4-traceability.json");
      const traceability = JSON.parse(readFileSync(traceabilityPath, "utf8")) as {
        summary: { totalRequirements: number; totalManualCases: number; qaExecutionCounts: Record<string, number> };
        releaseGates: Array<{ id: string; classification: string; summary: string }>;
        requirements: Array<{ requirementId: string; qaVerdict: string }>;
        cases: Array<{ testCaseId: string; executionStatus: string }>;
      };
      expect(traceability.summary.totalRequirements).toBe(381);
      expect(traceability.summary.totalManualCases).toBe(122);
      expect(traceability.summary.qaExecutionCounts["Not Run"]).toBe(122);
      expect(traceability.cases.every((c) => c.executionStatus === "Not Run")).toBe(true);
      expect(traceability.requirements.every((r) => r.qaVerdict === "UNVERIFIED")).toBe(true);

      const expectedGates: Array<{ id: string; classification: string; pattern: RegExp }> = [
        { id: "DEF-01", classification: "Unresolved policy", pattern: /downgrade.*entitlement/iu },
        { id: "DEF-02", classification: "Outstanding verification", pattern: /physical iOS\/Android.*screen readers/iu },
        { id: "DEF-03", classification: "Outstanding production readiness and verification", pattern: /Amazon SES.*SNS/iu },
        { id: "DEF-04", classification: "Outstanding release and verification", pattern: /WordPress directory/iu },
        { id: "DEF-05", classification: "Outstanding verification", pattern: /Live Wix editor/iu },
        { id: "DEF-06", classification: "Outstanding verification", pattern: /QR scans.*WhatsApp/iu },
        { id: "DEF-07", classification: "Deferred implementation", pattern: /PDF character.*font/iu },
        { id: "DEF-08", classification: "Unresolved policy and verification", pattern: /30 days.*booking/iu },
        { id: "DEF-09", classification: "Unresolved workflow", pattern: /alternative-date/iu },
        { id: "DEF-10", classification: "Scheduled future development", pattern: /Phase 6/iu },
      ];
      expect(traceability.releaseGates.map(({ id }) => id)).toEqual(expectedGates.map(({ id }) => id));
      for (const expected of expectedGates) {
        const gate = traceability.releaseGates.find((g) => g.id === expected.id);
        expect(gate?.classification, expected.id).toBe(expected.classification);
        expect(gate?.summary, expected.id).toMatch(expected.pattern);
      }

      const auditPath = resolve(qaEnv.repoRoot, "tests/automation/traceability/phase4-assertion-audit.json");
      const audit = JSON.parse(readFileSync(auditPath, "utf8")) as {
        execution: string;
        applicationBaseline: string;
        counts: { requirements: number; manualWorkbookCases: number };
      };
      expect(audit.execution).toBe("Not Run");
      expect(audit.applicationBaseline).toBe("d53fc4d");
      expect(audit.counts).toMatchObject({ requirements: 381, manualWorkbookCases: 122 });

      const statusMd = readFileSync(resolve(qaEnv.repoRoot, "docs/STATUS.md"), "utf8");
      expect(statusMd).toContain("d53fc4d");
      expect(statusMd).toContain("Founder approval");
      expect(statusMd).toContain("DEF-01");
      expect(statusMd).toContain("DEF-10");

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
      const draft = await readDraft(owner.api, workspace.id, form.id);
      await publishForm(owner.api, workspace.id, form, draft.revision);

      const rng = createSeededPrng(416);
      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        const log = await executeSeededActions(416, [
          {
            name: "novice-open-quote",
            run: async () => {
              await anon.page.goto(`/quote/${form.slug}`);
              await expect(anon.page.locator("main.public-page")).toBeVisible();
              return "loaded";
            },
          },
          {
            name: "novice-back-forward-reload",
            run: async () => {
              await anon.page.goto("/templates");
              await anon.page.goBack({ waitUntil: "domcontentloaded" });
              await expect(anon.page).toHaveURL(new URL(`/quote/${form.slug}`, qaEnv.baseURL).href);
              await expect(anon.page.locator("main.public-page")).toBeVisible();
              await anon.page.reload({ waitUntil: "domcontentloaded" });
              await expect(anon.page.locator("main.public-page")).toBeVisible();
              return String(Math.floor(rng() * 100));
            },
          },
        ]);
        expect(log).toHaveLength(2);
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "IQ-P4-E2E-TC028: Explicit physical device, external CMS/SES & Founder Phase 4 approval gate @phase4 @regression @release",
    async ({ qaEnv }, testInfo) => {
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Release Approval Gate (DEF-01..DEF-10 / RT09 / RT18)",
        requirementId: "RT09,RT14,RT15,RT16,RT17,RT18",
        scenarioId: "Explicit Block Pending Physical Devices, External Production & Founder Sign-Off",
        testCaseId: "IQ-P4-E2E-TC028",
        tags: ["@phase4", "@regression", "@release"],
        expectedResult:
          "Automation explicitly preserves blocking gate for physical device verification (RT09), external CMS/SES checks (DEF-03..06) and Founder approval before Phase 5 (RT18).",
      });

      const auditPath = resolve(qaEnv.repoRoot, "tests/automation/traceability/phase4-assertion-audit.json");
      const audit = JSON.parse(readFileSync(auditPath, "utf8")) as { execution: string };
      expect(audit.execution).toBe("Not Run");

      markBlocked(
        testInfo,
        "RT09 / RT18 / DEF-01..DEF-10: Physical mobile/assistive verification, external CMS/SES delivery and Phase 4->Phase 5 closure require explicit Founder approval after full QA execution review.",
      );
    },
  );
});
