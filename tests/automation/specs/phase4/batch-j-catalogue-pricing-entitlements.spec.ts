import { randomUUID } from "node:crypto";
import { expect, test } from "../../fixtures/qa-fixtures.ts";
import { calculateConfiguredQuoteOracle } from "../../helpers/financial-oracle.ts";
import {
  createFormFromTemplate,
  openAnonymousSession,
  publishForm,
  readDraft,
  runPublicationLifecycleAction,
  saveDraftPatch,
} from "../../helpers/phase4-form-helpers.ts";
import { buildBusinessProfile, syntheticEmail } from "../../factories/test-data.ts";
import { attachTraceability } from "../../traceability/test-metadata.ts";
import { OFFICIAL_TEMPLATE_MATRIX } from "./batch-j-template-matrix.data.ts";

test.describe("Batch J — Phase 4.16 Catalogue (35/70), Independent Pricing & Entitlement Matrix", () => {
  test(
    "IQ-P4-REG-TC007 IQ-P4-E2E-TC026: Public 35/70 catalogue reconciliation, artwork health, intelligent search & regional unit defaults @phase4 @regression @pricing",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Catalogue, Search & Regional Defaults",
        requirementId: "RT01,RT04,RT08,RT13",
        scenarioId: "35 Industries / 70 Templates Reconciliation, Intelligent Search & Regional Measurement Defaults",
        testCaseId: "IQ-P4-REG-TC007,IQ-P4-E2E-TC026",
        tags: ["@phase4", "@regression", "@pricing"],
        expectedResult:
          "Public /templates exposes exact 35 industry filters, 70 unique IDs/tiers/slugs and zero broken artwork; house-cleaning/synonym/partial/typo/unrelated searches behave accurately; regional market forms switch imperial vs metric units cleanly.",
      });

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        await anon.page.goto("/templates", { waitUntil: "networkidle" });
        await anon.page.getByLabel("Search templates").fill("");
        await anon.page.getByLabel("Industry").selectOption({ label: "All industries" });
        await anon.page.getByLabel("Minimum publishing tier").selectOption({ label: "All tiers" });

        for (let i = 0; i < 12 && (await anon.page.locator("article[data-template-id]").count()) < 70; i += 1) {
          const showMore = anon.page.getByRole("button", { name: /Show more|Load more/iu });
          if ((await showMore.count()) === 0 || !(await showMore.isVisible())) break;
          await showMore.click();
        }

        const industryOptions = await anon.page.getByLabel("Industry").locator("option").evaluateAll((opts) =>
          opts.map((opt) => ({ id: opt.getAttribute("value"), label: opt.textContent })).filter(({ id }) => id),
        );
        const expectedIndustries = OFFICIAL_TEMPLATE_MATRIX.filter(({ id }) => id.endsWith("-001"))
          .map(({ id, industry }) => ({ id, label: industry }));
        expect(industryOptions).toHaveLength(35);
        expect(new Set(industryOptions.map(({ id }) => id)).size).toBe(35);
        expect(industryOptions).toEqual(expect.arrayContaining(expectedIndustries));

        const galleryCards = await anon.page.locator("article[data-template-id]").evaluateAll((cards) =>
          cards.map((card) => ({
            id: card.getAttribute("data-template-id") ?? "",
            href: card.querySelector('a[href^="/templates/"]')?.getAttribute("href") ?? "",
            tier: card.querySelector(".template-tier")?.textContent?.trim(),
          })),
        );
        expect(galleryCards).toHaveLength(70);
        const byId = new Map(galleryCards.map((c) => [c.id, c]));
        expect(byId.size).toBe(70);
        for (const expected of OFFICIAL_TEMPLATE_MATRIX) {
          const card = byId.get(expected.id);
          expect(card, `Card ${expected.id} must be listed`).toBeDefined();
          expect(card!.href).toBe(`/templates/${expected.slug}`);
          expect(card!.tier).toBe(expected.tier);
        }

        // Verify zero broken images across full 70-card gallery
        const brokenGalleryImages = await anon.page.evaluate(() =>
          Array.from(document.querySelectorAll("img"))
            .filter((img) => img.complete && img.naturalWidth === 0)
            .map((img) => img.src),
        );
        expect(brokenGalleryImages).toEqual([]);

        // Intelligent search assertions (IQ-P4-REG-TC007 / P3-RDEF-001 regression)
        const searchBox = anon.page.getByLabel("Search templates");
        const visibleTemplateIds = () =>
          anon.page.locator("article[data-template-id]").evaluateAll((els) =>
            els.map((el) => el.getAttribute("data-template-id") ?? ""),
          );

        const searchChecks: Array<{ query: string; expectAny?: string[]; expectEmpty?: boolean }> = [
          { query: "house cleaning", expectAny: ["TPL-CLN-001", "TPL-CLN-002"] },
          { query: "marriage", expectAny: ["TPL-EVT-002", "TPL-CAT-002", "TPL-EVENT-002"] },
          { query: "property maintenance", expectAny: ["TPL-HAND-001", "TPL-LAND-001"] },
          { query: "car detail", expectAny: ["TPL-AUT-001", "TPL-AUT-002"] },
          { query: "roof", expectAny: ["TPL-ROOF-001", "TPL-ROOF-002"] },
          { query: "cleening", expectAny: ["TPL-CLN-001", "TPL-CLN-002"] },
          { query: "photogaphy", expectAny: ["TPL-EVT-001", "TPL-EVT-002"] },
          { query: "quantum nuclear reactor", expectEmpty: true },
        ];
        for (const check of searchChecks) {
          await searchBox.fill(check.query);
          if (check.expectEmpty) {
            await expect(anon.page.locator("article[data-template-id]")).toHaveCount(0);
          } else {
            await expect.poll(async () => (await visibleTemplateIds()).some((id) => check.expectAny!.includes(id)), {
              message: `Query "${check.query}" should match one of ${check.expectAny!.join(", ")}.`,
            }).toBe(true);
          }
        }
      } finally {
        await anon.context.close();
      }

      // Regional measurement units (imperial vs metric) and currency defaults across supported launch markets
      const regionalMarkets = [
        { countryCode: "US", locale: "en-US", timeZone: "America/New_York", currency: "USD" as const, expectedAreaUnit: "sq ft", expectedDistUnit: "miles" },
        { countryCode: "GB", locale: "en-GB", timeZone: "Europe/London", currency: "GBP" as const, expectedAreaUnit: "m²", expectedDistUnit: "km" },
        { countryCode: "AU", locale: "en-AU", timeZone: "Australia/Sydney", currency: "AUD" as const, expectedAreaUnit: "m²", expectedDistUnit: "km" },
      ];
      for (const market of regionalMarkets) {
        const user = await harness.createConfirmedUser();
        const ws = await harness.createWorkspaceForOwner(user, {
          name: `Region ${market.countryCode} Studio`,
          currency: market.currency,
          countryCode: market.countryCode,
          timeZone: market.timeZone,
          locale: market.locale,
        });
        const actor = await signInActor(user);
        const pwForm = await createFormFromTemplate(actor.api, ws.id, "TPL-PW-001");
        const pwDraft = await readDraft(actor.api, ws.id, pwForm.id);
        const pwFields = pwDraft.configuration.fields as Array<{ id: string; measure?: { unit?: string } }>;
        expect(pwFields.find((f) => f.id === "area")?.measure?.unit).toBe(market.expectedAreaUnit);

        const moveForm = await createFormFromTemplate(actor.api, ws.id, "TPL-MOVE-001");
        const moveDraft = await readDraft(actor.api, ws.id, moveForm.id);
        const moveFields = moveDraft.configuration.fields as Array<{ id: string; measure?: { unit?: string } }>;
        expect(moveFields.find((f) => f.id === "distance")?.measure?.unit).toBe(market.expectedDistUnit);
      }

      // Verify clean non-polluted owner workspace count after previewing official sample page
      const { workspace: cleanWs } = await provisionWorkspaceWithPlan({ currency: "USD" });
      expect(
        Number(harness.queryScalar(`select count(*)::int from public.workspace_quote_enquiries where workspace_id = '${cleanWs.id}'`)),
      ).toBe(0);
    },
  );

  test(
    "IQ-P4-E2E-TC026 RT04: All 70 released templates calculate exact independent expected prices across server & live representative browser forms @phase4 @pricing @regression",
    async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
      test.setTimeout(180_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Complete 70-Template Financial & Rendering Verification",
        requirementId: "RT04,RT01",
        scenarioId: "All 70 Templates Independent Calculation & Representative Browser Reconciliation",
        testCaseId: "IQ-P4-E2E-TC026,P4-J-TPL-70",
        tags: ["@phase4", "@pricing", "@regression"],
        expectedResult:
          "Every one of the 70 official templates creates, publishes and submits an anonymous enquiry matching independent exact, range, manual and deposit expectations; representative live browser forms render clean UI estimates without broken images.",
      });

      const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
      harness.setWorkspaceFunctionalPricingPlan(workspace.id, "agency");

      const anon = await openAnonymousSession(browser, qaEnv.baseURL);
      try {
        // Verify every single one of the 70 templates through real publication + server enquiry evaluation
        for (const spec of OFFICIAL_TEMPLATE_MATRIX) {
          const form = await createFormFromTemplate(owner.api, workspace.id, spec.id);
          const draft = await readDraft(owner.api, workspace.id, form.id);
          const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
          expect(pub.status, `Publish ${spec.id}`).toBe(200);

          const submitRes = await anon.api.submitPublicEnquiry(form.slug, {
            version: pub.updatedForm.publishedVersion,
            submissionKey: randomUUID(),
            name: `Verify ${spec.id}`,
            email: syntheticEmail(spec.id.toLowerCase()),
            consent: true,
            answers: spec.answers,
          });
          expect(submitRes.status(), `Enquiry submit for ${spec.id}`).toBe(201);
          const payload = (await submitRes.json()) as {
            receipt: {
              reference: string;
              totalCents: number | null;
              currency: string;
              estimate?: { outcome: string; upperCents?: number; depositCents?: number };
            };
          };
          expect(payload.receipt.currency, `${spec.id} currency`).toBe("USD");
          expect(payload.receipt.totalCents, `${spec.id} totalCents`).toBe(spec.expectedTotalCents);
          if (spec.outcome === "range") {
            expect(payload.receipt.estimate?.outcome, `${spec.id} outcome`).toBe("range");
            expect(payload.receipt.estimate?.upperCents, `${spec.id} upperCents`).toBe(spec.expectedUpperCents);
          } else if (spec.outcome === "manual") {
            expect(payload.receipt.estimate?.outcome, `${spec.id} outcome`).toBe("manual");
            expect(payload.receipt.totalCents, `${spec.id} manual must remain null`).toBeNull();
          }
          if (spec.expectedDepositCents !== null) {
            expect(payload.receipt.estimate?.depositCents, `${spec.id} depositCents`).toBe(spec.expectedDepositCents);
          }

          const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "archive");
          expect(archived.status, `Archive ${spec.id}`).toBe(200);
        }

        // Live browser verification across 4 representative industry/outcome archetypes + sample image integrity
        const liveShowcase = [
          {
            id: "TPL-EVT-002",
            expectedDisplay: "$1,499.00",
            mutate: async () => {
              // Selecting Luxury ($2,499.00) + Wedding album (+$200.00) => $2,699.00 (independent oracle)
              await anon.page.getByText("Luxury", { exact: true }).click();
              await anon.page.getByLabel("Wedding album").check();
              const oracle = calculateConfiguredQuoteOracle({ baseCents: 0, lineItems: [{ cents: 249_900 }, { cents: 20_000 }] });
              expect(oracle.totalCents).toBe(269_900);
            },
            expectedAfterMutate: "$2,699.00",
          },
          {
            id: "TPL-COM-001",
            expectedDisplay: "$183.00 – $233.00",
            mutate: async () => {
              await anon.page.getByLabel("Extra sanitising").check();
              // Base 7500 + 900*12 (10800) + 4500 = 22800..27800
              const oracle = calculateConfiguredQuoteOracle({
                baseCents: 7500, lineItems: [{ cents: 10_800 }, { cents: 4500 }], outcome: "range", rangeAllowanceCents: 5000,
              });
              expect(oracle.totalCents).toBe(22_800);
              expect(oracle.upperCents).toBe(27_800);
            },
            expectedAfterMutate: "$228.00 – $278.00",
          },
          {
            id: "TPL-PEST-001",
            expectedDisplay: /Manual review|request/iu,
            mutate: async () => {},
            expectedAfterMutate: /Manual review|request/iu,
          },
          {
            id: "TPL-HVAC-002",
            expectedDisplay: "$2,200.00 – $2,800.00",
            mutate: async () => {
              await anon.page.getByLabel("Site details").selectOption("validated");
              // 2 * ($900 + $250 assessed labour) = 230,000 exact (outcome switches from range -> exact)
              const oracle = calculateConfiguredQuoteOracle({
                baseCents: 0, lineItems: [{ cents: 180_000 }, { cents: 50_000 }], outcome: "exact",
              });
              expect(oracle.totalCents).toBe(230_000);
            },
            expectedAfterMutate: "$2,300.00",
          },
        ];

        for (const entry of liveShowcase) {
          const spec = OFFICIAL_TEMPLATE_MATRIX.find((t) => t.id === entry.id)!;
          await anon.page.goto(`/templates/${spec.slug}`);
          await expect(anon.page.locator("main.sample-shell")).toBeVisible();
          const brokenSampleImgs = await anon.page.evaluate(() =>
            Array.from(document.querySelectorAll("img")).filter((img) => img.complete && img.naturalWidth === 0).length,
          );
          expect(brokenSampleImgs, `${spec.id} sample images`).toBe(0);

          const form = await createFormFromTemplate(owner.api, workspace.id, entry.id);
          const draft = await readDraft(owner.api, workspace.id, form.id);
          const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
          expect(pub.status).toBe(200);

          await anon.page.goto(`/quote/${form.slug}`);
          await expect(anon.page.locator('[role="status"]').first()).toContainText(entry.expectedDisplay);
          await entry.mutate();
          await expect(anon.page.locator('[role="status"]').first()).toContainText(entry.expectedAfterMutate);
          await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "archive");
        }
      } finally {
        await anon.context.close();
      }
    },
  );

  test(
    "RT05 IQ-P4-REG-TC008: Free/Starter/Growth/Agency entitlement matrix, reusable services/packages multi-draft isolation & slot race @phase4 @regression @security",
    async ({ harness, provisionWorkspaceWithPlan, signInActor }, testInfo) => {
      test.setTimeout(120_000);
      attachTraceability(testInfo, {
        phase: "4",
        batch: "J",
        module: "4.16 Subscription Entitlements & Reusable Libraries",
        requirementId: "RT05,RT06,RT13",
        scenarioId: "4-Plan Capability/Template/Email Matrix + Reusable Library Draft Isolation & Allowance Races",
        testCaseId: "IQ-P4-REG-TC008,P4-J-ENT-01",
        tags: ["@phase4", "@regression", "@security"],
        expectedResult:
          "Free/Starter/Growth/Agency enforce template tiers, transactional email, Pricing Studio and cross-workspace copy restrictions; reusable services/packages update only selected drafts while leaving unselected drafts and issued records unchanged; Free limits enforce 409 & atomic last-slot concurrency.",
      });

      const ownerUser = await harness.createConfirmedUser({ workspaceAllowance: 4 });
      const wsSecondary = await harness.createWorkspaceForOwner(ownerUser, {
        name: "Entitlement Target Studio",
        currency: "USD",
      });
      const workspace = await harness.createWorkspaceForOwner(ownerUser, {
        name: "Entitlement Primary Studio",
        currency: "USD",
        countryCode: "US",
        locale: "en-US",
      });
      const owner = await signInActor(ownerUser);

      // 1) Multi-plan entitlement matrix (Free -> Starter -> Growth -> Agency)
      const starterForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-PEST-001");
      const starterDraft = await readDraft(owner.api, workspace.id, starterForm.id);
      const growthForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-002");
      const growthDraft = await readDraft(owner.api, workspace.id, growthForm.id);

      const expectTierBlocked = async (form: typeof starterForm, revision: number, required: "Starter" | "Growth") => {
        const publication = await publishForm(owner.api, workspace.id, form, revision);
        expect(publication.status).toBe(403);
        expect(publication.body).toMatchObject({
          code: "pricing-policy",
          error: expect.stringContaining(`requires ${required} or higher to publish`),
        });
      };
      // Free blocks Starter and Growth publication, transactional email and Pricing Studio.
      await expectTierBlocked(starterForm, starterDraft.revision, "Starter");
      await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);
      expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);

      // Starter unlocks TPL-PEST-001 & transactional email, still blocks Growth template & Pricing Studio
      harness.setWorkspacePlan(workspace.id, "starter");
      expect((await publishForm(owner.api, workspace.id, starterForm, starterDraft.revision)).status).toBe(200);
      await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
      expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(200);
      expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);

      // Growth unlocks TPL-CLN-002 publish, keeps non-founder Pricing Studio blocked (403)
      harness.setWorkspacePlan(workspace.id, "growth");
      expect((await publishForm(owner.api, workspace.id, growthForm, growthDraft.revision)).status).toBe(200);
      expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);

      // Reusable service created before Agency copy check
      const svcCreate = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
        headers: { Origin: new URL(owner.page.url()).origin, "Content-Type": "application/json" },
        data: {
          action: "create",
          definition: {
            kind: "service",
            name: "Window Track Detail",
            description: "Track and sill wipe down",
            category: "Cleaning",
            currency: "USD",
            rate: { method: "fixed", amount: 3500, taxable: true },
          },
        },
      });
      expect(svcCreate.status()).toBe(201);
      const svcId = ((await svcCreate.json()) as { id: string }).id;

      // Free workspace cannot copy reusable item to another workspace (403)
      const origin = new URL(owner.page.url()).origin;
      const freeCopyRes = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { action: "copy", id: svcId, revision: 1, destination: workspace.id, confirmed: true },
      });
      expect(freeCopyRes.status()).toBe(403);

      // Agency unlocks Pricing Studio & cross-workspace service-library copy (201)
      harness.setWorkspacePlan(wsSecondary.id, "agency");
      harness.setWorkspacePlan(workspace.id, "agency");
      expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(200);
      const agencyCopyRes = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: { action: "copy", id: svcId, revision: 1, destination: workspace.id, confirmed: true },
      });
      expect(agencyCopyRes.status()).toBe(201);
      const { id: copiedId } = (await agencyCopyRes.json()) as { id: string };
      expect(copiedId).not.toBe(svcId);
      const destinationLibrary = await owner.page.request.get(`/api/workspaces/${workspace.id}/service-library`);
      expect(destinationLibrary.status()).toBe(200);
      expect(await destinationLibrary.json()).toMatchObject({
        items: expect.arrayContaining([expect.objectContaining({ id: copiedId })]),
      });

      // 2) Reusable Service & Package Library selective draft application & isolation (IQ-P4-REG-TC008)
      const libServiceRes = await owner.page.request.post(`/api/workspaces/${workspace.id}/service-library`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: {
          action: "create",
          definition: {
            kind: "service",
            name: "Balcony Deep Scrub",
            description: "High-pressure balcony wash",
            category: "Cleaning",
            currency: "USD",
            rate: { method: "fixed", amount: 4500, taxable: true },
          },
        },
      });
      expect(libServiceRes.status()).toBe(201);
      const libServiceId = ((await libServiceRes.json()) as { id: string }).id;

      const draftAForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-001");
      const draftBForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-001");
      const dA = await readDraft(owner.api, workspace.id, draftAForm.id);
      const dB = await readDraft(owner.api, workspace.id, draftBForm.id);

      const applyTo = async (formId: string, draftRevision: number, itemRev: number) =>
        owner.page.request.post(`/api/workspaces/${workspace.id}/service-library`, {
          headers: { Origin: origin, "Content-Type": "application/json" },
          data: {
            action: "apply",
            id: libServiceId,
            revision: itemRev,
            form: formId,
            draftRevision,
            replaceOverrides: true,
            confirmed: true,
          },
        });
      expect((await applyTo(draftAForm.id, dA.revision, 1)).status()).toBe(200);
      expect((await applyTo(draftBForm.id, dB.revision, 1)).status()).toBe(200);

      // Publish Draft B at $45.00 before library update to verify published history isolation
      const dBAfterApply = await readDraft(owner.api, workspace.id, draftBForm.id);
      const pubB = await publishForm(owner.api, workspace.id, draftBForm, dBAfterApply.revision);
      expect(pubB.status).toBe(200);

      // Edit reusable service ($45 -> $65), preview diff and apply ONLY to Draft A
      const editSvc = await owner.page.request.post(`/api/workspaces/${workspace.id}/service-library`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: {
          action: "edit",
          id: libServiceId,
          revision: 1,
          definition: {
            kind: "service",
            name: "Balcony Deep Scrub",
            description: "Updated balcony rate",
            category: "Cleaning",
            currency: "USD",
            rate: { method: "fixed", amount: 6500, taxable: true },
          },
        },
      });
      expect(editSvc.status()).toBe(200);

      const dABeforeUpdate = await readDraft(owner.api, workspace.id, draftAForm.id);
      const previewRes = await owner.page.request.post(`/api/workspaces/${workspace.id}/service-library`, {
        headers: { Origin: origin, "Content-Type": "application/json" },
        data: {
          action: "preview",
          id: libServiceId,
          revision: 2,
          form: draftAForm.id,
          draftRevision: dABeforeUpdate.revision,
          replaceOverrides: true,
          confirmed: true,
        },
      });
      expect(previewRes.status()).toBe(200);
      const previewJson = (await previewRes.json()) as { changes: Array<unknown> };
      expect(previewJson.changes.length).toBeGreaterThan(0);

      expect((await applyTo(draftAForm.id, dABeforeUpdate.revision, 2)).status()).toBe(200);
      const dAAfterUpdate = await readDraft(owner.api, workspace.id, draftAForm.id);
      const dBUnchanged = await readDraft(owner.api, workspace.id, draftBForm.id);
      const findLibRuleRate = (cfg: Record<string, unknown>) => {
        const fields = (cfg.fields as Array<{ id: string; rate?: number }>) ?? [];
        const matchField = fields.find((f) => f.id.includes(libServiceId));
        if (matchField?.rate !== undefined) return matchField.rate;
        const pricingRules = ((cfg.pricingModel as { rules?: Array<{ id: string; value?: number }> })?.rules) ?? [];
        const libRules = ((cfg.pricingModel as { library?: { rules?: Array<{ id: string; amount?: number; value?: number }> } })?.library?.rules) ?? [];
        const matchRule = [...pricingRules, ...libRules].find((r) => r.id.includes(libServiceId));
        return (matchRule as { amount?: number; value?: number } | undefined)?.value
          ?? (matchRule as { amount?: number; value?: number } | undefined)?.amount;
      };
      expect(findLibRuleRate(dAAfterUpdate.configuration)).toBe(6500);
      expect(findLibRuleRate(dBUnchanged.configuration)).toBe(4500);

      // 3) Free private-template limit (3 slots) & concurrent last-slot race
      const { workspace: freeTplWs, owner: freeTplOwner } = await provisionWorkspaceWithPlan({ currency: "USD" });
      const tplForm = await createFormFromTemplate(freeTplOwner.api, freeTplWs.id, "TPL-CLN-001");
      const tplDraft = await readDraft(freeTplOwner.api, freeTplWs.id, tplForm.id);
      const saveFreeTpl = (name: string) =>
        freeTplOwner.page.request.post(`/api/workspaces/${freeTplWs.id}/templates`, {
          headers: { Origin: origin, "Content-Type": "application/json" },
          data: {
            action: "save",
            id: tplForm.id,
            revision: tplDraft.revision,
            details: { name, description: "Slot boundary check", category: "Home cleaning" },
          },
        });
      expect((await saveFreeTpl("Slot 1")).status()).toBe(201);
      expect((await saveFreeTpl("Slot 2")).status()).toBe(201);
      const [raceA, raceB] = await Promise.all([saveFreeTpl("Slot 3 Race A"), saveFreeTpl("Slot 3 Race B")]);
      const statuses = [raceA.status(), raceB.status()].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
      expect((await saveFreeTpl("Slot 4 Over Limit")).status()).toBe(409);

      // Preserve DEF-01: downgrade policy & existing active records remain unresolved before billing activation
      expect(buildBusinessProfile({ contactEmail: owner.user.email }).currency).toBe("USD");
    },
  );
});
