# InstantQuote — Phase 4 Implementation & Gap Closure Addendum

**Revision:** 1.0 — consolidated stages 4.1–4.16 | **Date:** 11 December 2026 | **Requirements planning:** finalized discussion scope, consolidated at founder request | **Technical sign-off:** not verified | **Register:** 381 local traceability entries

## 1. Purpose and execution rules

This is the single consolidated Phase 4 addendum for the existing InstantQuote application. Follow the same implementation and gap-closure approach as the Phase 3 Implementation & Gap Closure Addendum v1.0. Replace revision 0.2 at the same resource path, retain prior IDs and stage section numbers, and do not create another parallel addendum. This is a planning reference, not authorization to implement all stages or evidence of completed code.

Sources: founder discussions on Phase 4.1–4.16 (including subsequent UX corrections, demonstrations and theme approval); Phase 3 Implementation Addendum v1.0, especially section 1 and stage 3.14; Phase 0 product vision and Master Knowledge v2.2 as governing background. Preserve canonical module/PESR IDs and repository task numbering. HP01–12, CE01–18, IE01–70, PW01–22, SQ01–25, HC01–28, ES01–32, LM01–18, QM01–20, PDF01–18, QA01–20, BR01–20, EN01–20, BA01–16, SP01–24 and RT01–18 are the local IDs established in the Phase 4 discussions. Overlapping entries map to one implementation and shared evidence; 381 IDs do not mean 381 separate features. Latest explicit founder decisions supersede older proposals only where they conflict. Do not silently change commercial entitlements or scope.

- Read existing AGENTS.md, STATUS.md and the authorized stage of this addendum, plus relevant dependencies. Reuse the existing resource directory; no new README, duplicate requirements, status files or general repository audit. Minimally update AGENTS.md only if phase-specific instructions or the active addendum reference need correction. Do not reread the entire knowledge library for each task.
- Inspect relevant code/tests and current authorized branch/diff/checkpoint. Classify requirements VERIFIED WORKING, PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED. Reuse verified implementation; fix only necessary gaps. Preserve user changes, existing functionality, UI, RLS, auth, APIs, schema, engine, renderer and published/issued historical records. Do not rebuild Phase 3 work or remove features.
- Work only on an explicitly authorized stage. If a minimal prerequisite is needed, identify it and keep its canonical ownership. Run targeted functional, negative/security and changed-path regression tests; broader integrated regression at 4.16. Test with synthetic data in authorized non-production environments. No paid services, production changes, destructive migrations or deployment without permission. Review licenses and retain notices for any reused open-source components. Prefer existing dependencies.
- Update existing STATUS.md concisely with actual evidence (commands/results/environment, grouped requirement IDs, first unfinished item, deferred items, blockers, next task and commit). Commit verified changes locally as authorized; push only to the authorized branch when requested or already authorized by governing workflow. Never overwrite uncommitted work. Stop after the authorized stage for founder review. Do not mark manual or external platform tests passed when unrun, or simulate successful real installation/sharing.
- Model recommendation for implementation: strongest suitable coding model available (user has selected GPT-6.2 Sol), High reasoning for public access, integration, sharing security and data integrity. Use Medium only for isolated low-risk UI tasks, Extra High for genuinely complex unresolved architecture/security issues. Implementation mode for authorized implementation; planning mode for material unresolved design. Choose per task rather than assume current model availability or waste quota on repeated planning.

### 1.1 Binding cross-stage decisions

- Target: small and medium service businesses, including sole operators, freelancers, agencies and businesses with no website or operating solely via WhatsApp/social media. Website ownership, a desktop computer, a plugin, coding, manual API keys or a support call must never be required for the core publish/share/receive-enquiry workflow. The technical complexity belongs to InstantQuote, not the customer.
- All core owner workflows and end-customer experiences are mobile-accessible; external website editors may impose desktop, subscription, permission or plugin restrictions. Explain these honestly and provide immediate hosted-link fallback. Never force setup to continue using a live form.
- One shared configuration, renderer, deterministic pricing engine, public access layer and lead management workflow for hosted pages, button links, inline and popup forms. QR codes and shared links use the stable generator URL. Never create separate engines, schemas or industry-specific applications. End-customer registration is not required.
- Distinguish a reusable public quotation generator from a private, customer-specific formal issued quotation. Draft changes are private; publish atomically switches to immutable published version; stable generator URL across edits, republish, pause/resume and restoration. Restore as draft then validate and republish as a new version (Phase 3.14). Never rewrite previous snapshots. Individual issued quote amount/terms/validity/history stay unchanged. No customer Reject/Decline button or dedicated revision-request workflow (Phase 3 decision); no payment collection or confirmed booking implied by estimate.
- Public projection includes only safe selling configuration. Private margin, cost, markup, pricing suggestions, test fixtures, drafts, tenant secrets, private customer data and administrative credentials never enter public UI/API/bundles/links/embeds. Browser calculation is preview; server recomputes from trusted version before accepting submissions (4.7 scope), validates applicable fields, entitlements and idempotency, and requires review if version/price materially changes. Preserve compatible answers; no silent substitution.
- No advertising in any end-customer quotation surface (hosted, inline, popup). Existing plan eligibility and role policies remain authoritative. Basic direct sharing, QR, button, inline and popup integration are intended for Free as well as paid plans, within existing eligible form limits; no separate basic integration fee. Do not invent new quotas, premium restrictions or downgrade behavior. Phase 3 advanced condition authoring and advanced pricing testing remain Agency/founder-only; execution of eligible preset conditions remains available to regular plans.
- Avoid redundant choices. If two options perform the same function with the same result, merge them unless a genuine customer benefit exists. Progressive disclosure, recommended defaults, plain language, easy Back/Skip/Resume, clear success/error and no dead ends. Do not create a full website builder, a social media publishing platform, full CRM, separate popup plugin or complex animation/QR design studio.
- Targets (not measurements): first basic publication <=5 min; direct share ~10 sec; supported website button ~1 min; supported widget installation 2–3 min (earlier baseline <=2 min remains aspirational); >=90% independent installation success on supported scenarios. Report prerequisites and measure actual user times including setup overhead. Local calculation <=200 ms; 320px+ without horizontal overflow; WCAG 2.2 AA target; LCP <=2.5s, INP <=200 ms, CLS <=0.1 at p75 when representative measurement is available. Test Android/iOS, mobile/tablet/desktop, common browsers and real supported platform contexts before advertising compatibility. No target is achieved merely by documenting it.


### 1.1a Founder-approved simplicity and design fidelity gate (applies to every stage)

The founder explicitly approved the demonstrated experiences and requires the application to remain simple and user-friendly despite the growing feature list. This is binding: overall experience takes priority over feature count. Preserve the approved visual hierarchy, screen flow, branding, spacing, responsive layout, primary actions, error/recovery states and meaningful interactions; do not replace them with generic administrative forms. The illustrative demo data and simulated controls are not production data or UI requirements. See each stage's design reference, section 17 for the summary and section 22 for the binding screen-by-screen implementation contract. Read only the matching subsection for the authorized stage; do not repeatedly read the entire file.

- Default to the shortest complete workflow; sensible preselected defaults, one prominent primary action per state, optional advanced controls revealed only when needed. Do not force users to configure every capability. Merge redundant choices; do not add steps solely to expose features. Keep optional booking, integrations, PDF customization and notification settings out of the way of customers who do not need them.
- Reuse information already provided, shared components and existing navigation. Avoid separate dashboards, duplicate actions or new menus for functionality that belongs in an existing screen. Preserve existing valid functionality; if simplification changes an approved workflow materially, obtain founder approval rather than silently dropping it.
- No new feature or substantial scope expansion without a demonstrated customer need and explicit founder approval; record optional ideas as deferred rather than implement automatically. Prioritize ease of first use, conversion, mobile usability, reliability and low support/maintenance cost. Security and accurate outcomes are not optional simplifications.
- Acceptance requires actual desktop and mobile screenshots of key implemented states, a visual comparison against approved descriptions, and focused end-to-end interaction evidence. Report deviations and usability obstacles, not just passing test counts. Verify first-use flow with representative nontechnical users before commercial sign-off; screenshots alone do not establish usability. Use existing test/evidence locations, no duplicate documentation. Do not claim pixel-identical output from descriptive references alone; resolve material visual ambiguities with founder review. Reproduce the demo without discretionary visual or interaction changes, and do not replace working actions with simulations.

### 1.1b Final subscription correction — business transactional emails paid only

The founder explicitly changed 4.13: automated enquiry, quotation, acceptance and booking emails to businesses/end customers are restricted to eligible paid plans (Starter, Growth, Agency). This decision overrides earlier free-email proposals and all upstream references to notification workflows. Essential account/security emails remain governed by existing account policy and available to all; Free retains in-app status, manual sharing/contact, PDFs and all agreed basic quotation workflows within approved limits. Hide paid email settings for Free and enforce eligibility server-side at intent creation and delivery. No numerical limits invented. Basic analytics remains available on all plans. See EN20 and section 18; no commercial billing activation is authorized.

### 1.2 Phase 3 deferred items — carry forward unchanged

| Item | Status | Handling |
|---|---|---|
| Subscription Downgrade Policy | DEFERRED | Proposed closure in Phase 6 billing before commercial activation; exact grace, entitlements, premium live configuration behavior and downgrade semantics remain unresolved. Do not hardcode, silently strip features, delete history or invent commercial policy in Phase 4. |
| Outstanding Manual Testing | DEFERRED | Execute Phase 4-relevant outstanding tests when dependency is used, especially pricing, public access, publication and tenant isolation. Complete relevant browser/device/accessibility and critical workflow manual checks before Phase 4 technical sign-off; other remaining checks before private beta as applicable. Record exact cases, devices, evidence and blockers; cannot mark blanket complete. |

Phase 3 is founder-reported complete with these two deferrals, not independently verified by this report. Any critical dependency failure blocks reliance on that capability and must be fixed or escalated. No silent removal of deferred items from STATUS.md.

### 1.3 Scope and ownership

| Stage | Discussion scope | Status |
|---|---|---|
| 4.1 | Public hosted quotation pages | Finalized for planning |
| 4.2 | Public customer quotation experience | Finalized for planning |
| 4.3 | Website inline integration and guided installation | Finalized with revised no-code flow |
| 4.4 | Popup quotation widget and free photography theme | Finalized for planning |
| 4.5 | Shareable links, QR codes and real app sharing | Finalized including direct app sharing |
| 4.6 | Integration health checker | Finalized for planning |
| 4.7 | Customer enquiry submission | Finalized for planning |
| 4.8 | Lead management dashboard | Finalized for planning |
| 4.9 | Quotation management and history | Finalized for planning |
| 4.10 | Professional PDF quotation generation | Finalized for planning |
| 4.11 | Quotation acceptance and customer communication | Finalized for planning |
| 4.12 | Booking requests | Finalized for planning |
| 4.13 | Transactional email notifications | Finalized — paid only |
| 4.14 | Basic business analytics | Finalized for planning |
| 4.15 | Integration security and performance | Finalized for planning |
| 4.16 | Regression testing and phase sign-off | Consolidated at founder request |

## 2. Stage 4.1 — Public hosted quotation pages

### 2.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| HP01 | Stable, unique public URL for each reusable generator; use existing published identifier, not an additional competing link system. |
| HP02 | Anonymous access without login or end-customer account; no dependence on owner session. |
| HP03 | Load only active published configuration and public-safe assets; unpublished edits never affect live view. |
| HP04 | Render business-specific branding, images, typography, layout and industry-relevant fields using existing renderer; free templates equally professional. |
| HP05 | Reuse existing universal pricing engine and approved calculation semantics. |
| HP06 | Responsive desktop/mobile view, usable from 320px and keyboard accessible. |
| HP07 | Owner can copy and open public link from publication success/dashboard with clear feedback. |
| HP08 | Republish and restore-as-new-version reflect on subsequent loads at same URL; handle old sessions safely, preserve historical issued quotations. |
| HP09 | Invalid, paused, unpublished and archived links show professional unavailable state; no private existence details, no new submissions for inactive generators. |
| HP10 | No private workspace data, drafts, cost/markup/margin, credentials or cross-tenant leaks in public projection; server authorization for owner actions. |
| HP11 | Lightweight loading, safe public caching keyed by published version and appropriate invalidation; never cache private data publicly. |
| HP12 | Display configured currency, estimate status, applicable business terms and disclaimers; no false payment or booking confirmation, no ads. |

### 2.2 Workflow, dependencies and verification

Owner creates/tests/publishes in Phase 3 → receives stable public link → shares or integrates → anonymous customer accesses active generator → configures services using shared pricing engine. Stage 4.2 owns interactive experience; stage 4.7 owns persistence and authoritative submission flow. Do not introduce duplicate public routes solely to satisfy this stage. Do not remove already working submission behavior.

Focused acceptance: published URL incognito, two independent workspaces, stale draft unchanged, updated version at same URL, restore without historical mutation, invalid/unpublished/paused/archived link, sanitized API/network response, pricing fixture, responsive view, correct copy/open actions. Test public cache invalidation and inactive access denial on changed paths. Record any untested mobile/device cases.

### 2.3 Stage execution instruction

Implement only authorized 4.1 gaps; inspect existing publication/public routes and relevant tests. Follow section 1, verify HP01–12, retain both deferrals, update STATUS.md and stop. Recommended: High reasoning, implementation mode.

## 3. Stage 4.2 — Public customer quotation experience

