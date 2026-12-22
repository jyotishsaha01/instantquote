# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-j-catalogue-pricing-entitlements.spec.ts >> Batch J — Phase 4.16 Catalogue (35/70), Independent Pricing & Entitlement Matrix >> IQ-P4-E2E-TC026 RT04: Representative interactive hosted estimates across outcome archetypes @phase4 @pricing @regression
- Location: tests/automation/specs/phase4/batch-j-catalogue-pricing-entitlements.spec.ts:209:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('[role="status"]').first()
Expected substring: "$1,499.00"
Received string:    ""
Timeout: 10000ms

Call log:
  - Expect "toContainText" locator('[role="status"]').first() with timeout 10000ms
  - waiting for locator('[role="status"]').first()
    24 × locator resolved to <p role="status" class="quote-field-error" id="_R_459einpfivb_-error"></p>
       - unexpected value ""

```

```yaml
- main:
  - link "InstantQuote home":
    - /url: /
    - text: InstantQuote
  - text: Q
  - strong: QA Studio biz-3b19237c
  - heading "Wedding photography" [level=1]
  - paragraph: Choose what you need to see your estimate.
  - list "Enquiry progress":
    - listitem: Your quotation
    - listitem: Your details
    - listitem: Confirmation
  - heading "Your quotation" [level=2]
  - group "Photography packages Required":
    - text: Photography packages Required
    - status
    - radio "Essential 4 hours · 1 photographer · 200 edited photos $799.00"
    - strong: Essential
    - text: 4 hours · 1 photographer · 200 edited photos $799.00
    - radio "Signature 8 hours · 1 photographer · 500 edited photos $1,499.00" [checked]
    - strong: Signature
    - text: 8 hours · 1 photographer · 500 edited photos $1,499.00
    - radio "Luxury 12 hours · 2 photographers · 800 edited photos $2,499.00"
    - strong: Luxury
    - text: 12 hours · 2 photographers · 800 edited photos $2,499.00
  - heading "Your wedding details" [level=3]
  - status
  - text: Wedding date Optional
  - textbox "Wedding date Optional"
  - paragraph: Business time zone · America/New_York. This is a request.
  - status
  - text: Venue or city Optional
  - textbox "Venue or city Optional":
    - /placeholder: For example, a garden venue
  - status
  - text: Extra coverage (hours) Required
  - button "Decrease Extra coverage" [disabled]: −
  - spinbutton "Extra coverage (hours) Required": "0"
  - button "Increase Extra coverage": +
  - status
  - heading "Personalize your coverage" [level=3]
  - status
  - checkbox "Wedding film Optional $650.00"
  - text: Wedding film Optional $650.00
  - paragraph: A short film of the ceremony and celebration.
  - status
  - checkbox "Drone footage Optional $250.00"
  - text: Drone footage Optional $250.00
  - paragraph: Subject to venue permission and conditions.
  - status
  - checkbox "Wedding album Optional $200.00"
  - text: Wedding album Optional $200.00
  - paragraph: A printed album of your favourite photographs.
  - status
  - checkbox "Pre-wedding session Optional $350.00"
  - text: Pre-wedding session Optional $350.00
  - paragraph: A photography session before the wedding day.
  - status
  - checkbox "Express delivery Optional $150.00"
  - text: Express delivery Optional $150.00
  - paragraph: Priority editing and gallery delivery.
  - status
  - status:
    - text: Estimated total
    - strong: $1,499.00
  - group: View breakdown
  - paragraph:
    - strong: Indicative deposit $374.75
    - text: · Included in the total. No payment is collected here.
  - paragraph: Coverage and availability are confirmed after your enquiry.
  - button "Continue"
  - paragraph: This is an estimate. The business confirms the final price and any booking.
