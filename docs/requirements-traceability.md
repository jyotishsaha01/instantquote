# InstantQuote requirements and acceptance traceability

**Legacy traceability and live evidence · 28 November 2026.** The [v2.2 resource index](../resources/README.md) points to the current product requirements. The Master Blueprint v1.0 supplies the original functional criteria (§§04–06), rule behavior (§07), quality targets (§10) and phase exits (§11). The Implementation Guide v1.0 supplies work packages (§§07–08), suites (§09) and pricing fixtures (§05). Source columns preserve the original wording. Work and verification columns describe proposed checks. The [v1.1 scope amendment](../resources/archive/v1/scope-amendment-v1.1.md) adds F41–F47.

**Reading the gates.** B means required for beta, L means required for paid launch, and B+L applies at both gates. P1 and P2 in F25–F40 are historical feature priorities. The amended release map below supersedes their original scheduling. Those labels have a different meaning from Phase 1 Design and Phase 2 Foundation. Beta criteria continue to apply to paid releases. Each growth increment requires customer demand or distribution evidence and founder approval.

**Initial tracking state for every row.** Status = **Not started**. Actual evidence = **none**. Blocker = **none recorded**. Founder approval = **pending**. D04 and other named decisions are dependencies; an unapproved future item stays in the backlog. The founder owns scope and sign-off. Only the task explicitly approved can enter In progress.

**Recording a result.** Preserve the source columns. At handoff, record each acceptance clause under its requirement and task in the evidence register below. Attach the exact command and result or a dated manual observation, actual evidence path, environment and version. Record unrun checks and blockers. Update status using Not started / In progress / Blocked / Done and record owner approval separately. Include negative cases and keep artifacts free of real personal data, tokens and credentials. Proposed path convention: `docs/evidence/<task>/<requirement-or-suite>/` or an immutable CI artifact referenced there.

## Functional requirements

### Foundation

| ID / gate or priority | Source requirement or capability | Source acceptance criteria or trigger | Planned task and suite | Planned evidence |
| --- | --- | --- | --- | --- |
| F01 / B | Auth: register, verify, login, logout and reset password. | Verified owner can log in; invalid/expired token rejected; rate limits and session revocation tested. | P2-02 · T01 | Exercise verify, login, reset and logout with a fake mailbox, then check expiry, revocation and throttling. |
| F02 / B | Business profile: company, locale, contact, currency, timezone. | Owner can create/edit workspace; required fields validated; changes persist. | P2-02 · T01 | Create and edit a workspace, reject missing/invalid settings, then reload and check persisted locale, currency and timezone. |
| F03 / B | Tenant isolation: every private object belongs to a workspace. | Two-account negative tests reject cross-tenant reads/writes, storage and ID tampering. | P2-02, P4-03 · T01/T07 | Use two workspaces across API, direct client, inserts and updates, composite references, logo paths and CSV exports. A public ID reveals only its published projection. |
| F04 / B | Logo upload; image only, constrained type/size. | Valid logo displays; unsafe/oversized files rejected; old asset cleanup tested. | P2-03 · T02 | Upload a valid logo, reject unsafe type, mismatched contents and excessive size. Verify replacement cleanup preserves assets still needed by published versions. |
| F05 / B | Brand colours, button text, basic layout, logo and business name. | Preview and live version match; contrast validated; arbitrary HTML/CSS not allowed. | P2-03, P3-03 · T02 | Compare permitted branding in preview and publication. Check contrast and rejection of raw markup and styling. |
| F06 / B | Template library: cleaning, car detailing, pressure washing. | Each template editable, duplicable and publishable with seeded sample rules. | P3-02, P3-03 · T03 | Copy, edit, duplicate and publish a fictional form for each of the three templates. Check seed versions and other workspaces remain intact. |
| F07 / B | No-code fields: label, order, required, quantity, choice, multi-select, text, contact. | Owner adds/removes/reorders fields; invalid dependencies rejected; form keyboard usable. | P3-02 · T03 | Add, reorder and remove each supported field with a keyboard. Check missing references, labels, required flags and order after reload. |
| F08 / B | Generic deterministic pricing engine (R01–R13). | Same inputs/version produce same total; golden tests pass; server rechecks submit. | P3-01, P4-02 · T03 | Run applicable R01–R13 and PR-01–06 in the shared engine. Compare owner preview, public estimates and authoritative submission for one version. |
| F09 / B | Live preview, desktop/mobile views and sample calculation. | Changes update preview without affecting live form; expected totals displayed. | P3-02 · T03 | Edit an unpublished draft, compare desktop/mobile previews and sample totals, then open the previous public version. |
| F10 / B | Currency per form: USD, GBP, EUR, AUD initially. | Amounts formatted and rounded by currency; no FX conversion or mixed currency. | P3-01 · T03 | Run the currency fixtures for USD, GBP, EUR and AUD. Verify locale formatting, minor-unit integrity and rejection of mixed currencies. |
| F11 / B | Autosave draft changes with revision protection. | Refresh restores saved work; failed save visible; concurrent edit cannot silently overwrite. | P3-02 · T03 | Interrupt a save, refresh a saved draft, then edit from two tabs and verify a visible conflict after the stale revision returns 409. |
| F12 / B | Validate configuration, inputs and pricing before publishing. | Invalid references, negatives, missing required values, overflow and invalid percentages blocked. | P3-01, P3-03 · T03 | Reject each malformed configuration class at publish, including references, percentages, bad bounds, overflow and missing fields. Exercise required input validation at estimate/submit. |

