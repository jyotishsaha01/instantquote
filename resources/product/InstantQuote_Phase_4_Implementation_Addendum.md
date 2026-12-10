# InstantQuote — Phase 4 Implementation & Gap Closure Addendum

**Revision:** 0.1 — interim, stages 4.1–4.5 only | **Date:** 11 December 2026 | **Requirements planning:** discussions finalized through 4.5 (latest sharing behavior incorporated; founder review of this consolidation pending) | **Technical sign-off:** not verified | **Register:** 147 local traceability entries

## 1. Purpose and execution rules

This is the interim Phase 4 addendum for the existing InstantQuote application. Follow the same implementation and gap-closure approach as the Phase 3 Implementation & Gap Closure Addendum v1.0. Extend this file in place as discussions 4.6–4.16 are finalized; do not create another parallel addendum. This is a planning reference, not authorization to implement all stages or evidence of completed code.

Sources: founder discussions on Phase 4.1–4.5 (including subsequent UX corrections, demonstrations and theme approval); Phase 3 Implementation Addendum v1.0, especially section 1 and stage 3.14; Phase 0 product vision and Master Knowledge v2.2 as governing background. Preserve canonical module/PESR IDs and repository task numbering. HP01–12, CE01–18, IE01–70, PW01–22 and SQ01–25 are the local IDs established in the Phase 4 discussions. Overlapping entries map to one implementation and shared evidence; 147 IDs do not mean 147 separate features. Latest explicit founder decisions supersede older proposals only where they conflict. Do not silently change commercial entitlements or scope.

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

### 1.2 Phase 3 deferred items — carry forward unchanged

| Item | Status | Handling |
|---|---|---|
| Subscription Downgrade Policy | DEFERRED | Proposed closure in Phase 6 billing before commercial activation; exact grace, entitlements, premium live configuration behavior and downgrade semantics remain unresolved. Do not hardcode, silently strip features, delete history or invent commercial policy in Phase 4. |
| Outstanding Manual Testing | DEFERRED | Execute Phase 4-relevant outstanding tests when dependency is used, especially pricing, public access, publication and tenant isolation. Remaining manual checks before private beta. Record exact cases, devices, evidence and blockers; cannot mark blanket complete. |

Phase 3 is founder-reported complete with these two deferrals, not independently verified by this report. Any critical dependency failure blocks reliance on that capability and must be fixed or escalated. No silent removal of deferred items from STATUS.md.

### 1.3 Scope and ownership

| Stage | Discussion scope | Status |
|---|---|---|
| 4.1 | Public hosted quotation pages | Finalized for planning |
| 4.2 | Public customer quotation experience | Finalized for planning |
| 4.3 | Website inline integration and guided installation | Finalized with revised no-code flow |
| 4.4 | Popup quotation widget and free photography theme | Finalized for planning |
| 4.5 | Shareable links, QR codes and real app sharing | Latest sharing behavior captured; interim consolidation for review |
| 4.6–4.16 | Remaining Phase 4 discussions | Not specified in this interim addendum; do not implement based on placeholders |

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

Do not infer new approval for paid provider activation, subscription downgrade policy, advanced connectors, theme catalogue displacement, external marketplace claims or broader Phase 4 features. Remaining manual tests, real connector approvals, real mobile usability, theme asset/license verification and provider/environment availability are external or implementation dependencies, not completed deliverables. Early release may use hosted links while native connector work progresses, but commercial-release P0 WordPress/Elementor capability remains required. Any change to that launch gate requires founder decision.

## 8. Continuation — remaining discussion roadmap (not implementation specifications)

| Stage | Topic | Status |
|---|---|---|
| 4.6 | Integration health checker | Next discussion |
| 4.7 | Customer enquiry submission | Pending discussion |
| 4.8 | Lead management dashboard | Pending discussion |
| 4.9 | Quotation management and history | Pending discussion |
| 4.10 | Professional PDF quotation generation | Pending discussion |
| 4.11 | Quotation acceptance and customer communication | Pending discussion |
| 4.12 | Booking requests | Pending discussion |
| 4.13 | Transactional email notifications | Pending discussion |
| 4.14 | Basic business analytics | Pending discussion |
| 4.15 | Integration security and performance | Pending discussion |
| 4.16 | Phase regression testing and sign-off | Pending discussion |

These titles preserve the discussion roadmap; they do not establish final scope or authorize work. Prior approved phase boundaries and current repository numbering remain authoritative. The final Phase 4 sign-off must include actual end-to-end workflow and relevant security/monetary/regression evidence, both Phase 3 deferred items tracked, and explicit founder approval. Extend this same addendum after further discussions rather than creating a duplicate version/file for each stage.

## 9. Interim handover and evidence boundary

This revision contains 147 local IDs: HP 12 + CE 18 + IE 70 + PW 22 + SQ 25. It consolidates overlapping acceptance criteria and explicitly retains older IE IDs as aliases/clarifications rather than separate features (e.g., IE02 superseded for normal UX, IE29/IE43 one verification function, IE35/IE40 same secure connection principle). Numbering and cross-module mappings are local traceability aids, not new canonical product requirements. Technical acceptance clarifications such as safe URL scanning, scoped account connection and modal focus restore operationalize agreed security/UX requirements; confirm any material design conflicts against governing docs before coding. Requirements discussed through 4.5 are recorded; Phase 4 is not completed. No repository, AGENTS.md, README.md, STATUS.md or infrastructure has been modified by creation of this file. No new live compatibility, legal, pricing, test or marketplace claims are verified here.

**Next action:** discuss 4.6 — Integration Health Checker, then append approved requirements to this same Markdown file. Do not submit the interim file to Codex as an instruction to implement every stage. When development is authorized, provide the single file and a short task-specific prompt identifying the stage and expected model/reasoning/mode.
