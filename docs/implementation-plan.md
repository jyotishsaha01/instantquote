# InstantQuote technical implementation plan

**28 November 2026 · Amended planning baseline.** The founder conditionally approved the earlier plan, directed the [scope amendment](sources/scope-amendment-v1.1.md) and authorized P0-01. These milestones are planning targets. Scope and costs still require founder confirmation before Phase 1.

## Product and release scope

InstantQuote is a lightweight, universal, no-code quotation and sales conversion automation platform. A service business can brand and publish a form, capture an enquiry, issue a versioned quotation, follow up, record digital acceptance and manually confirm a booking request. Report these outcomes independently from an owner-marked win. One responsive platform serves all workspaces. Cleaning, car detailing and pressure washing are editable data for the same engine. Validate with US and UK cleaning businesses first and acquire customers organically.

A booking confirmation records an owner's action. Automated scheduling and availability belong to a later decision. The product excludes a full CRM, ERP, accounting, employee management, per-customer development and mandatory AI APIs. F20 includes basic CSV portability. The original phases and minimum exit criteria remain applicable. F23, tenant isolation, privacy and pricing accuracy start with the relevant work. Use fictional data for a prototype and pass the F23 gate before real beta data.

### Feature-to-release map

| Milestone | Feature scope and entry dependencies |
| --- | --- |
| V0.1 Prototype | F04–F06, F08–F10 and F12–F14 prove branding, reusable templates, core deterministic pricing and responsive live preview using fictional data. Carry applicable R/N criteria. V0.1 is the first product checkpoint after approved design. A throwaway prototype during Phase 0 would need separate approval. |
| V0.2 MVP | Finish foundation and builder through P2–P3. F01–F03, F07, F11, F15–F20 and F41 add owner accounts, dynamic forms, autosave, publication, hosted pages, inline/popup embeds, lead management and transactional notifications through Phase 4. Secure and validate the MVP before access expands. |
| V0.3 Beta | F24, F27 and F42–F46 add analytics, PDFs, issued quote history, sharing, acceptance and booking. Build the Phase 4 F24 baseline before the richer funnel. Complete F23 pre-real-data controls, run beta workflow tests, then recruit through P5-01. |
| V1.0 Commercial Launch | F21–F23, F25–F26, F29–F30 and F32 add billing, founder admin, production readiness, WordPress, QR, automated follow-ups, postcode rules and custom email. Require production evidence and founder go-live approval. WordPress review and mail readiness are dependencies. |
| V1.1 Growth | F28, F31 and F47 add advanced conditional pricing, agency-scoped multi-client access and additional templates after demand evidence. |
| V2.0 Global Expansion | F33–F40 retain Wix, domains, multilingual forms, external webhooks/optional CRM integration, calendar, controlled experiments, optional deposits and white-label. Each increment needs evidence, prerequisites and approval. F38 timing is a proposed assignment. Gate deposits on separate legal/provider review. |

Targets remain five minutes to publish a first template and two minutes to embed on a supported site. Free, $9 Starter, $19 Growth and a later $79 Agency plan are hypotheses under D02/D07. The original six-subscriber break-even scenario assumes $15 average monthly revenue, ₹90/USD, 5% + $0.50 fees and ₹50 variable cost per subscriber. Recalculate contribution with the amended mail, storage and support load.

## Inputs and environment

The Master Blueprint v1.0 sets product scope, acceptance criteria and phase gates. The Codex Implementation Guide v1.0 proposes engineering contracts and task IDs. Both are drafts. The founder's Phase 0.2 amendment changes release targets and authorizes P0-01 research. The guide's sample prompts describe later work.

| Item inspected | Finding |
| --- | --- |
| Master Blueprint, sections 01–12 | DOCX archive and XML parts readable. Extracted 425 body paragraphs including table cells, 14 tables, header and footer. |
| Implementation Guide, sections 01–10 | DOCX archive and XML parts readable. Extracted 282 body paragraphs including table cells, 11 tables, header and footer. |
| Completeness check | Walked the Word body in document order and checked paragraph coverage against the XML. Each package passed its archive integrity check. Neither contained content-bearing image parts, embedded objects, external content links, comments or tracked revisions requiring a separate interpretation. |
| Workspace before planning | The designated SaaS Project folder was empty. Git reported no repository at or above it. There was no project-level instruction file, source, manifest, lockfile, migration, CI configuration or test suite to inherit. |
| Local tools | Apple silicon macOS, Git 2.47.0, Node.js 24.14.0, npm 11.9.0 and PostgreSQL client 17.11. Docker and the Supabase CLI were absent from the shell path. A client binary establishes neither database availability nor isolation. Runtime compatibility and the local database strategy belong to P1-01/P2-01. |