### Publication and sales

| ID / gate or priority | Source requirement or capability | Source acceptance criteria or trigger | Planned task and suite | Planned evidence |
| --- | --- | --- | --- | --- |
| F13 / B | Minimum service charge, configured per form. | Minimum applies in defined calculation order; tested above/below boundary. | P3-01 · T03 | Compare totals just below, at and above the minimum after discounts. Record exact line items for PR-02. |
| F14 / B | Exact estimate, bounded range, or manual quote mode. | Range lower ≤ upper; manual mode hides automatic price; no guaranteed booking. | P3-01, P4-01 · T03 | Exercise exact, valid range, reversed range and manual. Check terms and confirmation in each mode. |
| F15 / B | Publish immutable version; rollback and archive. | Old leads preserve version and price; publish atomic; draft never public; rollback tested. | P3-03, P4-02 · T03 | Check publish transaction failure, rollback as a new version and archive fallback. Verify a saved lead and snapshot retain prior configuration and amounts. |
| F16 / B | Hosted responsive quote page with stable unique slug. | Works without owner site or end-user login; unpublished/archived page safe fallback. | P4-01 · T04 | Open a hosted slug anonymously at mobile width, publish a revision, then check slug stability and safe unpublished/archived responses. |
| F17 / B | Generate iframe code; support responsive sizing and direct-link fallback. | Test embedding on WordPress and Wix and custom HTML; blocked embed shows instructions. | P4-01 · T04 | Embed on supported WordPress, Wix and custom HTML pages. Record plan, browser, install time, responsive height, published update and direct-link fallback. |
| F18 / B | Lead submission with contact, answers, estimate snapshot and consent. | Server recomputes; stale prices prompt reconfirmation; duplicate retries create one lead. | P4-02 · T04 | Exercise stale quote/reconfirmation, forged client total and simultaneous retries with one key. Verify one lead, snapshot and outbox event set after commit. |
| F19 / B | Email owner notification and confirmation to requester where configured. | Persist lead first; retry failure independently; notification status visible. | P4-02 · T05/T08 | With a fake provider, fail first delivery, retry the saved event, verify owner-visible status and send requester confirmation only when enabled. |
| F20 / B | Lead list, search, detail, status, notes and export of own records. | Owner manages leads from own workspace; export scoped; no other tenant data. | P4-03 · T05/T01 | Search, open, update and export fictional leads. Compare workspace-scoped CSV to source rows and check denial for a different workspace. |
| F21 / L | Subscription checkout, billing status and plan enforcement. | Verified idempotent webhooks; trial/free/active/past-due/cancelled tested; grace policy documented. | P6-01 · T06 | Use sandbox checkout and replay failed-signature, duplicate and out-of-order events. Exercise each billing state, limits and the approved D07 grace/lead policy. |
| F22 / L | Founder admin: account health, plan, audit and abuse actions. | Separate admin MFA; no unrestricted silent impersonation; privileged actions logged. | P6-02 · T06 | Require separate admin MFA, deny ordinary members, and inspect redacted audit events for account, plan and abuse actions. |
| F23 / B+L | Security, privacy, backup, deletion and restore controls. | Beta before real data; paid launch review and restore drill passed; see section 10. | P4-04, P6-03 · T07/T08 | Before real beta data, verify notice, retention, export, deletion, access, backups and incident handling. Before paid release attach timed restore, security and legal reviews. |
| F24 / B | Basic analytics: views, estimates, leads and owner-marked wins. | Event definition/dedup tested; no PII in analytics; conversion denominator explicit. | P4-03 · T05 | Replay views, estimates, leads and owner-marked wins. Reconcile deduped counts/denominator against fictional events and inspect payloads for personal data. |

