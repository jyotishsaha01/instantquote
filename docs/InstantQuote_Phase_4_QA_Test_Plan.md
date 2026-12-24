# InstantQuote — Phase 4 QA Test Plan

**Document revision:** 1.1 | **Date:** 12 December 2026 | **State:** Planned, not executed  
**Scope:** Phase 4.1–4.16; 381 local acceptance requirements; binding design contract §22  
**Development branch:** `milestone-2/foundation` | **Recorded implementation baseline:** Phase 4.12, commit `24c5da5` (STATUS.md read on creation); 4.13–4.15 require implementation readiness; 4.16 is the integrated verification gate.  
**Purpose:** One consolidated QA plan; no new product scope, no execution results, no technical or commercial sign-off.

## 1. Test objectives and scope

### 1.1 Governing references and authority

| Reference (repository-relative) | Authority / use |
|---|---|
| [AGENTS.md](../AGENTS.md) | Permanent rules, one bounded task, security, no unauthorized production actions; read-only planning here. Blob `5779065d8252dd2dea5bfb3b4cbaa6928b994125` at review. |
| [STATUS.md](STATUS.md) | Current checkpoint, real reported evidence, blockers, deferred items and later work paused at Phase 5.10 (`aff144a`). Blob `5ffec1324de3a37298e924368382a7b19ae09736` at review. Refresh before execution. |
| [Phase 4 Implementation Addendum Revision 1.0](../resources/product/InstantQuote_Phase_4_Implementation_Addendum.md) | Governing requirements HP01–RT18, 381 distinct IDs, §§1.1a, 1.1b, 2–21 and binding screen-by-screen design §22. Blob `65bef8024fbd06c658f06a7f7b11ec08bc2522ba`. |
| [Phase 3 evidence register](phase-3-test-evidence.md) | Prior 654-ID reconciliation and recorded baseline; reuse relevant evidence, not automatic Phase 4 pass. |
| [Existing traceability](requirements-traceability.md), [implementation plan](implementation-plan.md), [resource index](../resources/README.md) | Existing module mapping, master requirements, policy references and approved earlier decisions; consult relevant slices only. |

Latest explicit founder decisions prevail where they conflict. Do not silently resolve policy ambiguity. Separate product requirements, reported implementation, planned test and actual observed result. At execution pin the exact commit, configuration and dependencies; compare changes after the reference baseline. This document proposes verification methods and synthetic data, not new requirements. Use existing tests/evidence locations, no duplicate plans, READMEs or status documents.

### 1.2 Objectives

- Prove one reliable quotation-to-conversion journey for business owners and anonymous customers, with correct monetary calculations and immutable snapshots from generator through enquiry, issued formal quote, acceptance and booking.
- Demonstrate the approved user experience across industries, plans, roles, supported integrations and devices. A passing API or build alone is insufficient. Test simple defaults, no redundant setup and graceful recovery.
- Validate security, privacy, tenant separation, paid-only business transactional email, accessible and responsive operation, measured performance and resource-efficient architecture.
- Produce traceable evidence sufficient for founder technical sign-off, identify genuine release blockers and preserve both Phase 3 deferrals. A known external dependency or unrun case remains unverified.

### 1.3 Scope, dependencies and priorities

| Stage | Primary scope | Dependencies / boundary | Risk |
|---|---|---|---|
| 4.1 | Stable public links, active immutable publication, unavailable states | Phase 3 publication and safe projections | Critical |
| 4.2 | Industry-specific rendering, local pricing, input and navigation | Shared pricing/fields/conditions; persistence in 4.7 | High |
| 4.3 | Two-choice integration wizard, hosted/button/inline, WordPress/Wix, detection and authorization | Supported CMS capability/permission; 4.6 shared verification; live listing external | Critical |
| 4.4 | Click-only popup, customization, shared connector, Free Eleanor & Lucas theme | 4.3 compatible updated plugin, 4.2 renderer | High |
| 4.5 | Real app sharing, stable links, downloadable QR | 4.1 link, native share support; detailed attribution in 4.14 | High |
| 4.6 | On-demand and event-triggered health checks, honest status | 4.3 verifier, 4.4/4.5; no continuous scans | Critical |
| 4.7 | Enquiry validation, authoritative pricing, durable idempotent receipt | 4.1–4.5; notification intents separate from delivery | Critical |
| 4.8 | Lightweight leads, notes, contact, search/filter/export | 4.7 records, role and plan policy | High |
| 4.9 | Formal quotation draft, approval, revision, history | 4.8, pricing and snapshots | Critical |
| 4.10 | Elegant/Modern A4 preview/export, frozen document | 4.9 snapshots; supported fonts | High |
| 4.11 | Private quote view, accept, contact, PDF | 4.9/4.10; secure token lifetime/validity | Critical |
| 4.12 | Optional booking request and manual decisions | 4.11 accepted version, service timezone | Critical |
| 4.13 | Paid-only branded transactional emails | Existing intents, recipient/plan policy, local provider; production SES separate | Critical |
| 4.14 | Basic views, enquiry/acceptance metrics and source attribution | Actual 4.7/4.11 records, 4.3/4.5 sources | High |
| 4.15 | Cross-cutting security and measured performance | All relevant feature stages; reuse existing controls | Critical |
| 4.16 | Integrated regression, manual/visual evidence and sign-off | Readiness of dependencies and founder review | Critical |

Earlier-phase regression includes Phase 1 architecture and design/security contracts; Phase 2 environment, Supabase, auth, workspace switching, invitation roles, last-owner protection, branding, dashboard/onboarding and persistent data; Phase 3 shared pricing PC01–20 plus eligible existing PC21–32, fields, builder, conditions, industry defaults, template and library reuse, entitlements, preview/Studio, autosave/conflicts, publishing/restore, founder MFA and managed release. Reuse prior evidence and rerun affected paths; run the existing integrated suite at 4.16. Preserve later-phase work; do not advance paused Phase 5.

**Excluded:** full CRM, accounting/invoicing, ERP, native app, mandatory AI, customer account, rejection/change-request portal, certified digital signing, payments/deposits collection, live scheduling/automatic reservations, calendar sync, social auto-posting, email marketing, custom analytics/report studio, additional CMS connectors outside approved priorities, continuous website monitoring, production infrastructure or billing activation. No new quotas, grace periods, country rules or new test framework. Security fixes are for separately authorized development, not this document task.

## 2. Test strategy

### 2.1 Risk-based layers and evidence

| Technique | Application and planned verification |
|---|---|
| Smoke | Confirm test environment, authorized roles, publish/open, calculate/submit, lead and formal quote, PDF, accept, optional booking, paid sandbox email and analytics; stop on foundational failure. |
| Functional positive/negative | Valid and invalid config, required/optional inputs, successful/failing operations, friendly messages, no lost state or false success. Verify durable reload and independent business/customer views. |
| Equivalence partitioning | Valid/invalid/missing contact, eligible/ineligible plan, active/inactive generator, valid/expired/revoked token, recognized/unknown platform, supported/unsupported browser/app, exact/range/manual pricing. |
| Boundary analysis | Quantity/rate/length and configured limits: below/at/above minimum and maximum, zero, fractional precision, last allowed slot, concurrent excess request; date expiry just before/at/after, timezone midnight and DST, 320px layout; read actual constraints rather than inventing caps. |
| Decision table | Plan × role × operation × state; contact configuration × provided values; published version × stale/price change; paid entitlement × event × preference × valid address × delivery outcome. Include all decision outcomes and denied paths. |
| State transitions | Publication draft/live/paused/archived, lead statuses, formal draft/issued/sent/accepted/expired/superseded, booking Pending/Confirmed/Unavailable/Cancelled, email queued/accepted/failed/delivered/bounced as supported. Test allowed and denied changes, historical immutability and separate lifecycles. |
| Exploratory | Time-boxed charters: novice onboarding without help; slow network and interrupted setup; changing device/layout while editing; complex multi-widget sites; long/unusual text, empty dashboard and error recovery. Record steps and unexpected observations. |
| Integration/API | Existing unit/integration suites plus targeted HTTP calls using normal auth roles/anonymous context. Verify status, body, side effects, origin and error; test direct requests when UI hides an action. Use existing fixtures and actual routes. |
| Database validation | Read-only scoped queries in local test DB; compare row counts, workspace foreign keys, version IDs, receipts, audit/history and outbox before/after. Verify atomicity under failure and constraints under concurrency. Test exposed RLS using actual scoped clients, not only privileged SQL. |
| E2E | §5 journeys link UI, service and DB evidence; Free and paid variants; actual downloads and supported external systems when authorized. |
| Security | §7 negative matrix; no exploit tests against third-party or production systems; use controlled local fixtures. |
| Accessibility | Keyboard, focus, labels/errors, screen reader, contrast, zoom/reflow; combine automated checks with human review (WCAG 2.2 AA target, not a certification). |
| Responsive/cross-browser | §8 matrix, actual interaction and evidence at representative widths and native devices, not screenshots alone. |
| Performance | Lab profile and realistic network/device runs; report actual measurement method and constraints; eventual representative p75 field evidence separate. |
| Regression | Changed-path checks at stage checkpoints; complete integrated Phase 4 + affected earlier-phase regression once at 4.16; reuse existing framework and evidence. |
| Usability/UAT | Representative independent nontechnical business users and customers; no coaching for measured task; record completion, time, errors, recovery and feedback; founder compares approved design and decides acceptance. |

### 2.2 Execution order and controls

1. Freeze the authorized candidate and test data revision. Review STATUS, open issues, applicable requirement IDs and safe test environment; confirm 4.13–4.15 are actually implemented before their execution.
2. Run smoke and critical monetary/tenant/permission checks first; stop if foundational integrity fails. Then run independent feature suites and integration paths. Reuse verified earlier results if unchanged and directly relevant; record commit/environment and reason for reuse.
3. Run full journeys with independent Free and paid fixtures, multiple industries and distinct workspaces; include interrupted and recovery paths. Perform manual visual/device/assistive technology checks and authorized external tests.
4. At 4.16 run existing relevant integrated regression, investigate any failure, retest fixes and affected paths. Do not treat skipped cases as passes or convert a test expectation to match a defect.
5. Capture evidence, reconcile 381 IDs, classify gaps, record blockers in existing STATUS.md at the execution checkpoint and obtain explicit founder approval. This planning task does not run these steps.

Use execution labels Not Run, Pass, Fail, Blocked, Not Applicable (N/A requires documented reason and review). Requirement disposition is VERIFIED WORKING, PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED, independent of test execution status. All planned verification groups in this plan start Not Run; historical STATUS evidence is not a new pass.

## 3. Test environment

| Environment | Planned use / prerequisites |
|---|---|
| Local application | Authorized branch and isolated working tree; Node version per package.json (>=24 at review), lockfile, local environment configuration without exposing secrets. Record exact commit, OS/browser versions and build type. |
| Local Supabase | Existing local backend and migrations; isolated synthetic DB/storage/auth, least-privilege test accounts, RLS-enabled normal clients, service-role access only for authorized fixture setup/inspection. Verify migrations using disposable data; no destructive reset of shared data. |
| Local HTTPS integration fixture | Separate authorized origin and independently controlled HTML pages: correct/missing button, inline and popup, multiple widgets, blocked frame, stale version, unreachable/unknown detection. Use controlled DNS/redirect fixtures for SSRF. |
| WordPress | Existing WordPress Playground/local sandbox, Gutenberg and Elementor; record WordPress/PHP/Elementor/plugin versions, install/update and admin permissions. STATUS records shared plugin 0.2.0 prerequisite for mode switching. Public HTTPS business site and directory install only with explicit permission and actual availability. |
| Wix | Authorized test site/editor and supported URL embedding; verify plan/device/permissions, save/publish and external view. Local instructions or preview alone cannot establish live compatibility. |
| Email | Existing local Mailpit/controlled provider or sandbox adapter; capture HTML and text, simulate transient/permanent/ambiguous outcomes and authenticated delivery events. SES preferred; no paid activation, actual external sending or live credentials without separate approval. |
| Desktop/mobile | Windows Chrome/Edge/Firefox, macOS Safari plus relevant Chrome/Firefox; Android and iOS physical devices and tablet; use emulation for supplemental layout only. Native share targets and actual paper QR scan when available. |
| Authorized staging / external | Use only with explicit authorization, sanitized fixtures, consent and stated capacity limits. Production or customer data forbidden for this plan. |
| Evidence | Existing test/evidence locations and approved screenshots/artifacts; redact tokens, addresses and secrets. Record run ID, date/time, commit, platform, fixture, steps, actual outcome, tester and defects. |

