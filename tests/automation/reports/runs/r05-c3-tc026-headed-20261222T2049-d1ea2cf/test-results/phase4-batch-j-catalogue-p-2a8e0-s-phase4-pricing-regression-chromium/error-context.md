# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-j-catalogue-pricing-entitlements.spec.ts >> Batch J — Phase 4.16 Catalogue (35/70), Independent Pricing & Entitlement Matrix >> IQ-P4-E2E-TC026 RT04: Representative interactive hosted estimates across outcome archetypes @phase4 @pricing @regression
- Location: tests/automation/specs/phase4/batch-j-catalogue-pricing-entitlements.spec.ts:209:3

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByRole('status').filter({ hasText: 'Estimated total' })
Expected: 1
Received: 0
Timeout:  10000ms

Call log:
  - Expect "toHaveCount" getByRole('status').filter({ hasText: 'Estimated total' }) with timeout 10000ms
  - waiting for getByRole('status').filter({ hasText: 'Estimated total' })
    24 × locator resolved to 0 elements
       - unexpected value "0"

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - alert [ref=e2]: Business overview
  - generic [ref=e3]:
    - complementary [ref=e4]:
      - generic [ref=e5]:
        - link "InstantQuote home" [ref=e6] [cursor=pointer]:
          - /url: /
          - generic [ref=e10]: InstantQuote
        - link "Guided setup" [ref=e11] [cursor=pointer]:
          - /url: /app/onboarding
      - generic [ref=e13]:
        - generic [ref=e14]:
          - generic [ref=e15]: Active workspace
          - combobox "Active workspace" [ref=e16]:
            - option "QA Studio biz-6d38db09 · Owner" [selected]
        - link "Manage workspaces" [ref=e17] [cursor=pointer]:
          - /url: /app/workspaces
      - paragraph [ref=e22]: WORKSPACE
      - navigation "Workspace navigation" [ref=e23]:
        - link "Overview" [ref=e24] [cursor=pointer]:
          - /url: /app
        - link "Quote builder" [ref=e31] [cursor=pointer]:
          - /url: /app/builder
        - link "Templates" [ref=e36] [cursor=pointer]:
          - /url: /app/templates
        - link "Enquiries" [ref=e42] [cursor=pointer]:
          - /url: /app/leads
        - link "Website" [ref=e47] [cursor=pointer]:
          - /url: /app/integration
        - link "Private templates" [ref=e53] [cursor=pointer]:
          - /url: /app/private-templates
        - link "Services and packages" [ref=e57] [cursor=pointer]:
          - /url: /app/service-library
        - link "Quotations" [ref=e61] [cursor=pointer]:
          - /url: /app/quotations
        - link "Booking requests" [ref=e66] [cursor=pointer]:
          - /url: /app/bookings
        - link "Business performance" [ref=e70] [cursor=pointer]:
          - /url: /app/conversion
        - link "Business settings" [ref=e74] [cursor=pointer]:
          - /url: /app/settings
        - link "My account" [ref=e79] [cursor=pointer]:
          - /url: /app/account
        - link "Team" [ref=e84] [cursor=pointer]:
          - /url: /app/team
      - generic [ref=e91]:
        - generic [ref=e92]: Q
        - generic [ref=e93]:
          - strong [ref=e94]: QA Studio biz-6d38db09
          - generic [ref=e95]: Development workspace
    - generic [ref=e96]:
      - banner [ref=e97]:
        - generic [ref=e98]: Local development
        - generic [ref=e102]:
          - link "Product home" [ref=e103] [cursor=pointer]:
            - /url: /
          - button "Sign out" [ref=e108] [cursor=pointer]
      - main [ref=e112]:
        - generic [ref=e114]:
          - heading "Business overview" [level=1] [ref=e115]
          - paragraph [ref=e116]: Manage QA Studio biz-6d38db09.
        - generic [ref=e117]:
          - article [ref=e118]:
            - generic [ref=e119]: Published quote pages
            - strong [ref=e125]: "0"
            - generic [ref=e126]: Live quotation forms
          - article [ref=e127]:
            - generic [ref=e128]: Draft forms
            - strong [ref=e134]: "0"
            - generic [ref=e135]: Forms with no live version
          - article [ref=e136]:
            - generic [ref=e137]: Customer enquiries
            - strong [ref=e143]: "0"
            - generic [ref=e144]: Received from published quotations
        - generic [ref=e145]:
          - generic [ref=e150]:
            - heading "Set up your first quote" [level=2] [ref=e151]
            - paragraph [ref=e152]: 1 of 6 steps complete
          - link "Open guided setup" [ref=e153] [cursor=pointer]:
            - /url: /app/onboarding
          - button "Dismiss" [ref=e156] [cursor=pointer]
        - navigation "Quick actions" [ref=e157]:
          - link "Create or edit forms" [ref=e158] [cursor=pointer]:
            - /url: /app/builder
          - link "Browse templates" [ref=e162] [cursor=pointer]:
            - /url: /app/templates
          - link "Private templates" [ref=e167] [cursor=pointer]:
            - /url: /app/private-templates
          - link "View enquiries" [ref=e172] [cursor=pointer]:
            - /url: /app/leads
          - link "Website integration" [ref=e176] [cursor=pointer]:
            - /url: /app/integration
        - generic [ref=e181]:
          - generic [ref=e182]:
            - generic [ref=e183]:
              - heading "Recent enquiries" [level=2] [ref=e185]
              - link "All enquiries" [ref=e186] [cursor=pointer]:
                - /url: /app/leads
            - generic [ref=e189]:
              - strong [ref=e193]: No customer enquiries yet
              - generic [ref=e194]: Submissions from your hosted or embedded forms will appear here.
          - generic [ref=e195]:
            - generic [ref=e197]:
              - heading "Recent business activity" [level=2] [ref=e198]
              - paragraph [ref=e199]: Publication history for this workspace.
            - generic [ref=e200]:
              - strong [ref=e204]: No publications yet
              - generic [ref=e205]: Publish a form to get a shareable link.
