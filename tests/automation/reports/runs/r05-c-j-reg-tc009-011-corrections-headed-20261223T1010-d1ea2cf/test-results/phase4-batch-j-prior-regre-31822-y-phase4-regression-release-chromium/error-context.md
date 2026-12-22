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
            - option "QA Studio biz-38f57993 · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-38f57993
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
          - paragraph [ref=e116]: Manage QA Studio biz-38f57993.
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
  546 |         const pausedPage = await anon.page.request.get(stableUrl);
  547 |         expect(pausedPage.status()).toBe(200);
  548 |         await anon.page.goto(stableUrl);
  549 |         await expect(anon.page.locator("form.customer-form")).toHaveCount(0);
  550 |         const resumed = await runPublicationLifecycleAction(owner.api, workspace.id, paused.updatedForm, "resume");
  551 |         expect(resumed.status).toBe(200);
  552 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(200);
  553 | 
  554 |         const v2Draft = await readDraft(owner.api, workspace.id, form.id);
  555 |         const savedV2 = await saveDraftPatch(owner.api, workspace.id, form.id, v2Draft.revision, {
  556 |           ...v2Draft.configuration,
  557 |           title: "Second Published Title",
  558 |         });
  559 |         const pub2 = await publishForm(owner.api, workspace.id, resumed.updatedForm, savedV2.revision);
  560 |         expect(pub2.status).toBe(200);
  561 |         const staleV1Submit = await anon.api.submitPublicEnquiry(form.slug, {
  562 |           version: 1,
  563 |           submissionKey: randomUUID(),
  564 |           name: "Stale V1 Customer",
  565 |           email: syntheticEmail("stale-v1"),
  566 |           consent: true,
  567 |           answers,
  568 |         });
  569 |         expect(staleV1Submit.status()).toBe(409);
  570 | 
  571 |         const restored = await runPublicationLifecycleAction(owner.api, workspace.id, pub2.updatedForm, "restore", {
  572 |           restoreVersion: 1,
  573 |           revision: savedV2.revision,
  574 |           confirmed: true,
  575 |         });
  576 |         expect(restored.status).toBe(200);
  577 |         const restoredDraft = await readDraft(owner.api, workspace.id, form.id);
  578 |         expect(restoredDraft.configuration.title).toBe("Fresh Save Title");
  579 |         const pub3 = await publishForm(owner.api, workspace.id, restored.updatedForm, restoredDraft.revision);
  580 |         expect(pub3.updatedForm.publishedVersion).toBe(3);
  581 | 
  582 |         const versionRows = harness.queryJsonRows<{ version: number; title: string; restored_from: number | null }>(`
  583 |           select version, configuration ->> 'title' as title, restored_from
  584 |           from public.workspace_quote_versions where workspace_id = '${workspace.id}' and form_id = '${form.id}'
  585 |           order by version
  586 |         `);
  587 |         expect(versionRows.map(({ version }) => version)).toEqual([1, 2, 3]);
  588 |         expect(versionRows.map(({ title }) => title)).toEqual(["Fresh Save Title", "Second Published Title", "Fresh Save Title"]);
  589 |         expect(versionRows[2]?.restored_from).toBe(1);
  590 | 
  591 |         // Archive takes generator offline cleanly
  592 |         const archived = await runPublicationLifecycleAction(owner.api, workspace.id, pub3.updatedForm, "archive");
  593 |         expect(archived.status).toBe(200);