### Original backlog with amended assignments

| ID / gate or priority | Source requirement or capability | Source acceptance criteria or trigger | Planned task and suite | Planned evidence |
| --- | --- | --- | --- | --- |
| F25 / P1 | WordPress connector | Review directory rules; approved listing, compatible embed, consent for credits. | P6-07 / V1.0 · manual + embed regression | Record demand or channel evidence, dated directory-rule review, package compatibility and consent for credits. Attach the listing approval when obtained. |
| F26 / P1 | QR code | Correct hosted link; downloadable; no tracking without notice. | P6-05 / V1.0 · download and scan | Download the QR code and scan it on two devices. Compare destination with the current hosted link and verify tracking disclosure if applicable. |
| F27 / P1 | PDF quote | Branded, immutable estimate snapshot; accessible text. | P5-04 / V0.3 · document regression | Generate the branded PDF from an old immutable snapshot after republishing. Compare amounts and check readable selectable text and accessibility. |
| F28 / P1 | Advanced conditional logic | No cyclic dependency; hidden fields ignored in price. | P7-04 / V1.1 · pricing regression | Run advanced dependency fixtures with hidden, nested, missing and cyclic references. Compare preview and server totals. |
| F29 / P1 | Automated follow-ups | Consent/legal basis, suppression, unsubscribe; stop on won/lost. | P6-04 / V1.0 · delivery simulation | Test recorded consent/legal basis, suppression, unsubscribe and automatic stop on won/lost with a fake mail provider. |
| F30 / P1 | Service-area / postcode validation | Owner-defined coverage; clear unsupported-area fallback. | P6-06 / V1.0 · coverage cases | Check owner-defined supported and unsupported postcodes, including boundary and invalid input. Review the unsupported-area message. |
| F31 / P1 | Agency accounts | Separate client workspaces and roles; isolated billing scope. | P7-03 / V1.1 · workspace isolation | Exercise an agency with two clients, role limits and independent billing scope. Check access and invoicing across accounts. |
| F32 / P1 | Custom email templates | Escaped substitutions, preview and safe sender settings. | P6-04 / V1.0 · template regression | Preview and render escaped sample variables, reject unsafe sender settings and inspect sandbox email output. |
| F33 / P2 | Wix marketplace app | Platform requirements, review and approved listing. | P7-02 / V2.0 · marketplace evidence | Review Wix requirements, run an installation on a supported plan and attach external review and listing approval when obtained. |
| F34 / P2 | Custom domains | Verified ownership, TLS and routing isolation. | P7-02 / V2.0 · domain verification | Validate ownership challenge, TLS and host-to-workspace routing, including a claim for a domain already assigned. |
| F35 / P2 | Multilingual forms | Owner translations; localized validation and formatting. | P7-02 / V2.0 · localization cases | Publish owner translations and inspect fallback, localized validation and currency/date formatting per supported locale. |
| F36 / P2 | CRM / webhooks | Signed events, retry, idempotency and delivery logs. | P7-02 / V2.0 · webhook delivery | Verify signatures with a test receiver, exercise retries and duplicate processing, and inspect redacted delivery logs. |
| F37 / P2 | Calendar integration | Timezone and availability conflicts handled. | P7-02 / V2.0 · availability cases | Exercise conflicting availability and timezone/DST boundaries in a sandbox calendar, using the approved reservation semantics. |
| F38 / P2 | Conversion experiments | Controlled allocation, sample size, meaningful metrics. | P7-02 / V2.0 · experiment review | Check stable allocation, metric definition and analysis against an approved sample-size plan with a synthetic cohort. |
| F39 / P2 | End-customer deposits | Separate legal/payment review; merchant receives own funds. | P7-02 / V2.0 · payment review | Obtain separate legal/provider approval, then use provider sandbox records to verify that the designated merchant receives its own deposit. |
| F40 / P2 | Advanced white-label | Agency branding, domain and permission controls. | P7-02 / V2.0 · white-label regression | Exercise permitted branding and verified domain changes by agency role. Test that another client cannot change or display those settings. |