```

# Test source

```ts
  188 |           const readEnquiry = () => harness.queryJsonRows(`
  189 |             select id, quote_version, currency, total_cents, estimate_details, answers, line_items
  190 |             from public.workspace_quote_enquiries
  191 |             where workspace_id = '${workspace.id}' and form_id = '${form.id}' and lower(customer_email) = '${email}'
  192 |           `);
  193 |           const captured = readEnquiry();
  194 |           expect(captured).toEqual([{
  195 |             id: receipt.reference, quote_version: 1, currency: "USD", total_cents: spec.expectedTotalCents,
  196 |             estimate_details: receipt.estimate, answers: expect.any(Array), line_items: expect.any(Array),
  197 |           }]);
  198 |           const archived = await runPublicationLifecycleAction(owner.api, workspace.id, publication.updatedForm, "archive");
  199 |           expect(archived.status).toBe(200);
  200 |           expect(archived.updatedForm.publishedVersion).toBeNull();
  201 |           expect(readEnquiry()).toEqual(captured);
  202 |         } finally {
  203 |           await anon.context.close();
  204 |         }
  205 |       },
  206 |     );
  207 |   }
  208 | 
  209 |   test(
  210 |     "IQ-P4-E2E-TC026 RT04: Representative interactive hosted estimates across outcome archetypes @phase4 @pricing @regression",
  211 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
  212 |       test.setTimeout(120_000);
  213 |       attachTraceability(testInfo, {
  214 |         phase: "4", batch: "J", module: "4.16 Complete 70-Template Financial & Rendering Verification",
  215 |         requirementId: "RT04,RT01", scenarioId: "Interactive hosted price and outcome controls",
  216 |         testCaseId: "IQ-P4-E2E-TC026,P4-J-TPL-70", tags: ["@phase4", "@pricing", "@regression"],
  217 |         expectedResult: "Hosted estimates display their expected amounts and update for the selected services and outcome.",
  218 |       });
  219 |       const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD", market: "US" });
  220 |       harness.setWorkspaceFunctionalPricingPlan(workspace.id, "agency");
  221 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  222 |       try {
  223 |         // Live browser verification across 4 representative industry/outcome archetypes + sample image integrity
  224 |         const liveShowcase = [
  225 |           {
  226 |             id: "TPL-EVT-002",
  227 |             expectedDisplay: "$1,499.00",
  228 |             mutate: async () => {
  229 |               // Selecting Luxury ($2,499.00) + Wedding album (+$200.00) => $2,699.00 (independent oracle)
  230 |               await anon.page.getByText("Luxury", { exact: true }).click();
  231 |               await anon.page.getByLabel("Wedding album").check();
  232 |               const oracle = calculateConfiguredQuoteOracle({ baseCents: 0, lineItems: [{ cents: 249_900 }, { cents: 20_000 }] });
  233 |               expect(oracle.totalCents).toBe(269_900);
  234 |             },
  235 |             expectedAfterMutate: "$2,699.00",
  236 |           },
  237 |           {
  238 |             id: "TPL-COM-001",
  239 |             expectedDisplay: "$183.00 – $233.00",
  240 |             mutate: async () => {
  241 |               await anon.page.getByLabel("Extra sanitising").check();
  242 |               // Base 7500 + 900*12 (10800) + 4500 = 22800..27800
  243 |               const oracle = calculateConfiguredQuoteOracle({
  244 |                 baseCents: 7500, lineItems: [{ cents: 10_800 }, { cents: 4500 }], outcome: "range", rangeAllowanceCents: 5000,
  245 |               });
  246 |               expect(oracle.totalCents).toBe(22_800);
  247 |               expect(oracle.upperCents).toBe(27_800);
  248 |             },
  249 |             expectedAfterMutate: "$228.00 – $278.00",
  250 |           },
  251 |           {
  252 |             id: "TPL-PEST-001",
  253 |             expectedDisplay: /Manual review|request/iu,
  254 |             mutate: async () => {},
  255 |             expectedAfterMutate: /Manual review|request/iu,
  256 |           },
  257 |           {
  258 |             id: "TPL-HVAC-002",
  259 |             expectedDisplay: "$2,200.00 – $2,800.00",
  260 |             mutate: async () => {
  261 |               await anon.page.getByLabel("Site details").selectOption("validated");
  262 |               // 2 * ($900 + $250 assessed labour) = 230,000 exact (outcome switches from range -> exact)
  263 |               const oracle = calculateConfiguredQuoteOracle({
  264 |                 baseCents: 0, lineItems: [{ cents: 180_000 }, { cents: 50_000 }], outcome: "exact",
  265 |               });
  266 |               expect(oracle.totalCents).toBe(230_000);
  267 |             },
  268 |             expectedAfterMutate: "$2,300.00",
  269 |           },
  270 |         ];
  271 | 
  272 |         for (const entry of liveShowcase) {
  273 |           const spec = OFFICIAL_TEMPLATE_MATRIX.find((t) => t.id === entry.id)!;
  274 |           await anon.page.goto(`/templates/${spec.slug}`);
  275 |           await expect(anon.page.locator("main.sample-shell")).toBeVisible();
  276 |           const brokenSampleImgs = await anon.page.evaluate(() =>
  277 |             Array.from(document.querySelectorAll("img")).filter((img) => img.complete && img.naturalWidth === 0).length,
  278 |           );
  279 |           expect(brokenSampleImgs, `${spec.id} sample images`).toBe(0);
  280 | 
  281 |           const form = await createFormFromTemplate(owner.api, workspace.id, entry.id);
  282 |           const draft = await readDraft(owner.api, workspace.id, form.id);
  283 |           const pub = await publishForm(owner.api, workspace.id, form, draft.revision);
  284 |           expect(pub.status).toBe(200);
  285 | 
  286 |           await anon.page.goto(`/quote/${form.slug}`);
  287 |           const estimate = anon.page.getByRole("status").filter({ hasText: "Estimated total" });
> 288 |           await expect(estimate).toHaveCount(1);
      |                                  ^ Error: expect(locator).toHaveCount(expected) failed
  289 |           await expect(estimate).toContainText(entry.expectedDisplay);
  290 |           await entry.mutate();
  291 |           await expect(estimate).toContainText(entry.expectedAfterMutate);
  292 |           await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "archive");
  293 |         }
  294 |       } finally {
  295 |         await anon.context.close();
  296 |       }
  297 |     },
  298 |   );
  299 | 
  300 |   test(
  301 |     "RT05 IQ-P4-REG-TC008: Free/Starter/Growth/Agency publication, notifications, Pricing Studio and authorized copying @phase4 @regression @security",
  302 |     async ({ harness, signInActor }, testInfo) => {
  303 |       test.setTimeout(120_000);
  304 |       attachTraceability(testInfo, {
  305 |         phase: "4",
  306 |         batch: "J",
  307 |         module: "4.16 Subscription Entitlements & Reusable Libraries",
  308 |         requirementId: "RT05,RT06,RT13",
  309 |         scenarioId: "Four-Plan Policy Matrix and Authorized Copy",
  310 |         testCaseId: "IQ-P4-REG-TC008,P4-J-ENT-01",
  311 |         tags: ["@phase4", "@regression", "@security"],
  312 |         expectedResult:
  313 |           "Paid-tier publication, email, Pricing Studio and cross-workspace copying obey the configured approved plan gates.",
  314 |       });
  315 | 
  316 |       const ownerUser = await harness.createConfirmedUser({ workspaceAllowance: 4 });
  317 |       const wsSecondary = await harness.createWorkspaceForOwner(ownerUser, {
  318 |         name: "Entitlement Target Studio",
  319 |         currency: "USD",
  320 |       });
  321 |       const workspace = await harness.createWorkspaceForOwner(ownerUser, {
  322 |         name: "Entitlement Primary Studio",
  323 |         currency: "USD",
  324 |         countryCode: "US",
  325 |         locale: "en-US",
  326 |       });
  327 |       const owner = await signInActor(ownerUser);
  328 | 
  329 |       // 1) Multi-plan entitlement matrix (Free -> Starter -> Growth -> Agency)
  330 |       const starterForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-PEST-001");
  331 |       const starterDraft = await readDraft(owner.api, workspace.id, starterForm.id);
  332 |       const growthForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-002");
  333 |       const growthDraft = await readDraft(owner.api, workspace.id, growthForm.id);
  334 | 
  335 |       const expectTierBlocked = async (form: typeof starterForm, revision: number, required: "Starter" | "Growth") => {
  336 |         const publication = await publishForm(owner.api, workspace.id, form, revision);
  337 |         expect(publication.status).toBe(403);
  338 |         expect(publication.body).toMatchObject({
  339 |           code: "pricing-policy",
  340 |           error: expect.stringContaining(`requires ${required} or higher to publish`),
  341 |         });
  342 |       };
  343 |       // Free blocks Starter and Growth publication, transactional email and Pricing Studio.
  344 |       await expectTierBlocked(starterForm, starterDraft.revision, "Starter");
  345 |       await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
  346 |       expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);
  347 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  348 | 
  349 |       // Starter unlocks TPL-PEST-001 & transactional email, still blocks Growth template & Pricing Studio
  350 |       harness.setWorkspacePlan(workspace.id, "starter");
  351 |       expect((await publishForm(owner.api, workspace.id, starterForm, starterDraft.revision)).status).toBe(200);
  352 |       await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
  353 |       expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(200);
  354 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  355 | 
  356 |       // Growth unlocks TPL-CLN-002 publish, keeps non-founder Pricing Studio blocked (403)
  357 |       harness.setWorkspacePlan(workspace.id, "growth");
  358 |       expect((await publishForm(owner.api, workspace.id, growthForm, growthDraft.revision)).status).toBe(200);
  359 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  360 | 
  361 |       // Reusable service created before Agency copy check
  362 |       const svcCreate = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
  363 |         headers: { Origin: new URL(owner.page.url()).origin, "Content-Type": "application/json" },
  364 |         data: {
  365 |           action: "create",
  366 |           definition: {
  367 |             kind: "service",
  368 |             name: "Window Track Detail",
  369 |             description: "Track and sill wipe down",
  370 |             category: "Cleaning",
  371 |             currency: "USD",
  372 |             rate: { method: "fixed", amount: 3500, taxable: true },
  373 |           },
  374 |         },
  375 |       });
  376 |       expect(svcCreate.status()).toBe(201);
  377 |       const svcId = ((await svcCreate.json()) as { id: string }).id;
  378 | 
  379 |       // Free workspace cannot copy reusable item to another workspace (403)
  380 |       const origin = new URL(owner.page.url()).origin;
  381 |       const freeCopyRes = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
  382 |         headers: { Origin: origin, "Content-Type": "application/json" },
  383 |         data: { action: "copy", id: svcId, revision: 1, destination: workspace.id, confirmed: true },
  384 |       });
  385 |       expect(freeCopyRes.status()).toBe(403);
  386 | 
  387 |       // Agency unlocks Pricing Studio & cross-workspace service-library copy (201)
  388 |       harness.setWorkspacePlan(wsSecondary.id, "agency");
```