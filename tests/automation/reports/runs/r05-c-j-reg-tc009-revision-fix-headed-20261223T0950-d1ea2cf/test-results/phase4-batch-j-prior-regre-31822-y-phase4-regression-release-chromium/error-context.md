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

Expected: 404
Received: 200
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
            - option "QA Studio biz-510814c5 · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-510814c5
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
          - paragraph [ref=e116]: Manage QA Studio biz-510814c5.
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
  516 |       const restoredStudioRead = await owner.page.request.get(`${studioPath}?kind=form&source=${form.id}`);
  517 |       expect(restoredStudioRead.status()).toBe(200);
  518 |       const restoredStudio = (await restoredStudioRead.json()) as {
  519 |         scenarios: Array<{ id: string; revision: number }>;
  520 |       };
  521 |       const scenarioToRerun = restoredStudio.scenarios.find(({ id }) => id === correctedScenario.id);
  522 |       expect(scenarioToRerun).toBeDefined();
  523 |       if (!scenarioToRerun) throw new Error("Pricing Studio scenario was not available after restoring pricing.");
  524 |       const rerunAfterRestore = await owner.page.request.post(studioPath, {
  525 |         headers: { Origin: qaEnv.baseURL },
  526 |         data: { action: "run", kind: "form", source: form.id, sourceRevision: restoredBase.revision,
  527 |           cases: [{ id: scenarioToRerun.id, revision: scenarioToRerun.revision }] },
  528 |       });
  529 |       expect(rerunAfterRestore.status()).toBe(200);
  530 |       const rerunScenarios = ((await rerunAfterRestore.json()) as {
  531 |         scenarios: Array<{ id: string; result: { passed: boolean } }>;
  532 |       }).scenarios;
  533 |       expect(rerunScenarios.find(({ id }) => id === scenarioToRerun.id)?.result.passed).toBe(true);
  534 | 
  535 |       // TC011: Publish v1 -> Pause/Resume -> v2 -> Restore v1->v3 -> Archive -> Stale customer enquiry 409/404
  536 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  537 |       const stableUrl = `/quote/${form.slug}`;
  538 |       try {
  539 |         const pub = await publishForm(owner.api, workspace.id, form, restoredBase.revision);
  540 |         expect(pub.status).toBe(200);
  541 |         await anon.page.goto(stableUrl);
  542 |         await expect(anon.page.locator("main.public-page")).toHaveAttribute("data-published-version", "1");
  543 | 
  544 |         const paused = await runPublicationLifecycleAction(owner.api, workspace.id, pub.updatedForm, "pause");
  545 |         expect(paused.status).toBe(200);
> 546 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
      |                                                                   ^ Error: expect(received).toBe(expected) // Object.is equality
  547 |         const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
  548 |         expect(resumed.status).toBe(200);
  549 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(200);
  550 | 
  551 |         const v2Draft = await readDraft(owner.api, workspace.id, form.id);
  552 |         const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, v2Draft.revision, {
  553 |           ...v2Draft.configuration,
  554 |           title: "Second Published Title",
  555 |         });
  556 |         const pub2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
  557 |         expect(pub2.status).toBe(200);
  558 |         const staleV1Submit = await anon.api.submitPublicEnquiry(form.slug, {
  559 |           version: 1,
  560 |           submissionKey: randomUUID(),
  561 |           name: "Stale V1 Customer",
  562 |           email: syntheticEmail("stale-v1"),
  563 |           consent: true,
  564 |           answers,
  565 |         });
  566 |         expect(staleV1Submit.status()).toBe(409);
  567 | 
  568 |         const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
  569 |           restoreVersion: 1,
  570 |           revision: savedV2.revision,
  571 |           confirmed: true,
  572 |         });
  573 |         expect(restored.status).toBe(200);
  574 |         const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
  575 |         expect(restoredDraft.configuration.title).toBe("Fresh Save Title");
  576 |         const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
  577 |         expect(pub3.updatedForm.publishedVersion).toBe(3);
  578 | 
  579 |         const versionRows = harness.queryJsonRows<{ version: number; title: string; restored_from: number | null }>(`
  580 |           select version, configuration ->> 'title' as title, restored_from
  581 |           from public.workspace_quote_versions where workspace_id = '${workspace.id}' and form_id = '${form.id}'
  582 |           order by version
  583 |         `);
  584 |         expect(versionRows.map(({ version }) => version)).toEqual([1, 2, 3]);
  585 |         expect(versionRows.map(({ title }) => title)).toEqual(["Fresh Save Title", "Second Published Title", "Fresh Save Title"]);
  586 |         expect(versionRows[2]?.restored_from).toBe(1);
  587 | 
  588 |         // Archive takes generator offline cleanly
  589 |         const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pub3.updatedForm, "archive");
  590 |         expect(archived.status).toBe(200);
  591 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
  592 |       } finally {
  593 |         await anon.context.close();
  594 |       }
  595 |     },
  596 |   );
  597 | 
  598 |   test(
  599 |     "IQ-P4-REG-TC012: Founder Studio TOTP AAL2 MFA gate, sandbox lifecycle isolation & zero live catalogue leakage @phase4 @regression @security",
  600 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
  601 |       test.setTimeout(90_000);
  602 |       attachTraceability(testInfo, {
  603 |         phase: "4",
  604 |         batch: "J",
  605 |         module: "4.16 Prior-Phase Regression — Founder Studio & MFA Controls",
  606 |         requirementId: "RT13,RT06,SP01",
  607 |         scenarioId: "IQ-P4-REG-TC012 Founder TOTP MFA (AAL1 403 -> AAL2 200) & Sandbox Lifecycle Isolation",
  608 |         testCaseId: "IQ-P4-REG-TC012",
  609 |         tags: ["@phase4", "@regression", "@security"],
  610 |         expectedResult:
  611 |           "Standard owners receive 403/404 on Founder Studio; unverified AAL1 founders receive 403; TOTP AAL2 verification unlocks sandbox save/activate/retire/restore while leaving live product records and /templates unaffected.",
  612 |       });
  613 | 
  614 |       const { owner: regularOwner } = await provisionWorkspaceWithPlan({ currency: "USD" });
  615 |       expect((await regularOwner.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  616 |       expect((await regularOwner.page.goto("/app/founder"))?.status()).toBe(404);
  617 | 
  618 |       const founderUser = await harness.createConfirmedUser({ email: syntheticEmail("founder-mfa") });
  619 |       await harness.createWorkspaceForOwner(founderUser, { name: "Founder Control Studio", currency: "USD" });
  620 |       harness.queryScalar(`
  621 |         update auth.users
  622 |         set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"instantquote_founder": true}'::jsonb
  623 |         where id = '${founderUser.id}';
  624 |       `);
  625 |       const founderActor = await signInActor(founderUser);
  626 |       const origin = new URL(founderActor.page.url()).origin;
  627 | 
  628 |       // Before MFA verification (AAL1), founder APIs deny 403 and /app/founder prompts MFA
  629 |       expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  630 |       await founderActor.page.goto("/app/founder");
  631 |       await expect(founderActor.page.getByRole("heading", { name: "Founder Studio" })).toBeVisible();
  632 | 
  633 |       const prepRes = await founderActor.page.request.post("/api/founder/mfa", {
  634 |         headers: { Origin: origin, "Content-Type": "application/json" },
  635 |         data: { action: "prepare" },
  636 |       });
  637 |       expect(prepRes.status()).toBe(200);
  638 |       const prepData = (await prepRes.json()) as { factors: Array<{ id: string }>; setup?: string };
  639 |       expect(prepData.setup).toBeTruthy();
  640 | 
  641 |       const verifyRes = await founderActor.page.request.post("/api/founder/mfa", {
  642 |         headers: { Origin: origin, "Content-Type": "application/json" },
  643 |         data: { action: "verify", factor: prepData.factors[0].id, code: generateTotpCode(prepData.setup!) },
  644 |       });
  645 |       expect(verifyRes.status()).toBe(200);
  646 |       expect(await verifyRes.json()).toEqual({ verified: true });
```