Existing repository scripts (planned, not run): `npm run backend:start`, `npm run typecheck`, `npm test`, `npm run build -- --webpack` (record actual supported build command), `npm run start`, `npm run test:integration`. The existing integration script reads `.env.local`; never print its values. Existing notification worker script must be pointed at a controlled delivery environment with explicit safe configuration before any run. Inspect actual prerequisites and commands before executing. Do not add a testing framework. Use isolated fixtures and authorized cleanup rather than deleting unrelated records. Freeze evidence from a known commit; if local branch changes during execution reassess affected evidence.

## 4. Test data strategy

All data below is synthetic. Generate unique run/workspace/record references and persist their mapping in the execution register. Never place real customer data, live tokens or credentials in screenshots, exports, logs or test documents.

### 4.1 Personas and commercial fixtures

| Data ID | Fixture | Purpose |
|---|---|---|
| TD-WA | Workspace A, Eleanor & Lucas, Free baseline | Core public/lead/quote/PDF/acceptance/booking/analytics, no automated business email |
| TD-WB | Independent Workspace B with different brand, Starter or Growth fixture | Positive paid delivery and negative cross-tenant reads/writes/cache/storage |
| TD-PLAN | Separate eligible Free, Starter, Growth and synthetic Agency workspaces | Existing plan entitlements, boundaries, advanced authoring and paid notifications; no real billing |
| TD-ROLE | Owner, Manager, Member, unrelated authenticated user and anonymous visitor; founder with/without live MFA | Approved permissions: issuance/pricing/publishing Owner/Manager, team admin Owner-only as recorded; derive other rights from existing matrix. Test revocation and last-owner protection. |
| TD-C1 | Alex Morgan, alex@example.com, fictional phone; optionally configured contact channels | Wedding end-to-end; local sink only, no real delivery |
| TD-C2 | Different synthetic identity; phone-only, email-only, invalid/missing or optional contacts according to configuration | Minimal field validation, privacy and correct recipient |
| TD-V | Generator v1 live, v2 draft, v3 published/restore-as-new; private quote draft, issued v1/v2, expired/superseded/accepted and revoked links | Immutable historical state, stale session, cache, acceptance and booking access |
| TD-NET | Controlled offline, timeout, lost response after commit, duplicate/concurrent requests, unavailable endpoint, missing app | Accurate failure/retry outcomes and idempotency |
| TD-SEC | Controlled malformed/overlong input, untrusted frame message, restricted URL fixture, altered identifier, forged amount, formula-like text | Security validation; no third-party targets |
| TD-DATE | Service-local today, yesterday, future date, expiry boundary, local midnight/DST; date/venue prefilled | Timezone correctness; use controlled clock where possible, not wall-clock assumptions |

### 4.2 Independent pricing oracles

| Data ID | Configuration / independent expected result |
|---|---|
| TD-PHOTO | Approved Free slot TPL-EVT-001, Essential $799, Signature $1,499, Luxury $2,499; album $200, film $650 where configured, hours $150 each. Signature+film+album = $2,349; 10% discount $234.90 -> $2,114.10; Signature+album+2 hours = $1,999; configured indicative 25% deposit = $499.75, not added to total. Preserve earlier published fixtures without film if absent. |
| TD-CLEAN | Synthetic fixed $100 plus 3 eligible units × $25 = $175; deselect conditional add-on and verify excluded. Use actual supported units and conditions. |
| TD-CAR | Synthetic package + vehicle conditional $30: base $100, applicable vehicle $130, otherwise $100; hidden values excluded. |
| TD-PRESS | Synthetic 50 area units × $2 = $100; test minimum $100 with pre-minimum $95 and $165. |
| TD-WEB | Fixed/add-on configuration $100+$40=$140; separately set approved manual-review outcome, which must not invent a price. |
| TD-RANGE | HVAC recorded example $3,400–$4,000 and switch to manual review when required site details unknown; treat values as fixtures, not production defaults. |
| TD-MONEY | Independently compute supported minor-unit rounding in USD (2), JPY (0), KWD (3), configured EUR and other enabled currencies. Explicit synthetic tax examples: $100 with 10% exclusive -> $110; $110 inclusive at 10% -> net $100/tax $10. Validate actual rounding order, tax basis, eligible discounts, minimums, deposits, optional charges and range bounds from existing approved engine semantics. No FX or assumed regional tax rates. |
| TD-ANALYTICS | §22.14 synthetic 30-day all-generators fixture: Shared links 450/60/25; inline 360/51/21; popup 240/37/14; QR 130/18/7; button 115/15/6; Direct/unknown 55/6/1 (views/enquiries/acceptances). Totals 1,350/187/74; 187/1350 = 13.85185…%, 13.9% at one decimal. Separate zero-view fixture. Use actual attributable records; no fake events or unsupported source attribution. |

For all calculations use decimal/fixed-point independent oracle, not the implementation's own result as expected. Check sum of displayed line items, tax/discount, total and snapshot fields. Test lower/upper bounds, hidden or invalid selections, multiple currencies without aggregation or conversion. Current STATUS and Phase 3 evidence record 35 industries/70 official templates (25 Free, 10 Starter, 35 Growth); reconcile current catalogue before executing, validate all released templates for configuration/rendering/pricing, and use five representative segments for detailed journeys. Wedding theme is a quality benchmark, not universal branding. Do not restore older catalogue counts or overwrite legitimate saved configurations.

## 5. Complete end-to-end business journeys

The following are planned scenario IDs for the later execution-ready manual register, not executed test cases. Record linked entity IDs, setup, step-level expected vs actual results, role, browser, evidence, defects and cleanup. Use §13 groups for complete requirement-level verification beyond these journeys.

| Journey | Preconditions and ordered actions | Expected checkpoints / evidence |
|---|---|---|
| E2E-01 Free | TD-WA; configure business and generator, preview/publish, share URL, anonymous select Signature+film+album and submit valid contact; open lead; create formal draft, apply 10% discount, review and issue, download, privately share, accept, request date, owner confirms, inspect analytics | $2,349 estimate, $2,114.10 issued, one enquiry/receipt/booking, original unchanged, actual PDF and status, no automated transactional intents/sends; manual sharing/account emails unaffected; real counts |
| E2E-02 Paid | TD-WB eligible paid; same business/customer journey with preferences enabled, valid synthetic recipient, controlled worker and provider | Each eligible event creates intended unique notification; exact event matrix, frozen amount, valid CTA/Reply-To, provider state evidence, no redundant owner email |
| E2E-03 No website | Publish, choose Share my quotation directly, copy/open or native share, anonymous submit, open lead; later revisit Website | No mandatory website/plugin or technical setup; same stable generator, lead and branding; connect later accessible |
| E2E-04 Gutenberg | Authorized WordPress sandbox, detect platform, correct if needed, install/activate shared plugin, scoped authorization, choose eligible form/page, preview and approve, publish and check | Actual block renders with correct price/brand, source-scoped verification, future republish reflects without reinstall; public directory/live test separately gated |
| E2E-05 Elementor | Use same connector on authorized Elementor site; add native widget, select different published form and verify; remove one widget | Actual independent instances render, deletion/disconnection does not delete form or leads; no duplicate plugin |
| E2E-06 Wix | Authorized supported Wix editor, follow URL embed steps, preview/publish and open external page | Actual live embedding and mobile behavior if authorized; otherwise Blocked/Not Run, not inferred from local wizard |
| E2E-07 Unknown / interrupted | Enter unrecognized site or decline permissions; choose I'm not sure, switch to button/hosted; save unfinished wizard and return | Honest uncertainty, no forced code or fake success; active hosted fallback and saved progress |
| E2E-08 Popup | Compatible updated WordPress connector, switch inline to popup; edit text/colour/position/style, preview desktop/mobile, click then close/Escape and reopen, block frame | No second installation; click-only overlay, preserved answers, focus/scroll return; hosted fallback, no auto-popup |
| E2E-09 QR persistence | Export PNG/SVG, independent decoder and physical paper/device scan, republish then restore as new version, rescan original | Same canonical URL and active config, no reprint, valid quiet zone; paused/archived destination unavailable |
| E2E-10 Price change | Customer opens v1 and selects $2,349; owner publishes changed valid fixture; submit stale version and review revised total, then explicitly confirm | No silent substitution; compatible data retained, exactly one current-version enquiry; original issued/history unaffected |
| E2E-11 Lost response | Inject loss after durable commit on enquiry, acceptance, booking; retry same action; concurrent duplicate and distinct legitimate request | Same operation reference and one durable record/outbox intent for retry; independent requests not incorrectly merged; no false success |
| E2E-12 Revision | Import enquiry, save/resume draft, review exact draft, issue v1; revise discount, issue v2; inspect history and stale approval | $2,349 and $2,114.10 distinct, original enquiry unchanged; older accepted remains accepted; no misleading Sent on issuance |
| E2E-13 PDF | Preview Elegant/Modern and options, issue/download, generate 50-item long-content draft, change business branding and create revision, redownload v1 | Actual readable A4 files, matching preview/amounts, watermark every draft page, repeated headers/page counts, immutable issued PDF, clear font error if unsupported |
| E2E-14 Accept | Active private link, review exact ref/version/amount/currency/terms, Go back then confirm; retry and reload owner | Single immutable acceptance receipt and accurate customer thanks; lead unchanged, no payment/booking guarantee |
| E2E-15 Private states | Exercise invalid, expired, revoked, superseded and authorized historic links, expiry vs valid quote; try direct endpoint/PDF | No unauthorized private data or acceptance; old unaccepted cannot accept, accepted receipt preserved; valid-link access concern escalated |
| E2E-16 Booking | Accepted quote with booking enabled; prefill date/venue, review, submit, confirm; separate fixture mark unavailable, then cancel confirmed case | Pending never reserved; manual decision and saved history visible, exact local date; alternative contact flow practical; no automatic reissue required by test |
| E2E-17 Email failure | Paid eligible request/acceptance, controlled provider timeout/failure/bounce/complaint, retry and ambiguous outcome | Business record remains, bounded retry and suppression, honest provider status, no duplicate or unauthorized send; verify actual HTML/text |
| E2E-18 Paid gate | Free direct API, simulated queue and worker execution path, then eligible paid control; test entitlement revoked before dequeue | Free business email denied even if UI bypassed; no quota side effect or stale send; preserve manual share and account/security email |
| E2E-19 Tenant/roles | Two unrelated accounts/workspaces, Owner/Manager/Member/revoked roles; attempt access/write/export/token/provider operations across boundaries | Server and RLS deny with no data leakage; correct permitted paths; no escalation/last-owner violation |
| E2E-20 Mobile | On physical Android/iOS complete novice publish/share and customer pricing/enquiry/accept/booking; keyboard/soft input, rotation, app handoff | Core workflows mobile accessible, no overflow, no lost input; external editor restrictions honestly explained |
| E2E-21 Analytics | Record known-source and unknown-source views and actual submissions/acceptances, diagnostics, retries; vary dates and generator filters | Reconcile independent counts and denominator, no test pollution, no invented attribution or revenue, tenant scoped and zero-safe |
| E2E-22 Restore | Save original public link/QR/issued quote, republish then restore as new version, pause/resume | Stable link/QR, safe active projection and cache invalidation, historic issued records unchanged |
| E2E-23 Financial | Five industry fixtures; exact/range/manual, hidden conditional fields, charges/discounts/tax/minimum/rounding/currency and deposit | Browser/server/PDF/receipt parity, no client price trust or currency mixing; compare independent oracles |
| E2E-24 Accessibility | Keyboard-only and actual screen reader through public form, popup, enquiry, private quote and booking; owner core flow and settings | Accessible names, labels, logical focus, error announcements, dialog trap/return, usable reflow/contrast; actual manual evidence |
| E2E-25 Earlier phase | Auth/account, invitations/roles, workspace switch, branding, sample signup transfer, builder, library, Studio/MFA, autosave/conflict, publishing, catalogue and pricing | Existing functionality preserved; approved quotas and authoring scopes unchanged; sample/diagnostic isolation, no premature billing or unrelated later-phase work |