### Added requirements

| ID and target | Requirement and acceptance criteria | Task and suites | Positive test | Negative test | Regression test |
| --- | --- | --- | --- | --- | --- |
| F41 · V0.2 | Popup embed. An explicit accessible trigger opens the published form. Escape and close restore focus. Provide a working direct-link fallback when embedding is unavailable. | P4-05 · T04/T07 | Navigate open, complete and close by keyboard and touch at 320px and desktop widths. | Exercise a blocked iframe and rejected messages from a wrong origin, with a usable direct link. | Compare pricing, styles, lead idempotency and current-version behavior in hosted, inline and popup modes. Check widget budget. |
| F42 · V0.3 | Quotation management. An owner can list, issue and revise a quotation from a lead. Issued versions retain their amount, terms, currency, engine version and status history. Superseding a version adds a revision. | P5-03 · T03/T05/T07 | Issue and revise a quote and view both original and revised versions in order. | Deny cross-workspace reads and writes and attempts to overwrite an issued version. Retry a concurrent issue and assert one effective transition. | Republish the source form and change branding. Historical quotation and F18 lead snapshot stay intact, subject to approved privacy retention. |
| F43 · V0.3 | Share individual quotations using recipient links scoped to one issued revision with expiry and revocation. Expose only the authorized customer view. | P5-03 · T04/T07 | Open a valid shared link in a signed-out browser and see the intended quote. | Reject expired, revoked, altered and wrong-revision tokens. Verify secrets do not enter logs, analytics or referrer data. | The public F16 form and F26 QR remain usable, and old links cannot gain access to a newly issued revision. |
| F44 · V0.3 | Digital acceptance requires an explicit customer action on a valid issued revision. Record server timestamp, accepted terms/revision and approved attribution evidence. Owner sees an audit trail and retries have one effect. | P5-05 · T04/T05/T07 | Review and accept a fictional quote, reload its status and inspect the dated audit entry. | Deny expired, revoked, superseded and tampered requests. Race two accepts and verify one effective acceptance. | Issue a replacement and confirm old evidence remains bound to the accepted revision and F24 owner-marked wins remain independent. |
| F45 · V0.3 | Booking request and manual confirmation. A customer can request a booking; only an authorized owner can confirm or decline. Show pending and final statuses accurately and retain a dated history. | P5-06 · T04/T05/T07 | Request from an eligible quote, see pending, then verify owner confirmation and configured notification. | Verify duplicate requests, invalid state transitions and a wrong-workspace confirmation cannot change status. | Save/accept a quote without changing booking status. Verify the F14 experience promises no appointment before an owner confirms. |
| F46 · V0.3 | Conversion analytics extend F24 with issued quote, accepted quote, booking request and confirmed booking events. Label denominators and definitions. Deduplicate event retries and exclude customer identifiers from analytics output. | P5-07 · T05/T07 | Reconcile the expanded funnel against a seeded dataset with known counts and denominators. | Retry events, mix workspaces and check that cross-tenant counts and personal fields are absent. | Verify views, estimates, leads and owner-marked wins still reconcile independently of acceptance and bookings. |
| F47 · V1.1 | Expand the editable template catalog with at least one founder-selected industry template built from existing fields and rules. Version the seed and support copy, edit, preview and publish. | P7-05 · T02/T03/T04 | Create a form from the new versioned seed and customize, preview and publish it. | Reject an invalid rule seed before release and verify edits to a tenant copy cannot alter catalog or other tenant data. | Re-run all three F06 template flows and compare pre-existing quotes and published forms after the catalog update. |

### Release coverage

