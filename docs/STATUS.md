# InstantQuote implementation status

## Active phase

**Phase 3 — Development closed with documented exceptions.** Production readiness is **not** declared. Application checkpoint `5581847` (`milestone-2/foundation`) and QA framework checkpoint `6012baa` (`qa-automation`) were consolidated into `main` (`181e977`), verified by pre-merge CI run [`48373563235`](https://github.com/jyotishsaha01/instantquote/actions/runs/48373563235) and post-merge complete CI regression [`48630712334`](https://github.com/jyotishsaha01/instantquote/actions/runs/48630712334) (`scope=all`, `suite=@all`, `phase3_batch=all`: `224/224` unit, `69/69` DB, `64/64` integration, `3/3` Playwright API, `21/21` Playwright UI; Phase 3 Batches 2–11: `1,088` passed, `0` failed, `12` blocked, `1` deferred; Phase 2 traceability workbook: `99` passed, `0` failed, `23` not executed, `10` deferred of `132`). See the [Phase 3 test evidence register](phase-3-test-evidence.md). Later-phase work (Phase 4+) remains paused.

### Phase 3 Deferred & Blocked Exceptions

The following items preserve their actual `Deferred`, `Blocked`, or `Not executed` status and are **not** marked as passed:

- **Premium subscription downgrade policy and billing failure verification (`Blocked` / `Deferred` — `IQ-E2E-0034` and `IQ-ENT-0118`):** `IQ-E2E-0034` (`Stage 3.14` premium live form downgrade handling, `Blocked` pending founder policy decision) and `IQ-ENT-0118` (billing failure / live payment webhook integration, `Deferred` to the **billing development phase**).
- **Physical-device and cross-browser verification, accessibility and human usability testing (`Blocked` on headless Chromium CI — `11` `IQ-REL-*` cases: `IQ-REL-0001..0004`, `IQ-REL-0006..0009`, `IQ-REL-0011`, `IQ-REL-0016`, `IQ-REL-0017`):** Windows Chrome/Edge/Firefox, macOS Safari/Firefox, Android, iPhone/iPad, screen-reader VoiceOver/NVDA audio checks, and human participant usability studies required **before external beta**.
- **Outstanding requirement-level evidence review (`Blocked` — `1` requirement check `IQ-REQ-0312` / `F38-42` in the `654`-requirement register: `653` `VERIFIED WORKING`, `1` `BLOCKED`):** Required **before release approval**.
- **Phase 2 manual, unautomated, and deferred release-gate workbook entries (`23` `not-executed` + `10` `deferred` of `132`):** Kept separate from passed totals; manual/external release gates remain open prior to production approval.

## Current and next stage

**Signed off · 2.1 Application Foundation and Environment Configuration.** Founder approved the [verification at `9c8321a`](https://github.com/jyotishsaha01/instantquote/blob/9c8321a775203705bde8eb25d0c5c143197434d9/docs/STATUS.md).

**Signed off · 2.2 Supabase Backend Integration.** Founder approved the [verification at `91fa339`](https://github.com/jyotishsaha01/instantquote/blob/91fa339cb25fd26c8b5d38e32ec3bd7e1e0db59b/docs/STATUS.md).

**Signed off for local development · 2.3 Authentication and Account Management.** The [verification at `77fdce2`](https://github.com/jyotishsaha01/instantquote/blob/77fdce28af138be3bf30be4be222988422c17857/docs/STATUS.md) records the production email and account security release gates.

**Signed off for local development · 2.4 Business Workspace Management.** The [workspace checkpoint at `cafc403`](https://github.com/jyotishsaha01/instantquote/blob/cafc4038c915469601e038f23f220096e33b1c30/docs/STATUS.md) and F24-05 acceptance check confirm live enquiries, issued quotations, usage and dashboard counts stay scoped during switching. Repeated sample enquiries are browser fixtures. Local demo publications are excluded from the live published-page count.

**Signed off for local development · 2.5 Team Invitations, Roles and Permissions.** The [approved Member scope at `0ae51c2`](https://github.com/jyotishsaha01/instantquote/blob/0ae51c2302ed9de1de30eca81f4a6899c6e6c9b0/docs/STATUS.md) passed API, database and 360 px Chrome checks. Owners and Managers retain issuance, pricing configuration and publishing. Team administration remains Owner-only.

**Signed off for local development · 2.6 Multi-tenant Security and Isolation.** Founder approved the [verification at `6a7b8c8`](https://github.com/jyotishsaha01/instantquote/blob/6a7b8c885dd402d3b1c6a73945bf33691541dd30/docs/STATUS.md).

**Signed off for local development · 2.7 Business Profile and Branding.** Founder approved the [branding checkpoint at `1a5721d`](https://github.com/jyotishsaha01/instantquote/blob/1a5721dcf3d658362e10c2efee7e3d9fda0ae5fe/docs/STATUS.md).

**Signed off for local development · 2.8 Business Dashboard and Customer Onboarding.** Founder approved the [dashboard and onboarding checkpoint at `361b015`](https://github.com/jyotishsaha01/instantquote/blob/361b0152e5c3bbb295622abbf3bbfd8977c640c1/docs/STATUS.md). The onboarding timing targets still need real-user validation.

**Signed off for local development · 2.9 Persistent Database Storage and Data Management.** The [persistence checkpoint at `ef6e4f1`](https://github.com/jyotishsaha01/instantquote/blob/ef6e4f1609292ab2d265e1c781aaf3259f879042/docs/STATUS.md) records the verified autosave, export and deletion behavior.

**Phase 2 closure checkpoint · 2.10.** Founder authorized Phase 3.1 after the [local closure evidence at `6ba6ea5`](https://github.com/jyotishsaha01/instantquote/blob/6ba6ea5ed63516b3ebc4c0e3f13a9c3df786f5fa/docs/STATUS.md).

**QA Automation Framework & CI Pipeline (`tests/automation/`, `.github/workflows/qa-automation.yml`).** Permanent Phase 1–3 Playwright, Node test, database/RLS, and consolidated HTML dashboard framework (`npm run qa:dashboard`, `npm run qa:pipeline`, `npm run qa:phase3`) consolidated into `main` from `qa-automation` (`6012baa`).

**Completed · 3.1 Shared Universal Pricing Engine.** The [Phase 3.1 checkpoint at `064028e`](https://github.com/jyotishsaha01/instantquote/blob/064028eef3081338079b8b01b3f81a607b711cc2/docs/STATUS.md) retains functional requirements and verification evidence.

**Completed · 3.2 Versioned Pricing Capability Library.** The [Phase 3.2 checkpoint at `b837884`](https://github.com/jyotishsaha01/instantquote/blob/b8378845df23dc314314a18bff251bb979758130/docs/STATUS.md) retains the PC01–32 and policy verification evidence.

**Completed · 3.3 No-Code Form Fields.** The [Phase 3.3 checkpoint at `f826658`](https://github.com/jyotishsaha01/instantquote/blob/f8266584aec8ccebbfd379a19f8ee6c499ab5309/docs/STATUS.md) retains the 26-field, market and verification evidence.

**Completed · 3.4 Dynamic No-Code Quotation Builder.** The [Phase 3.4 checkpoint at `6cd961b`](https://github.com/jyotishsaha01/instantquote/blob/6cd961b2cfb2600bf26cb5513be294a2b7827fae/docs/STATUS.md) retains the builder, anonymous sample and registration handoff evidence.

**Completed · 3.5 Conditional Logic and Dependencies.** The [Phase 3.5 checkpoint at `d761d32`](https://github.com/jyotishsaha01/instantquote/blob/d761d326aac2124f27f1e9deeec4e7709fedd4ef/docs/STATUS.md) retains the browser and security evidence. Reverified from `11ff905`: 17 focused unit tests passed with `node --test tests/quote-conditions.test.ts tests/home-cleaning.test.ts tests/dynamic-builder.test.ts`, including scoped charge removal, discount and conflict fixtures. Four local checks passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^Phase 3.5 conditions, plans and immutable outcomes$' tests/foundation.integration.mjs`, covering synthetic Free, Starter, Growth and Agency plans, founder MFA, tenant and role boundaries, and immutable outcomes.

**Completed · 3.6 Industry-Specific Pricing Defaults.** The [Phase 3.6 checkpoint at `9c617bb`](https://github.com/jyotishsaha01/instantquote/blob/9c617bb4a0c618600cb11612778910dc05ba127a/docs/STATUS.md) records the 30 configurations and five-market evidence. Home Cleaning remains at its verified configuration from [`11ff905`](https://github.com/jyotishsaha01/instantquote/commit/11ff905a2ac9839f7871cfba9b4be41b7260f245).

**Completed · 3.7 Configurable Pricing Capabilities.** The [Phase 3.7 checkpoint at `b4f3e71`](https://github.com/jyotishsaha01/instantquote/blob/b4f3e71a67a83b55a85eb2f341c1a81f08a48252/docs/STATUS.md) retains pricing lifecycle and verification evidence.

**Phase 3.8 design checkpoint.** The [original 60 redesigns at `c281f52`](https://github.com/jyotishsaha01/instantquote/commit/c281f52c9834b6f6de26d1991253745123f1d1a9) await founder review.

**Completed · Phase 3.8.1.** The [checkpoint at `15fc806`](https://github.com/jyotishsaha01/instantquote/commit/15fc80689bfd978ecc658000f2562c7c6e022770) records the 35 industries, 70 templates and focused verification. Founder visual review pending.

**Completed for local review · Phase 3.9.** F39-01–28 cover workspace-private save, edit, reuse, favourites, archive, restore, duplicate and deletion. Independent forms preserve reusable settings. Customer response defaults and automatic issuance are excluded. Free 3, Starter 25, Growth 50 and Agency 100 are enforced transactionally. Archived templates count. Agency workspaces share capacity by ownership or explicitly assigned pool, with permission and eligibility checks for cross-workspace copies.

F38-45–50 add ranked catalogue search across 35 industries and 70 official templates using versioned service and alias metadata. Bounded typo corrections and related results are labelled. Unrelated queries offer catalogue browsing or a blank quotation. Founder Studio now manages catalogue keywords and related templates.

**Completed for local review · Phase 3.10 Reusable Services and Packages.** F310-01–24 and F310-27–38 cover the optional workspace library, builder save and reuse, fixed or calculated package prices, scoped discounts, separate extras, dependency-aware deletion and authorized Agency copies. Selected drafts can preview and apply price updates while retaining independent quantities and overrides. Published versions and issued quotation history keep their snapshots.

**F310-25–26 · Revised library allowances.** Free 10 services and 2 packages, Starter 30 and 10, Growth 100 and 30, Agency 300 and 75. Growth and Agency can request centrally configured blocks of 10 additional packages at USD $2 per month per block. Approved entitlements increase capacity. Downgrade or cancellation preserves existing items. Billing and payment collection are scheduled for the billing phase.

**Completed for local review · Phase 3.11 Real-time Live Preview.** F311-01–38 reuse the customer renderer and pricing engine for live draft and published-version previews, separate layout and customer-test modes, desktop/tablet/mobile/embed viewports, and full screen. Compatible selections survive changes, and reset clears test inputs. Invalid prices are withheld. The test journey supports exact, range and manual-review outcomes, marked sample PDFs, and exact-result quotation email previews. Preview activity stays outside live records, analytics and allowances.

**Completed for local review · Phase 3.12 Pricing Testing Studio.** F312-01–40 add automatic pricing readiness checks and private advisory suggestions for all plans. Agency workspace editors and MFA-verified Founder administrators can save, duplicate and batch-run synthetic scenarios against drafts, official and private templates, and reusable services and packages. Server-calculated results cover exact, range and manual-review outcomes. Required results gate publication and become stale after material pricing changes. Appearance changes preserve valid results.

**Completed for local review · Phase 3.13 Autosave, Recovery and Conflict Protection.** F313-01–32 add 1.4-second autosave, bounded retries, explicit offline and save-failure states, and encrypted same-device recovery for up to 24 hours. Recovery is scoped to the signed-in editor, workspace and form or private template. A stale write still returns HTTP 409. Editors can open the latest revision or save their changes as a separate unpublished draft subject to workspace authorization and pricing policy. Verified the existing undo and redo flow.

**Completed for local review · Phase 3.14 Publishing, Version Management and Restoration.** F314-01–38 add atomic publication and safe retries, automatic required pricing checks, and stable hosted and embed links. Version history records the publisher, timestamp and change categories. Restoration stages an editable draft and backs up displaced edits. Pause, resume and archive preserve the link and provide a configurable unavailable message. Stale submissions require review of the current estimate. Free, Starter, Growth and Agency can restore 5, 15, 30 and 50 previous versions per form respectively, excluding the current version. Downgrades preserve snapshots and issued quotations.

**Implemented for founder review · Phase 3.15 Founder Product Management Studio.** F315-01–40 · Founder-only MFA, separate sandbox and live configuration, no-code industry and template authoring, validated activation, retirement, version history, restoration and change audit. The Studio uses the shared fields, pricing, conditions, themes, artwork, sample renderer and scenario evaluator. Managed releases feed the catalogue and workspace setup. The 35 industries, 70 official templates, 32 capability IDs and customer snapshots remain intact. Approved private template, service, package and restoration limits are editable, as is $2/month capacity per block of 10 for Growth and Agency. Pricing policies, market suggestions, supported discount features, search terms, contextual help and quotation email defaults use the same release workflow.

**Founder review · Phase 3.16 Integrated Testing, Evidence and Sign-off.** The 654-ID register is reconciled. Founder artwork upload, catalogue and QA checks are verified locally. The first unfinished items are independent QA, native device/browser coverage, manual accessibility and real-user onboarding. Phase 4 remains gated.

- P3-FDEF-001 · Shared postal validation follows the form's market. The focused `IQ-FLD-0083` integration test returned 422 before saving an enquiry, queuing a notification or using an allowance. Five-digit ZIP, ZIP+4 and a leading-zero ZIP+4 all returned 201 and were stored as entered.
- P3-RDEF-001 · “House cleaning” returns `TPL-CLN-001` and `TPL-CLN-002`. The unchanged QA predicates for `P3-SRCH-003` and `IQ-E2E-0014/0015` passed, as did the Chromium `P3-UI-03` check and synonym, partial and typo probes across all 35 industries.
- Focused verification passed with `npm run typecheck`, `node --test tests/quote-fields.test.ts tests/quote-conditions.test.ts tests/quote-preview.test.ts tests/pricing-studio.test.ts tests/template-search.test.ts` (32 tests), and `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^IQ-FLD-0083' tests/foundation.integration.mjs` (1 test). Full regression is pending the existing QA pipeline.

## Stage 3.8 progress

- F38-01–14, F38-19–21, F38-32–33, F38-36, F38-44 · The catalogue retains all 60 configurations across 30 industries (20 Free, 10 Starter, 30 Growth). The [catalogue checkpoint at `5c58e77`](https://github.com/jyotishsaha01/instantquote/blob/5c58e7723b0b0299ce89f9259af20c8d294a74a7/docs/STATUS.md) records the pricing fixtures and market coverage.
- F38-05–08, F38-15–18, F38-30–31, F38-35, F38-38–39 · Batch 1 includes Standard Home Cleaning, Deep and Recurring Cleaning, Car Detailing Estimate, Premium Interior and Exterior Detailing, Exterior and Patio Washing Bundle, and Wedding Photography. Each opens from an ordinary gallery card into an interactive sample with original AI artwork, an estimate that updates, and a workspace setup link. The gallery displays six cards at a time. Artwork provenance and third-party icon notices are centralized in `public/template-artwork-license.txt`.
- F38-22–28, F38-34, F38-41, F38-43 · Appearance changes preserve pricing, saved overrides and historical snapshots. The server still validates publishing entitlements and prices. The [wedding checkpoint at `586fe69`](https://github.com/jyotishsaha01/instantquote/blob/586fe69995cddfbc5fde430912ed3ea2cc35fa43/docs/STATUS.md) and [Clearstone checkpoint at `daa0550`](https://github.com/jyotishsaha01/instantquote/blob/daa0550846e95791b97801a707cd3ce53e4eabe9/docs/STATUS.md) retain earlier evidence.

- Batch 2 completed templates · Driveway Washing Estimate, Photography Package Estimate, Office Cleaning Estimate, Commercial Cleaning Contract, Small Website Estimate, E-commerce Website Estimate.

- Batch 3 completed templates · Carpet Cleaning Estimate, Carpet and Upholstery Packages, Residential Window Cleaning Estimate, Multi-storey Window Cleaning, Move-out Cleaning Estimate, End-of-tenancy Deep Clean. Segments covered · carpet cleaning, window cleaning, and move-in/out cleaning.

- Batch 4 completed templates · Mobile Car Wash Estimate, Fleet Wash Estimate, Ceramic Coating Estimate, Multi-stage Coating and Protection, Garden Maintenance Estimate, Landscape Project Estimate. Segments covered · car washing, ceramic coating and landscaping.

- Batch 5 completed templates · Lawn Mowing Estimate, Seasonal Lawn Care Plan, Pest Inspection Enquiry, Recurring Treatment Estimate, Room Painting Estimate, Whole-home Paint Estimate. Segments covered · lawn care, pest control and painting.

- Batch 6 · Flooring Area Estimate, Floor Removal and Installation, Fence Installation Estimate, Fence Replacement and Gates, Hourly Handyman Estimate, Multi-task Repair Estimate.

- Batch 7 · Event Filming Estimate, Commercial Video Production, Per-guest Catering Estimate, Wedding Catering Package, Event Coordination Estimate, Full Event Planning.

- Batch 8 · Logo Design Estimate, Brand Identity Package, Campaign Setup Estimate, Monthly Marketing Retainer, Consultation Estimate, Project Advisory Estimate.

- Batch 9 · Daily Equipment Rental Estimate, Multi-equipment Rental, Furniture Rental Estimate, Event Rental Bundle, Local Moving Estimate, Multi-room Moving Estimate.

- Batch 10 · Local Delivery Estimate, Multi-stop Courier Estimate, Standard Print Estimate, Bulk Print Production, Pet Grooming Estimate, Multi-pet Grooming Package.

## Stage 3.8.1 evidence

- F381-01–11, F381-27–30, F381-34–44 · Added Household and Commercial Junk Removal, AC Servicing and HVAC Installation, Plumbing Service and Installation, Electrical Service and Installation, and Roof Repair Enquiry and Replacement. Catalogue tiers are 25 Free, 10 Starter and 35 Growth. New templates use the existing onboarding, editable defaults, reviewed publish, sample transfer and enquiry paths. Search metadata was prepared for Phase 3.9.
- F381-12–26, F381-45–46, F381-48 · All ten independent pricing fixtures matched the published server results. Checked exact, range and manual outcomes, hidden inputs, inclusion fees, bounds, synthetic local pricing in the five enabled markets and synthetic EUR, plus plan and workspace restrictions, private terms, stale/tampered requests and version preservation. Roof measurements use labelled local area blocks within existing limits. Optional advanced capabilities remain policy-gated.
- F381-31–33, F381-47, F381-49–50 · All ten cards and quotation previews loaded original WebPs at 320 and 1320 px in the local in-app browser without horizontal overflow. Verified the ten workspace setup links and sample-only HVAC repricing and manual review.
- Verification · 17 passed with `node --test --test-name-pattern='F381|official IDs|original IDs|regional handoffs|regional samples round trip' tests/trade-catalogue.test.ts tests/template-catalogue.test.ts tests/industry-catalogue.test.ts`. 5 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='Phase 3.8 public template catalogue and eligibility' tests/foundation.integration.mjs`.

## Latest checks and blockers

- Phase 3.16 · 217 unit and 157 integration tests passed with no skips. TypeScript, production build and local artwork migration passed. Chrome decoded all 70 official template previews at 320 px. Browser, pricing and allowance evidence is recorded in the [test register](phase-3-test-evidence.md).
- Previous Phase 2 findings passed the local retest. The artwork batch assertion and publication checks now reflect approved behavior. Native device, independent QA, real-user, accessibility and commercial approval gaps remain open.

- Phase 3.15 · 33 focused integration tests passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(Phase 3.4 dynamic builder|Phase 3.8 public template catalogue|Phase 3.9 private|Phase 3.10 reusable|Phase 3.12 pricing studio|Phase 3.14 generator lifecycle|Phase 3.15 Founder Studio)' tests/foundation.integration.mjs`. Verified MFA and role isolation, revision conflicts, audit, activation, restoration, transactional allowance changes and preservation of customer drafts. TypeScript and the local migration passed.
- Seven focused unit checks passed with `node --test --test-name-pattern='F315|F38-01|Finds every|Resolves approved|Recommends relevant' tests/product-configuration.test.ts tests/template-catalogue.test.ts tests/template-search.test.ts`. The known artwork batch-size assertion still reports four entries where it expects six. Keep that and the publication-restriction review open for 3.16.
- Chrome at 1440 and 390 px verified enrolment and MFA, no-code sandbox creation of Garment restoration and its quotation template, a $35 independent fixture, and a $50 live sample after selecting the $15 service. Activated the sandbox release and verified its history and absence from public catalogue and preview.
- Studio artwork selection uses the existing optimized library. Insights use existing aggregate funnel events. Live market expansion, billing collection and unresolved commercial policy remain subject to approval.

- Phase 3.14 · 31 focused integration tests passed across publishing, branding, pricing policy, preview, Pricing Testing Studio and autosave conflict recovery. Verified concurrent and duplicate requests, failed publication, tenant access, retention and stale submissions. TypeScript and all three local migrations passed.
- Chrome at 1440 and 390 px verified publishing, copying the stable link, version history, restoring to draft, pause and resume. A customer with the older version reviewed and confirmed the updated estimate, retained contact details and submitted at the updated price. No local blockers. Commercial policy for live premium forms after downgrade remains pending.

- Phase 3.13 · 8 passed with `node --test tests/draft-autosave.test.ts tests/draft-recovery.test.ts`. 10 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(persistent workspace quote drafts|Phase 3.13 draft conflict recovery)' tests/foundation.integration.mjs`. TypeScript and the local recovery migration passed.
- Chrome at 1440 and 390 px verified that three rapid edits made one write, undo and redo worked, and encrypted offline edits survived reopening. Session loss, sign-out and workspace switching preserved pending work. A reconnect conflict created a separate unpublished draft. Integration checks covered same-workspace concurrency, role revocation, account mismatch, tenant isolation, private templates, and preservation of the published version.
- Phase 3.16 reverified the original artwork group sizes, the trade groups and automatic publication checks. Live premium downgrade behavior remains an open commercial decision.

- Phase 2 exploratory follow-up · Reviewed sanitized QA commit `a07ac5b` against baseline `960f355` and reproduced all four findings. FND-006 now rejects identical and changed stale drafts with HTTP 409 while preserving initial saves and concurrent-write protection. The previous 200 acknowledged an identical retry without modifying data. Autosave confirms lost responses by reading back the committed revision.
- FND-002 wraps navigation on narrow screens and keeps the sidebar scrollable when space is limited. FND-004 preserves the entered email in the sign-in form and clears the password on failure. FND-005 adds direct landing-page sign-in and signup links alongside the existing sample and demo.
- Focused verification · 3 passed with `node --test tests/draft-autosave.test.ts`. 11 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(persistent workspace quote drafts|account management and secure auth changes)' tests/foundation.integration.mjs`. `tsc --noEmit` and the local migration passed. Chrome verified all links on six affected routes at six viewport sizes from 320 to 1440 px, a successful sign-in retry and the landing links. Gemini’s independent retest remains pending.

- Phase 3.12 · 104 passed with `node --test --test-skip-pattern='every review batch' tests/pricing-studio.test.ts tests/universal-pricing.test.ts tests/pricing-library.test.ts tests/quote-conditions.test.ts tests/template-catalogue.test.ts tests/trade-catalogue.test.ts`, including 109 independent scenarios across all 70 official templates. 12 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^Phase (3.5 conditions|3.11 preview|3.12 pricing studio)' tests/foundation.integration.mjs`. TypeScript and the local migration passed.
- Chrome at 1440 px verified a live sample total and deposit. At 390 px the Studio fit the viewport and saved and reran a scenario. Integration verified plan, role and tenant restrictions, publication gating, and unchanged live enquiries, quotations, email, analytics and allowance counts during simulation.
- No Phase 3.12 blocker. The unrelated template artwork batch-size assertion also fails on `70e1cfb` and was excluded from focused pricing verification.

- Phase 3.11 · 19 passed with `node --test tests/quote-preview.test.ts tests/quote-conditions.test.ts tests/reusable-services.test.ts tests/quotation-email-template.test.ts`. 14 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^Phase (3.11 preview|3.8 public template catalogue|3.9 private reusable)' tests/foundation.integration.mjs`. TypeScript passed.
- Browser checks covered desktop, tablet, 320 px mobile, embedded and full-screen modes, live edits, draft/published separation, selection retention/reset and all three outcomes. Checked the three rendered sample PDFs. The browser fixture created no enquiries, quotations, visits or setup-check records. The server checks also confirmed usage, analytics and Mailpit stayed unchanged.
- Representative local calculation p95 was 0.08 ms across 70 official templates. The browser checks observed live repricing in 61 ms and a configuration update in 109 ms. Production Core Web Vitals and integrated regression remain scheduled for 3.16. No local implementation blockers.

- Phase 3.10 · 4 passed with `node --test tests/reusable-services.test.ts`. 15 passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^Phase (3.10|3.9 private reusable|3.5 conditions)' tests/foundation.integration.mjs`. TypeScript passed. A published $1,499 package plus two $150 extra hours recalculated server-side to $1,799.
- Desktop and 360 px browser checks covered service and package creation, a calculated quantity override, preview, draft application and persistence in the builder. The mobile library fit the viewport. No local implementation blockers. Full integrated regression remains scheduled for 3.16.

- Phase 3.9 · 3 focused search tests passed across all 70 titles, required synonyms, misspellings, filters and unrelated queries. 5 local integration checks passed, covering concurrent quota enforcement, direct database policies, source/destination authorization, independent copies, premium downgrade behavior and immutable published records. TypeScript passed.
- The public and signed-in galleries returned the expected electrical and HVAC templates. A 360 px browser check verified private-template search, touch targets and independent draft creation without horizontal overflow. The empty-state action opened the blank-form editor.

- Batch 10 browser spot check · All 60 gallery thumbnails loaded. The 60 distinct preview links matched their template IDs. Opened Marketing Retainer, Multi-equipment Rental, Bulk Print Production and Multi-pet Grooming with their intended art and layouts. Changing the grooming package updated the sample from $84.00 to $116.00. Test suites, TypeScript checks and production builds were deferred.
- Phase 3.8 gallery visibility fixed. Port 3014 was serving a Batch 1 production build, which returned generic artwork for newer previews and 404 for newer assets. Use `npm run dev` for founder review from the synchronized checkout. The [public gallery](http://127.0.0.1:3014/templates) and [workspace gallery](http://127.0.0.1:3014/app/templates) share the **Show all redesigned templates** control.
- Earlier gallery fix evidence · 45 loaded thumbnails and preview links, the 45-design count in the signed-in gallery, and linked artwork and sections in Fleet Wash, Commercial Video, Campaign Setup and the workspace-linked Flooring preview.
- Earlier Batch 1 evidence · 104 focused unit checks, 15 targeted integration checks, type checking and production build passed. Six previews rendered and repriced at 320 and 1320 px with no horizontal overflow.
- Founder visual review remains open for the original 60 and the ten additions. Native device/browser, WCAG 2.2 AA, real-user performance and full integrated regression remain in 3.16, covering all 70 templates. F38-29 and F38-37 authoring is available in Founder Studio.