For each successful journey repeat the relevant failure variant: deny role/entitlement, stale publication/draft, disconnect or timeout, inactive generator, invalid field, unsupported platform/app, changed price, expired/private link, unavailable date or provider failure. Observe the persisted state after reload and compare with direct read-only inspection where appropriate. Fail critical data/security outcomes immediately; clean only run-owned fixtures. Do not issue real communications. Record unavailable external prerequisites as Blocked/Not Run.

## 6. UI/UX and design verification

**Binding reference:** Addendum §1.1a, §17 and §22.0–22.16. The original interactive chat prototypes were reconstructed in descriptive design contracts, not exported executable assets. Visual acceptance requires actual founder review; no pixel-identity claim from descriptions alone. Production must not expose simulated scenario selectors, example data, demo reset controls or fake success. No generic replacements or added mandatory setup.

### 6.1 Shared visual rubric (apply to every screen)

| Criterion | Verification |
|---|---|
| Layout and hierarchy | Compare element order, heading, primary vs secondary action, aligned values, card/list spacing and compact metadata. Desktop/mobile evidence of same journey; adaptation justified by actual device/accessibility constraints. |
| Owner styling | Existing app shell, restrained teal #0d9488, neutral surfaces, rounded cards, subtle borders and line icons. Approximately 12–16 px card spacing / 8–12 px related elements per §22.0, existing tokens retained. |
| Eleanor & Lucas theme | Ivory #faf6ef, white cards, selected beige #eee4d4/#f4ece0, borders #dfd7cb/#dedad2, main #594732/#40352c, copy #655d53/#75675b, gold #927450/deeper #806344. Serif-style heading and concentric monogram, italic tagline; configurable licensed imagery. No forced wedding style on other industries. |
| Interactions | Clear selected state, immediate preview/price, relevant optional controls revealed only when needed, visible loading/disabled state, precise errors, retained compatible answers, durable confirmation. |
| Accessibility and simplicity | One clear primary action per state, keyboard and touch, focus, labels and contrast not colour alone, no page overflow at 320px+, no repeated contact data, no unnecessary screens or mandatory coding. |
| Fidelity evidence | Capture actual candidate screenshots of key normal/error states at mobile/desktop; identify approved contract clause, actual differences and user impact. Material design changes require founder decision; test real interaction, not screenshot-only acceptance. |

### 6.2 Screen-specific design acceptance

| Contract | Required visual and interaction checks |
|---|---|
| 22.1–22.2 Hosted and public | Success “Your quotation is live!”, Copy/Open stable URL; branded anonymous page, industry imagery/heading, selected package cards, extras and hours stepper, visible live price, progress where relevant, accessible errors and unavailable state. No dashboard navigation or forced contact before useful estimate. |
| 22.3 Wizard | Exactly two initial choices; two website method cards; address, likely detection/manual correction/I'm not sure; short button/Wix/WordPress paths; scoped authorization, actual page/form preview, verify, retry/save/resume and direct fallback. Show only applicable steps, no raw HTML or credentials by default. |
| 22.4 Popup | Elegant site/hero and deliberate trigger; rounded white overlay, title/subtitle/close, cards/extras/hour stepper/estimate; mobile near-full-screen, Escape/focus/scroll return, retained choices. Customization text/position/palette/style, Mobile/Desktop preview and optional defaults. Free theme slot and artwork provenance. |
| 22.5 Sharing | Share link / QR code tabs, real link and copy, recognizable app icons, native More apps, optional editable message/preview. Real QR white quiet zone, PNG/SVG actions and stable-link reassurance; actual app launch or truthful fallback. |
| 22.6 Health | Existing Website area, site/method, Check my integration, timestamp, confirmed/failed/unverified rows, Help me fix this, retry/fallback; no unnecessary logs, continuous monitor or simulated success. |
| 22.7 Enquiry | Three steps Your quotation / Your details / Confirmation; package cards, Make it yours, live estimate, minimal contact and editable summary, privacy notice, field errors and retry/price review. Actual thank-you/ref/amount/Awaiting business response only after save. |
| 22.8 Leads | Four summary cards, compact search/status/source/date, count and newest first, mobile cards/desktop list, details, status and private notes, contact actions and linked history. Retained filters and empty state. Currency grouping and range lower-bound description. |
| 22.9 Quotations | Original estimate separate, imported customer, editable pricing and terms, live total, Save draft / Review, branded preview, explicit issue and history. Earlier version read-only; no fake sent. Illustrative 7/15/30/60/90-day choices not enforced policy caps. |
| 22.10 PDF | Elegant ivory #fcf9f3 centered serif-style brand vs Modern white left aligned; optional colour/logo/intro/thanks; top band, customer/reference/date columns, itemized table, subtotal/discount/tax, prominent total band, terms/footer/pages. Actual PDF preview parity, draft watermark, multipage/wrapping and historical branding. |
| 22.11 Acceptance | Branded private page, amount/terms/PDF, Accept and Discuss; explicit exact-version confirm checkbox, Go back, durable thank-you and dashboard update, expired/replaced/accepted states. No Reject, no extra account or payment/booking promise. |
| 22.12 Booking | Optional soft beige card only when enabled; prefill date and venue, simple date/time/location/notes, review/edit, Request received and Pending; actual manual decision reflected in customer and existing booking area with three counts. No duplicate contacts or availability promise. |
| 22.13 Email | Brand header, one CTA, concise subject/body, summary, verified sender/Reply-To, HTML and text; accurate pending vs confirmed. Simple paid settings with Notification email and three relevant toggles, hidden for Free; preview never sends. |
| 22.14 Analytics | 7/30/90 default 30, generator filter, four summary cards, horizontal source bars, compact table, honest insight and zero/unknown state. All update together, no revenue or unique-person claim. |
| 22.15–22.16 | Security invisible unless action needed; no production test selector or regression tracker. Preserve approved UX after optimization; actual screenshots/PDF/email and founder evidence gate. |

### 6.3 Usability acceptance

Measure independent participants performing anonymous sample, first publication, direct share, supported button and widget installation, customer submission and owner response. Record task completion, elapsed time including real prerequisites, errors, abandonment, help requests and device. Addendum targets: anonymous sample 30–60 seconds per earlier baseline where applicable; basic publish <=5 min; direct share about 10 sec; supported button about 1 min; supported widget 2–3 min (earlier <=2 min aspirational); >=90% independent installation success on supported scenarios. Define participant sample and scenario denominator before testing; no invented pass rate. Inaccessible or externally unsupported paths documented separately, not excluded silently. Ask founder to evaluate actual design deviations and novice outcomes; do not introduce extra features as a remedy without approval.

## 7. Security and data integrity

All security verification is authorized local/non-production testing using synthetic users and controlled fixtures. Test prevention and absence of side effects. Do not scan arbitrary external targets, disclose tokens or use production credentials.

| Risk | Required negative and positive verification | Evidence |
|---|---|---|
| Auth, workspace, role, RLS | Anonymous vs permitted Owner/Manager/Member, unrelated workspace, role revocation, invitation and last-owner rules, founder MFA. Try direct endpoints, exposed table/storage and scoped aggregate access. | Redacted request/result; normal-client RLS evidence; no foreign rows or unauthorized mutation |
| Public/private projection | Live-only selling config; draft, hidden branding assets, notes, costs, margin/markup, tests, tenant identifiers/secrets never leak. Old asset/cache invalidation, private quote/PDF no indexing or public cache. | Payload/header/asset comparison before/after, negative access |
| Monetary integrity | Recompute from trusted active published version and eligible applicable fields; alter displayed total/quantity/currency or stale config, invalid values/overflow. Reconfirm material change, protect frozen issued snapshot. | Independent oracle, response and unchanged/expected DB state |
| Private links | Unguessable scoped tokens, expiry/revocation/appropriate read-only historic access, exact version, no token/log/referrer leakage; cross-tenant denial; race accept vs supersession/expiry. | Controlled token fixtures, no disclosure, one receipt |
| Connector / frame | Scope and revoke authorization, validate source/origin/schema/bounds of postMessage, isolate multiple frames, correct CSP and parent behavior, blocked fallback; don't expose owner credentials. | Controlled cross-origin fixture, permitted vs denied messages and actual rendering |
| SSRF | Restrict destination scheme and resolved public IPs, loopback/private/link-local/metadata and unsafe redirects, DNS revalidation/pinning, time/size/rate caps, no credentialed fetch. Use controlled mock resolver/server, not actual internal service probing. | Denied request with no unintended fetch; bounded workload and valid public fixture |
| Public input and abuse | Validate required/bounded fields, encoded content, injection and CSV formula neutralization, spam/rate limit, legitimate retry. Use inert markers, check escaping and no script execution. | Response, persisted safe data, UI/CSV, limit/retry evidence |
| Concurrency and durability | Same idempotency key/operation double-click, lost response, race writes and stale approval; distinct legitimate action remains valid. Atomic enquiry/receipt/booking; no duplicate intent; durable history. | Before/after counts, unique references, controlled failure/race outcomes |
| Paid entitlement and email | Free denied at UI/API/intent/worker; current eligibility rechecked, authorized paid control; verified sender/recipient, signed provider callback, suppression, safe retries and no duplicate sends or leaked tokens. | Redacted local outbox/provider events, policy evidence; no unauthorized actual send |
| PDF and dependencies | Authorized access, snapshot/renderer persistence, no private notes; safe file/asset rendering, bounded workloads; dependency vulnerabilities and licenses reviewed against lockfile and artwork notices. | Actual PDF/hash or content equivalence, access denial, review findings |
| Privacy and observability | No invasive tracking or fake source; bounded sanitized logs, no secrets, PII or private links in public metadata; friendly errors, diagnostics/sample isolation. | Redacted records/logs, event reconciliation and UI evidence |

Run focused security tests with affected features, then repeat integrated critical scenarios at 4.15/4.16. Advisor output is supplementary, not proof of isolation. Record threat, test condition, result, severity and residual risk.

## 8. Performance and compatibility

### 8.1 Measurement protocol

| Measure | Approved target | Method / evidence |
|---|---|---|
| LCP | <=2.5 s eventual p75 | Record actual browser timing on production-mode candidate with cold/warm cache, representative desktop/mobile network, typical/complex form, hosted and embedded. Field p75 only when representative real-user data available. |
| INP | <=200 ms eventual p75 | Collect interaction timing for package/conditional fields, step transitions, popup and dashboard filtering. Lab observations are proxies, not field INP. |
| CLS | <=0.1 eventual p75 | Record layout shift during page/image load, price updates and dynamic fields; investigate obstructed controls. |
| Local pricing | <200 ms representative (<=200 ms prior boundary) | Time ordinary and bounded complex local calculation plus rendering, multiple runs; report sample count, distribution and max/percentile as appropriate. |
| Ordinary input | No mandatory API request per local calculation | Network inspection for ordinary pricing changes; server authoritative on submission. |
| Viewport | 320px+ no page horizontal overflow | Actual measured viewport/document width, touch/keyboard interaction and screenshots. |

Record candidate commit, exact hardware, OS/browser version, build mode, network profile, cache state, fixture size, run count, measurement tool and actual measurements. Use repeated cold/warm runs and separate typical vs bounded complex cases. Measure parent page before/after widget (inline and lazy popup), bundle/network requests, safe public cache/invalidation on republish/pause, list/aggregate query behavior and justified index plans. Evaluate long 50-item PDF and bounded scanner/queue cases for resource consumption. Use representative controlled workload and explicitly approved capacity limits; no load test of third parties or production. Do not fabricate throughput, user capacity, monthly cost or p75 data. Prior loopback Phase 3 metrics are historical, not Phase 4 measurements.