| Target | Functional requirements |
| --- | --- |
| V0.1 | F04–F06, F08–F10, F12–F14 |
| V0.2 | F01–F03, F07, F11, F15–F20, F41 |
| V0.3 | F24 baseline begins in Phase 4. F27, F42–F46 complete the new workflow. F23 gates real data. |
| V1.0 | F21–F23, F25–F26, F29–F30, F32 |
| V1.1 | F28, F31, F47 |
| V2.0 | F33–F40, with conversion experiments conditional. |

Isolation, accuracy, privacy, accessibility, reliability and all other N01–N10 criteria apply at the earliest relevant implementation stage, including V0.1 where measurable. R01–R13 retain the D04 scope decision. The original phase exits below remain source minimums. Added dependencies are the V0.2 popup before MVP handoff, the V0.3 workflow and F23 gate before real beta use, and commercial features plus full production readiness before V1.0.

## Pricing rules

Each rule maps to F08 and N01. P1-02 specifies rule semantics and expected line items. P3-01 implements applicable rules, and P4-02 checks the authoritative submission path. T03 covers the engine. A fixture label below identifies the source minimum set or a proposed extension. D04 determines R11 applicability and the boundary between basic R12 behavior and advanced F28.

| Rule | Source behavior | Planned gate | T03 fixtures | Planned evidence |
| --- | --- | --- | --- | --- |
| R01 Fixed | Add a configured base amount. | B | PR-01 | Apply the configured base once. Repeat the same version and answers and compare every line item. |
| R02 Quantity | Validated nonnegative quantity × unit rate. | B | PR-01/06 | Use zero, a fractional quantity, the limit and a negative quantity. Verify validated quantity × unit rate exactly. |
| R03 Hourly | Duration × hourly rate; explicit unit and increment. | B | Additional unit fixtures | Test equivalent explicit durations only under supported units, enforce increments, and multiply valid duration by the hourly rate. |
| R04 Area | Area × unit rate; explicit unit, no implicit conversion. | B | Additional unit fixtures | Compute an area charge in the declared unit. Check that incompatible or missing units cannot produce an implicit conversion. |
| R05 Option | Selected option contributes its fixed price or rate. | B | PR-04 + option fixtures | Exercise fixed-price and rate-bearing choices. Reject unknown values and ignore hidden choices. |
| R06 Add-on | Sum selected additional service amounts once. | B | PR-01/04 | Apply several eligible add-ons, count each once, reject duplicate selections and exclude hidden items. |
| R07 Surcharge | Apply percentage to defined subtotal, not recursively. | B | PR-01/03 | Verify the approved subtotal, one percentage application and exact unrounded fractional intermediate. Include a nonrecursive multiple-line case. |
| R08 Fixed discount | Subtract configured amount; floor total at zero. | B | PR-02 + discount fixtures | Exercise a fixed discount below, equal to and greater than subtotal with a percentage discount present. Assert intermediate values against D04. |
| R09 Percentage discount | Apply to post-surcharge subtotal after fixed discount. | B | PR-01 + discount fixtures | Combine surcharge, fixed and percentage discount, then assert the approved base and final total. |
| R10 Minimum | Apply minimum after discounts; clearly disclose policy. | B | PR-01/02 | Show the disclosed minimum on test forms and exercise just below, at and above it after discounts. |
| R11 Tiered | Select applicable quantity band; MVP uses whole-volume pricing if enabled. | B, subject to D04 | PR-05 | If enabled, exercise sorted whole-volume bands at exact boundaries and reject overlaps. If deferred, record the D04 decision, gate and publish constraint. |
| R12 Conditional | Basic dependencies determine visible/applicable fields; no cycles. Advanced logic F28. | B basic / P1 advanced | PR-04/06 | Check basic visible/hidden dependencies, stale hidden answers, dangling references and cycles. Regress F28 separately if advanced rules are approved. |
| R13 Range | Compute configured low/high bounds or route to manual quote. | B | PR-05 | Run exact, equal-bound, reversed-bound and manual cases. Check that manual responses expose no numeric amount. |

The Blueprint’s calculation contract places the nonnegative floor after the percentage discount. R08 and the Guide describe flooring at the fixed discount. P1-02 must record D04’s approved intermediate line items, percentage bases and rounding, including an over-discount case, before P3-01. Half-up rounding at the final total is specified in both sources.

## Quality requirements

