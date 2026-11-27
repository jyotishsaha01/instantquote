# InstantQuote technical implementation plan

**Decision requested on 28 November 2026:** accept this planning baseline and authorize **P0-01 Research** as the sole next task. The first deliverable would be a dated five-tool comparison and a testable reason for a service business to choose InstantQuote. The founder can use that evidence to decide whether to authorize customer interviews.

## Product and release scope

InstantQuote gives a service business a branded, no-code estimator that it can publish as a hosted link or embed on its website. An owner starts with a blank form or a template, adjusts fields and prices, tests the result, and publishes. A visitor can request service without an account. The owner receives the enquiry and can mark it contacted, won or lost. A win is the owner's assessment. The service request promises neither an appointment nor payment.

Start validation with US and UK cleaning businesses. Cleaning, car detailing and pressure washing are three sets of editable sample data for the same product. A new business must be able to onboard without an engineer or its own deployment. The usability targets are a first template publish within five minutes and an embed on a supported site within two minutes.

| Release boundary | Scope and proof |
| --- | --- |
| Before real beta data | F01–F20 and F24 deliver the owner and public journeys. F23 also applies, including isolation, privacy, abuse protection and recovery preparation. F20 includes basic CSV export for portability. F17 includes actual embeds on WordPress, Wix and custom HTML. |
| Before paid launch | Complete F21 subscriptions, F22 founder administration and the paid-launch controls under F23. Beta may use skeletal billing or administration. Require verified payment lifecycle, a timed restore, incident and legal readiness, an end-to-end demonstration and separate founder go-live approval. |
| After demand or distribution evidence | F25–F32 have feature priority P1. F33–F40 have feature priority P2. A WordPress connector (F25) and Wix marketplace app (F33) have their own review and listing criteria. Priorities P1/P2 here describe features, whereas P1-01 and P2-01 are design and foundation task IDs. |

The MVP excludes native apps, an AI dependency, a full CRM, marketplace, accounting, staff scheduling and collection of payments for a merchant's services. Platform subscriptions are a separate paid-launch capability. Use organic acquisition initially. The provisional plans are Free, $9 Starter, $19 Growth and a later $79 Agency tier. The initial commercial milestones are one paying customer and then six active subscribers. The six-account estimate assumes a $15 average price, ₹90/USD, a 5% + $0.50 fee and ₹50 variable cost per subscriber. Recheck those assumptions before using the model to commit funds.

## Inputs and environment

The Master Blueprint v1.0 sets product scope, acceptance criteria and phase gates. The Codex Implementation Guide v1.0 proposes engineering contracts and task IDs. Both are drafts. The founder's instruction for this review authorizes analysis and planning only. The guide's sample prompts describe later work.

| Item inspected | Finding |
| --- | --- |
| Master Blueprint, sections 01–12 | DOCX archive and XML parts readable. Extracted 425 body paragraphs including table cells, 14 tables, header and footer. |
| Implementation Guide, sections 01–10 | DOCX archive and XML parts readable. Extracted 282 body paragraphs including table cells, 11 tables, header and footer. |
| Completeness check | Walked the Word body in document order and checked paragraph coverage against the XML. Each package passed its archive integrity check. Neither contained content-bearing image parts, embedded objects, external content links, comments or tracked revisions requiring a separate interpretation. |
| Workspace before planning | The designated SaaS Project folder was empty. Git reported no repository at or above it. There was no project-level instruction file, source, manifest, lockfile, migration, CI configuration or test suite to inherit. |
| Local tools | Apple silicon macOS, Git 2.47.0, Node.js 24.14.0, npm 11.9.0 and PostgreSQL client 17.11. Docker and the Supabase CLI were absent from the shell path. A client binary establishes neither database availability nor isolation. Runtime compatibility and the local database strategy belong to P1-01/P2-01. |

The [requirements and acceptance matrix](requirements-traceability.md) retains all 40 functional requirements, 13 pricing rules and 10 quality requirements. It records their planned task, release gate and evidence, including the future features. All product checks await execution.

## Proposed architecture

Use a **modular monolith** with Next.js, strict TypeScript, Tailwind and PostgreSQL. Evaluate Supabase Auth and Storage alongside PostgreSQL during design. One application serves all workspaces. Keep hosting, region, email, billing and tested dependency versions open until the relevant design and commercial decisions. A scheduled worker can run from the same codebase and drain a database outbox. A separate queue service would add cost before there is measured demand for it.