### 8.2 Compatibility and accessibility matrix

| Platform | Planned minimum interactions |
|---|---|
| Windows Chrome and Edge | Full core owner/customer journey, downloads and wizard; desktop 1440 and responsive 320/390/768 |
| Firefox on supported desktop | Hosted/iframe/popup, forms, private PDF/acceptance and recovery; record OS/version |
| macOS Safari | Actual hosted/customer interactions, private links, downloads, sharing and browser restrictions; not just gallery smoke |
| Physical Android | Core owner and customer flow, native share, WhatsApp/email/phone if installed, QR camera, PDF, touch and viewport |
| Physical iPhone/iOS Safari | Same as Android, actual share sheet, camera, PDF and keyboard/scroll; record OS/device |
| Tablet/iPadOS or Android tablet | Representative 768px layout, portrait/landscape, form, dashboard and overlay |
| WordPress / Elementor / Wix | Actual authorized editor and external render; record platform/permissions/device limits; local fixture vs public site separated |
| Keyboard and screen reader | Actual keyboard and appropriate native screen reader (e.g. VoiceOver or NVDA when available); labels, focus order, errors, modal trap/return, status announcement |
| Email clients | Controlled actual HTML/text rendered in representative desktop/mobile mail clients, images off, CTA safe and readable; physical/client evidence distinct from browser preview |

Software viewport emulation is useful at 320, 390, 768 and 1440px; it does not replace physical device or native browser checks. Automated accessibility scan plus manual interaction; report WCAG 2.2 AA target evidence and exceptions rather than conformance claims. Test relevant text scaling/zoom, high contrast and long names/amounts. Preserve existing UI during optimization.

## 9. Subscription validation

Use centrally configured approved plan and role matrix; no new numerical limits. Agency tested with synthetic eligibility only. Verify Free and each eligible paid plan, at actual allowed boundaries and unauthorized requests. Distinguish plan eligibility, permission, feature configuration and event validity. Existing account/security policy is not business notification policy.

| Capability | Free | Eligible Starter / Growth / Agency |
|---|---|---|
| Basic hosted/button/inline/popup, QR/share, diagnostics, lead/quote/PDF, acceptance, optional booking, analytics | Yes within existing limits | Yes within existing limits |
| Manual mail composer/WhatsApp/phone, in-app status and essential account/security emails | Yes | Yes |
| Automated business/customer transactional emails and preferences | No; hidden controls and server denial | Yes, subject to current approved eligibility/preferences/limits |
| Advanced custom condition authoring / advanced pricing test Studio | Existing restrictions; not granted to regular plans | Agency and founder only as governed; Starter/Growth not automatically entitled |
| CSV export and other plan-specific features | Existing entitlement only | Existing entitlement only |

**Notification decision matrix (§18.2):**

| Event | Eligible business recipient | Eligible end customer |
|---|---|---|
| New enquiry | If preference enabled | Acknowledgement if valid address |
| Formal quotation delivery | Dashboard sending status, no redundant owner mail | Owner-authorized issued quote with secure link |
| Acceptance | If enabled | Acknowledgement |
| Booking requested | If enabled | Pending request acknowledgement |
| Booking confirmed | Dashboard only by default | Confirmation after actual authorized action |
| Booking unavailable/cancelled | Dashboard status | Accurate status message where applicable |
| Draft/edit/note/preview | No business notification | No business notification |

For every event exercise Free denial at intent/API and worker, valid paid event, missing/invalid recipient, disabled applicable preference, duplicate/retry, revoked or no longer eligible workspace, and provider failures. Verify no loss of business record or incorrect delivery status. Recheck entitlement at execution; stale/historical queued intent, upgrade/downgrade and replay policy unresolved where not approved: hold/deny unauthorized delivery, escalate policy rather than invent blanket backfill or grace. No real recipient sending. Test existing approved limits using recorded configuration, not invented cap. Test plan changes preserve saved history and no silent stripping; downgrade commercial policy remains deferred.

## 10. Entry and exit criteria

### 10.1 Entry

- Authorized candidate commit and environment pinned, current STATUS reviewed, prerequisites and fixture accounts available, governing requirements/design contracts accessible, and existing test scripts usable.
- 4.1–4.12 are reported ready for local review at the baseline; 4.13–4.15 readiness must be confirmed at execution. Missing implementation or external prerequisite remains Blocked/Not Run.
- Smoke passes before dependent full journeys; resolve critical setup/security failures first. Capture baseline actual status and outstanding Phase 3 issues. Obtain separate approval for external systems, public site, provider activation or spending.

### 10.2 Technical exit (4.16)

- Every one of 381 IDs dispositioned with traceable evidence, or explicit unresolved item and reason. Planned coverage alone does not satisfy this.
- Complete integrated journeys, relevant previous-phase regression, monetary/security/tenant/entitlement checks and changed-path retesting; verify actual PDFs and rendered emails. No unresolved Critical/High defects, no known material core usability failure or unjustified visual divergence.
- Complete mandatory applicable manual browser, physical-device, accessibility and critical-workflow tests before technical sign-off. Missing mandatory evidence blocks full technical sign-off even if local tests pass. Medium/Low only deferred with documented founder decision and impact.
- Measure representative performance, report actual methods/results, distinguish field targets from local evidence. Keep unresolved external or production limitations visible.
- Record commands, pass/fail/skip counts, screenshots/actual artifacts, commit and limitations in existing evidence locations and STATUS.md at execution; obtain explicit founder technical approval. Founder may authorize limited implementation progression without technical sign-off.
- Commercial-release gates remain separate: real-user usability/onboarding, marketplace/listing and public external connector validation, live provider approvals/deliverability, representative production performance, commercial downgrade/country/policy decisions and other applicable release readiness. No implied launch or billing authorization. No automatic Phase 5.

## 11. Known limitations and deferred items

These are open or reported limitations at the inspected STATUS baseline, not newly verified defects. Reconcile current status before execution; retain open items unless actual evidence closes them. Review questions are not new product requirements.

| ID | Item / source status | Planned verification / disposition |
|---|---|---|
| G01 | **Phase 3 Subscription Downgrade Policy — Deferred**; premium live forms, grace, entitlements and required scenarios | Founder/commercial decision before billing activation (earlier if Phase 4 dependency). Test preservation, authorized limits and deny unauthorized email; don't invent downgrade behavior. |
| G02 | **Phase 3 Outstanding Manual Testing — Deferred**; independent QA, native iOS/Android, Safari/Firefox interactions, accessibility and real-user onboarding | Complete relevant mandatory Phase 4 cases before technical sign-off; keep other private-beta gates open. |
| G03 | WordPress directory listing, public HTTPS installation and live render proof; existing connector 0.2.0 update prerequisite | Verify listing/installation and Gutenberg/Elementor on authorized public test site, upgrade compatibility; separate sandbox evidence from external approval. |
| G04 | Wix live editor embedding and external permissions/device limitations | Actual supported editor/publish/render test; mark blocked if unavailable. Do not promote other native connectors beyond approved priorities. |
| G05 | Static health checks cannot prove external rendering/mobile layout; independent nontechnical installation study open | Verify real browser/render where possible; unverified remains honest; measure independent install completion/time, not static check success. |
| G06 | Physical Android/iOS and printed QR scans, installed app handoffs/native email composers and telephone actions | Physical camera scan of PNG/SVG-derived print, direct apps, cancellation/fallback, actual mail/phone; distinguish controlled API tests. |
| G07 | PDF bundled font coverage: unsupported characters produce explicit export error while quote remains saved | Verify safe failure, historical files, Japanese/other supported scripts and launch-language coverage; founder review remaining font gaps before advertised support. No silent character corruption. |
| G08 | New private links reported 30-day read-only history subject to revocation, existing deadlines preserved | Review concern: test validity vs token lifetime including valid quotes longer than 30 days, renewal/revocation and later booking access. Escalate conflict rather than assert policy or loosen security. |
| G09 | One booking request per accepted version; alternative date handled by business contact | Validate unavailable/alternate contact works without misleading status or needless quote reissue; any new rescheduling workflow requires founder decision. |
| G10 | Paid notification intents saved; actual 4.13 delivery pending at STATUS baseline; SES production access/domain/deliverability not verified | Verify local worker/event matrix, retries and gate; real delivery only with approval. Review backlog/replay policy, valid recipients and authenticated provider evidence. |
| G11 | Share/QR recorded as hosted where no distinct source evidence, detailed channel attribution in 4.14 | Reconcile actual event/source records, no fabricated attribution; unknown category allowed. |
| G12 | Real-user onboarding, individual catalogue founder visual review, native browser/Windows/device and production performance remain open from Phase 3 evidence | Reuse local baseline; complete relevant manual and visual checks and representative measured field/user evidence before applicable gates. |
| G13 | Earlier commercial market/per-industry plan policy and European launch country approval unresolved; billing and PC33–40 deferred | Use actual supported market configuration and synthetic policy for test, do not activate real billing/markets or implement deferred capabilities. Earlier dedicated abandonment/capability-exploration insights outside basic 4.14 scope. |
| G14 | Earlier known artwork assertion drift recorded in STATUS; Phase 3 evidence reports corrected fixture/QA predicates at later checkpoints | Recheck only relevant existing regression, confirm current behavior before classifying a defect; don't silently skip or change expected result. |
| G15 | Production account email/security release gates and real customer data/operations not authorized | Preserve existing account behavior; verify local controls and record remaining production readiness. |
| G16 | 4.13–4.15 not yet recorded as implemented; final regression and founder visual approval outstanding | Refresh STATUS and exact candidate; no assumption of later-stage completion or blanket pass from screenshots/test counts. |

## 12. Defect management and reporting

| Severity | Examples | Gate |
|---|---|---|
| Critical | Cross-tenant leakage, corrupted authoritative price, exposed secret, unauthorized private data, exploitable critical scanner/security issue | Block technical sign-off and release |
| High | Lost/duplicated core records with business impact, broken acceptance, required PDF failure, unusable critical customer journey, paid email bypass with significant impact | Block technical sign-off and release |
| Medium | Noncritical UX/layout or partial supported path with safe fallback | Assess impact; explicit founder decision for deferral |
| Low | Minor cosmetic deviation without workflow impact | Defer only with founder approval |

Priority (suggested execution convention): P0 immediate containment, P1 critical/high risk for current gate, P2 planned remediation, P3 cosmetic/deferred review. Severity measures impact; priority is scheduling decision. Do not downgrade a serious usability problem merely because API works.

Defect record: unique defect ID, linked requirement and verification/test ID, candidate commit, environment/OS/browser/device, role/plan/workspace fixture, concise title, preconditions, numbered reproducible steps, expected vs actual, frequency, impact, severity/priority, redacted screenshot/log/request and state evidence, status, owner, fix commit, retest and regression links, disposition and founder approval if deferred. Use existing issue/evidence convention; do not create duplicate records. Reproduce on authorized environment, triage, implement fix only with proper authorization, retest same fixture and affected paths, close with evidence or reopen. If blocker prevents testing, report Blocked with prerequisite/owner, not Fail or Pass by assumption.

At each execution checkpoint report actual commands, counts (pass/fail/skip separately), evidence paths, requirement dispositions, first unfinished item, unresolved defects/limitations and next authorized task in existing STATUS.md. Do not fabricate evidence or publish sensitive artifacts.

## 13. Requirement coverage strategy

This is the **planned traceability register**, not the manual test workbook and not an executed result. Each requirement ID from the actual Revision 1.0 source is assigned to one primary verification group below. Cross-cutting/security/regression groups reuse feature-level evidence and add only necessary integration/gap checks. An ID range is inclusive; non-contiguous ranges are comma separated. Method codes: M = manual UI/interaction; A = automated unit/API/integration/DB evidence; I = design/code/config/artifact or evidence inspection; X = actual external/native/physical/user verification. All groups start Not Run. Use §5 journey IDs and §6–9 matrices to derive detailed manual cases; map each future test to its group and exact applicable requirement IDs. One test may prove multiple requirements, but a grouped pass does not automatically prove every ID without matching assertions/evidence.

