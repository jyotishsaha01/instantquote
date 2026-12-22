# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase4/batch-i-performance.spec.ts >> Batch I — Phase 4.15 Performance Profiling, Cache Invalidation & Latency Budgets (SP15–SP18, SP23) >> IQ-P4-15-TC007: Light bounded concurrent workload & failure-recovery exploratory verification @phase4 @performance
- Location: tests/automation/specs/phase4/batch-i-performance.spec.ts:194:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 422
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
            - option "QA Studio biz-1aaba26c · Owner" [selected]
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
          - strong [ref=e94]: QA Studio biz-1aaba26c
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
          - paragraph [ref=e116]: Manage QA Studio biz-1aaba26c.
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
  119 |       } finally {
  120 |         await anon.context.close();
  121 |       }
  122 | 
  123 |       // 30-line itemized PDF generation latency & pagination sanity check
  124 |       const items30 = Array.from({ length: 30 }, (_, idx) => ({
  125 |         label: `Benchmarked Scope Item ${idx + 1}`,
  126 |         quantity: 1,
  127 |         unitCents: 2500,
  128 |       }));
  129 |       const issued = await createIssuedPrivateQuotation(owner.api, workspace.id, {
  130 |         currency: "USD",
  131 |         title: "30-Line Benchmark Proposal",
  132 |         items: items30,
  133 |         discountCents: 0,
  134 |         taxCents: 0,
  135 |       });
  136 | 
  137 |       const pdfTimes: number[] = [];
  138 |       for (let i = 0; i < Math.min(3, profile.pdfIterations); i += 1) {
  139 |         const t0 = performance.now();
  140 |         const pdfRes = await owner.api.getIssuedQuotationPdf(workspace.id, issued.quotationId);
  141 |         expect(pdfRes.status()).toBe(200);
  142 |         const pdfBytes = await pdfRes.body();
  143 |         pdfTimes.push(performance.now() - t0);
  144 |         if (i === 0) {
  145 |           const parsed = inspectPdfBuffer(pdfBytes);
  146 |           expect(parsed.pageCount).toBeGreaterThanOrEqual(2);
  147 |           expect(parsed.fullText).toContain("$750.00");
  148 |         }
  149 |       }
  150 | 
  151 |       // API latency sampling across /conversion & /enquiries (SP16, SP18)
  152 |       const conversionSamples: number[] = [];
  153 |       const enquirySamples: number[] = [];
  154 |       for (let i = 0; i < 6; i += 1) {
  155 |         const t0 = performance.now();
  156 |         const report = await owner.api.getConversionAnalytics(workspace.id, { days: 30 });
  157 |         expect(report.status()).toBe(200);
  158 |         expect(await report.json()).toMatchObject({ enquiries: 0 });
  159 |         conversionSamples.push(performance.now() - t0);
  160 | 
  161 |         const t1 = performance.now();
  162 |         const enquiries = await owner.api.getEnquiries(workspace.id);
  163 |         expect(enquiries.status()).toBe(200);
  164 |         expect(await enquiries.json()).toMatchObject({ enquiries: [] });
  165 |         enquirySamples.push(performance.now() - t1);
  166 |       }
  167 |       const localP95 = {
  168 |         conversion: percentile95(conversionSamples), enquiries: percentile95(enquirySamples), pdf: percentile95(pdfTimes),
  169 |       };
  170 |       for (const [operation, value] of Object.entries(localP95)) expect(value, operation).toBeLessThanOrEqual(profile.maxP95ApiMs);
  171 |       await testInfo.attach("local-operation-latency-ms", {
  172 |         contentType: "application/json",
  173 |         body: JSON.stringify({ profile: profile.name, localP95, conversionSamples, enquirySamples, pdfTimes }),
  174 |       });
  175 | 
  176 |       // Verify bounded indexes remain intact (SP16 Partial)
  177 |       const idxCount = Number(
  178 |         harness.queryScalar(`
  179 |           select count(*)::int from pg_indexes
  180 |           where schemaname = 'public'
  181 |             and indexname in ('quote_form_visits_time', 'quotation_acceptances_time', 'quote_enquiries_inbox');
  182 |         `),
  183 |       );
  184 |       expect(idxCount).toBe(3);
  185 | 
  186 |       testInfo.annotations.push({
  187 |         type: "partial",
  188 |         description:
  189 |           "SP15/SP16/SP18/SP23 (Partial / DEF-02): Measured in local Chromium lab proxy environment; production CDN TTFB, real user Web Vitals, and multi-tenant scale benchmarks require staging/production telemetry.",
  190 |       });
  191 |     },
  192 |   );
  193 | 
  194 |   test(
  195 |     "IQ-P4-15-TC007: Light bounded concurrent workload & failure-recovery exploratory verification @phase4 @performance",
  196 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
  197 |       attachTraceability(testInfo, {
  198 |         phase: "4",
  199 |         batch: "I",
  200 |         module: "4.15 Performance & Workload Governance",
  201 |         requirementId: "SP09,SP15,SP16,SP17,SP18,SP24",
  202 |         scenarioId: "Routine Bounded Concurrent Workload Charter",
  203 |         testCaseId: "IQ-P4-15-TC007",
  204 |         tags: ["@phase4", "@performance"],
  205 |         expectedResult:
  206 |           "Concurrent bounded enquiry + traffic requests stay error-free without 500 responses or DB corruption, keeping heavy stress/endurance isolated under @stress.",
  207 |       });
  208 | 
  209 |       const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
  210 |       const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
  211 |       const draft = await readDraft(owner.api, workspace.id, form.id);
  212 |       const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
  213 |         ...draft.configuration,
  214 |         experience: { layout: "single", summary: "breakdown", contactMethod: "email-only", askNotes: true },
  215 |         pricing: { base: 12_500, minimum: 12_500, surcharge: 0, discount: 0 },
  216 |         fields: [],
  217 |       });
  218 |       const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
