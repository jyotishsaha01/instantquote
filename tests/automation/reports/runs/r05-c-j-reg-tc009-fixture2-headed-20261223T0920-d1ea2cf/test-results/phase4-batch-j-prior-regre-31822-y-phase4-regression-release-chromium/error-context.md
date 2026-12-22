# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-j-prior-regression-release.spec.ts >> Batch J — Phase 4.16 Prior-Phase Regression Checkpoints & Release Readiness (IQ-P4-REG-TC001..012, RT01–RT18) >> IQ-P4-REG-TC009..011: Pricing Studio staleness vs appearance preservation, draft conflict/recovery isolation & archive/restore safety @phase4 @regression @release
- Location: tests/automation/specs/phase4/batch-j-prior-regression-release.spec.ts:358:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 409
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
            - option "QA Studio biz-45081b2e · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-45081b2e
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
          - paragraph [ref=e116]: Manage QA Studio biz-45081b2e.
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
  463 |       expect(failedScenario?.result).toMatchObject({ passed: false, expected: { total: 999_999 } });
  464 |       const correctedTotal = failedScenario?.result.actual.total;
  465 |       expect(typeof correctedTotal).toBe("number");
  466 |       if (typeof correctedTotal !== "number") throw new Error("Pricing Studio did not return an exact actual total.");
  467 | 
  468 |       const blockedPublish = await publishForm(owner.api, workspace.id, form, freshSave.revision);
  469 |       expect(blockedPublish.status).toBe(422);
  470 |       expect(blockedPublish.body.code).toBe("required-pricing-tests");
  471 | 
  472 |       const correctedSave = await owner.page.request.post(studioPath, {
  473 |         headers: { Origin: qaEnv.baseURL },
  474 |         data: scenarioBody(studioConfig.revision, { outcome: "exact", total: correctedTotal }, mismatchScenario.id, mismatchScenario.revision),
  475 |       });
  476 |       expect(correctedSave.status()).toBe(200);
  477 |       const correctedScenario = ((await correctedSave.json()) as { scenarios: Array<{ id: string; revision: number }> })
  478 |         .scenarios.find(({ id }) => id === mismatchScenario.id)!;
  479 |       const runCorrected = await owner.page.request.post(studioPath, {
  480 |         headers: { Origin: qaEnv.baseURL },
  481 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: studioConfig.revision,
  482 |           cases: [{ id: correctedScenario.id, revision: correctedScenario.revision }] },
  483 |       });
  484 |       expect(runCorrected.status()).toBe(200);
  485 |       expect(((await runCorrected.json()) as { scenarios: Array<{ id: string; result: { passed: boolean } }> })
  486 |         .scenarios.find(({ id }) => id === correctedScenario.id)?.result.passed).toBe(true);
  487 | 
  488 |       // Appearance-only edit keeps Studio scenario non-stale
  489 |       const titleOnly = await saveDraftPatch(owner.api, workspace.id, form.id, freshSave.revision, {
  490 |         ...afterStale.configuration,
  491 |         title: "Fresh Appearance Only Title",
  492 |       });
  493 |       const viewAfterTitle = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  494 |         scenarios: Array<{ id: string; stale: boolean }>;
  495 |       };
  496 |       expect(viewAfterTitle.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(false);
  497 | 
  498 |       // Material pricing change invalidates scenario (stale=true) & blocks publish (422) until updated/rerun
  499 |       const curCfg = afterStale.configuration as Record<string, unknown> & { pricing: { base: number; minimum: number; surcharge: number; discount: number } };
  500 |       const priceChanged = await saveDraftPatch(owner.api, workspace.id, form.id, titleOnly.revision, {
  501 |         ...curCfg,
  502 |         title: "Fresh Save Title",
  503 |         pricing: { ...curCfg.pricing, base: 7500 },
  504 |       });
  505 |       const viewAfterPrice = (await (await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`)).json()) as {
  506 |         scenarios: Array<{ id: string; stale: boolean }>;
  507 |       };
  508 |       expect(viewAfterPrice.scenarios.find(({ id }) => id === correctedScenario.id)?.stale).toBe(true);
  509 |       expect((await publishForm(owner.api, workspace.id, form, priceChanged.revision)).status).toBe(422);
  510 | 
  511 |       // Restore base pricing to 5000 & re-verify scenario so publication v1..v3 & archive lifecycle proceed cleanly
  512 |       const restoredBase = await saveDraftPatch(owner.api, workspace.id, form.id, priceChanged.revision, {
  513 |         ...afterStale.configuration,
  514 |         title: "Fresh Save Title",
  515 |       });
  516 |       const rerunAfterRestore = await owner.page.request.post(studioPath, {
  517 |         headers: { Origin: qaEnv.baseURL },
  518 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: restoredBase.revision,
  519 |           cases: [{ id: correctedScenario.id, revision: correctedScenario.revision + 1 }] },
  520 |       });
> 521 |       expect(rerunAfterRestore.status()).toBe(200);
      |                                          ^ Error: expect(received).toBe(expected) // Object.is equality
  522 | 
  523 |       // TC011: Publish v1 -> Pause/Resume -> v2 -> Restore v1->v3 -> Archive -> Stale customer enquiry 409/404
  524 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  525 |       const stableUrl = `/quote/${form.slug}`;
  526 |       try {
  527 |         const pub = await publishForm(owner.api, workspace.id, form, restoredBase.revision);
  528 |         expect(pub.status).toBe(200);
  529 |         await anon.page.goto(stableUrl);
  530 |         await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
  531 | 
  532 |         const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
  533 |         expect(paused.status).toBe(200);
  534 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
  535 |         const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
  536 |         expect(resumed.status).toBe(200);
  537 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(200);
  538 | 
  539 |         const v2Draft = await readDraft(owner.api, workspace.id, form.id);
  540 |         const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, v2Draft.revision, {
  541 |           ...v2Draft.configuration,
  542 |           title: "Second Published Title",
  543 |         });
  544 |         const pub2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
  545 |         expect(pub2.status).toBe(200);
  546 |         const staleV1Submit = await anon.api.submitPublicEnquiry(form.slug, {
  547 |           version: 1,
  548 |           submissionKey: randomUUID(),
  549 |           name: "Stale V1 Customer",
  550 |           email: syntheticEmail("stale-v1"),
  551 |           consent: true,
  552 |           answers,
  553 |         });
  554 |         expect(staleV1Submit.status()).toBe(409);
  555 | 
  556 |         const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
  557 |           restoreVersion: 1,
  558 |           revision: savedV2.revision,
  559 |           confirmed: true,
  560 |         });
  561 |         expect(restored.status).toBe(200);
  562 |         const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
  563 |         expect(restoredDraft.configuration.title).toBe("Fresh Save Title");
  564 |         const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
  565 |         expect(pub3.updatedForm.publishedVersion).toBe(3);
  566 | 
  567 |         const versionRows = harness.queryJsonRows<{ version: number; title: string; restored_from: number | null }>(`
  568 |           select version, configuration ->> 'title' as title, restored_from
  569 |           from public.workspace_quote_versions where workspace_id = '${workspace.id}' and form_id = '${form.id}'
  570 |           order by version
  571 |         `);
  572 |         expect(versionRows.map(({ version }) => version)).toEqual([1, 2, 3]);
  573 |         expect(versionRows.map(({ title }) => title)).toEqual(["Fresh Save Title", "Second Published Title", "Fresh Save Title"]);
  574 |         expect(versionRows[2]?.restored_from).toBe(1);
  575 | 
  576 |         // Archive takes generator offline cleanly
  577 |         const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pub3.updatedForm, "archive");
  578 |         expect(archived.status).toBe(200);
  579 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
  580 |       } finally {
  581 |         await anon.context.close();
  582 |       }
  583 |     },
  584 |   );
  585 | 
  586 |   test(
  587 |     "IQ-P4-REG-TC012: Founder Studio TOTP AAL2 MFA gate, sandbox lifecycle isolation & zero live catalogue leakage @phase4 @regression @security",
  588 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
  589 |       test.setTimeout(90_000);
  590 |       attachTraceability(testInfo, {
  591 |         phase: "4",
  592 |         batch: "J",
  593 |         module: "4.16 Prior-Phase Regression — Founder Studio & MFA Controls",
  594 |         requirementId: "RT13,RT06,SP01",
  595 |         scenarioId: "IQ-P4-REG-TC012 Founder TOTP MFA (AAL1 403 -> AAL2 200) & Sandbox Lifecycle Isolation",
  596 |         testCaseId: "IQ-P4-REG-TC012",
  597 |         tags: ["@phase4", "@regression", "@security"],
  598 |         expectedResult:
  599 |           "Standard owners receive 403/404 on Founder Studio; unverified AAL1 founders receive 403; TOTP AAL2 verification unlocks sandbox save/activate/retire/restore while leaving live product records and /templates unaffected.",
  600 |       });
  601 | 
  602 |       const { owner: regularOwner } = await provisionWorkspaceWithPlan({ currency: "USD" });
  603 |       expect((await regularOwner.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  604 |       expect((await regularOwner.page.goto("/app/founder"))?.status()).toBe(404);
  605 | 
  606 |       const founderUser = await harness.createConfirmedUser({ email: syntheticEmail("founder-mfa") });
  607 |       await harness.createWorkspaceForOwner(founderUser, { name: "Founder Control Studio", currency: "USD" });
  608 |       harness.queryScalar(`
  609 |         update auth.users
  610 |         set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"instantquote_founder": true}'::jsonb
  611 |         where id = '${founderUser.id}';
  612 |       `);
  613 |       const founderActor = await signInActor(founderUser);
  614 |       const origin = new URL(founderActor.page.url()).origin;
  615 | 
  616 |       // Before MFA verification (AAL1), founder APIs deny 403 and /app/founder prompts MFA
  617 |       expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  618 |       await founderActor.page.goto("/app/founder");
  619 |       await expect(founderActor.page.getByRole("heading", { name: "Founder Studio" })).toBeVisible();
  620 | 
  621 |       const prepRes = await founderActor.page.request.post("/api/founder/mfa", {
```