### 3.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| CE01 | No end-customer registration or forced login. |
| CE02 | Render industry-specific fields, terminology, imagery, layouts and CTA using common configuration. |
| CE03 | Real-time deterministic local price updates without a separate calculate action or request on every input. |
| CE04 | Dynamic conditional visibility/dependencies; exclude hidden or inapplicable charges and validate applicable values. |
| CE05 | Transparent reconciled breakdown of package, extras, tax, discounts, charges, total and indicative deposit where configured. |
| CE06 | Clear package and add-on selection; reuse eligible rules and validated defaults. |
| CE07 | Helpful field-level validation, clear required/optional state, bounded inputs and accessible errors. |
| CE08 | Preserve compatible answers on Back/Next within session; allow editing without restarting. |
| CE09 | Mobile-first responsive touch-friendly layout, no horizontal overflow or clipped actions. |
| CE10 | Correct configured currency precision, locale, taxes and discounts; no automatic FX or invented tax rates. |
| CE11 | Support exact estimate, estimated range and manual review; no fabricated price or formal issuance. |
| CE12 | Keyboard/screen reader operation, labels, focus and error announcement; WCAG 2.2 AA target. |
| CE13 | Visible relevant quotation terms, disclaimers and estimate status; no false payment/booking confirmation. |
| CE14 | Single-page and multi-step layouts; progress indication for multi-step and persistent price summary when practical. |
| CE15 | Configured customer contact interface near end, collect only necessary data; real persistence/consent submission in 4.7. |
| CE16 | Graceful loading/error recovery, preserve inputs after recoverable errors; reconfirm materially changed price/version. |
| CE17 | No third-party advertisements or forced marketing interaction. |
| CE18 | Same renderer, field semantics, brand and calculation across hosted, inline and popup contexts. |

### 3.2 UX and demonstration standard

Use wedding photography reference quality across all industries, not an identical layout for every industry. Show relevant questions only, clear selected state, editable prior answers, live price impact, optional vs required information, simple progress and configurable action wording. The owner must not need to configure technical behavior to achieve a professional default. Keep private rule suggestions/costs out of public view. Public quote preview must not claim enquiry sent, payment received, reservation booked or formal quote issued until corresponding verified event. Do not duplicate builder/studio controls from Phase 3.

Golden illustration: Essential $799, Signature $1,499, Luxury $2,499; extra hour $150, album $200, film $650, drone $250. Signature + 2 extra hours + album = $1,999, indicative 25% deposit $499.75 if enabled. Values are sample-only and editable; no hardcoded engine rates. Use existing approved catalogue fixtures if they differ; report mapping. Preserve Phase 3 tax/range/tip/charge/conditional semantics.

Focused acceptance: supported field types, conditional hidden-value exclusion, calculation fixtures including ranges/manual review, correct taxes/currency, mobile and desktop, keyboard navigation, progress/back, recoverable error retention, stale version handling, no private data, same renderer across contexts. Actual submission tests deferred to 4.7 except affected existing functionality.

### 3.3 Stage execution instruction

Implement only authorized 4.2 gaps; reuse 4.1 public projection and Phase 3 renderer/engine. Verify CE01–18, update STATUS.md and stop. Recommended: High reasoning, implementation mode.

## 4. Stage 4.3 — Website inline integration and guided installation

### 4.1 Final onboarding decision (supersedes earlier three-choice screen and HTML-first flow)

Immediately after successful publication, show **Your quotation is live!** with only two action choices:

1. **Connect my website** — choose **Add a quotation button** (opens hosted page) or **Display inside my website** (inline or, after 4.4, popup display mode on compatible integration). Continue to the tailored wizard only when needed.
2. **Share my quotation directly** — immediate link and sharing options, no installation or website required. Includes both customers without websites and those who prefer to connect later. Do not retain separate “No website” and “I'll connect my website later” options; they produce the same outcome. Website connection remains discoverable in dashboard and can be started later.

All three basic integration methods (direct link, website button, integrated widget) remain available, can coexist, and use the same form/version and lead management. Popup is an additional widget display mode, not a separate installation. The normal owner experience never shows programming code. Optional advanced HTML embedding may be hidden under advanced settings for technically capable customers; do not make it the default or require it when platform integration fails. Never force installation to share a link.

### 4.2 Guided wizard — approved flow and branching

- Enter website address. Detect likely platform from public metadata, HTML signatures, assets and headers with confidence assessment, bounded safe requests, SSRF protection. No paid detector or AI dependency. Confirm likely detection; let owner correct it. If uncertain or failed, offer manual selection and “I'm not sure”; do not claim certainty or block usage. Unknown/no permissions/unsupported platform: offer hosted link, guided button if available, or handoff to website administrator.
- Website button path: explain in plain language how to open visual editor, add/select button, label it and attach quotation URL, then publish. No plugin or account connection solely for button link. Verify actual published destination. Avoid extra steps when only link is needed.
- Widget path: select simplest supported installation method. WordPress/Elementor: one shared plugin, guide directly to plugin directory/installation screen where supported, install/activate once, connect securely without pasted API keys, select existing quotation and actual available page, preview placement (homepage/services/dedicated page where supported), approve changes explicitly, publish and verify. No manual ZIP in normal listed-plugin flow. Administrator rights, supported WordPress configuration, directory approval and compatible editor are prerequisites; never claim plugin listed or auto-installed unless verified. Do not force Elementor phone editing or claim unsupported mobile editor works. Wix: guide to supported URL embed, no HTML or unnecessary plugin/account connection. Other platforms: only offer verified native capability; otherwise button/link fallback. No fake page names or automatic modification without authorization.
- Use sensible branding, responsive sizing defaults and optional visual customization. Preview before modifying website; support explicit authorization, scoped connection, revoke/disconnect and remove without deleting quote. Auto-create a dedicated page only on compatible connector and with explicit approval; do not overwrite existing content.
- Actual verification: distinguish reachable website, detected link/widget, expected published form/version and public rendering. Do not label full installation healthy from a static fetch alone. Stage 4.6 owns comprehensive diagnostic/health checker; reuse its eventual services. Show honest pending/failed/unknown, helpful next action, retry, save/resume, and immediate hosted link. Store installation progress safely within appropriate workspace. No credentials in browser logs; do not transmit customer PII to parent page.
- Once connected, changes to published configuration update new loads everywhere without reinstalling; retain safe stale-session handling. Multiple forms and multiple widgets may coexist independently. Users may add/remove/change integration mode later. Direct sharing always remains accessible.

### 4.3 Platform delivery priorities

| Platform | Standard no-code path | Boundary |
|---|---|---|
| WordPress | Shared plugin with Gutenberg block, guided connect and placement | P0 before commercial release; basic iframe/hosted path reusable now; directory approval external |
| Elementor | Visual widget within same WordPress plugin | P0 before commercial release; platform mobile editor restrictions apply |
| Wix | Supported URL-based site embed | P0; test actual embedding, resizing and permissions |
| Shopify | Native app block | P1; do not simulate availability, app approval/install requirements external |
| Squarespace | Supported URL-based embed if compatible | P1; verify platform/plan restrictions |
| Webflow | Website button initially; native integration later | P1 native, button/link available where supported |
| Custom/unknown | Direct link or guided website button; optional advanced HTML | P0 fallback; do not assume editor capabilities |

No separate platform plugins unless justified by supported integration needs. Plugin directory installation and native connector authorization/placement must be tested, not assumed from platform documentation. Schedule P0 connector work before commercial release; do not interpret every external approval as already satisfied or every connector as mandatory in the current coding task. The owner can receive leads without any connector.

### 4.4 Functional and technical acceptance register (IE01–70)

| ID | Requirement / acceptance condition |
|---|---|
| IE01 | Generate compatible iframe/embed internally from stable published identifier; normal UX no raw code. |
| IE02 | One-click copy for optional advanced embed only; normal copy actions use URL, not programming code. |
| IE03 | Tailored platform installation instructions, short visual/plain-language steps. |
| IE04 | Responsive iframe-based rendering, isolation from parent styling. |
| IE05 | Automatic height adjustment on supported parents; authenticated-by-origin/source bounded resize messaging. |
| IE06 | Sensible width/fallback height defaults with optional visual settings. |
| IE07 | Published business branding without separate embed-specific design requirement. |
| IE08 | Reuse hosted renderer and pricing engine. |
| IE09 | Live integration preview; label simulated placement honestly until actual verified. |
| IE10 | Republish updates all new loads without replacement/reinstall. |
| IE11 | Support multiple forms across one website. |
| IE12 | Multiple widgets on one page isolated by instance; no cross-talk or ID collisions. |
| IE13 | CSS/JS isolation; no global parent modifications unrelated to widget. |
| IE14 | Clear loading, unavailable, error and failure recovery. |
| IE15 | Visible hosted quotation link fallback when embed cannot load. |
| IE16 | No dependency on third-party cookies or owner auth for public quote. |
| IE17 | HTTPS, scoped frame policies and secure cross-origin messages. |
| IE18 | Lightweight, lazy load where appropriate; measure parent page impact. |
| IE19 | Privacy-conscious source attribution, unknown when not verifiable. |
| IE20 | No advertisements on embedded forms. |
| IE21 | Enforce existing entitlements; do not invent downgrade policy. |
| IE22 | No customer authentication required. |
| IE23 | No-code-first installation for supported paths. |
| IE24 | No programming code visible in standard installation journey. |
| IE25 | Secure account connection wizard where required; minimal permissions. |
| IE26 | Visual selection of eligible published quotation. |
| IE27 | Native drag-and-drop block/widget where supported; shared WordPress plugin. |
| IE28 | Automatic responsive sizing and sensible defaults. |
| IE29 | Automatic installation verification where evidence permits; honest unknown otherwise. |
| IE30 | Short step-by-step instructions adapted to selected method. |
| IE31 | Code-free removal/disconnection without deleting generator or leads. |
| IE32 | Code-free hosted-link/button fallback for unsupported platforms. |
| IE33 | Advanced HTML hidden by default and never a mandatory fallback. |
| IE34 | Independent non-technical user installation testing, measure completion and time. |
| IE35 | No manually copied API keys or credentials. |
| IE36 | Mobile-first responsive wizard. |
| IE37 | Attempt automatic platform detection from entered website URL. |
| IE38 | Direct navigation to supported installation screen; no invented links. |
| IE39 | Directory-based plugin installation without manual ZIP once listed; approval is external. |
| IE40 | Secure scoped authorization without manual credentials. |
| IE41 | Visual selection of available page and quotation; review actual placement. |
| IE42 | Optional dedicated quotation page creation only where supported and explicitly approved. |
| IE43 | Real integration verification shared with IE29/4.6; no mock success. |
| IE44 | Save and resume incomplete installation safely. |
| IE45 | Immediate hosted-link fallback, including after failed setup. |
| IE46 | Plugin never mandatory to use InstantQuote. |
| IE47 | Android/iOS independent installation testing where external editor supports it; document restrictions. |
| IE48 | Plain-language explanation when external editor needs desktop/permissions/plan. |
| IE49 | Website ownership not required. |
| IE50 | Direct sharing, website button and integrated widget all available. |
| IE51 | Recommend suitable integration method without forcing choice or hiding alternatives. |
| IE52 | Skip website integration; merged direct-sharing entry, no redundant skip choice. |
| IE53 | Multiple integration methods may coexist. |
| IE54 | Add/remove/change integration methods later. |
| IE55 | All methods use same active published generator/configuration. |
| IE56 | Centralized lead workflow regardless of source (4.7/4.8 ownership). |
| IE57 | No separate fee for basic integration; existing approved plan allowances apply. |
| IE58 | No loss of core quotation/lead functionality for no-website businesses. |
| IE59 | Plain-language labels, no technical jargon required. |
| IE60 | Progressive disclosure of advanced settings. |
| IE61 | After publication, direct sharing immediately accessible; actual lead readiness verified in 4.7. |
| IE62 | No mandatory support call or technical assistance on supported core workflows. |
| IE63 | Lightweight automatic platform detection using public signals. |
| IE64 | Confidence-based result; do not guess with false certainty. |
| IE65 | Manual correction of detected platform. |
| IE66 | “I'm not sure” option. |
| IE67 | Nonblocking fallback when detection fails. |
| IE68 | Secure scanner: public HTTP(S) destinations only, reject internal/private/loopback/link-local/cloud metadata and unsafe redirects; validate DNS and resolved destination, limit redirects/time/size, rate limit; no credentialed fetches. |
| IE69 | No paid API/AI dependency for basic detection. |
| IE70 | Incomplete/failed integration never prevents use of published quotation. |

### 4.5 Architecture, security and test evidence

Use iframe-first shared rendering, with optional lightweight resize helper where parent integration supports it. No mandatory JS code pasted by owner; plugin/native adapter can generate it internally. Frame route permits intended embedding only; private dashboard/admin/session endpoints remain protected against framing. Cross-window messages validate allowed origin, source window/instance and payload shape; use exact target origin where possible, no wildcard for sensitive data, bounded dimensions and no customer PII or credentials in resize messages. Apply scoped server-side authorization, short-lived/replay-resistant connection flow, least privileges and revocation; never grant unrestricted website writes. Sanitize owner-supplied markup and URLs, preserve public vs private cache separation, avoid arbitrary network scans. These are technical acceptance clarifications of agreed security principles, not new customer features.

Focused acceptance: two distinct entry actions, all three methods, no-site/mobile share, known/unknown/corrected platform, no plugin on button path, supported plugin directory flow (or truthful external blocker), visual placement preview/authorization, denied permission, no silent writes, secure connect/revoke, save/resume, duplicate widgets, iframe layout/mobile/resize and fixed-height fallback, republish without reinstall, archive/unavailable fallback, source attribution, actual verification vs unverified state, malicious URL/redirect/DNS and cross-window message tests, tenant isolation, no cookies required, no ads, nontechnical user usability. Test supported platforms on real sites or clearly identify sandbox/test fixture limitations. Do not declare marketplace approval, mobile editor support or plugin installation verified by prototype alone.