### 13.1 Coverage summary

| Stage | Module | IDs mapped | Planned verification groups |
|---|---|---:|---:|
| 4.1 | Hosted pages | 12 | 3 |
| 4.2 | Public experience | 18 | 3 |
| 4.3 | Integration wizard | 70 | 9 |
| 4.4 | Popup | 22 | 3 |
| 4.5 | Share & QR | 25 | 4 |
| 4.6 | Health checker | 28 | 3 |
| 4.7 | Enquiry | 32 | 4 |
| 4.8 | Leads | 18 | 2 |
| 4.9 | Formal quotations | 20 | 2 |
| 4.10 | PDF | 18 | 2 |
| 4.11 | Acceptance | 20 | 3 |
| 4.12 | Booking | 20 | 2 |
| 4.13 | Paid email | 20 | 4 |
| 4.14 | Analytics | 16 | 2 |
| 4.15 | Security & performance | 24 | 4 |
| 4.16 | Regression/sign-off | 18 | 3 |
| **Total** | **All stages** | **381** | **53** |

### 13.2 Planned verification groups

| Group | Requirement IDs | Methods | Planned verification and expected evidence |
|---|---|---|---|
| P4-01-A | HP01–HP03, HP07–HP09 | M+A | Publish, copy/open, incognito; edit draft, republish, restore as new version, pause/resume/archive and invalid link. Assert same canonical URL, immutable active version only, correct unavailable state and no submission. |
| P4-01-B | HP04–HP06, HP12 | M+A+I | Check branded customer-safe industry rendering, pricing parity, configured estimate/range/manual wording and terms, no ads or implied booking/payment; responsive keyboard flow. |
| P4-01-C | HP10–HP11 | A+I | Inspect sanitized projections, assets, authorization and cache headers; cross-tenant denial and private asset/cache invalidation after publication changes. |
| P4-02-A | CE01–CE02, CE06, CE13–CE15, CE17 | M+I | Anonymous industry journey; radio packages, optional extras, readable labels and configured contact placement; single/multistep layouts, progress, terms, no ads or forced login. |
| P4-02-B | CE03–CE05, CE10–CE11, CE18 | M+A | Golden pricing with conditional hidden charge removal, currency precision, exact/range/manual outcomes; compare hosted/iframe/popup and inspect local repricing requests. |
| P4-02-C | CE07–CE09, CE12, CE16 | M+A+X | Invalid/required/bounded fields, Back/Next, recoverable failure and stale-version review; measure layout and keyboard/screen-reader behaviour, preserve compatible answers. |
| P4-03-A | IE01–IE02, IE23–IE24, IE33, IE49–IE52, IE58–IE62 | M+I | Two post-publish actions, all three methods accessible; no website/coding required, advanced HTML hidden; plain language and sensible default, no forced support or duplicate skip. |
| P4-03-B | IE03, IE25–IE27, IE30, IE35, IE38–IE42 | M+A+X | Platform-tailored button/Wix/WordPress paths, scoped authorization with no manual credentials; select real eligible form/page, actual native block/widget and explicit placement approval. Directory and live editor evidence separate. |
| P4-03-C | IE04–IE08, IE11–IE13, IE16–IE18, IE20, IE22, IE28 | M+A+I | Embed parity, two instances/forms, sizing/fallback, independent frames, cookie-free anonymous use; secure origin/source and scoped frame policies, isolation and parent-page load impact. |
| P4-03-D | IE09–IE10, IE14–IE15, IE29, IE43–IE45, IE70 | M+A | Preview accurately labelled, automatic checks and actual evidence; republish without replacement, failure and hosted fallback, saved progress/resume. |
| P4-03-E | IE19, IE21, IE53–IE57 | M+A | Coexisting and independent methods; add/remove/change, shared active generator and centralized leads; evidence-based source attribution; approved entitlement/no separate fee. |
| P4-03-F | IE31–IE32, IE46 | M+A | Disconnect/remove without deleting generator or leads, revoke credentials; code-free button or hosted fallback on unsupported platforms. |
| P4-03-G | IE34, IE36, IE47–IE48 | M+X | Independent novice installation study and physical devices; document external editor, permissions and plan constraints; measure time and completion without coaching. |
| P4-03-H | IE37, IE63–IE67, IE69 | M+A+I | Known, ambiguous, corrected and unknown detection using public signals; fallback never blocks; dependency inspection confirms no paid detection service. |
| P4-03-I | IE68 | A+I | Controlled SSRF fixtures: restricted destinations, redirect/DNS changes, scheme, limits and no credentials; verify pinned validated destinations, bounded workload and denial. |
| P4-04-A | PW01–PW03, PW07–PW09, PW15–PW16 | M+A+X | Click-only overlay, existing/floating triggers, mobile scrolling, close/Escape/focus restoration and same-session selection retention; no parent interference. |
| P4-04-B | PW04–PW06 | M | Default brand plus optional button text/colour/position/style; immediate mobile/desktop previews. |
| P4-04-C | PW10–PW14, PW17–PW22 | M+A+I | Shared live engine, republish, same connector inline/popup switch, supported activation/removal, secure message/fallback, load cost and no ads/no code/free eligibility; confirm upgraded connector prerequisite. |
| P4-05-A | SQ01–SQ02, SQ07–SQ08, SQ14, SQ18 | M+A | Canonical URL, copy/failure feedback, editable message, public-safe link metadata and anonymous open; mobile keyboard accessibility. |
| P4-05-B | SQ03–SQ06, SQ19–SQ25 | M+A+X | Direct supported app/web/native share and mail composer, Unicode/URL encoding, cancel/absent-app fallback, no social account or auto-post; actual Android/iOS/desktop handoffs. |
| P4-05-C | SQ09–SQ12, SQ15–SQ17 | M+A+X+I | Download genuine PNG/SVG, independent decoder, quiet zone/contrast/print/physical scans, stable destination through republish/restore; unavailable state; free eligibility and local QR dependency review. |
| P4-05-D | SQ13 | A+I | Verify honest source attribution, no tracking recipient, delivery or conversion inferred from share action. |
| P4-06-A | HC01–HC10, HC14, HC18, HC20–HC22 | M+A | Automatic/on-demand method-specific checks, hosted/QR/button/inline/popup/connector/version; multiple sites, latest and last-success timestamps; pending/failed/unverified distinction. |
| P4-06-B | HC11–HC13, HC15–HC17, HC19 | M+A+X | Rendering/calculation/mobile/security only as evidence allows; friendly troubleshooting, retry, safe internal recovery and active hosted fallback; no false success. |
| P4-06-C | HC23–HC28 | A+I | Free eligibility, bounded rate/time/size, SSRF and cross-tenant denial; inspect no paid continuous monitor and zero enquiry/outbox/conversion side effects. |
| P4-07-A | ES01–ES08, ES19–ES21, ES25, ES29–ES31 | M+A+X | Three-step anonymous journey with minimal configurable valid contacts, optional fields, privacy notice, review/edit, durable reference/awaiting response; preserve inputs during retry, accessible no registration/payment. |
| P4-07-B | ES09–ES12 | A+M | Independent server price, applicable-field and version validation; tampered totals rejected; changed price requires explicit review. |
| P4-07-C | ES13–ES18, ES22, ES24, ES26–ES28, ES32 | A+I | Atomic save, workspace association, original snapshot, source when known, lead visibility and idempotent concurrent/lost-response retry; authorized access, usage boundary, independent email, no test pollution. |
| P4-07-D | ES23 | A+M | Bounded public rate limit, honeypot/risk protection and friendly legitimate retry; controlled spam fixture only. |
| P4-08-A | LM01–LM10, LM15–LM16 | M+A | Four cards, records, original amount/details/ref, source/date, five statuses, search/filter/sort/pagination and return state; currency-separated lower bound clearly identified. |
| P4-08-B | LM11–LM14, LM17–LM18 | M+A | Private persisted notes, contact actions, linked history, role/plan-gated CSV and formula neutralization; cross-tenant denial and free basic dashboard. |
| P4-09-A | QM01–QM04, QM06–QM11, QM14–QM17, QM19 | M+A | Import lead; original estimate separate, edit/save/recover, validity/terms, branded preview, approve exact draft, unique ref, list/status/history/search, accessible mobile. |
| P4-09-B | QM05, QM12–QM13, QM18, QM20 | A+M | Exact totals, atomic issuance and immutable historical records, revision without overwrite, stale approval/concurrent writers and role/workspace denial. |
| P4-10-A | PDF01–PDF12, PDF15, PDF17 | M+A+I+X | Elegant/Modern actual A4 output and matching preview, configured branding/fields/totals/validity/terms, optional styling, download free/paid, draft watermark each page, long content, 50 items, supported fonts and physical device. |
| P4-10-B | PDF13–PDF14, PDF16, PDF18 | A+I | Frozen issued bytes or renderer/snapshot parity, authorized PDF access, no private fields, secure sharing/email integration, one shared engine with bounded resources. |
| P4-11-A | QA02–QA07, QA12–QA13, QA15–QA16, QA18–QA20 | M+A+X | Private branded view and original PDF, exact version/amount/terms confirm, Back, thank-you, dashboard update independent of lead; expired/replaced contact, native configured actions, all plans; no Reject/account/payment. |
| P4-11-B | QA01, QA08–QA11, QA17 | A+I | Token authorization/revocation/expiry, no indexing/cache/log leak; atomic immutable acceptance, race with expiry/revision, retry same receipt, historical records. |
| P4-11-C | QA14 | A | Paid eligible notification intent only; Free acceptance/in-app status unaffected; actual delivery in EN suites. |
| P4-12-A | BR01–BR07, BR11–BR14, BR17, BR19–BR20 | M+A+X | Enable/disable by authorized role, accepted quote optional request, industry label, prefill/date/time/venue, local date validation, review/edit, pending/confirmed/unavailable/cancelled owner and customer views; no reservation/payment guarantee, Free included. |
| P4-12-B | BR08–BR10, BR15–BR16, BR18 | A+I | Unique durable request, lost-response/concurrent decisions, history, eligible paid intents, independent statuses and correct tenant/role; no duplicate active request. |
| P4-13-A | EN01–EN07, EN19 | A+M | Event matrix and recipient eligibility/preferences; durable outbox after committed business record, correct customer/owner messages, owner-authorized issuance/send; no redundant owner mail, draft/edit/note or missing-address sends. |
| P4-13-B | EN08–EN11 | M+A+I+X | Rendered branded HTML/plain text, safe CTA/Reply-To, mobile and mail-client readability, compact settings paid only, validated recipient/destination changes; preview never sends. |
| P4-13-C | EN12–EN17 | A+I+X | Bounded retry, concurrency/deduplication, ambiguous provider result, queued/accepted/delivered/failed/bounced, signed callbacks and suppression, no secrets/PII; sender/domain and production access separately gated. |
| P4-13-D | EN18, EN20 | A+M | Free denied at intent/API/worker; eligible paid only with execution-time recheck and current approved allowance; preserve account/security emails and manual contacts; no invented downgrade/queue policy. |
| P4-14-A | BA01–BA09, BA14, BA16 | M+A | Four cards, 7/30/90 and generator filters, six sources, table/summary; reconcile recorded views/enquiries/acceptances, zero denominator N/A, timezone and unknown attribution, no revenue or unique visitor claim. |
| P4-14-B | BA10–BA13, BA15 | A+I | Existing records, dedupe known test/diagnostic events, privacy, cross-tenant aggregate denial, bounded storage and measured queries. |
| P4-15-A | SP01–SP05, SP10–SP14 | A+I | Tenant/role/RLS, sanitized public data, pricing tamper, token and plugin revocation, injection, idempotency, paid eligibility, secure PDFs/email and secret/log handling; reuse related feature suites. |
| P4-15-B | SP06–SP09 | A+I | Cross-origin frame/source/schema, iframe CSP and blocked fallback, safe external scanner, rate/bounded workloads; reuse IE/PW/HC evidence. |
| P4-15-C | SP15–SP19, SP23 | A+M+X | Measure representative loading, local calculation, parent impact, query plans/indexes, cache invalidation and responsive/browser/physical-device checks; compare before/after without UX regression. |
| P4-15-D | SP20–SP22, SP24 | I+A+M | Dependency/license/security review, privacy analytics, friendly errors; record unresolved risk with evidence, no claims of unlimited scale. |
| P4-16-A | RT01–RT06, RT13 | A+M+I+X | Full traceability, complete Free/paid E2E, supported integrations, representative segments and every released template, prior-phase regression, entitlement/tenant/security evidence. |
| P4-16-B | RT07–RT12 | M+A+I+X | Performance, compatibility, physical devices, accessibility, design fidelity, actual generated PDFs and rendered email; distinguish lab/native/external evidence. |
| P4-16-C | RT14–RT18 | I | Review Phase 3 deferrals, release-blocking defects, truthful evidence/STATUS/Git checkpoint and explicit founder technical decision; no automatic Phase 5. |