> 594 |         expect((await anon.page.request.get(stableUrl)).status()).toBe(404);
      |                                                                   ^ Error: expect(received).toBe(expected) // Object.is equality
  595 |       } finally {
  596 |         await anon.context.close();
  597 |       }
  598 |     },
  599 |   );
  600 | 
  601 |   test(
  602 |     "IQ-P4-REG-TC012: Founder Studio TOTP AAL2 MFA gate, sandbox lifecycle isolation & zero live catalogue leakage @phase4 @regression @security",
  603 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv, signInActor }, testInfo) => {
  604 |       test.setTimeout(90_000);
  605 |       attachTraceability(testInfo, {
  606 |         phase: "4",
  607 |         batch: "J",
  608 |         module: "4.16 Prior-Phase Regression — Founder Studio & MFA Controls",
  609 |         requirementId: "RT13,RT06,SP01",
  610 |         scenarioId: "IQ-P4-REG-TC012 Founder TOTP MFA (AAL1 403 -> AAL2 200) & Sandbox Lifecycle Isolation",
  611 |         testCaseId: "IQ-P4-REG-TC012",
  612 |         tags: ["@phase4", "@regression", "@security"],
  613 |         expectedResult:
  614 |           "Standard owners receive 403/404 on Founder Studio; unverified AAL1 founders receive 403; TOTP AAL2 verification unlocks sandbox save/activate/retire/restore while leaving live product records and /templates unaffected.",
  615 |       });
  616 | 
  617 |       const { owner: regularOwner } = await provisionWorkspaceWithPlan({ currency: "USD" });
  618 |       expect((await regularOwner.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  619 |       expect((await regularOwner.page.goto("/app/founder"))?.status()).toBe(404);
  620 | 
  621 |       const founderUser = await harness.createConfirmedUser({ email: syntheticEmail("founder-mfa") });
  622 |       await harness.createWorkspaceForOwner(founderUser, { name: "Founder Control Studio", currency: "USD" });
  623 |       harness.queryScalar(`
  624 |         update auth.users
  625 |         set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"instantquote_founder": true}'::jsonb
  626 |         where id = '${founderUser.id}';
  627 |       `);
  628 |       const founderActor = await signInActor(founderUser);
  629 |       const origin = new URL(founderActor.page.url()).origin;
  630 | 
  631 |       // Before MFA verification (AAL1), founder APIs deny 403 and /app/founder prompts MFA
  632 |       expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(403);
  633 |       await founderActor.page.goto("/app/founder");
  634 |       await expect(founderActor.page.getByRole("heading", { name: "Founder Studio" })).toBeVisible();
  635 | 
  636 |       const prepRes = await founderActor.page.request.post("/api/founder/mfa", {
  637 |         headers: { Origin: origin, "Content-Type": "application/json" },
  638 |         data: { action: "prepare" },
  639 |       });
  640 |       expect(prepRes.status()).toBe(200);
  641 |       const prepData = (await prepRes.json()) as { factors: Array<{ id: string }>; setup?: string };
  642 |       expect(prepData.setup).toBeTruthy();
  643 | 
  644 |       const verifyRes = await founderActor.page.request.post("/api/founder/mfa", {
  645 |         headers: { Origin: origin, "Content-Type": "application/json" },
  646 |         data: { action: "verify", factor: prepData.factors[0].id, code: generateTotpCode(prepData.setup!) },
  647 |       });
  648 |       expect(verifyRes.status()).toBe(200);
  649 |       expect(await verifyRes.json()).toEqual({ verified: true });
  650 | 
  651 |       // After AAL2 MFA, sandbox product operations succeed without polluting live environment
  652 |       expect((await founderActor.page.request.get("/api/founder/product?environment=sandbox")).status()).toBe(200);
  653 |       const themeKey = `qa-p22-${founderUser.id.slice(0, 8)}`;
  654 |       const saveTheme = await founderActor.page.request.post("/api/founder/product", {
  655 |         headers: { Origin: origin, "Content-Type": "application/json" },
  656 |         data: {
  657 |           environment: "sandbox",
  658 |           kind: "theme",
  659 |           key: themeKey,
  660 |           revision: 0,
  661 |           action: "save",
  662 |           configuration: { name: "QA P22 Sandbox Theme", appearance: { primary: "#14532d", font: "serif", button: "pill" } },
  663 |         },
  664 |       });
  665 |       expect(saveTheme.status()).toBe(200);
  666 |       const activateTheme = await founderActor.page.request.post("/api/founder/product", {
  667 |         headers: { Origin: origin, "Content-Type": "application/json" },
  668 |         data: { environment: "sandbox", kind: "theme", key: themeKey, revision: 1, action: "activate" },
  669 |       });
  670 |       expect(activateTheme.status()).toBe(200);
  671 |       const retireTheme = await founderActor.page.request.post("/api/founder/product", {
  672 |         headers: { Origin: origin, "Content-Type": "application/json" },
  673 |         data: { environment: "sandbox", kind: "theme", key: themeKey, revision: 2, action: "retire" },
  674 |       });
  675 |       expect(retireTheme.status()).toBe(200);
  676 | 
  677 |       const liveRecords = (await (await founderActor.page.request.get("/api/founder/product?environment=live")).json()) as Array<{ key: string }>;
  678 |       expect(liveRecords.some((item) => item.key === themeKey)).toBe(false);
  679 | 
  680 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  681 |       try {
  682 |         await anon.page.goto("/templates");
  683 |         await expect(anon.page.locator("body")).not.toContainText("QA P22 Sandbox Theme");
  684 |       } finally {
  685 |         await anon.context.close();
  686 |       }
  687 |     },
  688 |   );
  689 | 
  690 |   test(
  691 |     "IQ-P4-E2E-TC025: Sample transfer, transferred default integrity, private template copy, autosave, conditional quote ($100/$215/$100) & durable enquiry @phase4 @e2e @regression",
  692 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
  693 |       test.setTimeout(120_000);
  694 |       attachTraceability(testInfo, {
```