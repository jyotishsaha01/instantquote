# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-j-prior-regression-release.spec.ts >> Batch J — Phase 4.16 Prior-Phase Regression Checkpoints & Release Readiness (IQ-P4-REG-TC001..012, RT01–RT18) >> IQ-P4-REG-TC009..011: Pricing Studio staleness vs appearance preservation, draft conflict/recovery isolation & archive/restore safety @phase4 @regression @release
- Location: tests/automation/specs/phase4/batch-j-prior-regression-release.spec.ts:358:3

# Error details

```
Error: expect(received).toMatchObject(expected)

- Expected  - 1
+ Received  + 1

@@ -1,8 +1,8 @@
  Object {
    "actual": Object {
-     "total": 12000,
+     "total": 7500,
    },
    "expected": Object {
      "total": 999999,
    },
    "passed": false,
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
            - option "QA Studio biz-42a14d63 · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-42a14d63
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
          - paragraph [ref=e116]: Manage QA Studio biz-42a14d63.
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
  429 |       };
  430 |       expect(studioConfig.revision).toBe(freshSave.revision);
  431 |       const baselinePreset = studioConfig.presets.find(({ name }) => name === "Standard scope at current rates");
  432 |       expect(baselinePreset).toBeDefined();
  433 |       if (!baselinePreset) throw new Error("Pricing Studio did not provide its baseline scenario.");
  434 |       const { answers } = baselinePreset;
  435 |       const scenarioBody = (rev: number, expected: { outcome: "exact"; total: number }, id?: string, scenarioRevision?: number) => ({
  436 |         action: "save",
  437 |         kind: "form",
  438 |         source: form.id,
  439 |         sourceRevision: rev,
  440 |         name: "P22 required independent total",
  441 |         answers,
  442 |         expected,
  443 |         required: true,
  444 |         ...(id && { id, scenarioRevision }),
  445 |       });
  446 | 
  447 |       const mismatchSave = await owner.page.request.post(studioPath, {
  448 |         headers: { Origin: qaEnv.baseURL },
  449 |         data: scenarioBody(studioConfig.revision, { outcome: "exact", total: 999_999 }),
  450 |       });
  451 |       const mismatchBody = await mismatchSave.json();
  452 |       expect(mismatchSave.status(), JSON.stringify(mismatchBody)).toBe(200);
  453 |       const mismatchScenario = ((mismatchBody) as { scenarios: Array<{ id: string; revision: number; name: string }> })
  454 |         .scenarios.find(({ name }) => name === "P22 required independent total")!;
  455 |       const runMismatch = await owner.page.request.post(studioPath, {
  456 |         headers: { Origin: qaEnv.baseURL },
  457 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
  458 |           cases: [{ id: mismatchScenario.id, revision: mismatchScenario.revision }] },
  459 |       });
  460 |       expect(runMismatch.status()).toBe(200);
  461 |       const failedScenario = ((await runMismatch.json()) as { scenarios: Array<{ id: string; result: { passed: boolean; actual: { total: number | null }; expected: { total: number } } }> })
  462 |         .scenarios.find(({ id }) => id === mismatchScenario.id);
> 463 |       expect(failedScenario?.result).toMatchObject({ passed: false, expected: { total: 999_999 }, actual: { total: 12_000 } });
      |                                      ^ Error: expect(received).toMatchObject(expected)
  464 | 
  465 |       const blockedPublish = await publishForm(owner.api, workspace.id, form, freshSave.revision);
  466 |       expect(blockedPublish.status).toBe(422);
  467 |       expect(blockedPublish.body.code).toBe("required-pricing-tests");
  468 | 
  469 |       const correctedSave = await owner.page.request.post(studioPath, {
  470 |         headers: { Origin: qaEnv.baseURL },
  471 |         data: scenarioBody(studioConfig.revision, { outcome: "exact", total: 12_000 }, mismatchScenario.id, mismatchScenario.revision),
  472 |       });
  473 |       const correctedScenario = ((await correctedSave.json()) as { scenarios: Array<{ id: string; revision: number }> })
  474 |         .scenarios.find(({ id }) => id === mismatchScenario.id)!;
  475 |       const runCorrected = await owner.page.request.post(studioPath, {
  476 |         headers: { Origin: qaEnv.baseURL },
  477 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
  478 |           cases: [{ id: correctedScenario.id, revision: correctedScenario.revision }] },
  479 |       });
  480 |       expect(((await runCorrected.json()) as { scenarios: Array<{ id: string; result: { passed: boolean } }> })
  481 |         .scenarios.find(({ id }) => id === correctedScenario.id)?.result.passed).toBe(true);
  482 | 
  483 |       // Appearance-only edit keeps Studio scenario non-stale
  484 |       const titleOnly = await saveDraftPatch(owner.api, workspace.id, form.id, freshSave.revision, {
  485 |         ...afterStale.configuration,
  486 |         title: "Fresh Appearance Only Title",
  487 |       });
  488 |       const viewAfterTitle = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  489 |         scenarios: Array<{ id: string; stale: boolean }>;
  490 |       };
  491 |       expect(viewAfterTitle.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(false);
  492 | 
  493 |       // Material pricing change invalidates scenario (stale=true) & blocks publish (422) until updated/rerun
  494 |       const curCfg = afterStale.configuration as Record<string, unknown> & { pricing: { base: number; minimum: number; surcharge: number; discount: number } };
  495 |       const priceChanged = await saveDraftPatch(owner.api, workspace.id, form.id, titleOnly.revision, {
  496 |         ...curCfg,
  497 |         title: "Fresh Save Title",
  498 |         pricing: { ...curCfg.pricing, base: 7500 },
  499 |       });
  500 |       const viewAfterPrice = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  501 |         scenarios: Array<{ id: string; stale: boolean }>;
  502 |       };
  503 |       expect(viewAfterPrice.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(true);
  504 |       expect((await publishForm(owner.api, workspace.id, form, priceChanged.revision)).status).toBe(422);
  505 | 
  506 |       // Restore base pricing to 5000 & re-verify scenario so publication v1..v3 & archive lifecycle proceed cleanly
  507 |       const restoredBase = await saveDraftPatch(owner.api, workspace.id, form.id, priceChanged.revision, {
  508 |         ...afterStale.configuration,
  509 |         title: "Fresh Save Title",
  510 |       });
  511 |       const rerunAfterRestore = await owner.page.request.post(studioPath, {
  512 |         headers: { Origin: qaEnv.baseURL },
  513 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: restoredBase.revision,
  514 |           cases: [{ id: correctedScenario.id, revision: correctedScenario.revision + 1 }] },
  515 |       });
  516 |       expect(rerunAfterRestore.status()).toBe(200);
  517 | 
  518 |       // TC011: Publish v1 -> Pause/Resume -> v2 -> Restore v1->v3 -> Archive -> Stale customer enquiry 409/404
  519 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  520 |       const stableUrl = `/quote/${form.slug}`;
  521 |       try {
  522 |         const pub = await publishForm(owner.api, workspace.id, form, restoredBase.revision);
  523 |         expect(pub.status).toBe(200);
  524 |         await anon.page.goto(stableUrl);
  525 |         await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
  526 | 
  527 |         const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
  528 |         expect(paused.status).toBe(200);
  529 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
  530 |         const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
  531 |         expect(resumed.status).toBe(200);
  532 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(200);
  533 | 
  534 |         const v2Draft = await readDraft(owner.api, workspace.id, form.id);
  535 |         const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, v2Draft.revision, {
  536 |           ...v2Draft.configuration,
  537 |           title: "Second Published Title",
  538 |         });
  539 |         const pub2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
  540 |         expect(pub2.status).toBe(200);
  541 |         const staleV1Submit = await anon.api.submitPublicEnquiry(form.slug, {
  542 |           version: 1,
  543 |           submissionKey: randomUUID(),
  544 |           name: "Stale V1 Customer",
  545 |           email: syntheticEmail("stale-v1"),
  546 |           consent: true,
  547 |           answers,
  548 |         });
  549 |         expect(staleV1Submit.status()).toBe(409);
  550 | 
  551 |         const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
  552 |           restoreVersion: 1,
  553 |           revision: savedV2.revision,
  554 |           confirmed: true,
  555 |         });
  556 |         expect(restored.status).toBe(200);
  557 |         const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
  558 |         expect(restoredDraft.configuration.title).toBe("Fresh Save Title");
  559 |         const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
  560 |         expect(pub3.updatedForm.publishedVersion).toBe(3);
  561 | 
  562 |         const versionRows = harness.queryJsonRows<{ version: number; title: string; restored_from: number | null }>(`
  563 |           select version, configuration ->> 'title' as title, restored_from
```