| ID | Source requirement and verification | Planned tasks, gates and suites | Planned evidence |
| --- | --- | --- | --- |
| N01 Accuracy | 100% golden rule tests pass; exact deterministic minor-unit totals; server rejects tampered values. | P1-02, P3-01, P4-02 · B/L · T03 | Run every applicable golden case in all four currencies and compare browser/server results and persisted snapshots. Record fixture applicability. |
| N02 Performance | Public quote interaction target <200 ms local computation; widget target <100 KB compressed JS excluding logos; measure mobile network and p95 API latency under representative load. | P4-01, P4-02 · B/L · T04 | Record compressed widget JS bytes, local calculation timing and p95 API latency with device, mobile network profile, traffic mix and sample size. |
| N03 Accessibility | WCAG 2.2 AA target: labels, error focus, keyboard, contrast, screen-reader review, 320px viewport; automated and manual checks. | P2-03, P3-02, P4-01, P5-02 · B/L · T04 | Combine an accessible-name/contrast scan, keyboard and error-focus journeys, manual screen-reader review and 320px layouts. Retest fixes. |
| N04 Isolation | Zero successful cross-tenant access in API/RLS/storage tests; owner/admin roles enforced server-side. | P2-02, P4-03, P6-02 · B/L · T01/T07 | Verify default-deny RLS, storage and owner/admin API checks from two tenants across reads, writes and exports. Record zero successful unauthorized operations. |
| N05 Reliability | 99.9% monthly uptime target after production; monitor errors and lead delivery; preserve lead on email failure. | P4-02, P4-04, P6-03 · B/L and production · T08 | Fail fake mail after lead commit and inspect retries and alerts. Review uptime monitoring before launch and report measured monthly availability after go-live. |
| N06 Recovery | Daily backups target, RPO ≤24h, RTO ≤8h proposed; complete restore drill with selected provider. | P4-04, P6-03 · B/L · T08 | Document backup schedule before real data. Restore into an isolated destination, measure actual recovery point and time, and reconcile restored records before launch. |
| N07 Abuse | Rate-limit public endpoints; bot protection, request caps, input/output escaping, CSP, safe uploads, secrets rotation. | P2-03, P4-04, P6-03 · B/L · T07 | Exercise rate limits, bot controls, request-size caps, safe uploads, escaping, route-specific CSP and secret rotation in isolated environments. |
| N08 Privacy | Minimize contact data; separate marketing opt-in; documented retention, export/delete, processor agreements, cross-border review. | P4-04, P6-03 · B/L · T07 | Exercise separate opt-in, export and deletion against synthetic records. Obtain notice, retention, processor and applicable transfer reviews before relevant data use. |
| N09 Code quality | Strict TypeScript, lint, pinned dependencies, CI tests, migrations, structured logs without personal data. | P2-01 onwards, P6-03 · B/L · T09 | Archive a clean CI run, lockfile, dependency scan and migration checks. Review structured logs for secrets and personal data. |
| N10 Compatibility | Latest major Chrome, Safari, Firefox and Edge; iOS/Android mobile browsers; WordPress/Wix embed tests and fallback. | P4-01, P5-02 · B/L · T04 | Date the desktop/mobile browser matrix, identify actual embed platforms/plans, check fallback, and retain evidence from supported environments. |

## Verification suites

The Guide’s suite mapping and minimum evidence appear below. Cross-references in individual rows extend those suites when a check spans work packages. F25–F47 use the targeted checks in their rows. Extend T04, T05, T06 and T07 where indicated below.

| Test suite / mapping | Minimum release evidence |
| --- | --- |
| T01 Auth / F01–03, N04 | Verify/reset/session expiry; membership, unauthorized tenant reads/writes, storage and export denial. |
| T02 Brand / F04–05 | Reject unsafe/oversize image; correct preview, publish and accessible contrast. |
| T03 Engine / F06–15, R01–13, N01 | All applicable golden fixtures, invalid inputs, currency, stale revision, rollback, immutable quote. |
| T04 Public / F16–18, N02/03/10 | Hosted and iframe journeys at 320px+, keyboard and screen-reader checks; archived form; price mismatch; duplicate submit. |
| T05 Sales / F19–20/24 | Lead saved despite mail failure; retry; own export; analytics dedupe and correct denominator. |
| T06 Billing/admin / F21–22 | Invalid webhook signature, duplicate/out-of-order events, past-due grace, cancelled, MFA and audit. |
| T07 Security / F23, N04/07/08 | Rate limits, abuse, CSP, escaping, secrets scan, retention, deletion and incident response. |
| T08 Reliability / N05/06 | Monitoring and notification alerts; daily backup target; verified restore RPO ≤24h, RTO ≤8h. |
| T09 CI / N09 | Clean install, lint, typecheck, unit/integration, build and E2E evidence; lockfile and dependency scan. |