The [requirements and acceptance matrix](requirements-traceability.md) preserves F01–F40 and records seven added requirements, for 47 functional requirements, 13 pricing rules and 10 quality requirements. It records their planned task, release gate and evidence, including the future features. All product checks await execution.

## Proposed architecture

Use a **modular monolith** with Next.js, strict TypeScript, Tailwind and PostgreSQL. Evaluate Supabase Auth and Storage alongside PostgreSQL during design. One application serves all workspaces. Keep hosting, region, email, billing and tested dependency versions open until the relevant design and commercial decisions. A scheduled worker can run from the same codebase and drain a database outbox. A separate queue service would add cost before there is measured demand for it.

| Boundary | Responsibility and design constraint |
| --- | --- |
| Routes and shared UI | Marketing, demos, pricing, help and legal pages lead to signup, verification and onboarding. Owner routes cover dashboard, builder, preview, publish, leads, analytics, branding and billing. Public routes are `/q/[slug]` and `/embed/[publicId]`. Reuse the public form for inline and popup modes. Load the popup on demand and keep dashboard and admin assets off the widget's critical path. |
| Workspace and access | Resolve workspace from a verified session and current membership. Apply least-privilege grants, row-level security on exposed tables, membership checks on reads and writes, and matching workspace foreign keys. Restrict storage by tenant. Validate image content and size, clean up replaced logos, and allowlist theme fields. Keep privileged credentials server-side. Founder administration uses separate MFA and audited actions. |
| Template, builder and publication | Versioned fictional templates copy into tenant-owned drafts. Save with an expected revision and show conflicts or failed saves. Publish a validated immutable configuration and switch the form's active version in one transaction. Changing a draft has no live effect. Restore an earlier configuration by publishing a new version. Keep historical leads bound to the version and engine that produced their quote. |
| Pricing | A pure, schema-validated TypeScript module evaluates typed rules and returns the mode, currency, line items and final amount or bounds. The browser can preview and the server recomputes before accepting a lead. Use exact decimal arithmetic with half-up final rounding, explicit units and one form currency from USD, GBP, EUR or AUD. Reject invalid values and unknown references. Ignore hidden answers and reject cycles. Industry labels and rates live in configuration. |
| Public delivery | Serve only the active version's display-safe fields and permitted branding. Cache immutable published data by version. Refresh the active pointer on publish or archive so an old cache entry cannot keep an archived form live. Provide embed code, a titled responsive iframe and a direct link with installation help. Isolate the iframe from owner credentials. Allow framing for the public embed and restrict private pages. Validate source, origin and height bounds if resizing is needed. |
| Enquiry and email | Server validates the form, quote version, answers, contact, consent and request key. In one transaction, write the lead, immutable quote snapshot and uniquely keyed notification jobs. Scope idempotency to the operation and form, reject key reuse with different input, and return the prior success for an identical completed retry. A worker retries transient email failures independently, records exhausted attempts and exposes delivery status. Persist success before reporting receipt. |
| Quotation, acceptance and booking | Give owners a workspace-scoped quotation history. Treat issuance, supersession, acceptance and booking as explicit transitions. Resolve recipient links to one approved revision and use the same access check for its PDF. Check link validity and state at the point of action. Track accepted terms and booking decisions independently. |
| Follow-up and coverage | Reuse the notification outbox and bounded scheduling. Check eligibility, suppression and current quote state when a reminder is due. Version customer-facing templates and allow safe substitutions. Evaluate locale-aware owner-configured postcode matching before considering a location API. |
| Sales, analytics and billing | Scope search, status, notes and exports to the workspace. Record separate, deduplicated views, estimates, leads and owner-marked wins. Document eligibility and denominator per conversion rate. Keep personal data out of analytics and logs. The billing adapter selects an approved plan server-side, verifies raw webhook signatures, deduplicates provider events and reconciles out-of-order updates. Inform owners about quotas, failed payments and grace. Preserve enquiries. |