| Boundary | Responsibility and design constraint |
| --- | --- |
| Routes and shared UI | Marketing, demos, pricing, help and legal pages lead to signup, verification and onboarding. Owner routes cover dashboard, builder, preview, publish, leads, analytics, branding and billing. Public routes are `/q/[slug]` and `/embed/[publicId]`. Keep dashboard and admin assets off the widget's critical path. |
| Workspace and access | Resolve workspace from a verified session and current membership. Apply least-privilege grants, row-level security on exposed tables, membership checks on reads and writes, and matching workspace foreign keys. Restrict storage by tenant. Validate image content and size, clean up replaced logos, and allowlist theme fields. Keep privileged credentials server-side. Founder administration uses separate MFA and audited actions. |
| Template, builder and publication | Versioned fictional templates copy into tenant-owned drafts. Save with an expected revision and show conflicts or failed saves. Publish a validated immutable configuration and switch the form's active version in one transaction. Changing a draft has no live effect. Restore an earlier configuration by publishing a new version. Keep historical leads bound to the version and engine that produced their quote. |
| Pricing | A pure, schema-validated TypeScript module evaluates typed rules and returns the mode, currency, line items and final amount or bounds. The browser can preview and the server recomputes before accepting a lead. Use exact decimal arithmetic with half-up final rounding, explicit units and one form currency from USD, GBP, EUR or AUD. Reject invalid values and unknown references. Ignore hidden answers and reject cycles. Industry labels and rates live in configuration. |
| Public delivery | Serve only the active version's display-safe fields and permitted branding. Cache immutable published data by version. Refresh the active pointer on publish or archive so an old cache entry cannot keep an archived form live. Provide embed code, a titled responsive iframe and a direct link with installation help. Isolate the iframe from owner credentials. Allow framing for the public embed and restrict private pages. Validate source, origin and height bounds if resizing is needed. |
| Enquiry and email | Server validates the form, quote version, answers, contact, consent and request key. In one transaction, write the lead, immutable quote snapshot and uniquely keyed notification jobs. Scope idempotency to the operation and form, reject key reuse with different input, and return the prior success for an identical completed retry. A worker retries transient email failures independently, records exhausted attempts and exposes delivery status. Persist success before reporting receipt. |
| Sales, analytics and billing | Scope search, status, notes and exports to the workspace. Record separate, deduplicated views, estimates, leads and owner-marked wins. Document eligibility and denominator per conversion rate. Keep personal data out of analytics and logs. The billing adapter selects an approved plan server-side, verifies raw webhook signatures, deduplicates provider events and reconciles out-of-order updates. Inform owners about quotas, failed payments and grace. Preserve enquiries. |

**Storage and access paths.** Group `workspaces` and `memberships`, `forms` with `form_drafts` and `form_versions`, `templates` and `brand_assets`, `leads` with `quote_snapshots` and `lead_events`, and separate `analytics_events`, `notification_outbox`, `subscriptions`, `webhook_events` and `audit_events`. Use unique public IDs and slugs, unique provider event and request keys, and composite references that keep related rows in one workspace. Index membership lookups, tenant/date/status lists and pending retry times. Page tenant lists and batch due jobs. Measure latency and query plans on representative data before adding infrastructure.