## Golden pricing fixtures

| Case | Expected result |
| --- | --- |
| PR-01 baseline | USD 50 + 3 × 25 + 30 = 155; +20% = 186; −10% = 167.40; min 100 has no effect. |
| PR-02 minimum / discount | Base 60 − fixed 80 floors to 0; min 100 → 100.00. |
| PR-03 rounding | 1 × 0.05 plus 10% = 0.055 → 0.06 (half-up). |
| PR-04 option / visibility | Duplicate selection rejected; hidden option contributes zero. |
| PR-05 tier / range | Test exact band boundaries if enabled; lower > upper invalid; manual returns no price. |
| PR-06 invalid config/input | Reject cycles, missing fields, negative quantity, overflow and tampered totals. |

Run applicable fixtures for USD, GBP, EUR and AUD, with explicit expected minor units and currency formatting. Retain version, canonical input and expected/actual line items, total or bounds. For P3-01, the pure engine verifies the calculation. For P4-02, the server checks submitted values and persists the accepted version and snapshot. The proposed additional checks under R01–R13 cover rules beyond the six minimum fixtures.

## Phase exits

All eight gates await founder approval. After each authorized task, attach its evidence and obtain approval before starting another. At phase exit, the founder reviews the demo, evidence and decisions; a documented exception to a failed gate requires founder action.

| Phase | Deliverables and sequencing | Exit gate (all required) |
| --- | --- | --- |
| 0 Research | Benchmark 5 tools, customer interviews, requirements and cost/IP review. | Record evidence and gap hypothesis; founder approves scope; seek five WTP commitments before major spend. |
| 1 Design | UX flows, data model, threat model, API schema, pricing spec; choose region and vendors. | Approved wireframes, schema, calculation fixtures, architecture and budget; no unresolved critical risk. |
| 2 Foundation | Repo, CI, environments, auth, workspace, branding (F01–F05). | Two-tenant isolation test, signup/logout/reset, logo and profile tests pass. |
| 3 Builder | Templates, dynamic fields, pricing, preview, validation, drafts/versions (F06–F15). | Golden rule fixtures pass; nontechnical template flow usable; stale/version tests pass. |
| 4 Integration | Public form, embed, leads, email, dashboard and analytics (F16–F20/F24). | Real browser embed on supported sites, lead persistence, retries, mobile and privacy checks. |
| 5 Beta | 5–10 businesses, guided feedback, usability and demand metrics. | Proposed: 5 publish, 3 use on own site, 3 willing to pay; fix all blocking issues; no real data before F23. |
| 6 Paid launch | Billing/admin, compliance, production, backups, support (F21–F23). | Test payment lifecycle, restore, incident checklist, complete e2e; founder explicit go-live approval. |
| 7 Growth | SEO, WordPress connector, agencies, retention; Wix later. | Track organic channel performance; only increase spend after repeatable paid conversions. |

**Cross-phase usability and budget.** Measure first template-based publication in ≤5 minutes and installation on a supported site in ≤2 minutes. P0-01 establishes a benchmark, P4-01 records an installation, and P5-01/P5-02 record novice performance and retests. Review costs at each release against the INR 5,000 prototype/validation cap and INR 6,000 early monthly fixed-cost target. The founder records any additional approval required. Commercial readiness, legal review and marketplace listings require actual external evidence at their respective gates.

## Evidence and approval register

The shared initial state above applies until a dated entry supersedes it. Use one row per acceptance clause and attempt where a requirement has multiple checks. Link the relevant entry from the task’s progress report. Record founder approval as a dated decision with scope, separately from the engineering result.