### 13.3 Coverage and evidence control

- The 381 source ID rows were extracted from the actual addendum and programmatically compared with the expanded mapping above: 381 source IDs, 381 unique mapped IDs, 0 missing, 0 unexpected, 0 duplicate assignments. This validates planning traceability only, not functional coverage execution.
- In the later workbook use unique test case IDs, preconditions, fixture refs, numbered actions and expected result for each step, cleanup, execution status, evidence and defect links. For each ID record which assertion/artifact proves it; if only inspection or an external prerequisite can establish it, identify that method and evidence owner.
- Reconcile source changes before execution; latest explicit founder-approved scope governs. Report coverage as mapped IDs / applicable IDs separately from executed and passed requirements. N/A or deferred requires explanation and approval; no denominator manipulation.
- Reuse existing automated suites, historical evidence, and changed-path checks when relevant. Confirm that reference evidence matches candidate/configuration and that no later change invalidates it. Never infer success from code presence, number of tests, mock outcome or visual screenshot alone.
- Outstanding questions for founder/implementation review: private-link validity/continued booking access (G08), practical alternative-date handling (G09), supported launch scripts/fonts (G07), queued notification eligibility/backlog semantics and exact allowances (G01/G10), actual supported external CMS/device combinations (G03–G06), real-user study sample and authorized test environments (G12), current source attribution and policy (G11/G13). These are verification/decision boundaries, not scope additions.

**End of original planning sections (§§1–13).** No test run, regression, production action, feature change or sign-off is authorized or claimed by this document. Continue only with the separately requested test case preparation or authorized implementation stage.


## 14. Independent QA automation extension — Gemini handoff (Revision 1.1)

**Purpose:** Extend the existing independent QA framework, not application features. This section supplements §§1–13 and the 122-case manual workbook; the governing 381 acceptance IDs, UX contracts and manual/external sign-off gates remain unchanged. The automation contract is a proposed implementation approach authorized only to the extent of the founder's QA task; it is not evidence of implemented tests or a release approval.

### 14.1 Actual framework review and gaps (12 December 2026)

Repository: `jyotishsaha01/instantquote`. Application-under-test branch: `milestone-2/foundation` (STATUS recorded 4.12 as ready for local review at `24c5da5`; refresh and pin the actual application commit before testing). Independent QA branch: `qa-automation`. Use the existing independent QA checkout/worktree. Do not overwrite the founder's development checkout or copy stale application code from the QA branch onto the application branch. The GitHub Actions overlay already checks out an app ref and overlays QA files; preserve that separation.

| Inspected framework artifact (qa-automation) | Observed baseline / actual gap |
|---|---|
| `package.json` | Node 24+, existing Playwright Test TypeScript 1.63.0, Node unit/integration and QA scripts; no Phase 4 command and qa:all stops at Phase 3. |
| `tests/automation/playwright.config.ts` | Existing Chromium, conditional Firefox/WebKit, single worker, HTML/JSON/JUnit/failure reporters; Firefox/WebKit testMatch restricts execution to selected Phase 2 and Phase 3 specs. No Phase 4 cross-engine selector. Trace/screenshot/video currently off. |
| `tests/automation/fixtures/qa-fixtures.ts`, `clients/api-client.ts`, `clients/supabase-test-harness.ts`, `factories/test-data.ts`, `pages/` | Existing actor contexts, role fixture, client, local Supabase provisioning/cleanup, Mailpit client and page objects; extend these. The inspected role fixture maps UI Manager to DB admin; derive current roles from candidate, not assumptions. |
| `tests/automation/config/env.ts` | Rejects production flag and requires Supabase/Mailpit/test DB; Phase 4 must additionally verify effective destinations and isolated credentials/DB before destructive fixture work or worker execution. A flag alone is insufficient; test existing app environment validation rather than assume bypass. |
| `tests/automation/scripts/run-qa-pipeline.mjs` | Recognizes phase2/phase3/all for Playwright and phase3/all for Phase 3 runner. No phase4 selection or suite record. Unknown scope can omit Playwright; current migration flag is derived from integration success, not separate migration evidence. |
| `.github/workflows/qa-automation.yml` | Inputs only phase1/phase2/phase3/all; tag choices lack @phase4. Overlay installs locked application dependencies plus existing Playwright; do not replace the application lockfile with the old QA branch lockfile. Current workflow timeout 35 min; use bounded batches rather than arbitrarily enlarge it. |
| `tests/automation/traceability/coverage-matrix.json`, `phase3-requirement-evidence-map.json`, `test-metadata.ts` | Preserve existing prior-phase mapping and annotations. No Phase 4 manifest in inspected traceability directory. |
| `tests/automation/scripts/generate-dashboard.mjs`, `dashboard-aggregation.test.mjs` | Existing consolidated dashboard explicitly aggregates Phase 2/3, batch evidence and defects. Extend to Phase 4 with separate totals/status and stale-evidence guards, rather than a separate dashboard. |
| `tests/automation/phase3/run-phase3.mjs` and existing Phase 3 batches | Keep existing batch filters, fixtures, reports and test identities; preserve prior regression. Earlier source evidence is not Phase 4 execution. |

Application branch has existing focused Node tests in `tests/` (including website-integration, generator-sharing, enquiry-contact, quotation-revision, quotation-pdf integration, booking, pricing/conditions and foundation.integration). Inventory their actual assertions before authoring duplicate tests. Phase 4.13–4.15 are not recorded as complete in the inspected STATUS. No claim is made that the application has a vulnerability or that a specific feature is missing merely because independent automation coverage is not yet wired. The framework branch has been inspected, not executed.

### 14.2 Inputs, source ownership and resource efficiency

Required inputs for Gemini:
- Existing `AGENTS.md` and `GEMINI.md`, current application `docs/STATUS.md`, the active [Phase 4 Addendum](../resources/product/InstantQuote_Phase_4_Implementation_Addendum.md) Revision 1.0 (all requirement IDs and §22), this plan Revision 1.1, the supplied `InstantQuote_Phase_4_Manual_Test_Cases.xlsx` (122 unique cases, 381 IDs, all Not Run), and relevant existing [Phase 3 evidence](phase-3-test-evidence.md).
- Put the workbook once in the QA branch's existing `resources/qa/` directory, alongside the Phase 2 workbook. Do not regenerate the workbook or copy it into multiple folders. Its original download may remain a user backup. Preserve any actual future manual results; automation is a separate evidence channel.
- Use the application branch as authoritative code/requirements and QA branch as authoritative framework. Read exact source paths and current git status; use a clean isolated checkout of the candidate with an explicit QA overlay. Do not merge branches, force-push, overwrite application files, reset user work, or deploy. Only commit approved QA-specific changes to `qa-automation` (or an explicitly authorized QA feature branch). Refresh both refs at run time and record full SHAs, not just branch labels.
- Read relevant requirement and case rows for each batch. Reuse Phase 1–3 automation and the existing page objects, API client, harness, data factories, reporters and assertions. Avoid a new framework, second dashboard, second CI pipeline, separate documentation packs, duplicate test data systems or repeated full-repo audits.
- Implementation and execution are separate. If a target feature is not ready, retain its mapped tests as Not Run/Blocked with dependency; do not fabricate endpoints or alter the app to satisfy tests. Investigate discrepancies as application defects, test defects or environment blockers. Do not silently patch production/application code in this QA task.

### 14.3 Extension architecture and traceability contract

1. Use the existing Playwright Test TypeScript projects and test conventions. Add bounded Phase 4 specs under the existing `tests/automation/specs/` tree (e.g. a `phase4/` subfolder), and only the minimal additional POM/components/helpers for new customer, integration, sharing, lead, quote/PDF, acceptance, booking, email and analytics surfaces. Use semantic roles/labels and stable existing test IDs; avoid sleeps, brittle CSS and order-dependent cross-test records.
2. Keep deterministic pricing/unit cases in existing Node suites when they already cover the requirement; use Playwright for real customer/owner interaction and browser boundaries, API clients for direct authorization/validation, and local Supabase inspection for durable state. Prefer reuse by exact assertion reference, not a duplicate test for every ID. Only add a small Phase 4 nonbrowser batch runner if the existing Node/Playwright orchestration cannot express the needed deterministic cases; do not replicate the whole Phase 3 runner.
3. Add one Phase 4 machine-readable evidence map in the existing `tests/automation/traceability/` directory, following the existing conventions. Ingest the workbook once: preserve all 122 manual case IDs and all 381 source IDs. For each mapping record case ID, exact requirement ID(s), stage, scenario, expected assertion, layer, automation file/test title, data fixture, tag, owner of remaining manual evidence, coverage class (Automated/Partially automated/Not automated/Manual only/Deferred/Blocked) and actual run evidence reference. Use existing annotation helper; extend it compatibly for multiple IDs, or attach one annotation per ID without breaking old reporters.
4. Distinguish original workbook cases, executable tests and parameterized variations; do not add them together as one inflated coverage total. A single workbook case may map to multiple automated assertions/projects and manual steps. All 25 E2E IDs must be represented, including those with external steps that cannot be automated. Preserve 29 Phase 4.16 cases and 12 prior-phase regression cases. Validate source ID sets, no orphan/duplicate case IDs, no unknown references, no unsubstantiated coverage and no false Pass for partial verification. Previous Phase 2/3 entries remain intact; preserve prior IDs and reconciliation rather than rebuilding them.
5. Start with an explicit assertion-to-case gap assessment, and use existing automated evidence only when the candidate, environment, configuration and assertion match. Any retained old result is labelled historical; it does not become a current run pass. Add tests for missing coverage, not an arbitrary count target.

### 14.4 Automation delivery batches (use workbook IDs, no new product scope)

Run a batch at a time; stop for review after a coherent checkpoint. Cross-module tests reuse feature fixtures, rather than recreate entire systems. All counts and IDs below refer to existing manual cases; automation test counts will differ.