### 4.6 Stage execution instruction

Implement authorized 4.3 gaps only, using latest revised UX rather than earlier HTML-first or redundant three-choice designs. Read sections 1, 4 and relevant 4.1/4.2 dependencies. Reuse existing code, retain P0 connector release dependencies if not completed, run targeted checks, update STATUS.md and stop. Recommended: High reasoning (Extra High only if a complex connector/security design warrants it), implementation mode.

## 5. Stage 4.4 — Popup quotation widget

### 5.1 Owner and end-customer workflow

Within existing Connect my website / widget setup, let owner choose inline or popup on supported connectors. No second plugin or forced reinstall. Use existing site button where compatible or configurable floating button. Recommended defaults inherit configured brand color; optional visual settings: button text, color, position bottom left/right, text/icon/icon+text, desktop and mobile preview. Customer intentionally clicks to open overlay, interacts with same renderer and live price, closes easily, resumes compatible answers in same page session. On mobile use full-screen or near-full-screen accessible layout. Do not auto-open on page load, add exit-intent, repeated reminders, forced interaction, separate engine or complex animation studio. Popup fallback is hosted page when unsupported. Avoid overlay interfering with navigation, consent controls or accessibility.

### 5.2 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| PW01 | Popup quotation overlay opens only by deliberate visitor action. |
| PW02 | Optional floating quotation button on supported connector. |
| PW03 | Existing website button support where compatible; no required custom code. |
| PW04 | Visual button text/color/position/style customization with sensible defaults. |
| PW05 | Automatically use configured business branding by default; editable. |
| PW06 | Immediate desktop/mobile preview. |
| PW07 | Full/near-full-screen mobile layout with safe scrolling and readable controls. |
| PW08 | Easy closing via clear close control, appropriate Escape support; no forced interaction. |
| PW09 | Preserve compatible answers when temporarily closed in same page session; do not promise durable recovery. |
| PW10 | Real-time price updates through existing engine. |
| PW11 | Reuse public renderer and approved configuration. |
| PW12 | Updates on republish with same connector/URL; version safety for open sessions. |
| PW13 | Reuse 4.3 plugin, wizard and connection; no separate installation on supported modes. |
| PW14 | No mandatory programming. |
| PW15 | No interference with parent content, unrelated styling or controls; restore scroll/focus on close. |
| PW16 | Accessible dialog labeling, focus management/trap where applicable, keyboard operation and return focus. |
| PW17 | Lightweight loading; avoid unnecessary initial page load or heavy duplicated scripts. |
| PW18 | Secure cross-origin communication per IE17/IE68 and section 4.5 where applicable. |
| PW19 | Hosted quotation fallback if popup cannot load. |
| PW20 | No advertisements. |
| PW21 | Easy activation, mode switch and removal without deleting form. |
| PW22 | Basic popup available to Free customers within approved limits; no separate fee. |

### 5.3 Founder-approved free theme — Eleanor & Lucas

Add the elegant warm ivory/gold wedding photography theme from the 4.4 demonstration under **Wedding & Event Photography**, Free tier. Count within the existing 20 Free target (Phase 3 catalogue target 20 Free / 10 Starter / 30 Growth); do not silently create a 61st template or change existing paid entitlements. Reuse an existing suitable catalogue ID or select a free slot with founder review if there is a conflict; do not guess which existing template to remove. Name Eleanor & Lucas is a fictional example brand, editable by the owner. Actual image licensing, catalogue ID and production assets require verification; no demo image rights assumed.