> 219 |       expect(pub.status).toBe(200);
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  220 | 
  221 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  222 |       try {
  223 |         const results = await Promise.all(
  224 |           Array.from({ length: 5 }, (_, idx) =>
  225 |             anon.api.submitPublicEnquiry(form.slug, {
  226 |               version: pub.updatedForm.publishedVersion,
  227 |               submissionKey: randomUUID(),
  228 |               name: `Bounded Workload Guest ${idx}`,
  229 |               email: `bw-${idx}-${randomUUID().slice(0, 6)}@example.test`,
  230 |               consent: true,
  231 |               notes: "Light routine bounded concurrency check",
  232 |               answers: {},
  233 |             }),
  234 |           ),
  235 |         );
  236 |         const receipts = await Promise.all(results.map(async (response) => {
  237 |           expect(response.status()).toBe(201);
  238 |           const { receipt } = await response.json() as { receipt: { reference: string; totalCents: number; currency: string } };
  239 |           expect(receipt).toMatchObject({ totalCents: 12_500, currency: "USD" });
  240 |           return receipt.reference;
  241 |         }));
  242 |         expect(new Set(receipts).size).toBe(5);
  243 |         const savedRows = harness.queryJsonRows<{ id: string; quote_version: number; total_cents: number; currency: string }>(`
  244 |           select id, quote_version, total_cents, currency from public.workspace_quote_enquiries
  245 |           where workspace_id = '${workspace.id}' and form_id = '${form.id}' order by id
  246 |         `);
  247 |         expect(savedRows).toEqual(receipts.sort().map((id) => ({ id, quote_version: 1, total_cents: 12_500, currency: "USD" })));
  248 |       } finally {
  249 |         await anon.context.close();
  250 |       }
  251 |     },
  252 |   );
  253 | 
  254 |   test(
  255 |     "IQ-P4-15-P21-WIDGET-CACHE-INDEX-OVERLOAD: Widget JS/CSS payload budgets, embed single-traffic dedup, hot-path pg_indexes + local EXPLAIN plan & overload zero-corruption guard @phase4 @performance",
  256 |     async ({ browser, harness, provisionWorkspaceWithPlan, qaEnv }, testInfo) => {
  257 |       test.setTimeout(90_000);
  258 |       attachTraceability(testInfo, {
  259 |         phase: "4",
  260 |         batch: "I",
  261 |         module: "4.15 Performance & Indexing — P21",
  262 |         requirementId: "SP09,SP15,SP16,SP18,SP23",
  263 |         scenarioId: "Widget Asset Budget, Embed Request Dedup, Index Plan Check & Rate-Limit State Safety",
  264 |         testCaseId: "IQ-P4-15-TC004,IQ-P4-15-TC007,P4-AUTO-PERF-01",
  265 |         tags: ["@phase4", "@performance"],
  266 |         expectedResult:
  267 |           "Widget JS/CSS assets stay lightweight (< 25 KB); /embed triggers exactly 1 traffic POST on mount; local hot-path indexes and EXPLAIN plans verify indexed lookup; 429 rate-limit hits preserve prior committed enquiries cleanly.",
  268 |       });
  269 | 
  270 |       const { workspace, owner } = await provisionWorkspaceWithPlan({ plan: "growth", currency: "USD" });
  271 |       const form = await createFormFromTemplate(owner.api, workspace.id, "cleaning");
  272 |       const draft = await readDraft(owner.api, workspace.id, form.id);
  273 |       const saved = await saveDraftPatch(owner.api, workspace.id, form.id, draft.revision, {
  274 |         ...draft.configuration,
  275 |         pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
  276 |         fields: [],
  277 |       });
  278 |       const pub = await publishForm(owner.api, workspace.id, form, saved.revision);
  279 |       expect(pub.status).toBe(200);
  280 | 
  281 |       // 1) SP15: Widget JS (~10 KB) and CSS (~3 KB) lightweight payload & fast local delivery checks
  282 |       const [jsRes, cssRes] = await Promise.all([
  283 |         owner.page.request.get("/widgets/quotation.js"),
  284 |         owner.page.request.get("/widgets/quotation.css"),
  285 |       ]);
  286 |       expect(jsRes.status()).toBe(200);
  287 |       expect(cssRes.status()).toBe(200);
  288 |       expect((await jsRes.body()).byteLength).toBeLessThanOrEqual(25 * 1024);
  289 |       expect((await cssRes.body()).byteLength).toBeLessThanOrEqual(10 * 1024);
  290 | 
  291 |       const wpSite = "https://perf-widget.example.com";
  292 |       const created = await owner.api.postWebsiteIntegration(
  293 |         workspace.id,
  294 |         buildWebsiteIntegrationPayload(form.id, { action: "save", method: "inline", platform: "unknown", step: "install", website: wpSite }),
  295 |       );
  296 |       expect(created.status()).toBe(201);
  297 |       const { id: widgetId } = (await created.json()) as { id: string };
  298 | 
  299 |       const anon = await openAnonymousSession(browser, qaEnv.baseURL);
  300 |       try {
  301 |         const manifestRes = await anon.api.getPublicWidget(widgetId, undefined, { Origin: wpSite });
  302 |         expect([200, 404]).toContain(manifestRes.status());
  303 |         expect(manifestRes.headers()["vary"]).toContain("Origin");
  304 | 
  305 |         // /embed mount emits strictly 1 initial /traffic POST (zero duplicate resource flood)
  306 |         let trafficPostCount = 0;
  307 |         anon.page.on("request", (req) => {
  308 |           if (new URL(req.url()).pathname === `/api/public-quotes/${form.slug}/traffic` && req.method() === "POST") {
  309 |             trafficPostCount += 1;
  310 |           }
  311 |         });
  312 |         await anon.page.goto(`/embed/${form.slug}?via=inline`);
  313 |         await expect(anon.page.getByRole("heading", { level: 1 })).toBeVisible();
  314 |         await expect.poll(() => trafficPostCount, { timeout: 5_000 }).toBe(1);
  315 | 
  316 |         // SP09 + SP18: Overload / rate-limit boundary on enquiries keeps prior valid enquiries intact
  317 |         const burstEmail = syntheticEmail("overload-safe");
  318 |         for (let i = 0; i < 5; i += 1) {
  319 |           expect(
```