| Batch / tag | Stage and manual cases | Required executable evidence (add only missing assertions) |
|---|---|---|
| A Foundation and mapping @phase4 @smoke | All 381 IDs; all 122 case IDs; prior suites | Candidate/QA commit, local environment guard, smoke health, mapped assertion manifest; validate discovery, report aggregation and zero-test handling. Preserve existing phase commands and historical artifacts. |
| B Public and pricing @phase4 @pricing | 4.1–4.2, IQ-P4-01-TC001–005, IQ-P4-02-TC001–006; E2E-10/22/23 | Active publication, stable URL and safe public projection/assets; restore/pause/archive; anonymous renderer parity; independent exact/range/manual calculation, currency/tax/rounding and hidden-condition changes; local no-network repricing. |
| C Integration and distribution @phase4 @integration | 4.3–4.6, IQ-P4-03-TC001–011, 04-TC001–004, 05-TC001–004, 06-TC001–003; E2E-03–09 | Two-choice wizard, detected/corrected/unknown, save/resume, same connector and mode switch, multiple widgets, frame source/origin/bounds, honest verification/fallback, copy/URL encoding, QR decode PNG/SVG and stable target. Local CMS harness and separate actual external gates. |
| D Enquiry and lead @phase4 @enquiry | 4.7–4.8, IQ-P4-07-TC001–007, 08-TC001–004; E2E-10/11/19 | Anonymous three-step form, configurable validation, price/version race with reconfirmation, one durable receipt and usage/intent count, correct tenant/source; five statuses, persistent notes, filters/currency and CSV safety; cross-role and concurrent edits. |
| E Quote and PDF @phase4 @quotation | 4.9–4.10, IQ-P4-09-TC001–005, 10-TC001–004; E2E-12/13 | Original estimate and import, reviewed draft issuance, independent money and validity, immutable versions and stale approval, actual generated PDF content/branding/page count/watermark/access/long text and historical equality. |
| F Acceptance and booking @phase4 @conversion | 4.11–4.12, IQ-P4-11-TC001–005, 12-TC001–005; E2E-14–16 | Scoped private token, exact confirmation/terms, races and single receipt; revoked/expired/superseded states, native handoff boundary, optional booking/prefill/timezone, pending/manual confirmation/unavailable/cancelled, distinct histories and statuses. Review link-lifetime and alternative-date questions, not invented policy. |
| G Paid email @phase4 @email | 4.13, IQ-P4-13-TC001–008; E2E-02/17/18 | On readiness: event × plan × role × preference × recipient × state matrix; durable queue and bounded retry, concurrency, signed callback, suppression, provider status and ambiguous outcome; no Free intent or worker send; account/security mail remains available. Controlled local sink only. |
| H Analytics @phase4 @analytics | 4.14, IQ-P4-14-TC001–003; E2E-21 | On readiness: reconcile actual records and attribution, date/generator filters, zero views, unknown source, duplicate/test/bot exclusions, timezone boundary, tenant isolation and bounded query. No revenue/unique-person claim. |
| I Cross-cutting @phase4 @security @performance | 4.15, IQ-P4-15-TC001–007 and security portions of all above | Execute §14.5–14.7 controls; reuse focused negative tests and add missing boundaries, measured lab performance, accessibility smoke and evidence redaction. |
| J Full regression @phase4 @regression | IQ-P4-E2E-TC001–029, IQ-P4-REG-TC001–012 | All 25 end-to-end journeys (including manual/external steps), 4 release/visual/exploratory cases; current prior-phase regression, requirement reconciliation and actual founder gate. Full integrated run only when 4.13–4.15 are ready. |

Tag names/batches are proposed test organization, not new product modules. Use consistent exact tag tokens with existing Playwright tagging conventions; no requirement to create one spec per manual case. Use selective development runs; run complete Phase 4 and prior-phase relevant regression at the 4.16 checkpoint.

### 14.5 Additional security automation depth

The workbook already contains role/tenant, SSRF, origin, injection, token, paid entitlement, concurrency, and data-integrity cases. The following explicit assertions strengthen automation under the same IDs; they are not new acceptance IDs or authorization to attack external systems. All targets and accounts are controlled local fixtures. Reuse existing security coverage, not just advisor output. For each denied operation assert response semantics, absence of private content, unchanged DB/storage/outbox/usage, and a permitted positive control.

| Existing case anchors | Additional precise security assertions |
|---|---|
| IQ-P4-REG-TC002/003, IQ-P4-E2E-TC019, IQ-P4-15-TC001 (SP01/02/04/05/12–14) | Matrix for anonymous, owner/admin/manager/member/revoked and independent workspace B against each applicable read/write/delete/export/list/aggregate route and exposed table/storage policy. Substitute object identifiers and mismatched workspace/parent IDs; include direct normal-client RLS, not privileged setup. Test session expiry/sign-out, stale session after revocation, invitation/role escalation and last-owner rule. Verify cookie/session settings and cross-site state-changing requests/CSRF defenses where applicable, without assuming every endpoint uses cookies. Check private token scope/expiry/revocation, signed/authorized asset paths, public metadata/cache/referrer/log leakage, open-redirect boundaries on real redirect flows, no service-role key/browser bundle exposure. |
| IQ-P4-07-TC003/004/005/006/007, IQ-P4-09-TC004/005, IQ-P4-11-TC003, IQ-P4-12-TC004, IQ-P4-15-TC002 (SP03/09–11) | Schema/field allowlist, missing/unknown/duplicate or wrong-type fields, oversized/bounded payload, malformed Unicode/invalid control characters, negative/overflow and precision, hidden/inapplicable charges, stale versions and forged totals. Inert injection markers through customer text, notes, search, export, PDF and email; check safe rendering/parameterization, CSV formula neutralization. Same key same operation vs distinct legitimate request; same key different payload handled safely according to contract. Deterministically synchronize race participants (not sleep); assert one durable record/receipt/intent/allowance decrement and rollback/recovery on injected failure. Check rate-limit scope and normal customer recovery at configured boundaries; never brute force or stress public services. |
| IQ-P4-03-TC010/011, IQ-P4-04-TC003, IQ-P4-06-TC003, IQ-P4-15-TC003 (IE17/68, HC24–28, SP05–09) | Mock resolver/fetch and two local HTTPS origins: reject prohibited schemes/address classes and redirects to forbidden destinations, validate/pin DNS including changed/mixed results, bounded time/size/redirect and no credentialed fetch. Connector authorization state/replay/revocation/scoped form/page (where supported); no external installation without permission. Wrong origin, wrong frame source, malformed schema, excessive dimensions and cross-widget messages ignored; correct frame accepted. CSP/frame policy distinguishes permitted public widget and private pages; blocked frame has hosted fallback. Check no diagnostic business writes/notifications/analytics. |
| IQ-P4-10-TC002/003/004, IQ-P4-11-TC002 (PDF12–18, QA01/17, SP02/13) | Inspect actual PDF bytes and extracted text, correct content type/download access, draft watermark, historical renderer/content, safe filenames/paths and bounded asset/font/image/long-text handling. No private note, margin or secret content; invalid/revoked link cannot fetch historical or unauthorized file. Unsupported fonts produce explicit safe failure; no live external image fetch or new dependency without approval. |
| IQ-P4-13-TC002/005/006/007/008, IQ-P4-E2E-TC017/018 (EN12–20, SP12–14) | Test Free direct request, unauthorized queued Free intent and worker recheck with current entitlement; no usage debit/provider call. Valid/invalid reply-to and header injection markers; only authorized recipients/links, no secret/PII in report. Valid signed test callback vs invalid/missing signature, stale/replayed/duplicate and out-of-order provider events; terminal state/suppression consistent with actual approved policy. Race queue claims, transient/permanent/ambiguous provider outcome, bounded retry and no blind resend. Never activate SES or send to real recipients. |
| IQ-P4-14-TC003, IQ-P4-15-TC004/006/007 (BA10–15, SP14–24) | Bounded event payload/query window and no tenant leak in aggregates; deterministic known test/diagnostic exclusion; no identifying tracking beyond approved source policy. Validate public cache changes and private no-cache; check lockfile/license/artwork/font provenance and existing dependency vulnerability tooling, distinguish unsupported network checks from clean results. Review query plans and resource use locally; no unlimited-scale claim. |

Use allowlisted local target URLs and test-only synthetic fixtures. Security testing here is defensive verification of the user's application. Do not use real personal data, external victims, destructive actions, public scanning, unrestricted fuzzing, third-party credentials or production services. If any prerequisite is unavailable, mark Blocked and report it.

### 14.6 End-to-end automation, deterministic test data and exploration

- Full Free and paid journeys must use real browser UI at the critical customer and owner handoffs, then independently inspect durable API/DB records and outbox. Do not replace E2E with mocked success or merely call the same service function twice. Seed only prerequisites through the existing harness; create tested records through the actual application path. Use separate contexts for anonymous customer and each actor/workspace. Start from a uniquely named synthetic generator; derive URLs from actual published/private links. Trace record IDs from generator → enquiry → issued version → PDF → receipt → booking → notification → analytics. Each major side effect is asserted, not just final UI.
- Independent financial oracle: use exact decimal/minor-unit calculations separate from app engine, explicit expected line totals and tax/discount/rounding order. Use approved fixture $1,499+$650+$200=$2,349, 10% discount $234.90 → $2,114.10, plus $1,999/25% indicative deposit $499.75 fixture. Cover all configured supported rules/markets (35 industries/70 templates baseline, refresh actual candidate), exact/range/manual, hidden charges, min/quantity/area/tier, inclusive/exclusive tax and supported currency precision. Existing historical template defaults are not overwritten.
- Deterministic time and state: use supported clock injection/test fixture times for expiry, local midnight/DST, validity, analytics ranges and retries; avoid using real date assumptions. Use controlled network failures before/after durable commit; same-key retry vs distinct action; concurrency barriers with postconditions. Use a fixture-owned run ID, independent workspaces and separate paid plan fixtures; cleanup only tracked fixture IDs in finally/teardown. Do not clear unrelated Mailpit messages, rows, workspaces or shared state. Default serial execution until isolated parallelism is proven; no blanket retries hiding failures.
- Seeded randomized exploration supplements exact examples: preserve the workbook seed 412 and initial 20 bounded pricing combinations; record seed, generated sequence and first failing/minimized reproduction. Add bounded deterministic state-machine sequences for publish/pause/restore, draft/revision/accept, booking transitions, retry/cancel and workspace switching. Include invalid transitions, Unicode/field/quantity boundaries and intermittent controlled failures. Each action compares to independent allowed-state and monetary invariants; maintain a finite configured case/time budget, do not perform random mutations against production. Use existing runner/fixtures, no new property-testing framework unless justified.
- UI checks: preserve Section 22 layout/order, theme tokens, primary/secondary actions, progress/feedback, no demo-only controls; use role/name assertions, computed styles where stable, screenshots from fixed environment with masked dynamic IDs/time and fixture images. Establish founder-approved baseline screenshots before enabling pixel diffs; do not approve new baseline automatically or claim exact fidelity from a textual spec. Include actual PDF and HTML/plain-text email artifacts, independent QR decoder and real data assertions. Existing approved theme/free slot and licensed imagery preserved.
- Run representative 320/390/768/1440 widths and cross-engine smoke. Test keyboard navigation, dialog focus trap/return, accessible labels/status and automated accessibility scans if already available or specifically justified. Automated scans and WebKit emulation are supplementary, not WCAG certification or physical Safari/iOS evidence.
- Separate visual, compatibility, security, performance, functional, exploratory and manual/external dispositions. Never count a mocked CMS/provider/native-share check as a real external success.

### 14.7 Environment and performance safety

- Before any setup/cleanup/DB operation, verify actual app origin, Supabase API/DB host/project and Mailpit/worker destination are the dedicated isolated local stack, with test-only credentials. Reject unexpected/production targets even when INSTANTQUOTE_ENV is local. Do not override safety checks. Verify reused server is the pinned candidate, not simply a listening port; otherwise block. For controlled separate origins use an explicit allowlist. Redact environment values, tokens, private URLs and customer data from logs, traces and screenshots; use only synthetic data.
- Use candidate lockfile and compatible existing Playwright version, existing local backend command and controlled provider. No npm dependency churn, paid service, external security scan or browser platform upgrade unless separately approved/necessary. An external dependency or unavailable physical device must be explicit.
- Measure local pricing, LCP, CLS and interaction timing with representative typical/complex fixtures and explicit sample count, build mode, device/browser/network/cache and parent widget before/after. Use approved local pricing <200ms (earlier <=200ms boundary), LCP <=2.5s, eventual p75 INP <=200ms and CLS <=0.1; lab proxy not p75 field evidence. Check zero mandatory pricing API per ordinary input, 320px+ reflow, bounded scanner/email/PDF workloads and actual query plans. No invented thresholds for unapproved workloads, no production load testing, no new monitoring platform.
- Performance regressions should have reproducible measurement and impact, not arbitrary pass thresholds tied to noisy CI. Report target misses and actual evidence; founder decides tradeoffs. Production representative field measurements remain a separate release gate.