Design intent: elegant warm ivory background (#faf6ef illustrative), gold/brown accent (#806344), warm dark text (#40352c), editorial typography, licensed romantic wedding imagery, package cards, add-ons and clear price summary. All brand/text/image/package/rate elements configurable. Mobile responsive and shared across hosted, inline and popup. Sample packages: Essential $799, Signature $1,499, Luxury $2,499; album $200, additional coverage $150/hour (0–8 in demo). Signature + album + 2 hours = $1,999. These are illustrative demo defaults only, not mandatory production rates. Existing agreed catalogue fixture semantics apply; owner must verify real rates before live publishing. No separate renderer or hardcoded photography logic. Quality gate applies to free and premium alike.

### 5.4 Focused verification and execution instruction

Test click-only activation, default/custom styles, modal focus/close/reopen with preserved answers, mobile scrolling, no parent interference, existing button compatibility, inline/popup switch without reinstall where supported, accurate pricing, stable published version, fallback on load failure, security/isolation and no ads. Verify the free theme is selectable, configurable, professionally rendered, eligible on free plan, licensed, and uses common engine. Do not claim conversion uplift until measured. Implement authorized gaps only; update STATUS.md and stop. Recommended: High reasoning for integration/accessibility/security, Medium only for isolated theme styling with no architectural changes.

## 6. Stage 4.5 — Shareable links and QR codes

### 6.1 Owner experience and final sharing behavior

After publishing or from dashboard, provide a simple Share your quotation view: stable URL with Copy link; prominent app sharing actions; optional personalized message with sensible default; native More apps sharing where supported; QR tab with genuine scannable code and downloadable print-friendly formats. All core actions available on mobile, no website or plugin, no social account connection or paid messaging API required. Do not show fake QR pattern, copied-message-only controls labeled as direct sharing, or promise automatic delivery. The demo used simulated sharing and an illustrative QR; production must implement real behavior.

| Action | Actual expected behavior |
|---|---|
| WhatsApp | Open supported app or WhatsApp Web with prefilled text/link; owner chooses recipient and sends. |
| Facebook | Invoke supported sharing interface with URL; prefill only fields platform permits; user confirms. |
| Instagram | Use native share where supported; otherwise clearly offer Copy link/message, no guarantee of opening Instagram with prefilled post. |
| Email | Open default email composer with encoded subject, message and URL where available; owner reviews/sends. |
| More apps | Invoke device native sharing menu from direct user gesture if browser supports; fallback otherwise. |
| Copy link | Copy actual public URL with success/failure feedback and accessible manual-copy fallback. |

No automatic messages, social publication or sending. No contact-book access or social-account OAuth for basic sharing. Do not promise a specific app will open on every device: platform/browser, app installation, login and system sharing support determine behavior. Desktop/browser fallback and explicit copy link/message available when app launch is unavailable. Properly encode parameters and restrict to safe, supported share mechanisms. Branded previews use public-safe metadata only; external platforms may cache or override previews.

QR code points to stable canonical generator URL (no customer data or session tokens), remains valid across republish and restore while generator active. Use local permissively licensed QR library or existing dependency; no paid service. Generate real PNG and SVG with adequate quiet zone/contrast and print quality. Verify decoded destination and physical scans. Invalid/archived/paused links display same safe unavailable state; do not silently redirect to another business. No custom QR designer, social posting suite or custom domains in current scope. Basic sharing/QR free; existing form limits apply.

### 6.2 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| SQ01 | Stable shareable generator URL, reuse HP01. |
| SQ02 | One-click copy with real feedback and fallback. |
| SQ03 | Native mobile sharing where supported. |
| SQ04 | WhatsApp app/web sharing with prepared message/link. |
| SQ05 | Facebook/Instagram-compatible supported sharing; platform-specific fallback. |
| SQ06 | Email composer with prepared subject/message/link. |
| SQ07 | Optional editable message with sensible default; safe plain text. |
| SQ08 | Branded public-safe link preview metadata where supported; no private data. |
| SQ09 | Generate genuine scannable QR code for published URL. |
| SQ10 | Download real PNG and SVG. |
| SQ11 | Print-friendly contrast, quiet zone, resolution and scan testing. |
| SQ12 | Same QR and share link remain valid after republish/restore; no reprinting for price updates. |
| SQ13 | Privacy-conscious source attribution; do not falsely infer delivery, recipient or conversion. Detailed analytics owned by 4.14. |
| SQ14 | Mobile/desktop compatibility, accessible controls and failure recovery. |
| SQ15 | Archived/paused/unavailable links handled safely; no new submissions. |
| SQ16 | Basic share and QR available on Free plan within existing entitlement. |
| SQ17 | No paid third-party QR dependency. |
| SQ18 | End customer can open generator without authentication. |
| SQ19 | Direct app or supported sharing interface wherever possible, not copy-only masquerading as app launch. |
| SQ20 | Prefill link/message wherever platform permits; encode special characters/Unicode correctly. |
| SQ21 | Browser/native/copy fallback when selected app unavailable. |
| SQ22 | More apps invokes native mobile share when supported and directly triggered. |
| SQ23 | No mandatory social media account connection. |
| SQ24 | Actual Android/iOS and desktop app/browser tests, including unavailable-app cases; record untested combinations. |
| SQ25 | Owner confirms send/share; no automatic publication or messages. |

### 6.3 Focused verification and execution instruction

Verify correct stable link, one-click copy, actual supported app/composer/native share invocation, message encoding (Unicode, spaces, URL parameters), cancel/denied/unavailable-app fallback, no claim of sent/delivered from opening share UI, public-safe preview, genuine QR decode and PNG/SVG export, scan on Android/iOS and representative printed format, same destination after republish/restore, archived behavior, anonymous access and free entitlement. Distinguish physical device tests from simulated browser tests. Implement only authorized 4.5 gaps, reuse existing link/QR utilities and avoid paid dependencies. Update STATUS.md, retain deferred checks, commit as authorized and stop. Recommended: High reasoning for public sharing/URL safety and cross-platform integration; Medium only for isolated presentation adjustments.

## 7. Traceability and release boundaries

The following are high-level mappings to existing modules and strategic registers; do not invent replacement canonical IDs. Preserve original requirement/acceptance mappings in repository when implementing.

| Stage / local IDs | Existing module areas | Applicable PESR areas |
|---|---|---|
| 4.1 HP01–12 | M10 Publishing, M11 Public experience, M12 Integration, M20 Security | 001, 002, 004, 007, 008, 009, 014, 015 |
| 4.2 CE01–18 | M07 Branding, M08 Builder, M09 Pricing, M11 Public experience, M20 | 002, 003, 004, 007, 008, 009, 014, 015 |
| 4.3 IE01–70 | M06 Dashboard, M10–12, M14 Leads (dependency), M18 Entitlements, M20 | 001, 002, 003, 006, 007, 008, 013, 014, 015, 016 |
| 4.4 PW01–22 | M02 Templates, M07, M09, M11–12, M18, M20 | 001, 002, 003, 004, 006, 007, 008, 015 |
| 4.5 SQ01–25 | M04 Organic growth, M10–12, M17 Analytics (dependency), M18, M20 | 001, 002, 005, 006, 007, 008, 015, 016 |
| 4.6 HC01–28 | M06, M10–12, M20 | 002, 007, 008, 013, 014, 015 |
| 4.7 ES01–32 | M09, M11, M14, M20 | 002, 007, 008, 013, 014, 015 |
| 4.8 LM01–18 | M06, M14, M20 | 002, 007, 008, 013, 014, 015 |
| 4.9 QM01–20 | M09, M13, M14, M20 | 002, 007, 008, 013, 014, 015 |
| 4.10 PDF01–18 | M07, M13, M20 | 002, 007, 008, 013, 014, 015 |
| 4.11 QA01–20 | M13–15, M20 | 002, 007, 008, 013, 014, 015 |
| 4.12 BR01–20 | M13, M14, M16, M20 | 002, 007, 008, 013, 014, 015 |
| 4.13 EN01–20 | M13–16, M18, M20 | 006, 007, 008, 009, 010, 013, 015 |
| 4.14 BA01–16 | M06, M17, M20 | 005, 007, 008, 012, 015 |
| 4.15 SP01–24 | M20, all affected module areas | 007, 008, 014, 015 |
| 4.16 RT01–18 | All affected modules | 002, 007, 008, 013, 015, 016 |

Do not infer new approval for paid provider activation, subscription downgrade policy, advanced connectors, theme catalogue displacement, external marketplace claims or broader Phase 4 features. Remaining manual tests, real connector approvals, real mobile usability, theme asset/license verification and provider/environment availability are external or implementation dependencies, not completed deliverables. Early release may use hosted links while native connector work progresses, but commercial-release P0 WordPress/Elementor capability remains required. Any change to that launch gate requires founder decision.

## 8. Consolidated stage navigation (section numbers preserved from revision 0.2)

| Stage | Topic | Status |
|---|---|---|
| 4.1 | Public hosted quotation pages | Finalized; see section 2 |
| 4.2 | Public customer quotation experience | Finalized; see section 3 |
| 4.3 | Website integration and guided installation | Finalized; see section 4 |
| 4.4 | Popup quotation widget | Finalized; see section 5 |
| 4.5 | Shareable links and QR codes | Finalized; see section 6 |
| 4.6 | Integration health checker | Finalized; see section 10 |
| 4.7 | Customer enquiry submission | Finalized; see section 11 |
| 4.8 | Lead management dashboard | Finalized; see section 12 |
| 4.9 | Quotation management and history | Finalized; see section 13 |
| 4.10 | Professional PDF quotation generation | Finalized; see section 14 |
| 4.11 | Quotation acceptance and customer communication | Finalized; see section 15 |
| 4.12 | Booking requests | Finalized; see section 16 |
| 4.13 | Transactional email notifications — paid only | Finalized; see section 18 |
| 4.14 | Basic business analytics | Finalized; see section 19 |
| 4.15 | Integration security and performance | Finalized; see section 20 |
| 4.16 | Phase regression testing and sign-off | See section 21 |

All 16 stages are now specified. Prior approved phase boundaries and repository numbering remain authoritative. Stage 4.16 requires actual end-to-end workflow, security, monetary and regression evidence, both Phase 3 deferred items tracked, and explicit founder technical sign-off. Section 22 contains matching design contracts 22.1–22.16. Use the same addendum; authorize one stage at a time.

## 9. Handover and evidence boundary

This revision contains 381 local IDs: HP 12 + CE 18 + IE 70 + PW 22 + SQ 25 + HC 28 + ES 32 + LM 18 + QM 20 + PDF 18 + QA 20 + BR 20 + EN 20 + BA 16 + SP 24 + RT 18. It consolidates overlapping acceptance criteria and explicitly retains older IE IDs as aliases/clarifications rather than separate features (e.g., IE02 superseded for normal UX, IE29/IE43 one verification function, IE35/IE40 same secure connection principle). Numbering and cross-module mappings are local traceability aids, not new canonical product requirements. Technical acceptance clarifications such as safe URL scanning, scoped account connection and modal focus restore operationalize agreed security/UX requirements; confirm any material design conflicts against governing docs before coding. Requirements discussed through 4.16 are recorded; Phase 4 is not completed. No repository, AGENTS.md, README.md, STATUS.md or infrastructure has been modified by creation of this file. No new live compatibility, legal, pricing, test or marketplace claims are verified here.

**Next action:** replace the existing repository resource file with this revision when appropriate, without adding duplicates or restarting the active Codex task. Continue the authorized implementation checkpoint. Use the single file and short stage-specific prompt (section 23); do not implement all stages at once. The 4.1 commit 72a2d08 was previously verified to exist in GitHub; its test results were Codex-reported, not independently rerun. Do not overwrite actual repository STATUS.md based on this planning document.


## 10. Stage 4.6 — Integration health checker

### 10.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| HC01 | Centralized integration health checker |
| HC02 | Automatic verification after installation |
| HC03 | One-click manual health check |
| HC04 | Hosted quotation availability verification |
| HC05 | Website availability verification |
| HC06 | Platform-specific plugin connection checks |
| HC07 | Website button destination validation |
| HC08 | Inline quotation verification |
| HC09 | Popup quotation verification |
| HC10 | Published version consistency check |
| HC11 | Public quotation rendering and calculation validation |
| HC12 | Supported mobile layout diagnostics |
| HC13 | HTTPS and embedding security diagnostics |
| HC14 | QR code destination validation |
| HC15 | Plain-language error descriptions |
| HC16 | Guided problem-resolution instructions |
| HC17 | Safe automatic recovery for supported internal problems |
| HC18 | Retry verification after corrections |
| HC19 | Active hosted quotation fallback |
| HC20 | Last successful check and current check timestamps |
| HC21 | Distinguish healthy, failed, pending and unverified states |
| HC22 | Independent status for each connected website and integration |
| HC23 | Basic health checker available to all subscription plans |
| HC24 | Rate limiting, timeouts and bounded diagnostic workloads |
| HC25 | SSRF prevention and safe external URL handling |
| HC26 | Tenant isolation and authorized diagnostic access |
| HC27 | No paid monitoring dependency for basic verification |
| HC28 | No real enquiries, emails or analytics pollution from diagnostic tests |

### 10.2 Approved design, workflow and verification

Design: existing integration dashboard; teal activity icon, business/site and method selector, primary “Check my integration” action. Show concise overall result, individual check rows with icon and plain-language Pass/Failed/Unverified, timestamps and contextual “Help me fix this”, retry and active hosted link fallback. Show no diagnostics for inapplicable checks (e.g. no plugin for button links); unknown is not failed or passed. Do not show technical logs by default.

Reuse 4.3 verification. Event-driven external checks after installation, reconnect and integration changes; manual checks on demand; lightweight internal version check on republish. Dashboard displays last result/time, no continuous scanning or false live status. External changes require permission. Detect only what available evidence supports; rendering, mobile and third-party scripts may remain unverified. Use bounded SSRF-safe fetch and supported browser checks; avoid mandatory paid monitoring. QR destination checks do not claim physical print verification. Tests: healthy, missing widget, wrong link, inactive plugin, stale version, unreachable site, paused/archived, blocked verification, multiple integrations, safe retries, private IP/redirect/tenant protection, no diagnostic side effects.

### 10.3 Stage execution instruction

Implement only authorized 4.6 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 11. Stage 4.7 — Customer enquiry submission

### 11.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| ES01 | Anonymous customer enquiry submission |
| ES02 | Shared submission workflow for all integration methods |
| ES03 | Minimal, configurable customer contact fields |
| ES04 | At least one valid contact method |
| ES05 | Required and optional field validation |
| ES06 | Industry-specific additional information |
| ES07 | Customer review of selections and estimated price |
| ES08 | Editable selections before submission |
| ES09 | Authoritative server-side pricing calculation |
| ES10 | Published version validation |
| ES11 | Review and reconfirmation after material pricing changes |
| ES12 | Tampered input and pricing protection |
| ES13 | Unique enquiry reference generation |
| ES14 | Atomic, durable enquiry persistence |
| ES15 | Preserve original selections and price snapshot |
| ES16 | Automatic association with the correct workspace |
| ES17 | Integration source attribution where available |
| ES18 | Immediate availability in lead management data |
| ES19 | Accurate customer confirmation screen |
| ES20 | Recoverable submission error handling |
| ES21 | Preserve compatible answers during retry |
| ES22 | Idempotency and accidental duplicate prevention |
| ES23 | Rate limiting and spam protection |
| ES24 | Tenant isolation and server-side authorization |
| ES25 | Customer privacy notice and data minimization |
| ES26 | Secure handling of customer contact information |
| ES27 | Independent enquiry persistence and email delivery |
| ES28 | Subscription entitlement and usage enforcement |
| ES29 | No mandatory customer registration or payment |
| ES30 | Mobile and desktop accessibility |
| ES31 | No misleading formal quote, booking or payment confirmation |
| ES32 | Separate diagnostic/test submissions from genuine business enquiries |

### 11.2 Approved design, workflow and verification

Design: Eleanor & Lucas ivory/gold theme, three stages Your quotation → Your details → Confirmation. Package cards with radio selection, add-on checkboxes, quantity stepper, clearly visible estimated total; Continue then minimal contact form, editable summary, privacy notice, primary Request my quotation. Default name and email required, phone/notes optional; allow business configuration of a usable contact method (email or phone), industry-specific fields only where needed. Success shows unique reference, package, estimate and awaiting business response. Preserve input on failures; field-specific feedback; changed amount displayed and explicitly reviewed before retry. No prefilled fictional personal data or demo controls in production.

Server derives workspace/version and authoritative amounts, validates applicable fields and approved quotas, atomic persistence/idempotency incl concurrent retries; never silently discard or trust client totals. Store original snapshot; enqueue/emit eligible paid notification intent without making email delivery a condition of saved enquiry (EN20; Free no automated business/customer email). Rate limit, bounded validation, honeypot plus risk-based CAPTCHA only as needed; no mandatory OTP/login. Do not hardcode limits. Tests include all entry modes, changed/paused config, tamper, rounding, retries/concurrency, invalid contact, spam, cross-tenant, limit boundaries, notification failure, mobile. 4.8 owns lead UI; 4.13 owns email delivery; 4.14 owns metrics.

### 11.3 Stage execution instruction

Implement only authorized 4.7 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 12. Stage 4.8 — Lead management dashboard

### 12.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| LM01 | Centralized enquiry dashboard |
| LM02 | Display new and existing enquiries |
| LM03 | Customer contact details |
| LM04 | Submitted services, requirements and price breakdown |
| LM05 | Original enquiry snapshot and reference |
| LM06 | Enquiry source and submission date |
| LM07 | Lead status management |
| LM08 | Search enquiries |
| LM09 | Filter by status, source and date |
| LM10 | Sort enquiries |
| LM11 | Private business notes |
| LM12 | Easy access to customer contact methods |
| LM13 | Access associated quotation history |
| LM14 | Lead export, subject to existing plan entitlements |
| LM15 | Basic enquiry summary |
| LM16 | Mobile-responsive dashboard |
| LM17 | Workspace isolation and role-based permissions |
| LM18 | Basic lead management available to all plans |

### 12.2 Approved design, workflow and verification

Design: existing dashboard, teal people icon, compact summary (total, new, open estimated value, won); search and status/source/date filters, newest first, mobile cards with initials/name/service/source/date/amount/status, desktop equivalent. Selecting lead opens detail with reference, status dropdown, contact actions, original estimate itemization, private notes and one save action; return to list retains filters. Separate currencies rather than sum incompatible values; value is not revenue. Show actual source or unknown. Empty/loading/error states. Contact via configured apps/copy fallback, no messaging platform.

Five statuses New, Contacted, Quotation sent, Won, Lost; business may change without forced sequence. Sending status must not claim delivery absent evidence; internal Lost is not a customer reject option. Acceptance does not automatically mean Won/payment. CSV export respects existing entitlements and permissions; protect CSV formula injection. Reuse enquiry store, notes and role controls, no separate CRM/kanban/forecasting/team chat. Test search/filter/date/sort, durable status/notes, permission/export, historical estimate, mobile, cross-workspace.

### 12.3 Stage execution instruction

Implement only authorized 4.8 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 13. Stage 4.9 — Quotation management and history

### 13.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| QM01 | Centralized quotation management |
| QM02 | Create formal quotation from an existing enquiry |
| QM03 | Automatically populate customer details and submitted requirements |
| QM04 | Edit services, quantities, prices and eligible adjustments before issuance |
| QM05 | Reuse existing pricing engine and currency rules |
| QM06 | Save and resume quotation drafts |
| QM07 | Configurable quotation validity |
| QM08 | Business terms and conditions |
| QM09 | Professional quotation preview |
| QM10 | Explicit approval before formal issuance |
| QM11 | Unique quotation reference |
| QM12 | Immutable issued quotation snapshot |
| QM13 | Create revised quotation without overwriting history |
| QM14 | Quotation version history |
| QM15 | Quotation status tracking |
| QM16 | Search and filter quotations |
| QM17 | Link quotations to the associated enquiry |
| QM18 | Preserve historical pricing and business terms |
| QM19 | Mobile-responsive quotation management |
| QM20 | Workspace isolation and role-based access |

### 13.2 Approved design, workflow and verification

Design: lead-linked quotation management screen, customer details and original estimate at top; draft version label, editable services/quantities/rates/eligible discount and tax, validity and terms; reconciled subtotal/adjustments/total. Save draft secondary, Review quotation primary. Professional branded preview with draft marker, Edit and Approve and issue. Issued view offers revision; compact version history with version, status and total, old version read-only. Preserve working draft when viewing history. Example discount slider 0–30% and 7/15/30/60/90-day options illustrate controls, not new policy caps. Use approved pricing controls.

Generator, enquiry, formal quotation remain distinct. Statuses Draft, Issued, Sent, Accepted, Expired, Superseded; model status transitions without erasing acceptance history. Draft is mutable; issue atomically freezes version, currency, amount, terms, validity, identity and branding references. Revision creates new draft and explicit issue; previous unaccepted version superseded only when replacement issued; accepted version remains historical agreement. No fake sent status. Reuse 3.14 rules, server calculation, authorization and concurrency checks. Tests: populate, edit, monetary correctness, draft recovery, unique reference, simultaneous issue/revision, old versions unchanged after current pricing/branding changes, expiration and tenant access. PDF 4.10, acceptance 4.11, delivery 4.13.

### 13.3 Stage execution instruction

Implement only authorized 4.9 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 14. Stage 4.10 — Professional PDF quotation generation

### 14.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| PDF01 | Generate professional PDF from formal quotation |
| PDF02 | Automatically inherit business branding |
| PDF03 | Include customer and business information |
| PDF04 | Include services, quantities and price breakdown |
| PDF05 | Accurately display currency, taxes, discounts and total |
| PDF06 | Include quotation reference, version and validity |
| PDF07 | Include applicable business terms and conditions |
| PDF08 | Preview before download |
| PDF09 | Optional customization of document appearance |
| PDF10 | One-click PDF download |
| PDF11 | Mobile and desktop compatibility |
| PDF12 | Correct multi-page formatting and pagination |
| PDF13 | Preserve historical issued quotation content and branding |
| PDF14 | Secure PDF access and generation |
| PDF15 | Basic professional PDF generation for free customers |
| PDF16 | Integration with existing quotation sharing and email workflow |
| PDF17 | Clearly identify draft documents |
| PDF18 | Reuse a shared, resource-efficient PDF generation engine |

### 14.2 Approved design, workflow and verification

Design: approved Elegant and Modern styles, A4 illustrative paper preview, default inherited logo/brand colour/theme, compact optional style selector, palette, logo/introduction/thank-you toggles. Elegant: warm ivory #fcf9f3, gold #927450, centered monogram/logo, classic heading, business details, thin brand-colour rule, prepared-for left and quotation ID/version/date/validity right, short introduction, coloured table header and aligned descriptions/amounts, subtotal/discount/tax, strong coloured total band with currency, terms, thank-you and footer reference/page count. Modern: white, left-aligned branding, clean hierarchy. Adapt palette and industry copy through configuration, never separate engines. Keep direct download available without customization. Default wording/assets are editable before issue. For other paper formats follow existing supported configuration, do not introduce new format requirement.

Freeze customer-visible content and branding with issued version; appearance modifications after issue must not silently change historical document (revise explicitly where applicable). Preview and PDF derive from same trusted snapshot. Actual PDF must match preview, printable text, sensible breaks, repeated table headers as needed, page numbers, long names/Unicode/currency, 50-line multi-page test; no clipping. No private notes, margins or test data. Secure generation/download; no public storage leaks or unsafe remote asset fetch; use existing renderer/library where appropriate, check license, avoid paid API. Test generated PDF itself, mobile download, historical accuracy, draft watermark, unauthorized access, visual screenshot comparison; no new designer/invoice system.

### 14.3 Stage execution instruction

Implement only authorized 4.10 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 15. Stage 4.11 — Quotation acceptance and customer communication

### 15.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| QA01 | Secure, customer-specific quotation link |
| QA02 | No mandatory customer registration |
| QA03 | Professionally branded quotation view |
| QA04 | Display services, price breakdown, validity and terms |
| QA05 | View and download the issued quotation PDF |
| QA06 | Customer quotation acceptance |
| QA07 | Explicit confirmation before accepting |
| QA08 | Record accepted quotation version, amount and timestamp |
| QA09 | Prevent duplicate acceptance from retries or double-clicks |
| QA10 | Prevent acceptance of expired or superseded quotations |
| QA11 | Preserve original issued quotation and acceptance history |
| QA12 | Customer-friendly acceptance confirmation |
| QA13 | Update business dashboard automatically |
| QA14 | Trigger eligible paid business notification through existing email workflow; Free in-app status unaffected (EN20) |
| QA15 | Direct communication through configured contact methods |
| QA16 | Mobile and desktop compatibility |
| QA17 | Secure private link access and tenant isolation |
| QA18 | No customer-facing rejection or dedicated change-request workflow |
| QA19 | No automatic payment or booking confirmation |
| QA20 | Basic quotation acceptance available to all plans |

### 15.2 Approved design, workflow and verification

Design: consistent Eleanor & Lucas ivory/gold brand and monogram, prepared-for name/reference/version/validity, introduction, white itemized card, taxes/discount and prominent total, terms; primary Accept quotation and secondary Discuss with us; view/download actual issued PDF. Accept opens compact review with exact version/amount/currency and terms checkbox, Confirm acceptance, Go back; success thanks customer and shows accepted reference/version/amount/status plus contact option. Expired/superseded view explains reason, disables acceptance, retains appropriate historical view and contact option. Business dashboard reflects acceptance and actual timestamp with next-step contact action; lead status independent. No Reject or separate change-request workflow.

Only configured email/WhatsApp/phone contacts; open supported app/composer with reference/message, copy fallback; no auto send or chat. Secure high-entropy scoped bearer link, no search indexing, no public caching or token/PII in logs, referrers or analytics; existing revocation/lifecycle controls where available, avoid new account requirement. Validate exact issued version/expiry and authorization atomically, idempotent acceptance with durable event; concurrent supersession safe, accepted history never overwritten. No legal e-signature guarantee. Test expired/superseded/concurrent/duplicate/unauthorized, notification failure, original PDF unchanged, real mobile contact behavior. Email 4.13.

### 15.3 Stage execution instruction

Implement only authorized 4.11 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.


## 16. Stage 4.12 — Booking requests

### 16.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| BR01 | Optional booking request functionality |
| BR02 | Industry-specific booking terminology |
| BR03 | Preferred service date and optional time |
| BR04 | Reuse existing customer and quotation information |
| BR05 | Configurable relevant booking fields |
| BR06 | Booking request review and submission |
| BR07 | Date and timezone validation |
| BR08 | Unique booking request reference |
| BR09 | Secure, durable request persistence |
| BR10 | Prevent accidental duplicate submissions |
| BR11 | Booking requests visible in existing dashboard |
| BR12 | Business-controlled booking confirmation |
| BR13 | Unavailable and cancelled booking statuses |
| BR14 | Customer-visible booking status |
| BR15 | Notifications through existing paid-only email workflow (EN20); all plans retain in-app status |
| BR16 | Preserve booking status history |
| BR17 | Mobile and desktop compatibility |
| BR18 | Workspace isolation and role-based authorization |
| BR19 | Basic booking requests available to all plans |
| BR20 | No automatic availability, reservation or payment guarantee |

### 16.2 Approved design, workflow and verification

Design: optional “Request a booking” next action on relevant accepted/received quote flow, not a forced step. Same brand, accepted summary and soft ivory request card; date picker prefilled from prior answers where available, optional time choices (Morning/Afternoon/Evening/Flexible illustrative), venue/location and notes only where applicable; clearly state availability is not guaranteed. Review summary, edit, submit; success reference/date/time/awaiting confirmation, contact option. Preserve details on retry. Hide all booking controls when disabled. Existing dashboard section: compact pending/confirmed/total summaries only where useful, request detail linked to lead/quote, actual availability reminder, explicit Confirm booking or Date unavailable; authorized cancellation and customer-facing status. Do not show “confirmed” before durable business action.

Use common booking schema/config and industry terminology (wedding date, cleaning date, appointment, site visit, consultation, project start). Validate date using configured service/business timezone, not server UTC alone; allow same-day if policy supports, no invented slot availability. Pending → Confirmed or Unavailable; authorized cancellation of confirmed with history; preserve independent quote/lead/payment statuses. Reuse existing contact data; secure private customer status access, idempotent submission, authorization, durable notification event. No scheduling calendar, staff allocation, calendar sync, deposit/payment or automatic reservation. Tests enable/disable, prefill, date/timezone, duplicates, cross-tenant, status history, failure/retry, mobile and notification independence.

### 16.3 Stage execution instruction

Implement only authorized 4.12 gaps; apply section 1.1a, reuse existing code and tests, verify changed paths and relevant security/data integrity; retain screenshots of key mobile/desktop states and report deviations. Update STATUS.md and commit as authorized; stop for founder review. High reasoning for security, monetary and persistence work; Medium only for isolated UI changes.

## 17. Consolidated approved UI/UX references (4.1–4.16)

This section supplements, not replaces, stage-specific registers and descriptions. Earlier approved design details in sections 2–6 remain binding. Screens should feel like one product, not unrelated feature demos. Use existing design tokens/components, consistent typography and spacing, restrained teal owner-dashboard accent (example #0d9488), neutral backgrounds, rounded cards, clear headings, readable secondary metadata, compact status indicators and a single primary action. Preserve brand-specific colours for customer surfaces. For Eleanor & Lucas (free Wedding & Event Photography template), use warm ivory #faf6ef, white content cards, soft beige #e8dfd1, muted gold #927450, brown text #594732, elegant serif-style display heading, restrained italic tagline; source appropriately licensed assets and keep controls readable with accessible contrast. Do not force gold styling on other businesses. Demo sample prices $799/$1,499/$2,499, $650 film, $200 album, $150/hour and names are examples only.

| Stage | Key design comparison evidence |
|---|---|
| 4.1–4.2 | Stable branded public form, responsive fields and real-time transparent summary; no login; errors preserve inputs. |
| 4.3 | Two opening choices (Connect my website / Share my quotation directly); two website methods, with popup added as display mode in 4.4; address → detect or correct/unsure → platform-specific installation → authorization if needed → visual placement/approval → verification; skip and resume; no visible code in standard flow. |
| 4.4 | On-click popup overlay, close/reopen with retained answers, mobile near-full-screen, optional floating text/icon button position and brand colour preview; same renderer; no auto-opening. |
| 4.5 | Share link / QR tabs, copy stable link, actual app sharing icons with native/fallback behaviour, optional message editor/preview, print-friendly genuine QR PNG/SVG. |
| 4.6 | Health status, check rows, understandable fix guidance, retry and last check time. |
| 4.7 | Quotation → Details → Confirmation, short contact collection, editable summary, clear errors and real success reference. |
| 4.8 | Lightweight enquiry list, filter/search, detail and private notes, no CRM bloat. |
| 4.9 | Original estimate, draft edit/review/issue, version history and explicit revision. |
| 4.10 | Elegant/Modern document preview and actual branded PDF matching it; optional controls, direct download. |
| 4.11 | Private branded quotation, Accept / Discuss / PDF, explicit confirmation, actual acceptance status, no Reject. |
| 4.12 | Optional booking card, short date/time request, pending vs confirmed, existing dashboard detail. |
| 4.13 | Branded responsive emails and minimal paid-only notification settings. |
| 4.14 | Four metric cards, date/generator filters, horizontal source bars, compact table. |
| 4.15 | No new user-facing module; preserve design during security/performance gap closure. |
| 4.16 | Actual screenshots, PDFs, email renders, regression evidence; no production test tracker. |

Do not introduce new feature-heavy navigation merely to expose all 381 requirements. Prefer contextual actions, optional settings collapsed by default, sensible defaults and existing workspace screens. Implementation agent must compare real screenshots and interactions with approved descriptions and raise material differences. The original interactive chat prototypes were not exported as executable source or screenshot assets; detailed visual descriptions are the reference available in this file. Exact pixel-level comparison requires additional founder-provided visual references if needed. Section 22 gives the detailed screen reconstruction. The actual repository implementation, external platform compatibility and test execution have not been verified by this document.

## 18. Stage 4.13 — Transactional email notifications (paid plans only)

### 18.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| EN01 | One shared transactional email delivery engine; reuse existing provider abstraction and queue infrastructure where present. |
| EN02 | Automatic enquiry acknowledgement to eligible recipient when contact email exists and workspace is eligible. |
| EN03 | Business notification for new enquiries, respecting paid entitlement and notification preference. |
| EN04 | Owner-authorized formal quotation email with secure customer-specific quotation link; never send a mutable draft as an issued quotation. |
| EN05 | Quotation acceptance notifications to business and customer when eligible and applicable. |
| EN06 | Booking request acknowledgement, business request notification and customer confirmation notification when eligible. |
| EN07 | Relevant unavailable/cancelled booking status email to customer where applicable. |
| EN08 | Automatically apply business branding and approved email design. |
| EN09 | Responsive email templates with readable text, suitable contrast, accessible CTA and plain-text alternative. |
| EN10 | Simple business notification preferences, visible only to eligible paid plans. |
| EN11 | Valid configured business Reply-To address; no need for owner SMTP or own sending domain. |
| EN12 | Durable email queue and bounded controlled retries; recover safely from transient failure. |
| EN13 | Prevent duplicate notification intents and duplicate delivery where supported; do not blindly resend ambiguous provider outcomes. |
| EN14 | Accurately distinguish queued, provider accepted/sent, failed and delivered/bounced when supported by verified provider evidence. |
| EN15 | Secure handling of recipient details, customer-specific links and authorized attachments; no PII/token exposure in logs. |
| EN16 | Centrally verified sender/domain, appropriate domain authentication and verified production provider access before live activation. |
| EN17 | Handle provider bounce and complaint events, suppress unsafe repeated sends and authenticate incoming event callbacks. |
| EN18 | Respect existing approved subscription and email usage controls; no new numerical allowances invented. |
| EN19 | Business records persist independently of email delivery; notification failure never rolls back a saved enquiry, acceptance or booking. |
| EN20 | **Automated business/customer transactional emails are PAID ONLY (Starter, Growth, Agency when eligible). Free plans retain in-app workflows and manual sharing. Essential account/security emails remain available to everyone.** |

### 18.2 Binding event matrix and commercial correction

| Event | Business owner | End customer |
|---|---|---|
| New enquiry | Email if enabled | Acknowledgement if email available |
| Formal quotation sent | Actual dashboard sending status; no redundant owner email by default | Branded quotation with secure link |
| Quotation accepted | Email if enabled | Acceptance acknowledgement |
| Booking requested | Email if enabled | Request acknowledgement, explicitly pending |
| Booking confirmed | Dashboard status; no redundant owner email by default | Confirmation only after authorized durable action |
| Booking unavailable/cancelled | Dashboard status | Accurate status update |

Every business email in this matrix is conditional on paid eligibility and applicable preferences/limits; every customer email is conditional on the originating workspace's paid eligibility and a valid recipient. No auto email from Free workspaces, even on direct API/worker requests. Account verification, password reset, invitation/security messages governed by existing account policy are not subject to this business notification gate. Manual mailto/WhatsApp/phone actions, downloadable PDF, private link, lead management, booking and in-app status remain available on Free within existing limits. Preserve planned follow-ups under their existing automation scope; do not implement a new campaign or rules engine. No draft/edit/note email, no marketing subscriptions or third-party account connection. Exact allowances, upgrade/downgrade behavior for queued messages and commercial activation are subject to approved existing policy; recheck eligibility at execution and never send if unauthorized. If policy is unresolved, report it instead of guessing.

### 18.3 Approved UI/UX design — email preview and notification preferences

See section 22.13 for exact screen sequence, layout and email copy. Use the approved branded ivory/gold email for Eleanor & Lucas and equivalent configured branding for other businesses. Keep the production email useful even if images are blocked. Subject, verified From, valid Reply-To, short heading and body, white summary card, one prominent CTA, sign-off and restrained footer. Owner preview distinguishes customer email from dashboard-only states. A preview never sends; do not expose demo recipient toggle as an additional required workflow. Customer CTA must point to an existing safe authorized customer destination; do not create a new customer portal merely to support a demo button (if no safe enquiry view exists use an appropriate acknowledgement/contact action and disclose). Business CTA goes to authenticated relevant dashboard record. Use existing PDF attachment policy and prefer secure link rather than unnecessary attachment duplication. The user explicitly said this feature is not essential for Free; do not insert upsell interstitials into core workflows.

Paid settings: one small settings section, heading Email notifications, Notification email, New customer enquiries, Quotation acceptance and New booking requests checkboxes default on for eligible applicable events, one Save preferences action with actual success/error. Hide booking preference where irrelevant. Validate authorized destination changes; no secrets or provider settings shown. Keep all business email controls hidden on Free; show dashboard state normally.

### 18.4 Architecture, failure handling and acceptance

Amazon SES remains preferred, not verified or activated here. Use existing durable event/outbox/queue patterns; persist business action first and ensure durable, deduplicated notification intent (atomic transaction or equivalent recoverable design), asynchronous sending, bounded retry, operational visibility and authenticated provider callbacks. Do not introduce a separate service unless justified. Keep secrets server-side and separate environments; no real emails in tests; production sending approval, verified domain and actual deliverability remain dependencies. Ensure email content follows issued snapshot, never current template prices. Test Free denial from direct API and worker path, paid delivery intent, toggles, valid/missing address, concurrent retry, provider failure after business record commit, bounce/complaint, private link safety, preview/rendered HTML and plain-text output, mobile mail layout and existing account messages. Provider acceptance != delivery. Do not claim real delivery from a local mock.

### 18.5 Stage execution instruction

Read section 1, section 18 and section 22.13. Verify EN01–20, with EN20 overriding older free-email proposals. Reuse existing implementation and targeted tests. Do not send live mail or activate paid services without approval. High reasoning, implementation mode. Update existing STATUS.md and commit/push as authorized, stop for founder review.

## 19. Stage 4.14 — Basic business analytics

### 19.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| BA01 | Simple business analytics dashboard using existing workspace navigation. |
| BA02 | Public quotation view tracking; views are recorded page/form views, not unique people. |
| BA03 | Count successfully submitted enquiries from durable records. |
| BA04 | Accurate period-based enquiry-to-view rate; zero views displays unavailable rather than divide by zero. |
| BA05 | Count recorded formal quotation acceptances, not revenue or payment. |
| BA06 | Integration and sharing source attribution when evidence supports it; otherwise Direct / Unknown. |
| BA07 | Date-range filtering with consistent time boundaries and workspace timezone. |
| BA08 | Quotation generator filtering, including appropriate historical records. |
| BA09 | Horizontal source visualization and compact source performance table. |
| BA10 | Reuse enquiry and quotation records; avoid redundant storage and event duplication. |
| BA11 | Exclude diagnostics and known automated test activity; filter known bots where reliably identified. |
| BA12 | Privacy-conscious analytics collection, no tracking cookies or invasive visitor tracking required. |
| BA13 | Workspace isolation and authorized access; aggregate queries scoped server-side. |
| BA14 | Mobile and desktop compatibility, no horizontal page overflow. |
| BA15 | Efficient bounded event storage and aggregated queries; use suitable indexes only where justified. |
| BA16 | Basic analytics available to Free and eligible paid plans. |

### 19.2 Approved metrics and design

Date range: Last 7 days, Last 30 days (default), Last 90 days. Generator selector: All quotations (default), named published/historical generator as applicable. Four summary cards only: Quotation views, Customer enquiries, Enquiries per view, Quotations accepted. Source categories: Shared links, Website inline, Website popup, QR codes, Website button, Direct / unknown. Show enquiries by source with count and share of total, sorted by enquiry count. Source table: Source / Views / Enquiries / Rate, with Total row. Simple insight text: '[Source] generated the most enquiries during the selected period.' Do not call it best conversion rate or revenue. If zero enquiries show a neutral empty state, no invented winner. Same filters update every card, bar, row and insight consistently. See section 22.14 for exact visual and sample fixture.

Metric contract: aggregate recorded view events within date range; successfully persisted enquiries within range; count unique acceptance records by acceptance time. Enquiries per view = enquiries / recorded views × 100, labelled indicative period rate, not a person-level funnel; may include earlier visits or independently occurring events, and can exceed 100%, never clamp to fabricate accuracy. When views=0 show N/A; no inference of unique visitors, payments or completed services. Source attribution stored with enquiry where supported; use explicit non-sensitive channel markers (e.g. QR/source link) compatible with the same stable generator URL; do not invent channel from missing referrer. Separate unknown category; do not put private token, customer PII or full URL query in analytics events. Do not count diagnostic submissions, internal preview or known test traffic. Keep collection lightweight and bounded; use existing store and sensible retention policy, no arbitrary new retention period. No third-party tracking, heatmaps, session recordings, AI recommendations, report builder, sales forecasting or continuous refresh.

### 19.3 Focused verification and execution

Test date boundary/timezone, generator filter, zero data, source total reconciliation, known/unknown channel, duplicate acceptance and enquiry counts, excluded diagnostic/test data, permissions, pagination/query efficiency, mobile rendering and screenshot comparison. Verify sample fixture with fixed timestamps; no sample data in real dashboards. Do not misrepresent revenue. High reasoning for attribution/security/queries; Medium only for presentation-only edits. Implement authorized 4.14 gaps only, read section 22.14, update STATUS.md, commit as authorized and stop.

## 20. Stage 4.15 — Integration security and performance

### 20.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| SP01 | Verify workspace isolation and role-based authorization. |
| SP02 | Protect private data from public endpoints, assets and caches. |
| SP03 | Authoritative server-side pricing validation, never client totals. |
| SP04 | Secure customer-specific quotation links. |
| SP05 | Secure plugin connection and credential revocation. |
| SP06 | Cross-origin communication security. |
| SP07 | Safe iframe and content security policies. |
| SP08 | SSRF protection for website detection and diagnostics. |
| SP09 | Rate limiting and bounded public workloads. |
| SP10 | Input validation and injection protection. |
| SP11 | Duplicate enquiry, acceptance and booking prevention. |
| SP12 | Server-side subscription eligibility enforcement, including paid-only email. |
| SP13 | Secure PDF and email operations. |
| SP14 | Safe handling of secrets and sensitive logs. |
| SP15 | Efficient page and widget loading. |
| SP16 | Optimize relevant database queries and justified indexes. |
| SP17 | Safe caching and publication invalidation. |
| SP18 | Measure representative performance against agreed targets. |
| SP19 | Mobile and cross-browser compatibility verification. |
| SP20 | Dependency vulnerability and license review. |
| SP21 | Privacy-conscious analytics and data handling. |
| SP22 | Friendly failure handling without exposing technical details. |
| SP23 | Preserve approved customer experience during optimization. |
| SP24 | Report unresolved security and performance risks accurately. |

### 20.2 Security gap-closure contract

Verify actual server authorization and database policies for every changed route, storage object, job and workspace operation; do not rely on hidden UI controls or a client workspace ID. Public projection and assets expose only active published content; private quotation/PDF access uses scoped unguessable link, appropriate expiry/revocation policy, private/no-store handling and no indexing; tokens/PII excluded from logs, third-party requests and analytics. Recompute authoritative price from trusted configuration; stale version or material change requires review before submit; invalid/tampered input rejected. No silent substitution or unauthorized issue/acceptance. Idempotency/atomic constraints for enquiry, acceptance, booking and notification intent; retry and concurrency tests. Validate input schemas, bound field lengths/payloads, prevent XSS, injection and unsafe URLs. Rate-limit costly public requests, risk-based bot checks without mandatory login/CAPTCHA. Paid email entitlement enforced in API and delivery execution.

Widget/connector: iframe-first isolation, scoped content security policy and appropriate frame-ancestors for embeddable routes; private admin/session pages protected from framing. Check message origin, source window and schema, instance ID and bounded size, exact destination origin for sensitive messaging; never send PII or secrets to parent. Least privilege, short-lived replay-resistant authorization, revocation and no unauthorized site writes. Website detection/health checker: HTTP(S) only, validate resolved addresses and every redirect, block loopback/private/link-local/metadata and other non-public targets including IPv6; protect against DNS rebinding, cap response size, redirects and duration, no credential forwarding or arbitrary internal requests. Use one diagnostic service, no continuous scanning. Review actual relevant dependency vulnerabilities and licenses, retain notices, do not perform blanket upgrades merely to satisfy audit output; resolve applicable exploitable issues and report real residual risk.

### 20.3 Performance targets and measurement

| Measure | Target (not measured result) |
|---|---|
| LCP | <=2.5 s, eventual p75 real user measurement |
| INP | <=200 ms, eventual p75 real user measurement |
| CLS | <=0.1, eventual p75 real user measurement |
| Local pricing | <200 ms representative configured form; existing <=200 ms target preserved as boundary |
| Viewport | 320 px and wider, no page horizontal overflow |
| Ordinary input change | No mandatory server/API request for each local calculation |

Use representative mobile/desktop, actual browser and network conditions, complex and typical form fixtures; report environment, method and measurements, distinguish lab proxies from real INP/p75. Do not claim unlimited scale from local tests. Lazy-load popup content, optimize images and bundles, avoid duplicate scripts, reuse cache keyed by safe published version and invalidate on republish/pause; never publicly cache private data. Optimize existing queries and indexes based on evidence; no new microservices, Kubernetes or paid monitoring by default. Preserve keyboard/focus, contrast and interaction states. No new customer-facing security testing screen; simulated test selector from discussion is internal explanation only.

### 20.4 Focused verification and execution

Run affected-path negative tests: client price manipulation, tenant mismatch, repeated/concurrent submissions, unsafe scanner URLs, unauthorized paid email, expired/superseded acceptance, untrusted iframe messages, private assets after republish, token leakage, injection, invalid roles and permission revocation. Test approved public/customer workflows after changes. Critical/high exploitable risk, lost/corrupted data or unauthorized billing access blocks technical sign-off. High reasoning; Extra High only where specific complex security architecture warrants it. Read sections 1, 20 and affected stage sections, not all historical documentation. Update STATUS.md with measurements, evidence, remaining risk and checkpoint; commit as authorized and stop. Full integrated regression belongs to 4.16.

## 21. Stage 4.16 — Regression testing and phase sign-off

### 21.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| RT01 | Verify all Phase 4 requirements against actual implementation, reusing credible prior evidence. |
| RT02 | Complete end-to-end business and customer workflow testing. |
| RT03 | Verify all supported integration methods; distinguish external approval or device limitations. |
| RT04 | Verify representative industry pricing configurations and all released template validations. |
| RT05 | Validate Free and paid subscription restrictions, especially paid-only transactional email. |
| RT06 | Verify security and workspace isolation. |
| RT07 | Measure agreed performance targets. |
| RT08 | Complete responsive and cross-browser testing. |
| RT09 | Complete relevant physical device testing. |
| RT10 | Verify accessibility of critical workflows. |
| RT11 | Compare implemented interfaces against approved demonstrations. |
| RT12 | Inspect actual generated PDFs and email rendering. |
| RT13 | Complete relevant previous-phase regression. |
| RT14 | Review and preserve both Phase 3 deferred items. |
| RT15 | Resolve release-blocking defects. |
| RT16 | Record accurate test evidence and unresolved limitations. |
| RT17 | Update existing STATUS.md and authorized GitHub checkpoint. |
| RT18 | Obtain explicit founder approval before Phase 5. |

### 21.2 End-to-end and regression coverage

Create/test/publish generator → direct sharing or website button/inline/popup/QR → anonymous customer selects services and live pricing → submit enquiry → owner views lead and original estimate → draft/review/issue formal quotation → actual PDF download → secure customer link → customer acceptance → optional booking request and authorized business confirmation → paid-only transactional email where eligible → analytics counts and source attribution. Cover Free and paid fixtures, two independent workspaces, multiple integrations, and historical snapshots throughout republish/restore/revision. Verify all fallback and failure states (unknown platform, declined permissions, unavailable host, stale pricing, duplicate requests, failed notification, expired quote, unavailable date, zero analytics). Reuse focused evidence from earlier stages, retest affected paths, run existing integrated regression suites at this phase checkpoint; do not create a new test framework or re-audit entire repo unnecessarily.

Representative segments: Wedding Photography (packages/add-ons/hours); Home Cleaning (quantity/area/conditions); Car Detailing (packages/vehicle); Pressure Washing (area/minimum); Web Design (fixed/add-ons/manual estimate). Every released template also passes applicable configuration/rendering/pricing validation; one successful industry does not prove all. Preserve original PC01–20 semantics and eligible later capabilities; no arbitrary pricing or tax changes. Verify approved currencies, rounding, version history, role matrix and security. Verify account/security email remains available on Free, and automated business/customer email blocked server-side on Free; no live billing activation.

Browser/device matrix: Windows Chrome and Edge, Firefox, macOS Safari, Android physical device, iOS physical device, tablet, keyboard and screen reader; representative 320/390/768/1440 px widths. Record browser version, OS/device, emulated vs physical and actual evidence. Browser emulation cannot satisfy physical testing. Verify WCAG 2.2 AA target on relevant critical paths, keyboard navigation and screen reader labels/focus/errors. Actual screenshots of key mobile/desktop states and actual generated PDF/email rendering against sections 17 and 22, with any justified differences identified. No cosmetic redesign during regression; fix material divergence and critical usability issues, obtain approval before changing agreed experience.

### 21.3 Gates and evidence

| Severity | Examples | Decision |
|---|---|---|
| Critical | Tenant leakage, corrupted pricing or exposed secrets | Block technical sign-off and release |
| High | Lost enquiries, broken acceptance, unusable core workflow, failed required PDF | Block technical sign-off and release |
| Medium | Noncritical layout/usability issue | Assess impact; founder decides deferral |
| Low | Minor cosmetic difference | Defer only with founder approval |

No blanket pass from test count or code existence. Use VERIFIED WORKING / PARTIAL / MISSING / UNVERIFIED / DEFERRED / BLOCKED; note test commands, outcome, actual artifacts and commit, not merely simulated checks. Missing mandatory device/accessibility/critical-path verification remains unverified and prevents full technical sign-off; founder may authorize continued limited development without mislabeling sign-off. Subscription Downgrade Policy remains deferred before billing activation, earlier if dependency requires; Outstanding Manual Testing must complete relevant checks before Phase 4 technical sign-off. External marketplace approvals, live provider access and actual customer usability tests are distinct commercial release gates, not fabricated by local tests. Retain evidence in existing STATUS.md and existing test/evidence locations; no duplicate reports. Do not begin Phase 5 automatically.

### 21.4 Execution instruction

High reasoning, implementation/verification mode. Read section 1, this section and relevant acceptance/design sections only. Verify integrated business journey, correct genuine deficiencies, run regression and document actual status. Preserve all founder decisions and deferred items. Commit/push verified changes to authorized branch, then stop and request explicit founder technical sign-off. This addendum is not evidence of completion.

## 22. Binding screen-by-screen demonstration implementation contract

**Use this section as a design specification, not a feature wish list.** For the authorized stage, reproduce the agreed demonstration's composition, order of elements, labels, visual hierarchy, interactions and user outcomes. Do not redesign it, substitute a generic admin interface, or add screens/settings beyond scope. Exact data, demo badges, simulation selectors, reset buttons and simulated backend results are test/story fixtures only; real controls must perform real operations. Existing production components may be reused only if the resulting design and behaviour match. Material deviations require founder approval. Responsive adaptation, accessible contrast, and actual platform limitations are legitimate technical necessities, not permission to redesign. Report unavoidable differences. Keep all business-specific content editable/config-driven; do not hardcode the fictional company/customer in production. No need to implement a separate UI preview app or internal testing dashboard merely to mimic the chat interface. The original chat-rendered interactive widgets are not exported or embedded; the following specifications reconstruct the approved visual designs from the discussions. Exact pixel comparison requires founder-visible reference screenshots of original demos; do not claim pixel identity from text alone.

### 22.0 Shared visual language and interaction rules

| Element | Approved reference |
|---|---|
| Owner dashboard | Existing app shell; restrained teal #0d9488 accent, neutral surface, medium/large rounded cards, subtle borders/dividers, simple line icons; compact heading/subtitle and muted metadata; 2-column summary cards on small screens when readable, wider layout on desktop. |
| Customer-facing Eleanor & Lucas theme | Warm ivory #faf6ef; white content cards; soft selected beige #eee4d4 or #f4ece0; neutral beige border #dfd7cb/#dedad2; main text #594732 or #40352c; muted copy #655d53/#75675b; gold #927450 and deeper accent #806344. Elegant display heading/monogram with serif-style type, readable body, short italic tagline. |
| Document variant | Elegant paper #fcf9f3; gold #927450; Modern white paper; use configured brand colour, align heading according to style. |
| CTA | One primary action at each decision point, full width where suitable on mobile; secondary outline actions; subtle text Back/skip. Use actual accessible contrast; preserve brand appearance as closely as possible. |
| Feedback | Selected radio/check state, clear focus, immediate price/preview update, field-specific errors, loading/disabled in-flight state, retry without losing compatible answers, durable confirmation only after actual success. No decorative warning badges or unnecessary modals. |
| Status | Restrained success icon/text, muted pending/unverified, clear error explanation; never colour alone; use actual state and timestamps. |
| Layout | Consistent spacing (approx. 12–16 px card internal spacing; 8–12 px related elements; adapt existing tokens), aligned monetary columns, no page overflow at 320px+, safe wrapping of long copy/values, appropriate keyboard order and labelled controls. Demo's 4-point spacing system is reference, not a mandate to install a new UI library. |

Use shared theme tokens rather than hardcoded per-screen colours. Customer-facing palette must derive from business configuration; Eleanor & Lucas is the approved **Free** wedding/event photography reference theme, not default branding for unrelated businesses. Reference monogram is two thin concentric gold circles with E&L in serif type; replace with customer's uploaded logo where configured. Tagline: “Every moment, beautifully remembered.” Use licensed/configurable imagery, never assume rights to retrieved demo images. Preserve theme quality for every segment, using shared components and suitable industry labels. No end-customer ads, account requirement, payment or falsely confirmed booking. Production must omit demo-only “Demo”, “simulated”, example references, test selectors and reset actions.

### 22.1 Stage 4.1 — Hosted page / publication success

- Owner: after actual publish, clear success check icon, title “Your quotation is live!”, short sentence about sharing/receiving enquiries, published generator identity, stable URL, Copy link and Open/preview action, clipboard fallback. After 4.3, use exactly the two next-action choices in 22.3. Do not make installation necessary for publication. Existing dashboard/builder makes link discoverable.
- Anonymous customer: branded public page, business identity, relevant fields and packages, clearly readable price summary and terms; no dashboard navigation or login. Active published version only. Professional unavailable state for invalid/unpublished/paused/archived link, no private data or false actionable price; safe alternate contact only if configured and permitted.
- Evidence: actual publication success and dashboard link, anonymous mobile/desktop view, unavailable state, republish at unchanged URL and no private asset leaks. No new competing publication flow.

### 22.2 Stage 4.2 — Public quotation experience

- Use the common customer renderer in hosted, inline and popup contexts. Business logo/name, industry heading/short description, optional relevant imagery, question groups in logical order, real-time summary. For photography benchmark: Essential $799, Signature $1,499, Luxury $2,499 radio-style cards with name/description/price aligned; optional services checkbox list; additional hours stepper with minus/count/plus; visible estimated total; clear CTA. Full optional conditional fields and pricing primitives are configuration-driven, not forced onto every template.
- Show required/optional labels and help only as needed, clear selected cards, dynamic relevant fields, editable earlier responses, single/multi-step according to configuration, simple progress indicator for multi-step. Price breakdown reflects exactly selected charges, configured taxes/discounts/currency and indicative deposits; exact/range/manual state clear. Update immediately without manual Calculate click. Sticky summary only when usable and unobstructive; mobile stacked layout and accessible controls. Preserve inputs on Back or recoverable errors; no compulsory contact step before showing useful estimate.
- Reference fixture: Signature + album $200 + 2 hours × $150 = $1,999; optional film $650 and drone $250 from earlier discussion; never hardcode production values. For actual submission, follow 22.7; no fake confirmation in 4.2. Check selected/unselected, conditional, exact/range/manual, mobile and desktop screenshots and real interactions.

### 22.3 Stage 4.3 — Guided no-code integration wizard (latest approved design)

| Screen | Exact content order and interactions |
|---|---|
| Publication success | Teal InstantQuote icon/name + Integration studio; success icon and “Your quotation is live!”; two large bordered action cards only: **Connect my website** (globe, short description, chevron) and **Share my quotation directly** (share icon, no website needed). No third option for “No website” or “Connect later”. |
| Website method | “Connect your website”; short guidance; two selectable cards “Add a quotation button” and “Display inside my website”, icon, one-line explanation, radio check; Continue and Back. After 4.4, integrated widget can use inline or popup without second installation. |
| Address | Step 1 — Website address; “What's your website address?” single input placeholder www.yourbusiness.com; auto-detection explanation; Continue, Back and Save and finish later. Valid URL, actual detection, real loading. |
| Detection | Step 2 — Identify website platform; known result: centered confirmation icon, e.g. “WordPress identified”, address, likely-platform explanation, Continue with WordPress, That's not correct. Failed/corrected: “We couldn't identify your website platform”, simple selection of supported/known platforms (WordPress/Elementor/Wix/Shopify/Squarespace/Webflow/other as relevant), “I'm not sure”, Continue. Never invent certainty. |
| Button install | Step 3; “Add your quotation button”, link panel and Copy link, four plain-language steps: open editor, add/select button, label Get a Quote, attach URL and publish. Then verify. No plugin/account authorization/visual page selection needed just for link. |
| WordPress install | Step 3; “Install InstantQuote”, card with teal app icon, InstantQuote for WordPress, Gutenberg and Elementor support; one-time install/activate from plugin directory where verified; simple action leads to real appropriate installation screen, administrator/hosting requirements noted unobtrusively. No pasted API keys or ZIP in normal listed-plugin path. |
| Wix | Step 3; copy quotation address, instructions: open Wix editor, Add an Embed Site element, paste address, preview and publish; verify. No redundant plugin/auth screen. |
| Unsupported/unknown | “Let's get you started”, clear limitation; Add a website button instead or Share my quotation directly. Preserve active hosted link, not a technical dead end. |
| Authorization | Step 4 where needed; shield icon, “Connect your account”, selected site, three clear scoped permissions (access selected published form, display on approved pages, reflect published updates), authorize connection. No unrestricted site access. |
| Placement | Step 5; “Where should your quotation appear?” actual available homepage/services page/dedicated page options; choose published form if needed; visual preview with site/address, page context and branded form card (e.g. Signature package $1,499, estimated total, Request my quotation); explicit approval before supported site changes. Never invent pages or change them silently. |
| Verification | Final step; website reachable / quotation detected / correct published configuration / public quotation loads, with evidence-based statuses; success “You're all set!” only when supported checks actually verify; failure plain-language reason, review installation, retry, finish later/share link. No fake Pass. |
| Complete / share | Connected website card with site, method and status; automatic updates/central enquiries/no repeated install on supported integration; Add another integration, Share my quotation. Share screen contains link, copy, real app sharing per 22.5, Resume if saved or Connect my website. |

Support Back, save/resume and immediate share at every unfinished setup stage as appropriate. Display step indicator only for applicable steps (do not show irrelevant skipped steps). Maintain independent connections and allow removal/revoke. Actual external editor/device restrictions must be explained, not hidden. No website, code, plugin or support call required to receive enquiries. Evidence: happy WordPress path, Wix/button, unknown platform, denied permissions, failed verify, resume and direct sharing mobile/desktop. P0 connector external approval remains a real dependency, not a fake demo result.

### 22.4 Stage 4.4 — Popup and approved free theme

Customer preview: mock elegant photographer site header “ELEANOR & LUCAS”, romantic licensed wedding image (wide editorial hero), centered heading “Timeless moments. Beautiful memories.”, short copy, Get an instant quote CTA, optional bottom-corner Get a quote button. Real product is an overlay on business website, not a separate extra page/duplicate embedded form. Click opens a white rounded dialog with title “Your personalized quotation”, Wedding photography subtitle and close X, package radio cards (Essential/Signature/Luxury), album option, additional hours stepper, prominent estimate and Request my quotation. Mobile full/near-full-screen with scroll and clear close; preserve selections on close/reopen within same session; focus trap/return, Escape and no unintended auto-open. Fallback to hosted link if unavailable. Same pricing engine and 4.7 enquiry flow. No fabricated success.

Owner customization: heading “Customize your quotation button”; Button text (default Get a Quote), Button position Bottom right/Bottom left, selectable brand palette (demo #0d9488, #2563eb, #172554, #806344, #7c3aed, #202020), Text / Icon / Icon + text segmented style, Live preview with Mobile/Desktop toggle; preview corner position/label/color/icon changes immediately. Use brand default, collapse optional customization until needed. No separate popup plugin, auto-trigger, exit-intent or animation studio. Ensure free theme selectable and editable, licensed imagery and catalogue slot verified. Evidence: closed/open/reopen, preview, mobile and desktop, current version and fallback.

### 22.5 Stage 4.5 — Sharing and QR

Owner card: teal share icon, “Share your quotation”, generator name and Published form subtitle. Segmented Share link / QR code. Link tab: “Your quotation link”, actual stable URL in neutral box, prominent Copy link; “Share with your customers” grid of recognizable WhatsApp, Instagram, Facebook, Email icons and concise labels; native More apps and accessible copy fallback. Open application/composer/share interface on user gesture as supported; never claim Instagram prefill when unsupported. Optional “Personalize sharing message” checkbox reveals editor, default “Get your personalized quotation in just a few simple steps.” and preview with actual link. No sign-in or social account connection. QR tab: centered “Scan to get a quote”, real scannable QR on white with quiet zone, business name/segment, PNG and SVG download with use labels (digital vs print); no decorative pseudo-code. Footer with refresh icon and stable link/QR reassurance. Actual scans and decoded target verified; preserve active destination across republish. Do not hardcode example URL or show preview-only buttons as working share. Evidence: both tabs, QR download/scan, copy fallback, Android/iOS/desktop supported sharing; no automatic post.

### 22.6 Stage 4.6 — Integration health checker

Existing integration area: teal activity icon, “Integration health”, generator name; business/website card with site, platform and connection state; method selector (Website button, Inline quotation, Popup quotation where present); main “Check my integration” action. Before check show neutral prompt; during real work show pending; afterwards centered status icon, “Everything looks good!” only for actual scoped verified checks, “Your integration needs attention” for failure, “We couldn't complete the check” for unknown, timestamp/method. Individual rows: Hosted quotation page, Business website, Quotation installation, Published version, Quotation functionality; include plugin/mobile/QR/security checks only where applicable. Icons and Pass/Failed/Unverified with clear descriptions, no fake green ticks. Failure: Help me fix this reveals short actionable guidance for missing widget, unreachable site, stale config, paused generator, blocked verification; Check again and active hosted link fallback. Do not display raw technical logs by default. Store actual last check; no continuous scan. Evidence healthy, missing, unreachable, outdated, paused, unknown, multi-site and retry. No user-facing simulated scenario menu.

### 22.7 Stage 4.7 — Customer enquiry submission

Customer theme top: WEDDING PHOTOGRAPHY small uppercase gold, Eleanor & Lucas large centered brown heading, italic tagline. Divider, three numbered steps “Your quotation” / “Your details” / “Confirmation” (active gold, others soft beige). First step: Essential $799 (Classic wedding coverage), Signature $1,499 (Full-day wedding coverage), Luxury $2,499 (Complete premium experience), selected beige radio card; “Make it yours” with album $200, cinematic film $650, additional hours $150/hr stepper, white estimate card with currency/disclaimer, Continue. Second step: “Where should we send your quotation?”, contact fields Your name, Email address, optional Phone number and Anything else we should know? as configured; actual empty fields (not Alex prefilled), editable white itemized quotation summary, estimated total, Edit my selections, privacy notice, Request my quotation, Back. Field-specific validation, preserve inputs on network/server failure; explicit price-change review before retry. Third: centered success check, “Thank you, [first name]!”, actual reference, selected package, estimate, “Awaiting business response”; no booking/payment/formal quote guarantee. Use one shared submission path and authoritative server; avoid extra account/OTP/forced fields. Demo linked lead preview belongs to 4.8, not extra customer UI. Evidence successful flow, invalid field, price-change and retry, mobile/desktop. Sample Signature+film+album = $2,349.

### 22.8 Stage 4.8 — Lead management dashboard

Owner screen header teal users icon, Customer enquiries, business/workspace subtitle. Four compact summaries: Total enquiries, New enquiries, Open estimated value, Won enquiries; group currencies separately, never call revenue. Search customer name/email/reference; two compact status/source filters (date filter accessible without crowding), count and Newest first. Mobile lead cards: initials circle, name bold, service, source/date muted, value and status right, chevron. Desktop equivalent using existing responsive list/table; preserve same hierarchy. Details: All enquiries Back, name/ref/date and value header, status dropdown (New, Contacted, Quotation sent, Won, Lost), customer details with email/phone and copy/open actions only where present, service/source, boxed original estimate with itemization, private notes textarea and Save note, contextual contact action and associated quotation history. No extra CRM pipeline, chat, forecasting or duplicated menus. Filters survive opening/closing lead. Demo fixture: Alex $2,349 New popup; Emma $1,499 Contacted QR; James $799 Quotation sent shared; Olivia $2,499 Won inline; Noah $999 Lost shared. Never seed real customer dashboard with examples. Evidence list, search/filter, empty state, detail, persisted status/note, authorization and export (existing entitlement).

### 22.9 Stage 4.9 — Quotation management and history

Owner header teal file icon, Quotation management, business subtitle. Lead summary card customer name/email/reference left, original estimate right; note that customer info/selections imported. Prepare quotation, Draft · Version n; itemized service card with primary package and editable eligible services/rates/quantity/discount/tax, validity and terms, subtotal/discount/tax/total aligned, Save draft secondary, Review quotation primary. Demo discount slider 0–30% and validity choices 7/15/30/60/90 days are illustrative controls, not policy caps. Use existing validated pricing semantics. Saved-draft confirmation accurate, resume editing. Preview: ivory branded document, business name/segment, quotation reference/version/customer, draft marker, itemized amounts, validity/terms and total; Approve and issue, Edit quotation. Issued: show actual status, Create revised quotation; version history row with icon, version/status and amount right; select earlier version read-only while retaining working draft. Do not overwrite old issued versions; no fake sent. Reference $2,349 V1, V2 10% off $2,114.10; original enquiry $2,349 unchanged. Evidence create/import, draft, preview, issue, revision, historic view, real monetary precision and mobile/desktop.

### 22.10 Stage 4.10 — Professional PDF generation

Customization card: file icon, “Customize quotation PDF”, actual reference/version, Elegant / Modern selector, brand colour circles (#927450, #172554, #0d9488, #475569, #7c3aed, #252525 illustrative), optional Business logo / Introduction / Thank-you message toggles; live preview label A4 · Page n, direct download without forced customization. Default inherited branding. Actual document must match preview, not just image of document. For already issued content/style, use frozen snapshot; changes requiring new content or branding must follow revision flow.

Reference PDF layout top to bottom: thin coloured top band; Elegant ivory paper with centered monogram/logo, Eleanor & Lucas title, uppercase WEDDING & EVENT PHOTOGRAPHY, business email; Modern white and left-aligned header; thin brand rule; two-column Prepared for Alex Morgan/email left, QUOTATION IQ-Q-1042 V1, issued 11 Dec 2026/valid until 10 Jan 2027 right; introduction heading “Your special day, beautifully captured.” and short personal paragraph; coloured DESCRIPTION/AMOUNT header; clean rows with descriptions, amounts right; subtotal, discount, tax in right-aligned stack; prominent full-width brand total band showing $2,349.00 and Currency: USD; Terms & conditions; optional centered italic “Thank you for choosing us.” and tagline; thin footer rule, reference/version left and page count right. No private notes or internal margins. Real quantities/units/taxes/discounts if applicable. Multipage clean pagination, repeat header where needed, no clipped lines/Unicode issues; watermark draft. Generate actual PDF, inspect it and compare screenshots, including 50-item case and mobile download. Other industries (FreshNest Cleaning teal, AutoLux Detailing slate, PixelCraft Studio indigo illustrative) reuse layout/config, not separate engines. Free PDF quality same as paid, no additional designer.

### 22.11 Stage 4.11 — Acceptance and customer communication

Private quote page: ivory brand shell with gold monogram, centered name/segment/tagline; divider; Prepared exclusively for [customer] and status; customer name, reference/version/validity, short intro. White card itemizes Signature $1,499, film $650, album $200 in reference; discount/tax and total $2,349 USD; terms. Primary Accept quotation, secondary Discuss with us, View/download actual quotation PDF. Accept opens compact confirm block: exact ref/version/amount/currency, “I have reviewed the quotation and its terms” checkbox, Confirm acceptance enabled after check, Go back. On real success show check, “Thank you, [first name]!”, accepted ref/version/amount/status and contact, no booking/payment promise. Expired/superseded shows understandable notice and business contact, no acceptance action. Accepted history immutable, no Reject or change-request workflow. Contact panel: configured email/phone/WhatsApp only, quote reference and editable prefilled message if relevant, open actual supported app or copy fallback; no auto-send or chat. Business view mirrors actual status: customer, ref/version, value, lead status independent, accepted version/amount/timestamp and next contact action; no auto Won. Use secure private access and no indexing. Evidence active/confirm/back/accepted/expired/superseded, contact and PDF; both views reflect actual saved acceptance.

### 22.12 Stage 4.12 — Optional booking requests

On relevant accepted quote screen show accepted summary and optional soft beige card “Let's plan your special day”, brief availability explanation and Request a booking. Hide when disabled. Form heading “Tell us about your special day”, preferred wedding date picker (reuse already provided date), Morning/Afternoon/Evening/Flexible time choices when relevant, venue/location and optional additional information; plain-language “A little note about availability” card; Review booking request then compact icon-led summary (customer, service, date, time, venue, accepted quotation), Submit booking request and Edit details. No duplicate contact fields. Durable success centered “Request received!”, booking reference/date/time and Awaiting confirmation; no reservation claim. Confirmed “Your booking is confirmed!” only after business action; unavailable “Let's find another date”; cancelled clear state; contact action. Same brand and type as acceptance.

Existing owner dashboard booking area: teal calendar icon, Booking requests, business name; compact Pending/Confirmed/Total summaries, customer/ref/quote and status; date/time/location/email/notes and accepted quote amount in detail card, “Check your actual availability before confirming this request”; Confirm booking / Date unavailable, later authorized Cancel booking; contact action. Empty state “No booking requests yet”. Actual status changes appear in customer private view. Optional per industry (site visit, cleaning date, project start etc.), not calendar scheduling, no automatic allocation. Evidence enable/disable, prefill, review, error retry, pending/confirm/unavailable/cancel, mobile and authorization. Reference date 14 February 2027, Rosewood Gardens fictional; use actual dates and service timezone.

### 22.13 Stage 4.13 — Branded transactional email (PAID ONLY)

Email reference UI: simple preview headed Email preview with mail icon, business name, email type selector and customer/business view toggle only in preview context. Customer mail header actual subject, branded sender display and recipient; ivory content with centered monogram/name/segment, thin beige rule, large warm-brown heading, short body, white summary card (customer, reference, estimated/quotation value, preferred date only if applicable), single gold/deep-brown CTA, warm sign-off and reply-to help, restrained Powered by InstantQuote footer consistent with policy. Owner notifications similarly clean, relevant dashboard CTA. No unnecessary owner email for quotation sent/booking confirmed; dashboard only. Use real business brand, no fictional data. Responsive email-safe HTML and plain-text alternative. No separate campaign composer. Example copy (editable/configured only through approved scope):

| Event | Customer subject / heading / CTA reference | Business subject / heading / CTA reference |
|---|---|---|
| Enquiry | Thank you for your enquiry, Alex! / Thank you for considering us / View your enquiry (only if safe existing destination, otherwise contact) | New enquiry from Alex Morgan / You have a new enquiry / View enquiry |
| Formal quotation | Your personalized photography quotation / Your special day, beautifully captured. / View quotation | Dashboard sending status only |
| Acceptance | Thank you for accepting your quotation / We're excited to work with you! / View accepted quotation | Alex Morgan accepted your quotation / Great news! Your quotation was accepted. / View accepted quotation |
| Booking request | We received your booking request / Let's plan your special day. / View booking request | New booking request from Alex Morgan / You have a new booking request / Review booking request |
| Confirmed booking | Your booking is confirmed! / Save the date! / View booking | Dashboard status only |

Message body must accurately state enquiry received/awaiting response, exact issued quotation and terms, recorded acceptance and next steps, requested date awaiting availability, or confirmed date only after business action. Unavailable/cancelled copy accurate and contact option. No fake payment/availability. Settings: one compact “Email notifications” section, Notification email input, three checkboxes (New customer enquiries, Quotation acceptance, New booking requests) with concise descriptions, Save preferences; actual save feedback. Only eligible paid plans see settings and automated emails; Free continues manual share/in-app notification. No SMTP keys or own domain requirement. Evidence real rendered email/HTML+text from synthetic provider/test, correct links/reply-to, Free API denial, retries and status; live delivery only if authorized.

### 22.14 Stage 4.14 — Business performance

Teal chart icon, Business performance title, workspace subtitle; two controls Date range (7/30/90 days, default 30) and Quotation generator (All quotations, generator choices). Four summary cards 2×2 where appropriate: Quotation views (eye), Customer enquiries (users), Enquiries per view (percent), Quotations accepted (file-check); short definitions and large readable values. Divider; “Where your enquiries come from”, period subtitle; six horizontal teal bars sorted by enquiry count (Shared links, Website inline, Website popup, QR codes, Website button, Direct / unknown), icon and label left, count and percentage right. Bar lengths relative to highest category in demo; label share of total clearly, no false comparison. Divider; Source performance table Source / Views / Enquiries / Rate plus Total. Compact neutral insight “Your best enquiry source” with exact statement that [source] generated most enquiries, not most revenue. All cards/chart/table update together with real filter results. Use clean zero state, N/A for denominator zero, unknown attribution, no invented insights. No advanced analytics, external tracking or new navigation. Example 30-day All generators fixture (views,enquiries,acceptances): Shared links (450,60,25), Website inline (360,51,21), Website popup (240,37,14), QR codes (130,18,7), Website button (115,15,6), Direct/unknown (55,6,1); totals 1,350 views, 187 enquiries, 74 acceptances, 13.9% period rate. Illustrative synthetic data only. Evidence filter changes, source totals, zero/unknown and mobile layout, privacy and tenant checks.

### 22.15 Stage 4.15 — Security/performance invisible by default

No new production security-test selector/dashboard from the discussion demo. Expected internal checks include tampered $1 submission, cross-workspace record request, concurrent duplicate, unsafe internal address, Free automated mail request, expired acceptance, unauthorized frame message. Verify real rejection/appropriate reconfirmation/idempotent result and evidence; do not simply show simulated expected protection. Preserve every approved screen and performance/interaction behavior, keep friendly errors. No extra mandatory CAPTCHA or login. Optimize existing shared infrastructure, measure actual targets and report residual risks.

### 22.16 Stage 4.16 — Evidence and sign-off, no new customer UI

The interactive acceptance tracker was a planning demonstration only. Use existing test suite and STATUS.md, not a new production regression tracker. Provide representative real screenshots for each stage above (normal, key failure, mobile, desktop as applicable), actual generated PDF and rendered email, test commands/results and actual browser/device environment. Compare screen composition, label/order, brand, spacing, interaction, response states and accessibility against this contract. Keep original approved flow unless founder authorizes change. Stop for founder review; no automatic Phase 5. See section 21 gates.

## 23. Short implementation prompt contract (reuse for future Codex tasks)

The founder wants concise prompts, not repeated long documentation. After replacing the existing addendum in the repository's resource directory, use the following structure only for the next authorized stage (replace bracketed placeholders):

```text
Begin Phase 4.[stage] — [title]. Read AGENTS.md, existing STATUS.md, section 1 and the authorized stage/ID register of InstantQuote_Phase_4_Implementation_Addendum.md v1.0, plus its matching section 22.[stage] design contract and necessary dependencies only.
Verify existing implementation; reuse verified functionality and close only missing/partial requirements. Reproduce the approved demonstration's screen layout, visual hierarchy, branding, labels, interactions, responsive behavior and real outcomes as specified; do not substitute generic forms, redesign, expand scope or expose demo-only controls/data. Keep the shortest simple default flow and hide optional advanced controls. Flag material deviations for founder approval.
Run focused functional, security and changed-path checks (integrated regression at 4.16); provide actual mobile/desktop screenshots and relevant output artifacts for design comparison. Preserve both Phase 3 deferred items and the paid-only automated transactional email policy. Update existing STATUS.md concisely, commit and push verified work to the authorized branch. No new README/docs, unrelated audit or separate change-statistics report. Stop for founder review; do not start the next stage automatically.
```

Use High reasoning/implementation for core/security/data work; Medium only for genuinely low-risk styling; Extra High only where complexity warrants it. No requirement to report line-count statistics in every response (founder explicitly removed that request). For 4.1/4.2 already authorized or in progress, do not restart or redo verified work solely because addendum revision changed: compare only affected approved design/gap criteria, preserve actual progress, and verify previously unverified items at appropriate gates. This file is a requirements/design reference, not a command to implement all 16 stages.