**API design work for P1-01.** Specify input/output schemas, access rules, limits and failure responses for public templates, owner draft creation and revision-checked patching, atomic publish, public published-form retrieval, estimate and lead submission, scoped lead management and export, and checkout/webhook handling. Use a safe 404/410 for unavailable forms and a 409 conflict for stale writes. Specify price reconfirmation and retry behavior together. The public API must never expose draft rules, contact records or another workspace's private data. For grants and row policies, check the selected project's actual exposure settings. [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api) · [PostgreSQL row security in Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

**Quote record and privacy.** The accepted snapshot captures the published form version, pricing engine version, applicable answers, line items, currency, and total or bounds. Manual mode records the request without an automatic price. The public form discloses its estimate terms, currency, configured tax treatment and when the price will appear. Keep service-enquiry consent distinct from optional marketing consent. In P1-01, specify which answers can identify a person and how the approved retention/deletion policy handles them in snapshots, exports and restored backups. Price history must survive republishing, while personal data remains subject to D05.

**Proposed code layout and environments.** Use `app/` for routes, `src/features/` for product modules, `src/domain/pricing/` for the pure engine and fixtures, `src/server/` for access checks, transactions and provider adapters, and `src/components/` and `src/lib/` for shared UI and validation. Put reviewed migrations and fictional seeds in `supabase/` if selected. Keep unit, integration and E2E suites in `tests/`. Propose npm with one lockfile, Vitest for unit/integration tests, Playwright for browser regression and CI workflows under `.github/workflows/`. Local and CI use synthetic data, fake mail/billing and isolated databases. Staging uses a separate project and sandbox credentials. Production has separate restricted secrets and reviewed migrations. The choice and funding of hosted environments require approval.

## Development sequence and tracking

Every package below begins **Not started**, with the founder as accountable owner and approval pending. Completion and founder approval of the preceding package are dependencies for starting the next. At a phase boundary, also record the founder's phase decision against the Blueprint exit gate. These are the 22 original packages in order. The appendix preserves the full exit criteria.

| Phase | Task | Deliverable to review before proceeding |
| --- | --- | --- |
| 0 Research | P0-01 Research | A dated five-tool benchmark, comparable observations, access gaps and a product-gap hypothesis. See the approval request below. |
| 0 | P0-02 Demand | Founder-led interviews with 10–15 target owners/agencies. Seek five explicit willingness-to-pay commitments. Record objections and the offered price. |
| 0 | P0-03 Decisions | Record D01–D07, cost assumptions and employment/IP status. Resolve or assign a later decision date and gate for outstanding items with founder agreement. Founder reviews evidence and scope before design. |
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
| 4 | P4-04 Beta security | F23. Verify access, abuse, privacy notice, retention/deletion, backup preparation, monitoring and incident controls before collecting real data. |
| 5 Beta | P5-01 Founder beta | Recruit 5–10 businesses after the F23 gate. Observe actual setup and embedding. Targets are five publishing, three using it on their own sites and three willing to pay. |
| 5 | P5-02 Beta fixes | Reproduce blocking defects, fix and retest them, and compare onboarding and mobile results to the benchmark. Record observed outcomes and founder beta decision. |
| 6 Paid launch | P6-01 Billing | F21. Check eligibility, costs and D07. Exercise sandbox checkout, webhooks, entitlements, grace, cancellation and preservation of published forms and leads. |
| 6 | P6-02 Admin | F22. Demonstrate separate MFA, health views, bounded administrative actions and an audit trail. |
| 6 | P6-03 Launch | F23. Complete security/privacy/legal review, timed restore, end-to-end regression and staging migration rehearsal. Present rollback, smoke and incident plans. Founder authorizes go-live explicitly before production changes. Record smoke and recovery evidence for any approved release. |
| 7 Growth | P7-01 Organic distribution | Track organic activation and retention. Advance SEO demos, permission-based agency outreach and F25 after demand and directory review. Record listing evidence when granted. |
| 7 | P7-02 Future backlog | Prioritize individual F26–F40 increments only on evidence and separate approval. Review security, cost and distribution impact for each. |

The Blueprint cites 33–57 working days as an indicative earlier estimate. Recruitment, legal clearance and marketplace approval are external dependencies. Re-estimate after the design gate. For operations, budget at most ₹5,000 for prototype/validation and target ₹6,000 per month in early fixed costs. Price hosting, database, storage, backups, mail, monitoring and support at realistic usage. Paid-launch compliance and provider costs can exceed that target and require a budget decision. Review errors and the mail queue daily, costs weekly, and dependencies and backup checks monthly. Track qualified visits → signups → first publish → first real lead → paid, then active paid accounts, MRR, churn, support time, margins and lead-delivery health.

## Decision register and technical risks

All seven decisions are **open**. P0-03 should give each an owner, evidence, due gate and founder disposition. Phase 1 finalizes technical selections and resolves critical design risk. A deferred decision needs a named dependency so it cannot slip past real-data or commercial gates.

| ID | Decision and evidence needed | Latest relevant dependency |
| --- | --- | --- |
| D01 | Temporary InstantQuote name. Founder checks candidate name, trademark and domain and records clearance or a replacement. | Before a brand or domain commitment and commercial launch. |
| D02 | US/UK cleaning niche and provisional Free/$9/$19 plans, with $79 Agency later. Use comparable benchmarks, interview commitments and beta behavior. | Phase 0 scope, revisit in beta before paid pricing. |
| D03 | Founder establishes employment/IP clearance and ownership, recording a dated outcome and license obligations. | Phase 0 risk review and before any commercial commitment. |
| D04 | Approve the rule schema, order, precision and beta scope. R11 whole-volume tiers are conditional. Basic R12 visibility/applicability supports beta. Advanced dependency logic belongs to F28. | P1-02 fixtures before P3-01. |
| D05 | Choose hosting region, providers, retention periods, deletion/export procedures and cross-border safeguards. Obtain appropriate privacy and processor review. | Vendor/region selection in P1-01, F23 before real data, paid-launch review in P6-03. |
| D06 | Verify billing merchant eligibility, Indian tax/FEMA and remittance implications, fees and commercial terms with qualified reviewers/providers. | Feasibility and costs in design, verified before billing commitment or paid launch. |
| D07 | Define free form/usage limits, entitlements, notices and grace duration. Prove failed payment or quota exhaustion preserves leads and the published basic estimator during grace. | Provisional behavior before beta, approved thresholds and lifecycle tests in P6-01. |

| Risk or ambiguity | Proposed resolution and evidence |
| --- | --- |
| Two calculations can show the same total but different line items | Blueprint §07 puts the zero floor after the percentage discount in its sequence. Its R08 row and Guide §05 describe flooring at the fixed discount. In P1-02 agree the surcharge base, floor placement, intermediate precision and displayed line items. Add a case combining an excessive fixed discount, percentage discount and minimum. The published examples still have to return 167.40, 100.00 and 0.06. |
| A visitor submits just as an owner republishes | Blueprint §09 specifies 409 on a changed price. Guide §06 also mentions a stale version. Propose returning the original receipt for a completed retry and requiring reconfirmation on a new submission against any stale version. Decide the equal-price case and contact-before-price behavior in P1-01. Verify a price or breakdown is only returned at the stage promised to the visitor. |
| One tenant gains access through a less visible path | Use two workspaces across API, direct database calls, linked rows, storage paths, draft/public lookups and CSV. Prove denied reads reveal no private fields and denied writes leave the other workspace unchanged. Repeat on feature additions. |
| Publishing, retry or provider failure loses or duplicates data | Exercise concurrent draft saves, publish/archive during submit, duplicate clicks and worker retries after timeouts. Check stored row counts, immutable versions and actual provider status. Distinguish a saved enquiry from an email delivery confirmation. |
| Widget weight, mobile behavior or platform restrictions prevent installation | Agree in design which resources count toward the compressed widget budget, including iframe application code. Measure transferred JS, mobile computation and p95 API latency separately. Test supported plans on actual sites and verify visible direct-link instructions when embedding is restricted. |
| A low-cost provider cannot meet the recovery target | Compare recurring and variable cost, region, backup/export support, storage recovery and operational effort in P1-01. Restore the selected stack into isolation and measure RPO ≤24h and RTO ≤8h before paid launch. |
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

**Proposed tracking files.** Use this plan's sequence as the starting register. A future `docs/progress.md` entry should contain task ID, requirements, owner, dependencies, acceptance criteria, status, actual changes, commands and results, manual evidence, outstanding checks, rollback, implications and next task. Use the guide's states **Not started / In progress / Blocked / Done** and record founder approval separately with date and scope. The first entry would be P0-01, awaiting authorization. Keep phase sign-offs separate from task state.

Use `docs/decisions/` for dated decision records. Each record should name the applicable D/F/R/N IDs, context, alternatives, trade-offs, cost and security impact, proposed choice, status, owner, approval date, evidence and superseded decision, if any. The first architectural record should compare the proposed monolith, managed services, region and recovery costs under P1-01. Keep D01–D07 as the founder's decision IDs. Store sensitive supporting documents privately and reference a dated outcome in the project log.

**Verification and handoff.** The appendix assigns planned evidence to every requirement and preserves T01–T09 and PR-01–PR-06. For future code tasks, propose `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:integration`, `npm run build` and `npm run test:e2e`. P2-01 must define and verify those scripts first. For each subsequent task keep exact commands and outputs, version/commit, environment, fixtures, manual steps, failures and redacted evidence. Before a release, review code, security, test coverage, cost and rollback, demonstrate acceptance, and record the founder's decision. Document any exception to a failed gate before proceeding.

## First task for approval

**P0-01 Research** asks whether existing tools already let a small operator publish an accurate estimate quickly and where their workflow breaks down. Compare **PriceAnvil, QuoteKit, ConvertCalculator, Cost Calculator Builder and ResponsiBid** using one fictional cleaning business and the same fields, quantities, add-on, surcharge and discount. The Blueprint's $167.40 reference result provides a check wherever the tool supports the equivalent rule combination.

Record each tool's date, source, access level, signup experience, setup time, supported rule combination, expected and observed total, hosted publishing, embed and fallback, mobile experience, lead delivery, usage limits and paid tier. Distinguish observed results from vendor claims. Use a controlled demo if available. Record an access limitation wherever observation would require a purchase, real enquiry or otherwise unavailable access.

**Return for approval** with the scenario, five completed comparison entries, linked evidence or a specific evidence gap for each field, and one gap hypothesis to test in interviews. Approval requested now covers this research package only. P0-02 interviews, any prototype and application development each require their own authorization.