### 14.8 Pipeline, CI and reporting acceptance

The following changes are required for a working Phase 4 framework extension. Implement in the existing QA branch, not app code. Exact filenames/scripts may be adapted to existing conventions, but retain behavior and prior coverage.

| Component | Required change and verification |
|---|---|
| Playwright selection | Add Phase 4 tags/spec paths and relevant Chromium/Firefox/WebKit projects; expand existing testMatch intentionally so browser-relevant Phase 4 cases are discovered. Do not force API-only cases to repeat on every engine. Test discovery counts per project and tag; missing browser is Blocked/Not Run, not Pass. Use `--list` or existing equivalent to verify selected specs. |
| Commands and scope | Add Phase 4 and focused smoke/batch commands (proposed `qa:phase4`, `qa:phase4:smoke`); extend existing security/regression/ui/api and all where applicable. Update actual pipeline dispatch to recognize phase4 and all, pass @phase4 and selected batch; preserve existing phase2/3/default behavior and @all sentinel semantics (not literal @all). Reject unknown scope/tag/batch and empty required selection with nonzero exit; do not claim success when no tests ran. Validate legacy phase1 handling explicitly without falsely reporting nonexistent tests. |
| Existing CI workflow | Extend workflow_dispatch scope and suite options to phase4/@phase4 and optional bounded Phase 4 batch input. Preserve app_ref/qa_source overlay semantics, locked app dependencies and separate app/QA commit evidence. Include all Phase 4 test resources required by runner, but do not overwrite app code/lockfile. Keep production safety, isolated stack startup/cleanup and artifact upload even on error. Use current bounded timeout, split into batches if necessary; no automatic paid or external execution. |
| Runner status | Extend `run-qa-pipeline.mjs` and optional existing batch machinery to record Phase 4 status, run ID, exact command, selected cases, actual test counts, blocked/skipped/interrupted, retries/flaky status and reason. Mark actual build/typecheck/migration checks independently; don't infer migration success from integration pass. Fail selected mandatory suite on missing result, zero test discovery, failure, infrastructure blocker or unexplained skip; manual-only or not-selected scopes must be explicit and not falsely green. Keep genuine nonzero exit codes. |
| Evidence lifecycle | Clear only current run's disposable generated outputs or namespace by run ID; preserve historical reports, Phase 1–3 maps and static workbooks. Do not aggregate stale earlier results as current. Associate all runner results with app SHA, QA SHA, run ID, batch, environment and timestamps; reject missing/mismatched evidence. |
| Existing dashboard | Extend `generate-dashboard.mjs` to include Phase 4 case register, 381-ID traceability, coverage classes, real per-case/requirement result, layer, device, batch, defect and evidence filters/links. Keep prior phase tabs and totals. Separate manual Not Run, external Blocked, automated Pass and partially covered requirements; don't inflate totals by parameter variants, repeated browsers or mapped assertions. Add artifact links to current results and manual workbook. Extend `dashboard-aggregation.test.mjs` with mixed pass/fail/blocked/not-run, empty scope, partial and stale/mismatched results fixtures. |
| Failure diagnostics | Reuse existing failure reporter and HTML/JSON/JUnit/CSV outputs. Enable narrowly scoped failure screenshots/traces where safe (e.g. retain-on-failure) with sanitized synthetic fixtures and no credentials/private tokens exposed; use masking/redaction and avoid recording sensitive routes if evidence cannot be safely sanitized. Record exact repro/seed, actual/expected, case and requirement IDs, candidate, layer and error; group reproducible application defects separately from QA/framework defects and environment blockers. |
| Workbook / evidence | Maintain original workbook as manual source. Link executed automated evidence in existing reports/traceability map; do not overwrite manual status or create duplicate workbooks per run. If automated export of workbook status is later approved, preserve human entries and only populate a separate automation evidence field/sheet. Report source vs actual executed coverage; require human evidence for manual-only checks. |

#### Verified manual execution commands

- Full local Phase 1–4 regression, including isolated backend startup and cleanup:
  - `npm run qa:all:isolated`
- Headed local browser regression, including isolated backend startup and cleanup:
  - `npm run qa:all:headed:isolated`
- The runner owns port `127.0.0.1:3014`, requires the tracked migrations and local Supabase/Mailpit services, and preserves sanitized evidence under `reports/` and namespaced run evidence under `reports/runs/`.
- Current Functional Regression discovery on `phase4-qa-integration` selects 512 standard Playwright variations: 180 Chromium, 166 Firefox and 166 WebKit. Of these, 506 are runnable and six are static manual placeholders (two per browser). This is static discovery, not execution evidence; the selected-branch inventory can change.
- Its selected Phase 3 functional manifest covers 1,021 cases across pricing, fields, templates, regional, entitlements, E2E and release/quality batches. The separate 87-case Phase 3 security batch remains Unverified in this workflow.
- Open [InstantQuote Functional Regression](https://github.com/jyotishsaha01/instantquote/actions/workflows/scoped-regression.yml), click **Run workflow**, and select `phase4-qa-integration`. `expected_sha` may be left blank; the workflow records the full selected commit SHA and verifies an exact match if the field is supplied.
- Functional Regression reuses the CI runner for unit, integration, Phase 1–4 browser, Phase 3 and release-quality checks. The 13 non-security variations that failed in the earlier Full Regression inventory remain selected: CE18 parity, TC006 widget switching, IE25 approval persistence and P07 coexistence in Chromium/Firefox/WebKit, plus Firefox notification TC001. TC025 is also selected in all three browser projects.
- The other 10 of those 23 historical failed browser variations are explicitly `@security`-tagged and excluded: P04 resize/isolation, P05 wizard/security, and P08 popup matrix in all three browsers; TC003 cross-origin/security in Firefox. The current standard inventory has 131 `@security`-tagged browser variations (47 Chromium, 42 Firefox, 42 WebKit), plus the 87-case Phase 3 security batch; all are **Unverified** by Functional Regression and remain covered by Full Regression/security tests.
- Opt-in Phase 4 stress/endurance workloads and production, native-device, live-CMS, SES and founder release gates remain separately identified as **Unverified**; no production provider is activated. Functional Regression does not change or satisfy Full Regression release gates.
- The retained manual workflows are [Quick CI](https://github.com/jyotishsaha01/instantquote/actions/workflows/ci.yml), [Full Regression](https://github.com/jyotishsaha01/instantquote/actions/workflows/regression.yml), [Functional Regression](https://github.com/jyotishsaha01/instantquote/actions/workflows/scoped-regression.yml) and [QA Automation](https://github.com/jyotishsaha01/instantquote/actions/workflows/qa-automation.yml). Quick CI and Full Regression keep their automatic triggers; select a ref containing the shared runner for those workflows. QA Automation retains its own runner and existing triggers. No workflow run is implied by discovery or this plan.

- R07-B4.3 compared both hosted attempts of [run 51580450647](https://github.com/jyotishsaha01/instantquote/actions/runs/51580450647) at `c212b18`. WebKit widget TC006 timed out waiting for the enquiry response in both attempts. Firefox notification TC001 timed out on the password-reset POST in attempt 2. Both passed in the targeted macOS production run and remain unresolved on hosted Ubuntu. The runner now preserves bounded request lifecycle counters on failure. WebKit prefetch errors and PDF focus restoration were addressed separately. IQ-REL-0019 and IQ-REL-0021 remain strict and failed downstream of the browser failures.

- Follow-up [run 51600063015](https://github.com/jyotishsaha01/instantquote/actions/runs/51600063015) at `8115ea5` isolated the remaining failure to the WebKit inline submit click. The popup path completed, the inline fields were present and filled, and the response wait expired before the click completed or any matching POST appeared. `widget-only` repeats the exact scenario on five independent Ubuntu runners. `widget-with-wizard` adds one preceding functional wizard case on each runner. Both temporary modes require the integration ref and a reviewed SHA. Diagnostic passes leave the rest of the regression inventory and release gates Unverified.

- [Run 51608403358](https://github.com/jyotishsaha01/instantquote/actions/runs/51608403358) reached the same WebKit test in all five jobs. Each popup enquiry returned HTTP 201 and persisted one row. Each inline submit was blocked by pointer interception before a click or POST, with zero rows persisted. [Run 51610415294](https://github.com/jyotishsaha01/instantquote/actions/runs/51610415294) identified the fixed floating launcher as the pointer interceptor in all five matching WebKit jobs. The widget now hides a floating launcher while its bounds overlap an inline quotation iframe and restores it when the overlap clears. A controlled fixture using the actual widget assets verified the regression and fix in Chromium, Firefox and WebKit. The hosted widget journey then passed all five widget-only jobs and all five [widget-with-wizard jobs](https://github.com/jyotishsaha01/instantquote/actions/runs/51632845009), including both persisted submissions. Attempt 2 of the latter run failed at the wizard’s unknown-platform heading (IQ-P4-03-TC001/TC007). The artifact omitted the current screen and detection/save requests. The diagnostic now captures those signals for the same wizard step.

- R07-B4.3 Functional Regression passed on `933c154` in [run 51638999188](https://github.com/jyotishsaha01/instantquote/actions/runs/51638999188) with 1,939 passing results and zero failures. The independent `security` mode selects three reviewed defensive scenarios per browser for loopback environment safety, tenant isolation and dependency provenance. It accounts for the other 122 browser variations and all 87 Phase 3 security cases as Unverified, with each identity in the artifact. A passing scoped run leaves Full Regression and all release gates Unverified.

Pipeline self-tests must demonstrate: Phase 4 selection discovers/runs actual intended tests; phase2/phase3 still select old suites; all includes Phase 4 exactly as intended without redundant repeated executions; @all resolves to scope default; invalid/empty selection fails; intentional controlled assertion failure produces nonzero exit and artifact; blocked prerequisite fails required run; stale result is not aggregated; manual-only cases remain visible and not counted as executed. Do not trigger the full pipeline merely to prove documentation changes.

### 14.9 Manual/external gates that automation cannot close

Keep separate planned checks and evidence owners for actual Android/iOS and paper QR scans, installed-app handoffs, native Safari/Windows/Firefox as required, actual screen readers, founder UI comparison and original reference screenshots, independent novice installation/onboarding, WordPress directory/public HTTPS installation and real Gutenberg/Elementor rendering, supported live Wix editor/render, actual mail-client presentation, SES production access/domain/deliverability, representative production performance and policy decisions. Controlled local tests can prove applicable logic but cannot close these gates. PDF supported character limitations, private-link lifetime vs quote validity/booking access, alternative-date handling, source attribution, queued email policy and both Phase 3 deferrals remain tracked in §11. No artificial Pass from screenshots, mock endpoints, static markup, test count, browser emulation or a successful build.

### 14.10 Gemini acceptance and stop conditions

For the first authorized framework task: synchronize/pin the two branch refs safely, inspect the existing QA harness, ingest/map the supplied workbook and implement Phase 4 selection/reporting plus a small executable smoke slice on currently ready functionality. Report exact commands, discovery counts, actual pass/fail/skip/blocked and files changed. Preserve prior cases; no app fixes, billing activation, live communications, full regression or Phase 5. Stop and request approval before next batch. For subsequent authorized QA batches implement only gaps, run targeted assertions and record genuine defects with evidence. Final full Phase 4 verification plus relevant previous phases occurs only when 4.13–4.15 are ready and founder authorizes 4.16. Critical/High defects and missing mandatory manual evidence block technical sign-off; founder explicitly decides medium/low deferrals and progression. The framework itself is not a product sign-off.

**Document review result:** inspected workbook and exact addendum match all 381 acceptance IDs; 122 unique cases, 22 worksheets, all Not Run. No new manual cases or requirement IDs are required merely to introduce automation. The missing detail is execution architecture, framework integration, security assertion depth, evidence discipline and scope controls, supplied here. No tests or application code were changed during this review.