| Requirement / source clause | Task / gate | Status | Test or manual check and actual evidence | Blocker / open issue | Founder approval |
| --- | --- | --- | --- | --- | --- |
| M05-R03 / F03 · Membership roles | P2-02A · TC-M05-R03-01/02 | Done for P2-02A | 28 Nov 2026. Passed owner, admin and member role checks, read-only settings, and denial of client-supplied roles, editable Auth metadata and direct membership writes. The same session can hold different roles in different workspaces. | Invitations and owner-managed membership changes are a separate task. | Local task approved. Review pending. |
| M20-R01 / F03, F23 / N04 / PESR-008 QE10 · Tenant isolation | P2-02A · TC-M20-R01-01 | Verified for current rows and assets | 28 Nov 2026. Passed cross-tenant read and write denial via app API, Supabase REST, SQL and Storage in both directions. Membership removal cuts off later reads in an existing session. Only the current logo can be downloaded, and users cannot issue signed logo URLs. | Repeat isolation checks and add composite tenant foreign keys for future workspace-owned child tables. | Local task approved. Review pending. |
| M20-R02 / F01, F23 / PESR-008 QE10 · Secure input and sessions | P2-02A · targeted security regression | Partial | 28 Nov 2026. Passed verified-session, same-origin, input validation and safe image checks. A downgrade blocks later writes in the same session. The logo write rechecks the role and previous object path in PostgreSQL. | Broader CSP, rate limiting and dependency checks need separate acceptance evidence. PESR-009 FS10 retains its recorded approval status. | Local task approved. Review pending. |

P2-02A evidence is in [foundation.integration.mjs](../tests/foundation.integration.mjs). See the [progress entry](progress.md#p2-02a--workspace-role-enforcement-and-tenant-security) for the executed command and results.

| Requirement / source clause | Task / test IDs | Status | Actual evidence | Remaining scope |
| --- | --- | --- | --- | --- |
| M05-R03 / F03 · Membership lifecycle | P2-02B · TC-M05-R03-03–06 | Verified locally | Owner-only roster and writes, admin and member invites, one-use acceptance with verified email, role changes, removed access and concurrent last-owner protection. | Production invite email delivery. |
| M20-R01 / F03, F23 / N04 / PESR-008 QE10 · Tenant isolation | P2-02B · TC-M20-R01-02 and TC-M05-R03-05 | Verified for current rows | Cross-workspace invite and member actions denied through the app and scoped RPCs. Invitation rows have RLS with no direct client grants. Removing a membership blocks subsequent access from the same session. | Repeat coverage as persistent quote and lead data are added. |
| M20-R02 / F01, F23 / PESR-008 QE10 · Secure input and sessions | P2-02B · TC-M05-R03-03/04, TC-M20-R01-02 | Partial | Verified same-origin and payload checks, per-recipient throttling, token hashing, expiry, rotation, revocation and replay denial. Chrome completed the sign-in and acceptance UI. | Broader application security criteria remain tracked under M20-R02. |
| M05-R02 / F02 · PESR-014 GM04/GM05/GM06/GM30/GM31/GM34 · Workspace time zones | TC-GM04-01, TC-GM05-01/02, TC-GM31-01, TC-M10-R03-02 | Verified for workspace time zone selection and current timestamp displays | Country filters IANA options, and mobile onboarding can override the browser suggestion. Saved zones survive refresh. The API and database reject invalid or unauthorized changes. Tests pass for UTC day rollover, DST gaps and folds, and immutable publication timestamps. | Invoice issuance and the other regional onboarding defaults remain open. |
| M15-R01 / F19 · PESR-010 EA02/EA04/EA06–EA08 · Enquiry email delivery | P4-02 · TC-M15-R01-01/02, TC-EA04-01/02, TC-M20-R01-06 | Verified for local enquiry alerts | Duplicate submissions and concurrent workers produce one captured workspace alert. A lost response reconciles the existing capture. Backoff and terminal failures leave the enquiry available. The inbox shows the delivery status, and cross-workspace reads and direct queue mutation are denied. | Production sender eligibility, provider events, quotas and suppression are pending. |

See [integration tests](../tests/foundation.integration.mjs), [timestamp unit tests](../tests/workspace-timestamps.test.ts) and the [P2-02B progress entry](progress.md#p2-02b--workspace-invitations-and-owner-managed-role-changes).
