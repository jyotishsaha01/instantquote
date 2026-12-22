# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-j-prior-regression-release.spec.ts >> Batch J — Phase 4.16 Prior-Phase Regression Checkpoints & Release Readiness (IQ-P4-REG-TC001..012, RT01–RT18) >> IQ-P4-REG-TC009..011: Pricing Studio staleness vs appearance preservation, draft conflict/recovery isolation & archive/restore safety @phase4 @regression @release
- Location: tests/automation/specs/phase4/batch-j-prior-regression-release.spec.ts:358:3

# Error details

```
Error: Pricing Studio input "Bathrooms"

expect(received).toBeDefined()

Received: undefined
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
            - option "QA Studio biz-e188cfb3 · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-e188cfb3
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
          - paragraph [ref=e116]: Manage QA Studio biz-e188cfb3.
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
  337 |             taxes: [{ id: "t8", name: "Sales Tax", mode: "exclusive", value: 800 }],
  338 |           },
  339 |         });
  340 |         const pubTax = await publishForm(owner.api, workspace.id, pub.updatedForm, taxSaved.revision);
  341 |         expect(pubTax.status).toBe(200);
  342 |         const taxSubmit = await anon.api.submitPublicEnquiry(form.slug, {
  343 |           version: pubTax.updatedForm.publishedVersion,
  344 |           submissionKey: randomUUID(),
  345 |           name: "Tax Oracle Buyer",
  346 |           email: syntheticEmail("reg-tax"),
  347 |           consent: true,
  348 |           answers: {},
  349 |         });
  350 |         expect(taxSubmit.status()).toBe(201);
  351 |         expect(((await taxSubmit.json()) as { receipt: { totalCents: number } }).receipt.totalCents).toBe(taxOracle.totalCents);
  352 |       } finally {
  353 |         await anon.context.close();
  354 |       }
  355 |     },
  356 |   );
  357 | 
  358 |   test(
  359 |     "IQ-P4-REG-TC009..011: Pricing Studio staleness vs appearance preservation, draft conflict/recovery isolation & archive/restore safety @phase4 @regression @release",
  360 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
  361 |       test.setTimeout(120_000);
  362 |       attachTraceability(testInfo, {
  363 |         phase: "4",
  364 |         batch: "J",
  365 |         module: "4.16 Prior-Phase Regression — Studio Digest, Draft Recovery & Lifecycle",
  366 |         requirementId: "RT13,HP08,HP11",
  367 |         scenarioId: "IQ-P4-REG-TC009 through IQ-P4-REG-TC011 Complete Behaviour",
  368 |         testCaseId: "IQ-P4-REG-TC009,IQ-P4-REG-TC010,IQ-P4-REG-TC011",
  369 |         tags: ["@phase4", "@regression", "@release"],
  370 |         expectedResult:
  371 |           "Concurrent/stale draft writes return 409 without overwriting winning revision; same-user draft recovery succeeds while foreign editor account returns 401; Pricing Studio mismatch blocks 422, appearance-only change keeps pass non-stale, pricing change marks stale and blocks 422; archive rejects stale customer submissions (409/404).",
  372 |       });
  373 | 
  374 |       const { workspace, owner } = await provisionWorkspaceWithPlan({ currency: "USD" });
  375 |       const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
  376 |       const draft = await readDraft(owner.api, workspace.id, form.id);
  377 | 
  378 |       // Non-Agency/non-founder cannot access Pricing Studio (403)
  379 |       const studioPath = `/api/workspaces/${workspace.id}/pricing-studio`;
  380 |       expect((await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).status()).toBe(403);
  381 |       harness.setWorkspacePlan(workspace.id, "agency");
  382 | 
  383 |       // TC010: Concurrent same-revision writes -> 1 wins (200), 1 conflicts (409) + same-user vs cross-user /draft/recover
  384 |       const [writeA, writeB] = await Promise.all([
  385 |         owner.api.saveDraft(workspace.id, { revision: draft.revision, configuration: { ...draft.configuration, title: "Concurrent A" } }, form.id),
  386 |         owner.api.saveDraft(workspace.id, { revision: draft.revision, configuration: { ...draft.configuration, title: "Concurrent B" } }, form.id),
  387 |       ]);
  388 |       expect([writeA.status(), writeB.status()].sort((a, b) => a - b)).toEqual([200, 409]);
  389 | 
  390 |       const winningDraft = await readDraft(owner.api, workspace.id, form.id);
  391 |       const freshSave = await saveDraftPatch(owner.api, workspace.id, form.id, winningDraft.revision, {
  392 |         ...winningDraft.configuration,
  393 |         title: "Fresh Save Title",
  394 |       });
  395 |       const staleAttempt = await owner.api.saveDraft(
  396 |         workspace.id,
  397 |         { revision: winningDraft.revision, configuration: { ...winningDraft.configuration, title: "Stale Save Title" } },
  398 |         form.id,
  399 |       );
  400 |       expect(staleAttempt.status()).toBe(409);
  401 |       const afterStale = await readDraft(owner.api, workspace.id, form.id);
  402 |       expect(afterStale.revision).toBe(freshSave.revision);
  403 |       expect(afterStale.configuration.title).toBe("Fresh Save Title");
  404 | 
  405 |       const recoverPayload = {
  406 |         kind: "form",
  407 |         source: form.id,
  408 |         id: randomUUID(),
  409 |         revision: winningDraft.revision,
  410 |         configuration: { ...winningDraft.configuration, title: "Recovered Unsaved Edits" },
  411 |       };
  412 |       const foreignRecover = await owner.page.request.post(`/api/workspaces/${workspace.id}/draft/recover`, {
  413 |         headers: { Origin: qaEnv.baseURL, "x-instantquote-editor-account": randomUUID() },
  414 |         data: recoverPayload,
  415 |       });
  416 |       expect(foreignRecover.status()).toBe(401);
  417 |       const validRecover = await owner.page.request.post(`/api/workspaces/${workspace.id}/draft/recover`, {
  418 |         headers: { Origin: qaEnv.baseURL, "x-instantquote-editor-account": owner.user.id },
  419 |         data: recoverPayload,
  420 |       });
  421 |       expect(validRecover.status()).toBe(201);
  422 | 
  423 |       // TC009: Pricing Studio required mismatch ($9,999.99 vs $120.00) -> 422, corrected -> pass, appearance preserves pass, pricing change marks stale & blocks 422
  424 |       const studioRead = await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`);
  425 |       expect(studioRead.status()).toBe(200);
  426 |       const studioConfig = (await studioRead.json()) as {
  427 |         revision: number;
  428 |         presets: Array<{ name: string; answers: Record<string, string | boolean> }>;
  429 |         input: { fields: Array<{ id: string; label: string; options: Array<{ id: string; label: string }> }> };
  430 |       };
  431 |       expect(studioConfig.revision).toBe(freshSave.revision);
  432 |       const baselinePreset = studioConfig.presets.find(({ name }) => name === "Standard scope at current rates");
  433 |       expect(baselinePreset).toBeDefined();
  434 |       if (!baselinePreset) throw new Error("Pricing Studio did not provide its baseline scenario.");
  435 |       const field = (label: string) => {
  436 |         const found = studioConfig.input.fields.find((item) => item.label === label);
> 437 |         expect(found, `Pricing Studio input "${label}"`).toBeDefined();
      |                                                          ^ Error: Pricing Studio input "Bathrooms"
  438 |         if (!found) throw new Error(`Pricing Studio input "${label}" was not found.`);
  439 |         return found;
  440 |       };
  441 |       const bedrooms = field("Bedrooms");
  442 |       const bathrooms = field("Bathrooms");
  443 |       const cleaningType = field("Cleaning type").options.find(({ label }) => label === "Standard clean");
  444 |       const frequency = field("Cleaning frequency").options.find(({ label }) => label === "One-time");
  445 |       expect(cleaningType).toBeDefined();
  446 |       expect(frequency).toBeDefined();
  447 |       if (!cleaningType || !frequency) throw new Error("Pricing Studio did not expose the expected cleaning options.");
  448 |       const answers = {
  449 |         ...baselinePreset.answers,
  450 |         [bedrooms.id]: "2",
  451 |         [bathrooms.id]: "1",
  452 |         [field("Cleaning type").id]: cleaningType.id,
  453 |         [field("Cleaning frequency").id]: frequency.id,
  454 |       };
  455 |       const scenarioBody = (rev: number, expected: { outcome: "exact"; total: number }, id?: string, scenarioRevision?: number) => ({
  456 |         action: "save",
  457 |         kind: "form",
  458 |         source: form.id,
  459 |         sourceRevision: rev,
  460 |         name: "P22 required independent total",
  461 |         answers,
  462 |         expected,
  463 |         required: true,
  464 |         ...(id && { id, scenarioRevision }),
  465 |       });
  466 | 
  467 |       const mismatchSave = await owner.page.request.post(studioPath, {
  468 |         headers: { Origin: qaEnv.baseURL },
  469 |         data: scenarioBody(studioConfig.revision, { outcome: "exact", total: 999_999 }),
  470 |       });
  471 |       const mismatchBody = await mismatchSave.json();
  472 |       expect(mismatchSave.status(), JSON.stringify(mismatchBody)).toBe(200);
  473 |       const mismatchScenario = ((mismatchBody) as { scenarios: Array<{ id: string; revision: number; name: string }> })
  474 |         .scenarios.find(({ name }) => name === "P22 required independent total")!;
  475 |       const runMismatch = await owner.page.request.post(studioPath, {
  476 |         headers: { Origin: qaEnv.baseURL },
  477 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
  478 |           cases: [{ id: mismatchScenario.id, revision: mismatchScenario.revision }] },
  479 |       });
  480 |       expect(runMismatch.status()).toBe(200);
  481 |       const failedScenario = ((await runMismatch.json()) as { scenarios: Array<{ id: string; result: { passed: boolean; actual: { total: number | null }; expected: { total: number } } }> })
  482 |         .scenarios.find(({ id }) => id === mismatchScenario.id);
  483 |       expect(failedScenario?.result).toMatchObject({
  484 |         passed: false,
  485 |         expected: { total: 999_999 },
  486 |         actual: { total: 12_000 },
  487 |       });
  488 |       const correctedTotal = failedScenario?.result.actual.total;
  489 |       expect(correctedTotal).toBe(12_000);
  490 |       if (correctedTotal !== 12_000) throw new Error("Pricing Studio did not match the independent $120.00 cleaning oracle.");
  491 | 
  492 |       const blockedPublish = await publishForm(owner.api, workspace.id, form, freshSave.revision);
  493 |       expect(blockedPublish.status).toBe(422);
  494 |       expect(blockedPublish.body.code).toBe("required-pricing-tests");
  495 | 
  496 |       const correctedSave = await owner.page.request.post(studioPath, {
  497 |         headers: { Origin: qaEnv.baseURL },
  498 |         data: scenarioBody(studioConfig.revision, { outcome: "exact", total: correctedTotal }, mismatchScenario.id, mismatchScenario.revision),
  499 |       });
  500 |       expect(correctedSave.status()).toBe(200);
  501 |       const correctedScenario = ((await correctedSave.json()) as { scenarios: Array<{ id: string; revision: number }> })
  502 |         .scenarios.find(({ id }) => id === mismatchScenario.id)!;
  503 |       const runCorrected = await owner.page.request.post(studioPath, {
  504 |         headers: { Origin: qaEnv.baseURL },
  505 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
  506 |           cases: [{ id: correctedScenario.id, revision: correctedScenario.revision }] },
  507 |       });
  508 |       expect(runCorrected.status()).toBe(200);
  509 |       expect(((await runCorrected.json()) as { scenarios: Array<{ id: string; result: { passed: boolean } }> })
  510 |         .scenarios.find(({ id }) => id === correctedScenario.id)?.result.passed).toBe(true);
  511 | 
  512 |       // Appearance-only edit keeps Studio scenario non-stale
  513 |       const titleOnly = await saveDraftPatch(owner.api, workspace.id, form.id, freshSave.revision, {
  514 |         ...afterStale.configuration,
  515 |         title: "Fresh Appearance Only Title",
  516 |       });
  517 |       const viewAfterTitle = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  518 |         scenarios: Array<{ id: string; stale: boolean }>;
  519 |       };
  520 |       expect(viewAfterTitle.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(false);
  521 | 
  522 |       // Material pricing change invalidates scenario (stale=true) & blocks publish (422) until updated/rerun
  523 |       const curCfg = afterStale.configuration as Record<string, unknown> & { pricing: { base: number; minimum: number; surcharge: number; discount: number } };
  524 |       const priceChanged = await saveDraftPatch(owner.api, workspace.id, form.id, titleOnly.revision, {
  525 |         ...curCfg,
  526 |         title: "Fresh Save Title",
  527 |         pricing: { ...curCfg.pricing, base: 7500 },
  528 |       });
  529 |       const viewAfterPrice = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  530 |         scenarios: Array<{ id: string; stale: boolean }>;
  531 |       };
  532 |       expect(viewAfterPrice.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(true);
  533 |       expect((await publishForm(owner.api, workspace.id, form, priceChanged.revision)).status).toBe(422);
  534 | 
  535 |       // Restore base pricing to 5000 & re-verify scenario so publication v1..v3 & archive lifecycle proceed cleanly
  536 |       const restoredBase = await saveDraftPatch(owner.api, workspace.id, form.id, priceChanged.revision, {
  537 |         ...afterStale.configuration,
```