- alert
```

# Test source

```ts
  187 | 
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
> 287 |           await expect(anon.page.locator('[role="status"]').first()).toContainText(entry.expectedDisplay);
      |                                                                      ^ Error: expect(locator).toContainText(expected) failed
  288 |           await entry.mutate();
  289 |           await expect(anon.page.locator('[role="status"]').first()).toContainText(entry.expectedAfterMutate);
  290 |           await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "archive");
  291 |         }
  292 |       } finally {
  293 |         await anon.context.close();
  294 |       }
  295 |     },
  296 |   );
  297 | 
  298 |   test(
  299 |     "RT05 IQ-P4-REG-TC008: Free/Starter/Growth/Agency publication, notifications, Pricing Studio and authorized copying @phase4 @regression @security",
  300 |     async ({ harness, signInActor }, testInfo) => {
  301 |       test.setTimeout(120_000);
  302 |       attachTraceability(testInfo, {
  303 |         phase: "4",
  304 |         batch: "J",
  305 |         module: "4.16 Subscription Entitlements & Reusable Libraries",
  306 |         requirementId: "RT05,RT06,RT13",
  307 |         scenarioId: "Four-Plan Policy Matrix and Authorized Copy",
  308 |         testCaseId: "IQ-P4-REG-TC008,P4-J-ENT-01",
  309 |         tags: ["@phase4", "@regression", "@security"],
  310 |         expectedResult:
  311 |           "Paid-tier publication, email, Pricing Studio and cross-workspace copying obey the configured approved plan gates.",
  312 |       });
  313 | 
  314 |       const ownerUser = await harness.createConfirmedUser({ workspaceAllowance: 4 });
  315 |       const wsSecondary = await harness.createWorkspaceForOwner(ownerUser, {
  316 |         name: "Entitlement Target Studio",
  317 |         currency: "USD",
  318 |       });
  319 |       const workspace = await harness.createWorkspaceForOwner(ownerUser, {
  320 |         name: "Entitlement Primary Studio",
  321 |         currency: "USD",
  322 |         countryCode: "US",
  323 |         locale: "en-US",
  324 |       });
  325 |       const owner = await signInActor(ownerUser);
  326 | 
  327 |       // 1) Multi-plan entitlement matrix (Free -> Starter -> Growth -> Agency)
  328 |       const starterForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-PEST-001");
  329 |       const starterDraft = await readDraft(owner.api, workspace.id, starterForm.id);
  330 |       const growthForm = await createFormFromTemplate(owner.api, workspace.id, "TPL-CLN-002");
  331 |       const growthDraft = await readDraft(owner.api, workspace.id, growthForm.id);
  332 | 
  333 |       const expectTierBlocked = async (form: typeof starterForm, revision: number, required: "Starter" | "Growth") => {
  334 |         const publication = await publishForm(owner.api, workspace.id, form, revision);
  335 |         expect(publication.status).toBe(403);
  336 |         expect(publication.body).toMatchObject({
  337 |           code: "pricing-policy",
  338 |           error: expect.stringContaining(`requires ${required} or higher to publish`),
  339 |         });
  340 |       };
  341 |       // Free blocks Starter and Growth publication, transactional email and Pricing Studio.
  342 |       await expectTierBlocked(starterForm, starterDraft.revision, "Starter");
  343 |       await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
  344 |       expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(403);
  345 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  346 | 
  347 |       // Starter unlocks TPL-PEST-001 & transactional email, still blocks Growth template & Pricing Studio
  348 |       harness.setWorkspacePlan(workspace.id, "starter");
  349 |       expect((await publishForm(owner.api, workspace.id, starterForm, starterDraft.revision)).status).toBe(200);
  350 |       await expectTierBlocked(growthForm, growthDraft.revision, "Growth");
  351 |       expect((await owner.api.getTransactionalEmail(workspace.id)).status()).toBe(200);
  352 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  353 | 
  354 |       // Growth unlocks TPL-CLN-002 publish, keeps non-founder Pricing Studio blocked (403)
  355 |       harness.setWorkspacePlan(workspace.id, "growth");
  356 |       expect((await publishForm(owner.api, workspace.id, growthForm, growthDraft.revision)).status).toBe(200);
  357 |       expect((await owner.page.request.get(`/api/workspaces/${workspace.id}/pricing-studio`)).status()).toBe(403);
  358 | 
  359 |       // Reusable service created before Agency copy check
  360 |       const svcCreate = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
  361 |         headers: { Origin: new URL(owner.page.url()).origin, "Content-Type": "application/json" },
  362 |         data: {
  363 |           action: "create",
  364 |           definition: {
  365 |             kind: "service",
  366 |             name: "Window Track Detail",
  367 |             description: "Track and sill wipe down",
  368 |             category: "Cleaning",
  369 |             currency: "USD",
  370 |             rate: { method: "fixed", amount: 3500, taxable: true },
  371 |           },
  372 |         },
  373 |       });
  374 |       expect(svcCreate.status()).toBe(201);
  375 |       const svcId = ((await svcCreate.json()) as { id: string }).id;
  376 | 
  377 |       // Free workspace cannot copy reusable item to another workspace (403)
  378 |       const origin = new URL(owner.page.url()).origin;
  379 |       const freeCopyRes = await owner.page.request.post(`/api/workspaces/${wsSecondary.id}/service-library`, {
  380 |         headers: { Origin: origin, "Content-Type": "application/json" },
  381 |         data: { action: "copy", id: svcId, revision: 1, destination: workspace.id, confirmed: true },
  382 |       });
  383 |       expect(freeCopyRes.status()).toBe(403);
  384 | 
  385 |       // Agency unlocks Pricing Studio & cross-workspace service-library copy (201)
  386 |       harness.setWorkspacePlan(wsSecondary.id, "agency");
  387 |       harness.setWorkspacePlan(workspace.id, "agency");
```