**Phase 1 database review.** Model workspace access, draft versus published forms, captured leads, issued quotation revisions and a minimal sales event history as logical responsibilities. Evaluate whether one immutable quote snapshot representation can serve both an initial estimate and issued revisions with explicit distinctions and lineage. Compare a shared business event history with dedicated records where lifecycle or integrity constraints differ. Keep acceptance tied to one exact revision, include terms/version and server timestamp, and make repeats safe. Booking references the applicable lead/quote and records owner transitions independently. Determine whether PDFs can be generated on demand from immutable snapshots before storing copies. Review link secret hashing, expiry/revocation, authorization, retention and the difference between operational audit and analytics. A logical entity list authorizes no tables or migrations. Review the schema, transactional boundaries, access matrix and test plan in Phase 1.

**API design work for P1-01.** Specify input/output schemas, access rules, limits and failure responses for public templates, owner draft creation and revision-checked patching, atomic publish, public published-form retrieval, estimate and lead submission, scoped lead management and export, quote issue and revision, tokenized quote access, PDF, acceptance, booking transitions, mail preferences and checkout/webhook handling. Use a safe 404/410 for unavailable forms and a 409 conflict for stale writes. Specify price reconfirmation and retry behavior together. The public API must never expose draft rules, contact records or another workspace's private data. For grants and row policies, check the selected project's actual exposure settings. [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api) · [PostgreSQL row security in Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

**Quote record and privacy.** The accepted snapshot captures the published form version, pricing engine version, applicable answers, line items, currency, and total or bounds. Manual mode records the request without an automatic price. The public form discloses its estimate terms, currency, configured tax treatment and when the price will appear. Keep service-enquiry consent distinct from optional marketing consent. In P1-01, specify which answers can identify a person and how the approved retention/deletion policy handles them in snapshots, exports and restored backups. Price history must survive republishing, while personal data remains subject to D05.

**Proposed code layout and environments.** Use `app/` for routes, `src/features/` for product modules, `src/domain/pricing/` for the pure engine and fixtures, `src/server/` for access checks, transactions and provider adapters, and `src/components/` and `src/lib/` for shared UI and validation. Put reviewed migrations and fictional seeds in `supabase/` if selected. Keep unit, integration and E2E suites in `tests/`. Propose npm with one lockfile, Vitest for unit/integration tests, Playwright for browser regression and CI workflows under `.github/workflows/`. Local and CI use synthetic data, fake mail/billing and isolated databases. Staging uses a separate project and sandbox credentials. Production has separate restricted secrets and reviewed migrations. The choice and funding of hosted environments require approval.

## Development sequence and tracking

The amended sequence includes **35 work packages** (22 original and 13 added). P0-01 has a research handoff. All later packages await authorization. Each row follows the preceding row unless a stricter dependency is stated. A task requires completion and founder approval before the next starts. At a phase boundary record the founder's phase decision against the original exit criteria and amended milestone dependency. The IDs remain stable when packages run out of numerical order.

| Phase | Task | Deliverable to review before proceeding |
| --- | --- | --- |
| 0 Research | P0-01 Research | A dated five-tool benchmark, comparable observations, access gaps and a product-gap hypothesis. See the research handoff. |
| 0 | P0-02 Demand | Founder-led interviews with 10–15 target owners/agencies. Seek five explicit willingness-to-pay commitments. Record objections and the offered price. |
| 0 | P0-03 Decisions | Record D01–D08, cost assumptions and employment/IP status. Resolve or assign a later decision date and gate for outstanding items with founder agreement. Founder reviews evidence and scope before design. |
| 1 Design | P1-01 UX / architecture | Route map, responsive wireframes, entity relationships, access matrix, threat model, API schemas, vendor/region choices and an itemized cost forecast. Include customer-facing estimate terms and empty/error/confirmation states. |
| 1 | P1-02 Pricing spec | Resolve D04, sign off rule order, precision, bounds, fixtures and security/test plan. Founder approves design and budget with critical risks resolved before scaffolding. |
| 2 Foundation | P2-01 Repo / CI | Establish version control, local and staging configuration as authorized, a lockfile, CI and isolated test tooling. Prove a clean install, check and build. |
| 2 | P2-02 Auth / tenants | F01–F03. Implement verification, sessions and membership. Show both permitted operations and cross-tenant denial through API, database and storage as features become available. |
| 2 | P2-03 Branding | F04–F05. Verify profile persistence, safe upload/replacement, accessible branding and preview. Repeat tenant checks for asset paths. |
| 3 Builder | P3-01 Domain engine | F08, F10, F12–F14. Implement R01–R13 to the approved D04 scope before wiring the builder. Run decimal, unit, boundary and invalid-input fixtures. |
| 3 | P3-02 Builder | F06–F07, F09, F11. Ship three editable template configurations, field editing, preview and revision-aware autosave. Demonstrate refresh, offline failure and concurrent edits. |
| 3 | P3-03 Versions | F15. Verify atomic publish, safe archive, rollback by republishing, draft privacy and immutable version references. Repeat full historical-quote checks once leads exist. |
| 4 Integration | P4-01 Public / embed | F16–F17. Publish a hosted page and install a responsive iframe on supported WordPress, Wix and custom HTML test sites. Capture browser, device and direct-link fallback evidence. |
| 4 | P4-02 Leads | F18–F19. Accept a versioned, recomputed quote once. Demonstrate stale-price reconfirmation, atomic persistence, independent email retries and visible notification status. |
| 4 | P4-03 Sales dashboard | F20, F24. Exercise lead search, state, notes and scoped CSV. Reconcile deduplicated metrics with a known fixture and repeat two-tenant export tests. |
| 4 | P4-05 Popup widget | F41. Reuse the form in a lazy-loaded accessible popup. Verify focus, close behavior and direct fallback. |
| 4 | P4-04 Beta security | F23. Verify access, abuse, privacy notice, retention/deletion, backup preparation, monitoring and incident controls before collecting real data. |
| 5 Beta | P5-03 Quote management and sharing | F42–F43. Issue versioned quotes, retain history and verify scoped, revocable guest access. Requires F15/F18. |
| 5 | P5-04 PDF quotations | F27. Generate accessible branded PDFs from the issued revision under the same access boundary. Requires P5-03. |
| 5 | P5-05 Digital acceptance | F44. Record one acceptance per valid issued revision with timestamp and audit evidence. Requires P5-03 and approved terms. |
| 5 | P5-06 Booking requests and confirmation | F45. Capture requests and prove authorized manual confirmation and status history. Requires P5-05 for the accepted-quote journey. |
| 5 | P5-07 Conversion funnel | F46. Measure issued, accepted, requested and confirmed events alongside F24. Requires P5-03, P5-05 and P5-06. |
| 5 | P5-01 Founder beta | Recruit 5–10 businesses after the F23 gate. Observe actual setup and embedding. Targets are five publishing, three using it on their own sites and three willing to pay. |
| 5 | P5-02 Beta fixes | Reproduce blocking defects, fix and retest them, and compare onboarding and mobile results to the benchmark. Record observed outcomes and founder beta decision. |
| 6 Paid launch | P6-01 Billing | F21. Check eligibility, costs and D07. Exercise sandbox checkout, webhooks, entitlements, grace, cancellation and preservation of published forms and leads. |
| 6 | P6-02 Admin | F22. Demonstrate separate MFA, health views, bounded administrative actions and an audit trail. |
| 6 | P6-04 Follow-ups and email templates | F29, F32. Reuse outbox and quote events. Verify safe substitutions, permitted sending, retry, suppression, unsubscribe and stopping on acceptance or won/lost per policy. |
| 6 | P6-05 QR links | F26. Generate downloadable QR codes for hosted forms. Verify destination and disclosure. |
| 6 | P6-06 Service-area validation | F30. Configure locale-aware coverage and test unsupported and invalid input. |
| 6 | P6-07 WordPress connector | F25. Reuse F17/F41, verify compatibility and policy, obtain listing approval and consent for credits. Track external review lead time. |
| 6 | P6-03 Launch | F23. Complete security/privacy/legal review, timed restore, end-to-end regression and staging migration rehearsal. Present rollback, smoke and incident plans. Founder authorizes go-live explicitly before production changes. Record smoke and recovery evidence for any approved release. |
| 7 Growth | P7-01 Organic distribution | Track organic activation and retention. Advance SEO demos, permission-based agency outreach and adoption of the connector from P6-07. |
| 7 | P7-03 Agency workspaces | F31. Test bounded multi-client roles and billing isolation before growing agency access. |
| 7 | P7-04 Advanced rules | F28. Extend the existing typed rule model. Verify cycle, hidden-field and old-version regressions. |
| 7 | P7-05 Additional templates | F47. Select niches using founder-approved evidence. Verify new seeds without tenant-specific code. |
| 7 | P7-02 Future backlog | Prioritize F33–F40 as separate approved increments. For example, white-label depends on agency roles and verified domains, and deposits require independent approval. |

The v1.0 estimate was 33–57 working days. The estimate excluded several new workflow and launch tasks. See the [itemized cost assessment](cost-impact.md) for incremental effort, operating scenarios and scope trade-offs. Track activation, lead delivery, acceptance, booking confirmation, paid conversion and retention. Review errors and the mail queue daily, costs weekly, and dependencies and backups monthly.

## Decision register and technical risks

D01–D07 remain **open**. [D08](decisions/D08-scope-amendment.md) records the founder-directed amendment and pending implementation choices. P0-03 should give each open decision an owner, evidence, due gate and founder disposition. Phase 1 finalizes technical selections and resolves critical design risk. A deferred decision needs a named dependency so it cannot slip past real-data or commercial gates.

| ID | Decision and evidence needed | Latest relevant dependency |
| --- | --- | --- |
| D01 | Temporary InstantQuote name. Founder checks candidate name, trademark and domain and records clearance or a replacement. | Before a brand or domain commitment and commercial launch. |
| D02 | US/UK cleaning niche and provisional Free/$9/$19 plans, with $79 Agency later. Use comparable benchmarks, interview commitments and beta behavior. | Phase 0 scope, revisit in beta before paid pricing. |
| D03 | Employment/IP clearance pending. The founder authorizes local prototype development on personal equipment and accounts. [D03 decision](decisions/D03-local-development-gate.md) | Founder review and recorded outcome before commercial deployment, public launch or monetization. |
| D04 | Approve the rule schema, order, precision and beta scope. R11 whole-volume tiers are conditional. Basic R12 visibility/applicability supports beta. Advanced dependency logic belongs to F28. | P1-02 fixtures before P3-01. |
| D05 | Choose hosting region, providers, retention periods, deletion/export procedures and cross-border safeguards. Obtain appropriate privacy and processor review. | Vendor/region selection in P1-01, F23 before real data, paid-launch review in P6-03. |
| D06 | Verify billing merchant eligibility, Indian tax/FEMA and remittance implications, fees and commercial terms with qualified reviewers/providers. | Feasibility and costs in design, verified before billing commitment or paid launch. |
| D07 | Define free form/usage limits, entitlements, notices and grace duration. Prove failed payment or quota exhaustion preserves leads and the published basic estimator during grace. | Provisional behavior before beta, approved thresholds and lifecycle tests in P6-01. |
| D08 | Founder-directed scope amendment. Confirm the acceptance and booking contract, milestone assignments, selected growth scope and budget. | Before Phase 1 for scope and before each affected release for unresolved dependencies. [Decision record](decisions/D08-scope-amendment.md) |

| Risk or ambiguity | Proposed resolution and evidence |
| --- | --- |
| Two calculations can show the same total but different line items | Blueprint §07 puts the zero floor after the percentage discount in its sequence. Its R08 row and Guide §05 describe flooring at the fixed discount. In P1-02 agree the surcharge base, floor placement, intermediate precision and displayed line items. Add a case combining an excessive fixed discount, percentage discount and minimum. The published examples still have to return 167.40, 100.00 and 0.06. |
| A visitor submits just as an owner republishes | Blueprint §09 specifies 409 on a changed price. Guide §06 also mentions a stale version. Propose returning the original receipt for a completed retry and requiring reconfirmation on a new submission against any stale version. Decide the equal-price case and contact-before-price behavior in P1-01. Verify a price or breakdown is only returned at the stage promised to the visitor. |
| One tenant gains access through a less visible path | Use two workspaces across API, direct database calls, linked rows, storage paths, draft/public lookups and CSV. Prove denied reads reveal no private fields and denied writes leave the other workspace unchanged. Repeat on feature additions. |
| Publishing, retry or provider failure loses or duplicates data | Exercise concurrent draft saves, publish/archive during submit, duplicate clicks and worker retries after timeouts. Check stored row counts, immutable versions and actual provider status. Distinguish a saved enquiry from an email delivery confirmation. |
| Widget weight, mobile behavior or platform restrictions prevent installation | Agree in design which resources count toward the compressed widget budget, including iframe application code. Measure transferred JS, mobile computation and p95 API latency separately. Test supported plans on actual sites and verify visible direct-link instructions when embedding is restricted. |
| A low-cost provider cannot meet the recovery target | Compare recurring and variable cost, region, backup/export support, storage recovery and operational effort in P1-01. Restore the selected stack into isolation and measure RPO ≤24h and RTO ≤8h before paid launch. |
| A forwarded or superseded quote link exposes data or records incorrect acceptance | Keep quote links separate from public forms. Review revocation, expiry, minimal disclosed data, access logging and transaction checks. Reproduce simultaneous supersession and acceptance, expired links, duplicate confirmation and restoration from backup. |
| Commercial features shift the release date | Allow time for plugin directory review and sender reputation setup. Compare a short email sequence, local postcode matching and on-demand PDFs against the cost envelope. Record any founder-approved rephasing under D08. |
| Early interest is mistaken for repeatable sales | Retain source dates, evidence gaps and actual commitments. Review the Phase 5 usage targets and gross margin before increasing spend. Marketplace listing and provider approval require independent evidence. |

## Engineering instructions proposed for approval

The following is the proposed body of the root `AGENTS.md`. It can be adopted when the founder approves repository setup.

> **InstantQuote engineering instructions**
>
> 1. Read the approved Blueprint, Implementation Guide, requirement matrix, decisions and progress entry for the current task. Preserve the source IDs and acceptance criteria. Record founder-approved changes with their impact on scope, cost, security and release gate.
> 2. Work on one founder-authorized task ID. Confirm dependencies and acceptance before editing. Inspect Git status and existing instructions, preserve unrelated work and stop for founder approval after the handoff. Obtain explicit authorization before spending, external communications, destructive actions, production changes or deployment.
> 3. Use strict TypeScript, validated schemas and reusable modules. Put industry-specific labels, rates, fields and branding in versioned configuration. Keep pricing deterministic, arithmetic exact and server verification authoritative. Reject invalid configurations explicitly.
> 4. Enforce tenant membership at every private boundary. Use tenant-scoped storage, least-privilege database access and protected server credentials. Keep personal data and secrets out of logs, evidence and fixtures. Use fictional seeds and sandbox adapters.
> 5. Verify current official dependency and provider documentation, pin tested versions and keep one lockfile. Run relevant positive, negative and regression checks. Report the command, environment, observed result and evidence. Identify unrun or blocked checks.
> 6. Update the matrix, decision log and progress record with changed files, migrations, rollback, security/privacy/cost impact, outstanding issues and the next smallest task. A task handoff, phase sign-off and release authorization each require the founder's decision.

**Tracking files.** Use this plan's sequence as the task register. Record task ID, requirements, owner, dependencies, acceptance criteria, status, changes, commands and results, manual evidence, outstanding checks, rollback, implications and next task in the progress log. Use the guide's states **Not started / In progress / Blocked / Done** and record founder approval separately with date and scope. Keep phase sign-offs separate from task state. [Progress record](progress.md)

Use `docs/decisions/` for dated decision records. Each record should name the applicable D/F/R/N IDs, context, alternatives, trade-offs, cost and security impact, proposed choice, status, owner, approval date, evidence and superseded decision, if any. The first architectural record should compare the proposed monolith, managed services, region and recovery costs under P1-01. Keep D01–D08 as the founder's decision IDs. Store sensitive supporting documents privately and reference a dated outcome in the project log.

**Verification and handoff.** The appendix assigns planned evidence to every requirement and preserves T01–T09 and PR-01–PR-06. For future code tasks, propose `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:integration`, `npm run build` and `npm run test:e2e`. P2-01 must define and verify those scripts first. For each subsequent task keep exact commands and outputs, version/commit, environment, fixtures, manual steps, failures and redacted evidence. Before a release, review code, security, test coverage, cost and rollback, demonstrate acceptance, and record the founder's decision. Document any exception to a failed gate before proceeding.

## Phase 0 research handoff

[P0-01 Research](research/P0-01-competitor-benchmark.md) compares the five named products with the same fictional cleaning scenario and expanded sales criteria. Use the observed evidence and access gaps when evaluating D02 and D08. The next proposed task is **P0-02 Demand**. The founder should approve it separately and define permitted interview outreach before it starts.
