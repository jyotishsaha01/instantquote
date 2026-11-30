# InstantQuote — Phase 3 Implementation & Gap Closure Addendum

**Revision:** 1.0 — consolidated stages 3.1–3.16 | **Date:** 29 November 2026 | **Requirements planning:** founder-approved | **Technical sign-off:** pending | **Register:** 598 entries

## 1. Purpose and execution rules

Implement the agreed Phase 3.1–3.16 scope incrementally in the existing application. This is the single Phase 3 implementation addendum, not a replacement for the master architecture or evidence of completed code. Sources: existing Revision 0.2, Phase 1 architecture roadmap, Phase 2 execution addendum, Master Knowledge v2.2 industry catalogue, and founder-approved discussions through 3.16 on 29 November 2026. Latest explicit founder decisions override older proposals on the same subject. Preserve M09-R01–20 / PC01–20 and repository task numbering; F31 through F316 are local traceability labels. Read only section 1, the authorized stage, and relevant dependencies/appendices; do not consume context repeatedly by rereading the full register.

- Read AGENTS.md, existing STATUS.md and this addendum once. Consult relevant master/architecture requirements only for unresolved dependencies. Identify current authorized branch, diff and checkpoint; inspect only stage-relevant code and tests. Do not conduct another full repository audit or create duplicate docs/status files.
- Classify grouped requirements VERIFIED WORKING, PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED. Preserve verified working code, repair partial features, implement missing applicable features, and verify uncertain features with the smallest meaningful checks. Never equate a UI, test count or code presence with completion.
- Reuse current engine, UI, schema, RLS, auth, APIs, validation and tests. Preserve later-phase functionality, historical records, existing design and user changes. One engine, no per-industry code, no parallel pricing system. Prefer existing dependencies. Selective open-source reuse only if genuinely beneficial and license/provenance reviewed; retain required notices. No arbitrary external code import, paid service, new infrastructure or production migration/deployment without authorization. A reviewed commit and push to the current authorized GitHub branch are expected at a completed stage checkpoint; never push to another branch or deploy without permission.
- Work on authorized stage only. A minimal prerequisite from another stage may be implemented if essential, with traceability; defer full builder/studio/UI work to its original stage. Run focused tests including changed-path security and monetary accuracy. Broader integrated Phase 3 regression at 3.16; additional affected-path regression when needed. Use synthetic data, authorized non-production environment. No destructive resets, secrets in client/logs, unapproved remote changes or pushes.
- Update existing STATUS.md concisely: stage, grouped requirement IDs and actual evidence, first unfinished item, blockers/deferred, next stage; include actual commands/results and commit/checkpoint if available. No repeated reports. Preserve interrupted work; resume from first unfinished item. Stop at each authorized stage boundary for founder review. Do not claim phase sign-off or implement subsequent stages automatically.


### 1.1 Binding cross-stage decisions and unresolved boundaries

- First impression is a release-critical product requirement: anonymous industry sample in 30–60 seconds (target <=60s), no signup/payment, professional SAMPLE only, then preserve configuration on signup. Basic template publication target <=5 minutes; later simple embed <=2 minutes. Aim for >=90% unaided first-time sample completion; prove with real representative users before commercial release. Do not force library setup, technical testing, advanced configuration or subscription selection.
- Regular customers means Free **and** Starter **and** Growth. All receive ready-to-use defaults, simple business settings and eligible customization. Only Agency and founder can author custom WHEN–THEN, advanced operators/AND–OR groups, complex custom dependencies or saved custom test scenarios. Implement and test Agency functionality now; do not activate real Agency billing. Execution of predefined template conditions is not restricted merely because authoring is restricted. Standard validation, preview, recovery and security belong to all plans.
- Suggestions are private, short, informative, non-instructive and nonblocking (example: “Your discount is unusually high.”). No “Please confirm this is intentional”, repetitive notifications, automatic price changes or forced acknowledgements for mathematically valid business decisions. Genuine technical errors block invalid publication; first live publication requires owner review of actual rates, and a changed customer estimate requires review before submission. Those safeguards are not commercial pricing advice. Suggestions, tests and internal cost/markup/margin never appear in public UI/API/embed/PDF/email.
- Publish a reusable quotation generator, not a single quotation for all customers. Permanent link stays stable across edits, republish, pause/resume and restore; actual website embed functionality tested in Phase 4. Individual formal quote is customer-specific, issued/shared privately and historically immutable. Preserve approved no-customer-Reject/Decline and no dedicated customer revision request workflow; business-side revisions and contact/acceptance per existing approved requirements. No actual payment collection or confirmed booking from estimates.
- Automatic industry/market defaults are recommendations; customer overrides remain editable within supported capabilities and actual entitlements. Initial market groups only USA, Europe (country selection), UK, Australia, India, UAE. Europe country shortlist pending; no invented tax rates or compliance claim. Do not remove existing accounts/quotes. No automatic FX; preserve rate meaning when units/currency change.
- Mobile, tablet, Windows, macOS: same functionality, appropriate layouts, accessibility and device-independent pricing. Desktop browser compatibility plus Android/iOS; genuine device and representative network testing. 320px+ no horizontal scrolling, WCAG 2.2 AA target, LCP <=2.5s, INP <=200ms, CLS <=0.1 (eventual p75 real-user data), calculation <=200ms representative. These are targets, not measured results.
- Catalogue target 30 industries / 60 templates (20 Free, 10 Starter, 30 Growth), quality before count. Each released template must actually work, not just be a gallery placeholder. Further templates supported without source edits when using existing primitives; no requirement to add more now. Five reference configurations first: home cleaning, wedding photography, car detailing, pressure washing, web design; expand via common config, not separate apps.
- Founder no-code feature composition means safe supported fields, conditions, pricing primitives, templates, themes, feature eligibility and help content. New algorithms, integrations and unsupported field types still need engineering. Founder separate from Agency/workspace roles; MFA, audit, draft/review/activation, historical protection. No arbitrary code or generic application builder.
- Use synthetic profiles in test environment; no live billing, real customer data, production deployment, paid provider activation or destructive migration without approval. Preserve work across model/agent switching via GitHub; resume from actual checkpoint, not a new repo audit.
- Customer support is a separate workstream: discussion after Phase 3.16 planning; Phase 4 integration diagnostics and friendly errors; Phase 5 help centre/FAQ/tickets/founder support dashboard before external beta; Phase 6 billing support/commercial policy; AI assistance only after demonstrated demand/cost review. Schedule approved with 3.16 planning; details still to be discussed. F315-40 only supported help content/configuration, not the full support system. No 24/7 SLA promised.

### 1.2 Subscription and commercial decision matrix

All allowances centrally configurable, enforced by server (including atomic checks at boundaries). No commercial activation implied. Owner counts as a seat; end customers do not. Existing verified commercial policy must not be silently overwritten. Pending invitations count as seat reservations where appropriate; prevent duplicate/reservation bypass, revoke/release according to approved lifecycle. No automatic additional-seat charge without owner authorization.

| Setting | Free | Starter | Growth | Agency | Decision boundary |
|---|---:|---:|---:|---:|---|
| Monthly USD base price | 0 | 9 | 19 | 79 | Agency provisional; no actual billing here |
| Included seats | 1 | 1 | 3 | 10 | Agency 10 proposed shared across authorized workspaces |
| Additional seat USD/month | — | — | 5 | 5 | Growth approved; Agency provisional |
| Workspace allowance | 1 | 1 | 1 | Up to 10 | Agency proposed, final commercial activation pending |
| Private templates | 3 | 25 | 50 | 100 | Approved 3.9; Agency shared pool |
| Reusable services | 10 | 30 | 100 | 300 | Revised Phase 3.10 allowance. Agency shares a pool across authorized workspaces. |
| Reusable packages | 2 | 10 | 30 | 75 | Revised Phase 3.10 allowance. Agency shares a pool across authorized workspaces. |
| Restorable previous published versions per generator (excluding live) | 5 | 15 | 30 | 50 | Approved 3.14; protected historical data not pruned |
| Advanced custom condition editor | No | No | No | Yes | Agency and founder only |
| Advanced Pricing Testing Studio | No | No | No | Yes | Agency and founder only |
| Standard preview/automatic validation/autosave/recovery | Yes | Yes | Yes | Yes | All plans |
| Official catalogue minimum template tier | Free | Free/Starter | Free/Starter/Growth | All eligible | Preview every released official template regardless of plan |

Open decisions: actual European country shortlist; exact industry-based Free capability subsets and Starter/Growth split; Agency price/seat/add-on/maximum/workspace/billing policies; additional seat proration and final invitation billing semantics; grace period and handling of live premium configurations after downgrade; other existing quotas and approved role matrix remain in governing documents/current policy. Do not hardcode unapproved policy or invent new restrictions. Test provisional boundaries with explicitly synthetic configuration. Preserve existing drafts, live pricing and issued records, never silently strip a premium rule. Exact launch commercial gates remain separate from technical tests; record blockers rather than claim finalized support. The 598 entries are traceability requirements, not 598 separate features; each overlapping requirement maps to a single implementation and suitable test evidence.

## 2. Stage 3.1 — Shared universal pricing engine

### 2.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F31-01 | Single shared engine for all industries, existing draft/preview/public/server paths use compatible calculation logic; no separate calculators per segment. |
| F31-02 | Original PC01–20 supported with configurable inputs and deterministic behavior (section 2.2). No fixed sample prices in production engine. |
| F31-03 | Compose multiple applicable pricing rules in one form; e.g. cleaning base + rooms + add-ons + surcharge + discount + minimum + tax. |
| F31-04 | Stable documented calculation stages, explicit scopes, order and deterministic rounding; reject incompatible or ambiguous configurations. |
| F31-05 | Exact decimal or fixed-point monetary arithmetic; do not use binary floating-point for authoritative money. Handle fractional quantities and currency precision. |
| F31-06 | Configuration-driven field, rate, rule and segment behavior; reusable validation and typed results. |
| F31-07 | Explainable breakdown of applicable charges, discounts, adjustments, tax, total and indicative deposit, with reconciled displayed amounts. |
| F31-08 | Distinguish exact estimate, estimated range and manual review. Do not imply formal issuance, payment or confirmed booking. Invalid config is not a valid manual fallback. |
| F31-09 | Supported ISO currencies, correct minor units and locale formatting; currency changes do not convert rates or change historical records. |
| F31-10 | Owner-configured taxes, named inclusive/exclusive percentage and supported fixed tax/charge semantics; precise applicability and validation. |
| F31-11 | Fast real-time browser preview of supported public selling configuration; no DB call for every field change. Private calculations use safe derived selling rates or server-only evaluation. |
| F31-12 | Authoritative server recomputes from trusted active published version and validated customer inputs, never trusts client totals/rates/tenant/plan claims. |
| F31-13 | Reject tampered, stale, invalid or mismatched submissions; re-confirm changed price/version; preserve existing submission idempotency and transaction behavior. |
| F31-14 | Bound inputs, quantities, rates, rule counts and payload sizes; reject unknown fields/options, duplicate selection, nonfinite/overflow, negative quantities/rates, missing refs and invalid mandatory data. |
| F31-15 | Evaluate applicable conditions, exclude hidden field charges, reject cycles and invalid dependencies; no arbitrary executable expressions. Full condition editor remains 3.5. |
| F31-16 | Existing issued quotes retain original amounts, currency, tax, charges, tip, terms, rule/config and engine versions; PDFs and acceptance do not recalculate historical rates. |
| F31-17 | Support existing saved/published config and version compatibility, migration or safe read adapter without altering previous issued amounts. |
| F31-18 | Protect private cost, margin, markup and tenant data in public config, API, bundles, storage and logs; scoped server authorization. |
| F31-19 | Lightweight computation; representative local calculation target <200 ms measured, bounded workload and safe public cache. No mandatory AI/paid calculation API. |
| F31-20 | Extensible schema and engine boundary for PC21–40; do not implement future P1/P2 operations in this stage. |
| F31-21 | Automated per-rule, combined, boundary, invalid input, rounding, tamper, version and browser/server parity tests; golden fixtures below. |
| F31-22 | Industry-relevant basic pricing presets: preconfigure useful editable options, not hardcoded industry engines. Reuse existing catalogue; full industry coverage in 3.6. |
| F31-23 | Progressive disclosure: initially show one or two relevant optional eligible rules; when one is added, reveal next remaining suggestion. No duplicate rules unless explicit distinct valid instances. |
| F31-24 | Search/browse all eligible supported options; no need to add unrelated options to discover others. Premium preview clearly distinguished from available usage. |
| F31-25 | Premium-only advanced pricing compositions via safe supported business settings; custom conditional WHEN–THEN/AND/OR authoring exclusively Agency/founder (3.5); capability-level configuration and entitlements in 3.2; richer builder in 3.4/3.7. |
| F31-26 | Segment recommends exact/range/manual outcome; owner can choose valid alternative rather than being permanently restricted by segment. |
| F31-27 | Selected business country suggests currency, tax terminology and regional formatting. Editable defaults, no automatic tax rate determination, no silent change on country switch. |
| F31-28 | Custom tax names/rates, multiple taxes and no-tax/exemption configuration when applicable; explicit taxable base, inclusive/exclusive applicability, rounding and order. Owner responsible for tax correctness. |
| F31-29 | Optional voluntary tips: owner enables fixed/percentage/custom supported choices; no tip preselected, zero allowed, bounded input, clear basis and tax treatment; no actual payment collection. |
| F31-30 | Custom named service, travel, delivery, handling and other charges reuse supported fixed/quantity/distance/percentage operators; explicit mandatory vs optional status and tax applicability. |
| F31-31 | Separately identify taxes, mandatory charges and voluntary tips, show accurate total before submission; no hidden charges. Persist breakdown/version consistently. |

### 2.2 Original pricing capabilities (PC01–20 = M09-R01–20)

| ID | Behavior / golden example (USD unless specified) |
|---|---|
| PC01 | Fixed: $100 = $100. |
| PC02 | Quantity: 3 × $25 = $75. |
| PC03 | Hourly: 2.5 × $80 = $200; validate increments. |
| PC04 | Area: 50 sq ft × $2 = $100; explicit units. |
| PC05 | Package: selected $1,499 package once. |
| PC06 | Add-ons: $30 + $40 = $70; deselected zero. |
| PC07 | Fixed surcharge: $100 + $50 = $150. |
| PC08 | Percentage surcharge: $100 + 20% = $120. |
| PC09 | Fixed discount: $100 − $30 = $70; floor zero. |
| PC10 | Percentage discount: $100 − 15% = $85. |
| PC11 | Minimum: $95 becomes $100; $165 unchanged. |
| PC12 | Conditional: SUV +$30 only if applicable; hidden values excluded. |
| PC13 | Whole-volume tiers: 1–9 at $10, 10+ at $8; 9=$90, 10=$80. Optional private, non-instructive suggestion about decreasing total; never require confirmation of valid pricing or silently change to graduated pricing. Reject ambiguous bands. |
| PC14 | Estimated range $200–250; validate lower ≤ upper; no auto firm issuance. |
| PC15 | Duration: 3 days × $50 = $150; explicit units and bounds. |
| PC16 | Distance: 12 entered miles × $2 = $24; no maps API. |
| PC17 | Seasonal: configured date/period and rate or adjustment; workspace timezone, boundaries and overlapping period rules. |
| PC18 | Deposit: 25% × $1,499 = $374.75; not an extra charge; no collection. |
| PC19 | Manual: unresolved quote requires business review; no invented price. |
| PC20 | Currency and tax: exact currency precision, named applicable taxes; owner-configured, no automatic FX/tax advice. |

### 2.3 Calculation contract and financial integrity

Normalize and validate inputs, units, config and references → evaluate applicable conditions/package/tier/season → base/units/hour/area/duration/distance + add-ons + fixed surcharges → percentage surcharges on defined nonrecursive subtotal → fixed discounts → deterministic sequential percentage discounts → zero floor → applicable minimum and supported maximum constraints (PC22 in 3.2) → applicable named taxes/optional charges according to explicit scope → reconcile exact currency rounding and breakdown → indicative deposit on documented basis, separately → exact/range/manual outcome. Custom mandatory charges belong in their configured surcharge stage; do not apply them twice. No arbitrary rule reordering; visual ordering is not calculation ordering. Tips separately itemized, default zero; determine explicit basis (e.g. eligible pre-tax amount) and tax applicability, and deposit inclusion/exclusion before enabling. Multiple tax interactions, inclusive tax extraction, fixed tax, cap scope, bundle adjustments, group rounding and range/deposit need explicit deterministic fixtures; reuse existing approved semantics if present. Do not silently introduce jurisdiction-specific assumptions. Block unsupported/ambiguous combinations; flag unresolved material semantics rather than claiming support. Default half-up rounding per architecture baseline, reconcile displayed lines to total. Test JPY (0), USD (2), KWD (3) decimals. Test no-tax, inclusive/exclusive, configured multiple taxes and custom tip/charge cases.

Country presets are terminology/currency suggestions only: initial market groups USA, approved European countries, UK, Australia, India and UAE as in 4.3. Canada, Singapore and Japan examples from earlier discussions are not authorization to activate those markets; currency precision testing and existing account compatibility are independent of market availability. No rates silently assigned. Distinguish business and customer locale; no automatic tax compliance claim. Industry defaults are suggestions: cleaning/detailing exact, photography exact/range, construction range/manual, consulting hourly/manual, catering per-person. Preserve valid owner customization and published snapshots.

### 2.4 Required 3.1 verification

- Cleaning fixture: base $50; $25/bedroom; $20/bathroom; oven $30; windows $40; deep +50%; weekly −15%; min $100; no tax. 1/1=$100; 3/2=$165; 3/2+oven=$195; 3/2+windows=$205; 3/2+deep=$247.50; 3/2+weekly=$140.25; 3/2+both+deep+weekly=$299.63. Wedding Signature $1,499 + 2×$150 + $200 album = $1,999; 25% indicative deposit $499.75.
- Per-capability tests, zero/boundary/fractional quantities, invalid values, hidden inputs, cycles, duplicate add-ons, range/manual, currency/tax/rounding, optional zero tip, custom charges and itemization. Verify actual owner configuration path and existing preview, not only unit tests.
- Two-tenant authorization, direct API tampering, stale published version, server parity, old issued quote unchanged, existing published forms compatible, no private cost leak. Measure representative computation. Tests not run/failed are not pass. Any missing mandatory core functionality blocks stage approval; separately identify full UI work scheduled later. No stage sign-off until founder review.

## 3. Stage 3.2 — Versioned pricing capability library

### 3.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F32-01 | Central capability registry used by engine, UI and validation; stable IDs and metadata. |
| F32-02 | Preserve PC01–20 and old form compatibility; reuse 3.1 evidence. |
| F32-03 | Implement PC21–32 launch capabilities (section 3.2), including configuration/validation and actual usable calculation paths. |
| F32-04 | Extension mechanism for PC33–40; no implementation of future operations now. |
| F32-05 | Reusable schema-driven configuration controls and readable help/errors; use existing builder components. |
| F32-06 | Industry-based relevant recommendations and editable defaults; full catalogue 3.6. |
| F32-07 | Progressive disclosure of optional rules, reusing F31-23. |
| F32-08 | Search/browse library with eligible/preview-only labels, reuse F31-24. |
| F32-09 | Central subscription entitlement resolver; server-side enforcement and UI consistency. See pending commercial allocation in section 3.4. |
| F32-10 | Premium-only named advanced pricing compositions/presets using validated supported rules and simple business settings; custom conditional authoring Agency/founder only; preserve free standard configuration. |
| F32-11 | Compatibility checks: scope, min/max, invalid margin, ambiguous tiers/matrix, bundle duplication, invalid range/deposit, manual/auto issuance conflict. |
| F32-12 | Deterministic combined calculation order, exact money and explicit scopes. |
| F32-13 | Stable capability ID/version, config schema, engine compatibility, lifecycle, entitlement, display/help and test fixtures. Avoid overengineered plugin/version infrastructure. |
| F32-14 | Existing published forms and issued records retain behavior; price-changing upgrades require validation and republication; safe adapters/migrations. |
| F32-15 | Private costs/margins/markup/procurement never exposed to customers; derived public rates or server-only calculation. |
| F32-16 | Founder management-ready registry and safe admin boundary; actual founder studio in 3.15, no duplicate console now. |
| F32-17 | Minimal aggregate capability usage via existing analytics/events where available; no PII or speculative analytics stack. Full analytics UI in applicable later stage. |
| F32-18 | Upgrade/downgrade preserves draft/config/history; no silent rule removal or inaccurate pricing. Use existing safe grace/fallback policy; billing activation later. |
| F32-19 | Free user may preview/test/save premium draft where permitted; cannot publish/use restricted production rules. Clear upgrade explanation. |
| F32-20 | Deprecation/retirement metadata, compatibility checks, safe migration/rollback; no silently changed prices. |
| F32-21 | Automated fixtures for all PC21–32, combined/boundary/negative tests and existing pricing regression. |
| F32-22 | Bounded matrices, tiers, repeats, rules, payloads and units; representative performance and resource protection. |
| F32-23 | No mandatory paid external pricing APIs. |
| F32-24 | No unrestricted JS/SQL/eval or arbitrary executable formula. PC39 later. |
| F32-25 | Server validates rule config, actual entitlement, role and workspace at protected save/publish/production execution boundaries as applicable. Premium preview intentionally separated; not bypassable via client payload. |
| F32-26 | Relevant editable basic pricing presets per industry (one shared engine). |
| F32-27 | Reduced free access: only useful essential industry-specific pricing; exact allocation pending founder decision. |
| F32-28 | Controlled industry entitlement catalogue/necessary exceptions, not unrestricted access by relabeling a form. |
| F32-29 | Premium-only advanced pricing via eligible simple business settings; custom conditional authoring Agency/founder only; no arbitrary formulas. |
| F32-30 | Prevent industry-selection entitlement bypass; validate server-approved profile/template/form eligibility and changes. Do not invent a punitive industry lock or prevent legitimate business changes; defer exact policy for review if unresolved. |
| F32-31 | Preview premium functionality before purchase; retain saved configuration on upgrade/downgrade. |
| F32-32 | Central founder-managed entitlement metadata, protected change/audit and compatibility policy; management UI 3.15; no live commercial change without approval. |

### 3.2 Additional launch pricing capabilities PC21–32

| ID | Required behavior and test fixtures |
|---|---|
| PC21 | Graduated tiers: first 9 × $10 + 10th at $8 = $98. At 15 units = $138; unlike whole-volume $120. Validate bounds, gaps/overlaps, supported increments; explain whole-volume price cliffs via optional private neutral suggestions, without forced acknowledgement. |
| PC22 | Maximum cap: $100/hour × 8 capped at $500; 2 hours=$200. Explicit scope (e.g. service or supported subtotal), pre/post-tax semantics, min/max conflict blocks publish. |
| PC23 | Service frequency: $150 per visit; weekly 20%=$120, fortnightly 15%=$127.50, monthly 10%=$135, one-time=$150. Editable labels/fixed rates/discounts; per-visit vs recurring estimate explicit, no subscription charge or booking. |
| PC24 | Bundle: $120+$100+$60 services bundled at $220; savings $60. Included component cannot be accidentally charged again; explicit additional quantities if supported. |
| PC25 | Cost-plus markup: $100 ×1.30=$130; validate costs and markup; private inputs. |
| PC26 | Target gross margin: $100/(1−0.20)=$125; reject margin ≥100% and invalid inputs; distinguish markup, margin and net profit. Private costs. |
| PC27 | Pricing matrix: configurable row/column IDs, unique combinations and selling rates. e.g. SUV × premium=$220; missing cell explicitly unavailable or manual, never silently zero; reject duplicate/ambiguous entries. |
| PC28 | Repeatable groups: independently priced rooms/items/vehicles, stable IDs, add/remove, cardinality limits, validation and no duplicate hidden charges. e.g. 15×12 +12×10=300 sq ft; at $2=$600. |
| PC29 | Labour/materials: 4×$50 +10×$15 +$75 equipment=$425; multiple categories and units; private procurement cost stays private. |
| PC30 | Per-person: 100×$30=$3,000; supported guest categories/minimum/add-ons, validate counts. |
| PC31 | Measurement: length×width×rate or supported linear measure; 10ft×12ft×$2=$240; explicit metric/imperial conversions and compatible units; advanced volume/perimeter PC38 later. |
| PC32 | Setup/one-time fee: $50 applied once per documented scope, not per repeated component; test repeats and zero applicability. |

All PC IDs may be implemented as reusable compositions of common primitives. Add stable canonical sub-IDs only if needed using existing repository convention. Configuration interface should provide defaults and editable values, validate before publishing, preserve disabled rule configuration and support add/remove/disable/re-enable using current UI; full rule editor in 3.7. Industry-specific defaults are recommendations, not independent code. Show one or two additional suggestions, replace a selected suggestion with next eligible recommendation, expose searchable library; do not force adding rules. Premium custom combinations can be named/saved using existing scoped persistence, not a separate pricing engine. Finalize complex scope semantics with fixtures before use; don't treat illustrative examples as all combinations validated.

### 3.3 Future capabilities (retain, do not implement now)

PC33 advanced lookup tables; PC34 promotional coupons; PC35 zone-based pricing; PC36 customer-specific pricing; PC37 recurring projections; PC38 combined measurements; PC39 advanced visual calculation builder (P1). PC40 automatic route distance (P2, only after demand, cost/privacy review). Agency conditional authoring and authorized cross-client reusable configuration are now within their agreed Phase 3 stages (3.5, 3.9, 3.10); no Agency commercial billing activation now.

### 3.4 Entitlement decision boundary — IMPORTANT

Founder explicitly approved reducing Free pricing capabilities to industry-relevant essentials (fewer than prior 24), and advanced custom pricing exclusively for premium customers. Exact per-industry free set and exact plan split were not approved. Do not hardcode the illustrative 12/24/32 counts or globally activate them. Prior proposed Free common 12: PC01–07, PC11, PC12, PC14, PC19, PC20, plus controlled industry exceptions (e.g. PC30 catering, PC16 moving, PC15 rental, PC29 trades). This is a candidate for review at 3.6, not a guaranteed free entitlement. The prior proposed Starter table actually listed 25 rules, not 24; it was not approved. Do not reduce Starter based on that inconsistent proposal. The earlier Phase 1 baseline is Starter PC01–26 plus PC29–32 (30); Growth PC01–32 (32), subject to current approved repository policy and future commercial decision. Preserve confirmed existing entitlements until an approved migration; do not silently downgrade users or expand free access. Implement configurable server-side industry/tier policy and test with synthetic policy fixtures, enforce premium-only custom composition and existing approved access. If no current authoritative commercial policy exists, fail safely for unauthorized premium publication; report exact decision needed before live activation. Keep premium previews and drafts; no public private data leaks even in preview. Do not let a user choose an arbitrary industry or spoof tier to bypass rules; legitimate changes require safe entitlement reevaluation and preserve existing published/historical records. Founder decides exact free catalogue and any migration before activation; not a blocker for engine/library development but a mandatory commercial activation gate. No live billing, downgrade or production entitlement change authorized.

### 3.5 Verification and stage closure

Run focused PC21–32 tests plus composition, precision, range/manual, cap/bundle/group/rounding, missing matrix cells, confidential cost projection, role/tenant/API tamper, entitled vs non-entitled publication and preview, synthetic industry-bypass and downgrade preservation, version upgrade/deprecation and old quote parity tests. Verify usable owner-facing configuration with existing UI, not merely backend stubs. Reuse 3.1 evidence except affected paths. Report actual status per requirement group, test results and unimplemented/deferred UI or commercial dependencies. No claim all 32 launch capabilities complete if mandatory calculation/configuration/validation paths fail or are missing.

## 4. Stage 3.3 — No-code form fields

**Requirements discussion:** founder approved all 3.3.1–3.3.12, with a restricted initial market selector and country-dependent pricing, measurement and timezone options. **Technical status:** not independently verified; Codex reported 3.2 completed locally and pushed commit `b837884` on `milestone-2/foundation` (founder screenshot). Verify actual current STATUS.md and authorized branch rather than assuming that checkpoint is still current. This stage completes the reusable field model, controls, configuration and validation; full visual builder (3.4), advanced conditional editor (3.5), complete industry defaults (3.6), live preview (3.11) and conflict/publication workflows (3.13–3.14) retain their own stage gates. Implement only necessary safe prerequisites and reuse existing functionality. All approved applicable field functionality must work, not just appear in UI.

### 4.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F33-01 | One centralized reusable field registry, typed configuration and shared controls/validation for all industries and applicable draft, preview and public rendering paths. Cover the 26 field/presentation options in 4.2 using shared primitives. |
| F33-02 | Preconfigure editable relevant fields from selected industry/template; use available existing catalogue. Full industry catalogue expansion remains 3.6. Do not require an empty-form setup. |
| F33-03 | Authorized users can create new custom fields without code; assign stable IDs, valid type-specific configuration and permitted defaults. |
| F33-04 | Edit labels and descriptions, including user-entered Unicode; changes appear in preview and save without breaking pricing or dependencies. |
| F33-05 | Configurable placeholders and help text where relevant; accessible labels remain distinct from placeholders. |
| F33-06 | Required/optional status enforced on applicable visible input fields in browser and server; optional empty values accepted; hidden values excluded as required. Content-only blocks do not require answers. |
| F33-07 | Type-correct defaults: editable, compatible with limits and enabled options; reject invalid defaults before publish; distinguish blank from zero and false. No preselected voluntary tip. |
| F33-08 | Numerical bounds, increments, allowed decimal precision and units; enforce finite values, valid min/max/step, safe numeric limits and compatible defaults. |
| F33-09 | Bounded text lengths and selection counts; min/max selections valid against available options. Reject unknown, disabled, duplicate or out-of-range values. |
| F33-10 | Editable selection options with stable IDs, name, description, optional approved image, pricing linkage, default, order and enabled state. New submissions cannot use disabled options; historical values preserved. |
| F33-11 | Link eligible field/option values to supported PC01–32 rule inputs through no-code controls. Validate compatible field types, units, option references and entitlement; correct shared engine result, no duplicate pricing logic/charges. |
| F33-12 | Information-only fields collect relevant requirements without affecting price; support contact, scheduling request, conditional and multi-purpose inputs using existing services. Date/time requests do not confirm booking. |
| F33-13 | Compatible display variants: dropdown, radio, checkbox, cards/image options, numeric input/stepper/slider and supported width (full/half), order and spacing. Presentation changes do not change calculation semantics. |
| F33-14 | International email and phone controls; relevant country prefix recommendation, allow valid international numbers, safe normalization and format checks without claiming contact verification. |
| F33-15 | Region-aware date/time and measurement controls; explicit compatible units/conversions; valid date/time bounds, date-only values preserved, timezone-aware instants and daylight saving handling. |
| F33-16 | Add, edit, duplicate fields. Duplicate receives a new stable ID; copied options/dependencies are remapped or explicitly reviewed, never accidentally double-charge. |
| F33-17 | Reorder and organize fields with persistent order, accessible controls and stable values/dependencies. Use existing reordering; full drag/drop builder in 3.4. |
| F33-18 | Disable/re-enable field and option configuration without losing saved settings; disabled fields excluded from new submissions/charges; restore with validation. |
| F33-19 | Dependency-aware deletion/reset: warn of affected pricing rules and conditional references, require resolution before publication, preserve published versions/history. Reset applicable field to template defaults safely. |
| F33-20 | Stable internal field and option IDs independent of editable labels/order. Existing saved configs and answers remain readable; no silent destructive migrations. |
| F33-21 | Essential industry fields and standard customization available to Free; advanced reusable configurations and eligible advanced pricing links premium, repeatable PC28 Growth under proposed allocation, subject to confirmed policy. Reuse centralized entitlement controls; exact allocations/limits pending. |
| F33-22 | Premium field configurations can be previewed/tested and drafts preserved where allowed; server blocks unauthorized publication/production use, with clear upgrade guidance. |
| F33-23 | Integrate repeatable groups with PC28: stable per-instance identity, add/remove, cardinality bounds, validated nested answers and independent calculations. No unbounded recursion or duplicate charges. |
| F33-24 | Consistent frontend/server input and configuration validation, clear field-specific errors, unknown/disabled/inapplicable data cannot influence price. Block invalid publication; server authoritative on submission. |
| F33-25 | Render owner-entered labels, text, descriptions, image references and help safely; no arbitrary HTML, JS, SQL or executable formulas. Reuse approved safe image storage/validation. No general customer file uploads. |
| F33-26 | Workspace-scoped read/write/delete/API/storage with authoritative membership and existing role permissions; RLS and cross-reference isolation. No client-side authorization-only checks or public draft exposure. |
| F33-27 | Persist configuration, stable IDs, option state, field ordering and supported settings in existing data model; reload across refresh/login. Use existing save/autosave, show actual save failures; full conflict/recovery gate 3.13. |
| F33-28 | Retain original published field config and historical quote answers, labels, units, selected options and pricing snapshots when drafts change; existing records/PDFs remain readable. |
| F33-29 | Responsive, professional controls with accessible labels, keyboard navigation/reorder, focus, errors, contrast and touch targets; verify small screen widths. Use existing design system and shared renderer. |
| F33-30 | Focused automated functional, configuration, pricing, entitlement, persistence, security and accessibility verification; acceptance matrix in 4.5. |
| F33-31 | New business market selector restricted to United States, Europe, United Kingdom, Australia, India and UAE. Preserve existing workspaces outside selector; no destructive migration, forced relabel or restriction on end-customer nationality. |
| F33-32 | Country-specific currency recommendation from centralized regional config, editable permitted currency, exact minor units. No automatic FX or conversion of existing prices. |
| F33-33 | Country-specific tax terminology and relevant tax configuration options; support approved custom taxes/fees/tips/no-tax settings from 3.1. Never infer tax liability or set unapproved rates. |
| F33-34 | Country-specific measurement options prioritized; allow supported alternatives with explicit validated conversion, no silent rate/unit reinterpretation. |
| F33-35 | Country-specific telephone prefix, postal/address labels and appropriate format recommendations; keep optional address components flexible and support international contacts. |
| F33-36 | Offer relevant IANA timezones for selected country; multiple zones when appropriate. Persist workspace timezone and inherit applicable draft defaults. |
| F33-37 | Use timezone rules for daylight saving and local dates/instants; handle ambiguous/nonexistent times explicitly, no fixed UTC offset as authoritative timezone. |
| F33-38 | Centralized extensible country/market catalogue with reusable locale, currency, units, tax labels, postal/phone and timezone metadata. No per-country engine or scattered hardcoding. |
| F33-39 | Europe is a market group, not a country. Require actual approved country for locale, currency, tax and timezone. European shortlist remains pending explicit approval; use existing approved country policy if present, otherwise identify unresolved activation decision without inventing live availability. |
| F33-40 | Country/currency/unit/timezone changes affect new/default configurations only as explicitly confirmed; preserve published versions, historical quotes and existing answers. Draft changes requiring rate/unit review must be clear and validated before publish. |

### 4.2 Complete field and presentation library (26 options)

These are user-facing controls/presets, not a mandate for 26 separate database types or components. Reuse equivalent existing types and renderers, preserving stable IDs and existing data. Type-appropriate configuration only; content blocks do not enter the submitted answers or pricing payload.

| Category | Supported options and functional behavior |
|---|---|
| Basic information (5) | Short text; long text; number; email; phone. Text limits, numeric precision/range, optional/required status, appropriate input modes and format validation. |
| Customer selections (5) | Dropdown; single selection (radio/card); multiple selection; checkbox; yes/no toggle. Stable choice IDs, available/default choices, count limits, editable options and explicit boolean values. |
| Pricing and measurements (6) | Quantity; measurement; range slider; duration; package selection; additional services. Reuse numeric/selection primitives and eligible pricing capabilities; explicit unit, increment and bounds, packages/add-ons linked to engine. |
| Date and location (5) | Date; time; date-time; address/location text; postal/ZIP code. Country-aware labels and formatting, date-only preservation, valid timezone/date boundaries; no paid maps or availability engine. |
| Content and structure (5) | Section heading; instruction text; image/option cards; divider; repeatable field group. Safe content/presentation, accessible cards and approved assets; repeatable group PC28 entitlement and bounded instances. |

Owner settings: label/description, placeholder, help, required/optional, type-correct default, numeric minimum/maximum/step, text length, choice minimum/maximum, allowed units, compatible full/half-width and presentation, ordering, applicable conditional visibility and pricing linkage. Display only relevant settings. Selection choices support name, description, optional image, linked price behavior, enabled/default state and reorder. The same underlying field and pricing link must behave identically across compatible display styles.

Reference defaults for integration tests (not a new complete industry catalogue): cleaning property type, bedrooms/bathrooms, cleaning type, add-ons, preferred date; photography wedding date/venue, package, extra hours, add-ons; detailing vehicle type/condition, package, optional services; construction project type, area, materials, requirements; catering event date, guests, menu, dietary requirements; moving pickup/destination, entered distance, property size, packing assistance. Owner can add/modify eligible fields. Default samples are not mandatory rates or customer data.

### 4.3 Approved initial markets and regional configuration

| Market | Currency suggestion | Tax label suggestion | Measurement preference | Timezone examples |
|---|---|---|---|---|
| United States | USD | Sales Tax | US customary | America/New_York, America/Chicago, America/Denver, America/Los_Angeles, America/Phoenix, America/Anchorage, Pacific/Honolulu |
| Europe | Actual country's currency (EUR where applicable) | VAT/local terminology | Metric | Actual approved country/region IANA zones |
| United Kingdom | GBP | VAT | Metric/imperial | Europe/London |
| Australia | AUD | GST | Metric | Australia/Sydney, Australia/Melbourne, Australia/Brisbane, Australia/Adelaide, Australia/Perth, Australia/Darwin, Australia/Hobart |
| India | INR | GST | Metric | Asia/Kolkata |
| UAE | AED | VAT | Metric | Asia/Dubai |

Examples are not exhaustive timezone lists. Use maintained timezone metadata for supported regions. Proposed European shortlist (Germany, France, Netherlands, Ireland, Spain, Italy) was illustrative, not approved individually; do not activate it as a final list without founder approval. Keep Europe grouping in the selector and implement country-level infrastructure using any existing approved configurations. If no approved list exists, clearly report Europe activation as pending and verify with synthetic configurations. Other new business markets remain unavailable until approved. Existing accounts outside the new-market selector must retain access and data. This is a product market selector, not a legal/tax compliance assertion or restriction on international end customers.

Regional defaults: US ZIP/+1/MM-DD-YYYY display (or equivalent locale formatting); UK postcode/+44/day-first; Australia postcode/+61/day-first; India PIN/+91/day-first; UAE address/optional P.O. Box/+971/day-first; Europe country-specific phone/postal/date conventions. Units: inches/feet/yards vs mm/cm/metres; sq ft/sq yd vs m²; miles vs km; oz/lb vs g/kg; US gallons vs litres where supported; minutes/hours/days for duration. Only use validated supported units for pricing, preserve units and precision; advanced volume/combined measurement operations remain PC38 where applicable. Explicit unit conversions must preserve correct physical quantities and rates; changing the display unit must not silently change pricing. Owner configures actual tax rate/treatment, currency and permitted unit alternatives. Locale-ready Unicode labels and customer-facing content; English dashboard initially.

### 4.4 Entitlement, data and implementation boundaries

Follow Section 3.4 for pending commercial allocations. Do not invent field count limits, European countries, tax rates, new plan definitions or billing behavior. Standard essential inputs, contact fields, basic industry configurations, validation, security and accessibility are not premium-only. Premium reusable advanced configurations and PC28 are gated by approved existing policy; preview/save must not bypass publication restrictions. Existing published configs and historical quotes remain stable. Use the existing field schema, renderer, pricing registry, profile/branding, persistence, role checks and API services. Field dependencies, conditional applicability and save/publish validation must function for this stage; do not build a duplicate condition editor or full 3.4 builder. General customer file upload deferred pending demand, storage and security decisions. Existing authorized image upload and logo functionality must not regress. No mandatory external API or new infrastructure.

### 4.5 Focused acceptance tests and closure

| Area | Evidence required |
|---|---|
| Field controls and settings | Each supported control/preset renders, accepts valid values, rejects invalid values; test required/optional, blank/zero/false, default, bounds, step, Unicode, choice counts and disabled values. |
| Field lifecycle | Add/edit/duplicate/reorder/disable/re-enable/delete/reset, stable identity and persisted order/values, dependency warning and no accidental duplicate charges. |
| Pricing integration | E.g. 3 bedrooms × $25 = $75, change quantity/choice updates correct engine result; information-only inputs do not affect price; incompatible units, missing references, tampered values and hidden/disabled charges rejected. |
| Repeatable groups | Add/remove independent instances, validate group count and input constraints, correct PC28 total, premium access enforced server-side. |
| Regional config | Six market groups, appropriate currency/tax labels/unit choices/timezones; multiple US/Australian zones, DST transition (including invalid/ambiguous local time), date-only values, approved Europe country resolution or explicit activation blocker. Existing unsupported-market data preserved. |
| Persistence/versioning | Reload after refresh/login, saved settings and stable IDs retained; failures not falsely marked saved; prior published form and historical quotation/answers unchanged. |
| Authorization/entitlements | Two synthetic workspaces; unauthorized member and cross-tenant requests denied, forged field/option/plan/market inputs cannot bypass validation or entitlement checks; premium draft preview remains isolated. |
| Rendering and privacy | Safe text rendering, no private cost or draft config leaks, mobile responsiveness, keyboard/focus/labels and accessible errors; no external paid provider activation. |

Run targeted affected-path tests with actual repository commands, reuse existing evidence where valid. Report grouped F33 IDs with verified/partial/missing/unverified/deferred/blocked status, actual test outcomes, commit and precise outstanding decisions. Include field behavior evidence, not test count alone. No full regression until 3.16 except affected-path checks when needed. Stop for founder technical review; do not start 3.4 automatically.

## 5. Stage 3.4 — Dynamic no-code quotation builder

### 5.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F34-01 | Create from official industry template with editable defaults and sample rates. |
| F34-02 | Create from scratch using eligible fields and pricing capabilities. |
| F34-03 | Duplicate existing forms or use private templates; independent copies, respect allowances (3.9). |
| F34-04 | Guided, skippable creation flow: template, services/pricing, fields, appearance, contact/terms, preview/test, publish. No mandatory technical setup. |
| F34-05 | One visual no-code builder; desktop library/canvas/context settings, mobile separate editor and preview; reuse renderer and existing components. |
| F34-06 | Inherit existing business identity, market, timezone, branding and industry defaults automatically. |
| F34-07 | Drag-and-drop field/section ordering with stable IDs and preserved links. |
| F34-08 | Keyboard-accessible reorder and focus management; touch-friendly equivalent. |
| F34-09 | Context-sensitive field settings with only applicable controls. |
| F34-10 | Search field library by friendly name/type; relevant recommendations first. |
| F34-11 | Progressive disclosure; simple default interface for Free, Starter and Growth; advanced conditional editor only Agency/founder. |
| F34-12 | Configure eligible PC01–32 via friendly business settings and shared engine; no formulas required. |
| F34-13 | Inherit approved country configuration; support explicit currency/unit/tax/timezone overrides and preserve meaning of rates. |
| F34-14 | Inherit Phase 2 branding; eligible form-specific overrides. |
| F34-15 | Customize logo, colours, supported typography, cover/service images, button label/style, field widths/spacing, cards and summary; accessible contrast and optimized licensed assets. |
| F34-16 | Shared layout patterns: single-page, multi-step, package cards, live calculator; choose sensible industry defaults; same calculation semantics. |
| F34-17 | Create, reorder, duplicate and organize sections; preserve stable references or remap copied links explicitly. |
| F34-18 | Configure name, email, phone, company, service address, preferred date and requirements; enquiry requires appropriate contact method. |
| F34-19 | Choose exact estimate, range or manual review; distinct from issuing a formal customer quote. |
| F34-20 | Editable formal quotation validity, terms and disclaimers; no booking/payment implication. |
| F34-21 | Privacy notice and applicable acknowledgement; separate optional marketing consent; collect only necessary information. |
| F34-22 | Customize customer CTA text and eligible style; clear action meaning. |
| F34-23 | Editable customer confirmation message; success only after actual persistence on real paths. |
| F34-24 | Shared responsive desktop/mobile preview; detailed modes 3.11. |
| F34-25 | Interactive actual pricing preview; recalculates after relevant changes. |
| F34-26 | Isolated test mode; no real lead, email, formal quote or genuine allowance consumption. |
| F34-27 | Persistent draft configurations across reload/login with existing storage. |
| F34-28 | Autosave and recovery through 3.13; truthful save status, no auto-publish. |
| F34-29 | Undo/redo common supported editing operations; bounded history 3.13. |
| F34-30 | Dependency-aware removal, reset and change; resolve broken field/rule references before publish. |
| F34-31 | Automatic readiness validation with actionable errors; valid business choices never blocked by optional suggestions; 3.12/3.14. |
| F34-32 | Enforce centralized server-side entitlement at protected boundaries; preview does not authorize publication. |
| F34-33 | Allow eligible premium preview/draft without purchase; neutral explanation of publishing restrictions; Agency authoring remains restricted. |
| F34-34 | Contextual optional help, recommended next action and collapsible settings; no forced steps or repeated popups. |
| F34-35 | Reset applicable defaults only with appropriate confirmation; protect existing work. |
| F34-36 | Enforce approved workspace edit/publish roles server-side. |
| F34-37 | Tenant isolation, secure rendering and public-safe config; no arbitrary scripts or confidential costs. |
| F34-38 | Draft edits never alter published versions or issued quotes. |
| F34-39 | Responsive accessible professional interface, including actual mobile workflows and 320px width. |
| F34-40 | Targeted builder functional, pricing, persistence, entitlement, security and responsive tests; reuse earlier evidence. |
| F34-41 | Dedicated quick-start anonymous sample journey, separate from full builder. |
| F34-42 | Anonymous sample generation without account, real quote issuance, genuine leads or actual emails. |
| F34-43 | Industry sample preconfigured with useful defaults and example prices; no manual rule setup. |
| F34-44 | Minimal initial inputs: choose industry, use prepared sample; business name optional; regional choice/default unobtrusive and editable. |
| F34-45 | Immediate price calculation using shared engine; no mandatory AI or remote request per keystroke. |
| F34-46 | Professional clearly marked SAMPLE quotation presentation, not binding offer; no acceptance workflow. |
| F34-47 | Reveal optional customization after value demonstrated; preserve simple regular paid experience as well as Free. |
| F34-48 | Transfer selected sample configuration into authorized workspace after signup without re-entry; validate entitlement, expiry and safe payload; avoid cross-account leakage. |
| F34-49 | No mandatory payment details or subscription choice for anonymous sample. |
| F34-50 | Mobile-first quick-start with touch-friendly controls and no horizontal scroll. |
| F34-51 | Usability targets: understand value within 30s, sample within 60s, basic first publication within 5min, >=90% unaided sample completion; validate with representative first-time users, not self-asserted. |
| F34-52 | Privacy-conscious funnel events: sample, signup, publish, integration, genuine enquiry, upgrade; aggregate, no customer pricing/PII, exclude test events. |
| F34-53 | Bound anonymous payload, sample generation and resource abuse; reuse renderer/engine; no persistent real business activity. |

### 5.2 Stage implementation and closure boundary

Focus on integrating existing functionality into a coherent builder, not reimplementing the field or pricing library. Preserve optional customizations; no mandatory advanced setup. Close with real shared-renderer preview, anonymous sample, signup transfer and builder checks. Full recovery, publishing and integration follow their own stages.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 6. Stage 3.5 — Conditional logic and dependencies

### 6.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F35-01 | Central shared typed deterministic condition evaluator, browser and authoritative server. |
| F35-02 | Predefined editable-by-simple-settings industry conditions, automatically loaded with template. |
| F35-03 | Agency/founder-only no-code WHEN–THEN editor; choose compatible source/operator/value/action/target; regular users see plain business settings only. |
| F35-04 | Type-specific operators: equals/not equals, greater/less and inclusive variants, between, contains/not contains selection, selected/not selected, empty/not empty, date before/after/in range; reject incompatible types. |
| F35-05 | Show/hide fields based on applicable selections. |
| F35-06 | Show/hide sections including all child field applicability. |
| F35-07 | Make applicable fields required/optional; do not require hidden answers; preserve essential contact/privacy validation. |
| F35-08 | Filter dependent enabled options; clear/revalidate incompatible selections. |
| F35-09 | Enable supported pricing rule conditionally; apply once per explicit scope. |
| F35-10 | Disable rule when not applicable, remove corresponding charge. |
| F35-11 | Conditional discount/surcharge uses existing engine, no alternate math implementation. |
| F35-12 | Configure exact/range/manual outcome for applicable conditions; manual/range never auto-issue firm quote. |
| F35-13 | Contextual customer messages only when relevant; safe rendering and no private suggestion leakage. |
| F35-14 | Skip inapplicable steps in multi-step form; navigation and validation remain consistent. |
| F35-15 | Agency/founder-only custom AND/OR groups; all/any semantics with tests. |
| F35-16 | Bound nested groups, rule counts and dependency graph; no arbitrary nesting/eval. |
| F35-17 | Custom advanced conditional configurations exclusively Agency/founder, not regular paid plans. |
| F35-18 | Reusable custom condition presets Agency/founder only; independent copies with references remapped. |
| F35-19 | Essential predefined industry conditions work on Free; editable simple settings subject to approved policy. |
| F35-20 | All plans may experience public sample/predefined complex condition behaviour; premium preview does not expose Agency-only editor or custom authoring APIs to other plans. |
| F35-21 | Hidden/disabled field and option values excluded from active pricing, required checks and outcome selection. |
| F35-22 | Exclude hidden/inapplicable values from submission and persistence; clear sensitive values; temporary non-sensitive state only as necessary. |
| F35-23 | Revalidate restored visible values and dependent selections against current config; never charge stale values. |
| F35-24 | Detect self-reference and circular dependencies before publication. |
| F35-25 | Detect deleted/disabled/missing references and incompatible targets; explain resolution. |
| F35-26 | Detect conflicting show/hide, required/optional, enable/disable or outcome rules; reject unresolved ambiguity rather than arbitrary evaluation order. |
| F35-27 | Prevent duplicate activation/charges even when multiple conditions match; allow explicit distinct quantities. |
| F35-28 | Deterministic dependency evaluation with stable order and consistent fallback; distinguish missing answers from false/zero. |
| F35-29 | Shared semantics on browser/server; parity fixtures including timezones, boundary values and invalid input. |
| F35-30 | Server independently validates conditions, visible answers, price and entitlement from trusted published config. |
| F35-31 | Workspace/role isolation for condition edits and evaluation; founder privileges separate. |
| F35-32 | Version conditional configurations with immutable published snapshots; preserve old supported schemas. |
| F35-33 | Preserve applied historical conditions, answers and issued prices. |
| F35-34 | Sample automatically contains relevant conditions; no first-time rule setup. |
| F35-35 | Bound evaluation time and complexity; local updates without DB request per selection; no paid processing. |
| F35-36 | Prohibit arbitrary executable expressions, HTML/JS/SQL formulas or script injection. |
| F35-37 | Business-friendly errors identifying affected field/rule, no unnecessary technical instruction to regular users. |
| F35-38 | Targeted functional/security tests: match/nonmatch, AND/OR, visibility/required, dependencies, conflicts, duplicate charges, outcomes, tampering and history. |
| F35-39 | Free, Starter and Growth use plain settings (e.g. weekend surcharge, guest threshold), never WHEN–THEN syntax. |
| F35-40 | Agency-exclusive custom advanced conditional editor; founder may use it for official configs. |
| F35-41 | Agency-exclusive custom AND/OR authoring; predefined complex conditions executable by all eligible templates. |
| F35-42 | Develop Agency conditional capability in this stage, not deferred to commercial Agency launch; no separate engine/application. |
| F35-43 | Synthetic Free, Starter, Growth, Agency and founder profiles; no real subscription payments. |
| F35-44 | Test direct cross-plan UI/API access, entitlement spoofing and unauthorized custom rule creation. |
| F35-45 | Test independent workspaces and Agency clients, unauthorized cross-user access and workspace switching. |
| F35-46 | Separate workspace role, subscription entitlement and platform administrator authority. |
| F35-47 | Test Agency features in controlled environment before billing activation; no real charges or production entitlement change. |
| F35-48 | Downgrade preserves configuration and issued quotes; no silent removal or price change; safe current policy, restore access when eligible. |

### 6.2 Stage implementation and closure boundary

Example: delivery selected reveals address and charge; self-collection hides and excludes both. Agency AND/OR example: commercial property AND area above configured threshold triggers manual review. Regular users only see plain settings like minimum guests and discount %. Test all plans and founder using synthetic data; do not defer Agency authoring to launch.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 7. Stage 3.6 — Industry-specific pricing defaults

### 7.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F36-01 | Central versioned industry config catalogue, not industry-specific code engines. |
| F36-02 | Preserve 30 approved segments and stable catalogue IDs (catalogue appendix). |
| F36-03 | Preserve 60-template planning target, 20 Free/40 premium; detailed template completion 3.8. |
| F36-04 | Automatically configure relevant editable pricing defaults by industry; use PC registry. |
| F36-05 | Automatically configure relevant editable fields and contact inputs. |
| F36-06 | Predefine applicable conditional rules; no manual conditions needed for regular users. |
| F36-07 | Recommend exact/range/manual by segment; owner may select eligible alternative. |
| F36-08 | Combine selected approved market and industry config without duplication. |
| F36-09 | Currency, tax labels, measures, date/time/contact conventions from centralized regional metadata; rates owner-configured. |
| F36-10 | Free includes essential industry pricing, exact per-industry policy pending; ensure essential free template capabilities work. |
| F36-11 | Contextual premium recommendations based on useful business outcomes, not forced upgrade prompts. |
| F36-12 | Initially show 1–2 optional recommendations; reveal next when added and allow search/browse. |
| F36-13 | Regular users (Free, Starter, Growth) edit rates, services, settings without technical rule authoring. |
| F36-14 | Advanced conditional authoring only Agency and founder; approved predefined conditions for all eligible plans. |
| F36-15 | At least one immediately usable prepared sample per available industry; fictional example rates. |
| F36-16 | Anonymous sample without signup or payment, SAMPLE only; preserve chosen config on signup. |
| F36-17 | Custom names, services, rates, fields, branding and layout within eligible capabilities. |
| F36-18 | Add eligible cross-industry services without changing primary industry; validate compatible units/dependencies. |
| F36-19 | Prevent industry-switch/relabel bypass of plan restrictions without blocking legitimate business changes. |
| F36-20 | Founder configures industry metadata, defaults, conditions, recommendations and approved entitlements under 3.15. |
| F36-21 | New industry using supported components requires no code or redeployment once studio works. |
| F36-22 | Reuse shared config, engine, templates and field components; no per-industry schemas. |
| F36-23 | Version official defaults and copy into independent workspace drafts. |
| F36-24 | Published forms and issued quotes unaffected by official defaults or industry changes. |
| F36-25 | Before live publication require actual owner review of sample rates; do not use fabricated market pricing or force confirmation for unusual valid business choices. |
| F36-26 | Independent expected pricing fixtures and sample journeys for each released industry. |
| F36-27 | Test Free/Starter/Growth/Agency and cross-tenant access/industry bypass. |
| F36-28 | Lightweight data/config delivery, no new mandatory paid API. |
| F36-29 | Mobile-friendly quick-start industry selection and onboarding. |
| F36-30 | Each released industry has functional sample, eligible fields/rules and validated calculations, not just dropdown entry. |
| F36-31 | Defaults are recommendations, never an immutable restriction. |
| F36-32 | Customer can customize eligible industry configuration, including quotation outcome and layout; no technical operator requirement. |
| F36-33 | Editable regional settings, currency, units, tax label/rate and applicable timezone options. |
| F36-34 | Restore recommended defaults with explicit confirmation for destructive reset; keep live unchanged. |
| F36-35 | Official default updates preserve business overrides. |
| F36-36 | Currency/unit changes require correct conversion or explicit reviewed new rate; no silent FX/relabel of existing amounts; protect historical quotes. |

### 7.2 Stage implementation and closure boundary

Use Appendix A as the catalogue reference. Validate the five reference industries first; then all 30 industry defaults. Any missing precise capability/plan assignment remains pending per 1.2 and 3.4 (document section 3.4, not development stage 3.4). No per-industry engine. Free essential exceptions must not enable bypass; preserve legitimate business changes.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 8. Stage 3.7 — Configurable pricing capabilities

### 8.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F37-01 | Add eligible pricing capability to draft using shared registry/schema. |
| F37-02 | Edit existing rates, parameters, labels and eligible settings; validate compatible types. |
| F37-03 | Disable capability without deleting settings; exclude from active calculation and dependent inputs. |
| F37-04 | Re-enable saved settings, revalidate applicability and entitlement. |
| F37-05 | Remove capability safely with dependency detection and explicit resolution where necessary. |
| F37-06 | Duplicate eligible pricing configuration with new stable identity and remapped references; no duplicate charge accidentally. |
| F37-07 | Restore recommended industry defaults with confirmation and no live change. |
| F37-08 | Create custom named services easily using existing supported pricing methods. |
| F37-09 | Reuse PC01–32 rather than introduce separate calculators or arbitrary code. |
| F37-10 | Progressive recommendation queue: one or two relevant suggestions initially, next after addition. |
| F37-11 | Search/browse all eligible options; discover premium preview without adding unrelated capabilities. |
| F37-12 | Business terminology: minimum service price, bulk discount, regular customer discount, bundle, profit margin, one-time setup fee; hide PC IDs and technical operators. |
| F37-13 | Contextual neutral recommendations only; explain useful business functionality, no forced acceptance. |
| F37-14 | Server-side central plan/industry entitlement; exact capability split pending; no arbitrary industry or role bypass. |
| F37-15 | Preview/test eligible premium capabilities and preserve drafts; no restricted publication or Agency editor exposure. |
| F37-16 | Advanced custom conditional editor and AND/OR authoring only Agency/founder. |
| F37-17 | Automatically manage straightforward dependencies (disable delivery removes charge and address requirement); actionable issue when ambiguous. |
| F37-18 | Recalculate immediately using exact engine and valid visible inputs; no DB per change. |
| F37-19 | Currency change requires explicit rate review, no automatic FX; unit conversions preserve financial meaning; timezone/date logic consistent. |
| F37-20 | Custom named tax, charge and tip settings use existing engine, itemized and owner-configured. |
| F37-21 | Persist configurations and lifecycle status across refresh/login. |
| F37-22 | Draft edits isolated from active published version until explicit validated publish. |
| F37-23 | Keep issued quotes and snapshots unchanged. |
| F37-24 | Founder-managed descriptions, recommendations, compatibility and eligible feature policy 3.15. |
| F37-25 | Global recommendations/default updates preserve existing overrides. |
| F37-26 | Server role and tenant isolation for all operations. |
| F37-27 | Responsive accessible simple pricing controls on mobile/desktop. |
| F37-28 | Cross-plan/tenant tests for CRUD, disable/re-enable, recalculation, dependencies, unit/currency, premium bypass, persistence and history. |
| F37-29 | No mandatory technical rule configuration for regular users, including paid customers. |
| F37-30 | No intrusive premium prompts, forced plan selection or repeated notifications; sample flow not interrupted. |

### 8.2 Stage implementation and closure boundary

Use existing registry; customer can add/disable/re-enable/rename/remove/reset using plain language, optional browse and simple eligible settings. Bulk discount is a friendly preset over supported thresholds/discounts/tiers; not a new primitive. Avoid duplicate charge and dependency changes. Do not expand underlying PC33–40 scope.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 9. Stage 3.8 — Industry template configuration

### 9.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F38-01 | Central official template catalogue with stable IDs and versions; shared configuration schema. |
| F38-02 | Retain 30 industry segments (appendix A). |
| F38-03 | 60 professional functional templates, two per industry; no placeholder counted as complete. |
| F38-04 | Preserve original 20 Free, 10 Starter, 30 Growth distribution; Agency all eligible; preview all; exact feature eligibility centrally controlled. |
| F38-05 | Search template names/industries and discover relevant prepared designs quickly. |
| F38-06 | Filter by industry and publication tier; clearly identify minimum tier. |
| F38-07 | Public preview of every released template including premium without purchase; no real issuance. |
| F38-08 | Immediately generate anonymous SAMPLE, no mandatory signup; shared quick-start 3.4. |
| F38-09 | Preconfigure industry-relevant services and packages. |
| F38-10 | Preconfigure eligible pricing methods and example rates, editable by owner. |
| F38-11 | Preconfigure relevant fields, options, contact details and section ordering. |
| F38-12 | Preconfigure applicable conditions without manual setup. |
| F38-13 | Recommend exact/range/manual outcome with valid alternatives. |
| F38-14 | Inherit business country/locale, currency, units, timezone, tax terminology; editable supported values. |
| F38-15 | Professional industry-specific themes, not merely colour variation; visual directions in catalogue. |
| F38-16 | Shared renderer and design system with single-page, multi-step, package or live calculator layouts. |
| F38-17 | Customer branding, logo, colour, font, images and supported style customization. |
| F38-18 | Customize services, add-ons, prices, fields and eligible conditional settings. |
| F38-19 | Eligible layout/section arrangement customization; preserve pricing semantics. |
| F38-20 | Retain sample configuration during registration, validate destination workspace and current entitlements. |
| F38-21 | Explicit actual selling rate review before first live publication; sample prices not asserted as market rates. |
| F38-22 | Change appearance only while preserving compatible prices/services/fields; preview affected elements. |
| F38-23 | Apply full new template only after preview and confirmation; preserve original draft until confirmed. |
| F38-24 | Copy official template to independent tenant configuration; not a live global reference. |
| F38-25 | Version official templates and themes; safe compatibility/read adapters. |
| F38-26 | Preserve all customer overrides when official templates change; optional explicit adoption of improvements. |
| F38-27 | Protect historical quotations and live forms from template updates. |
| F38-28 | Server-side tier/capability enforcement; free templates must work with essential entitlements; free sample for premium-only industries. |
| F38-29 | Integrate with founder studio for create/duplicate/edit/test/publish/retire/restore. |
| F38-30 | Optimized licensed assets with provenance and required notices; no unlicensed stock copying or arbitrary executable scripts. |
| F38-31 | Accessible labels, focus, contrast, touch, keyboard and responsive presentation. |
| F38-32 | Configuration-driven expansion; no per-template frontend applications or industry tables. |
| F38-33 | Independent expected pricing fixtures for all released templates including conditional and boundary scenarios. |
| F38-34 | Cross-plan and cross-tenant tests, unauthorized premium publication denied; test Agency configurations with synthetic accounts. |
| F38-35 | Functional and visual quality gate per released template; no gallery card counted as working product. |
| F38-36 | No hardcoded catalogue size ceiling; expand based on customer needs. |
| F38-37 | Founder can add templates using supported config without routine source changes/redeployment. |
| F38-38 | Excellent mobile, Windows and macOS experience across template gallery, preview, builder and applicable customer flow. |
| F38-39 | Mobile-specific editor/preview/navigation, touch-friendly actions, no desktop panels squeezed onto phone. |
| F38-40 | Cross-browser/platform coverage Chrome/Edge/Firefox on Windows, Safari/Chrome/Firefox macOS, Chrome Android, Safari iOS/iPadOS; record actual environment coverage. |
| F38-41 | Responsive website embed uses same renderer; representative width preview here, full integration Phase 4. |
| F38-42 | Measure usability and performance against 60s sample, 5min first publication, 320px+ no horizontal scroll, WCAG 2.2 AA target, LCP <=2.5s, INP <=200ms, CLS <=0.1; not a claim of current results. |
| F38-43 | Device-independent authoritative pricing, no discrepancy by viewport/browser. |
| F38-44 | 60 enough for launch; additional templates based on evidence and founder-approved expansion, quality before count. |

### 9.2 Stage implementation and closure boundary

Use all existing official template IDs and intended tiers in Appendix A. Each template includes theme, layout, fields, services, rule graph, sample prices, conditions, outcome, contact/consent, editable terms/CTA/confirmation and independent fixtures; metadata title/slug/summary/version/state and preview/asset licence. Free preview for every industry; 10 Starter-only first templates may still be sampled; eligible scratch configurations available. Actual quality not inferred from catalogue count.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 10. Stage 3.9 — Private reusable templates

### 10.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F39-01 | Save customized quotation generator configuration as private template. |
| F39-02 | Workspace-private library with easy access from builder/dashboard. |
| F39-03 | Only name mandatory; optional description/category, no extra wizard. |
| F39-04 | Use saved template to start new quotation generator; enforce current plan and form allowances. |
| F39-05 | Independent copy of config and IDs; editing new form never changes template. |
| F39-06 | Edit and rename saved template, validate changes. |
| F39-07 | Duplicate independent configuration; count against applicable allowance. |
| F39-08 | Search/filter by name/category and favourites. |
| F39-09 | Favourite frequently used templates. |
| F39-10 | Archive and restore with allowance checks; do not use archive as quota bypass. |
| F39-11 | Delete with confirmation; no impact on previously copied forms or issued quotes. |
| F39-12 | Save reusable branding, services/packages, fields, prices, conditions, design/layout, currency/units/tax, terms/validity and confirmation message. |
| F39-13 | Exclude actual customer names, contacts, enquiries, issued quotes, payment data and unnecessary PII. |
| F39-14 | Approved allowances Free 3, Starter 25, Growth 50, Agency 100 shared across authorized workspaces; independent of published form quota; centrally configurable. |
| F39-15 | Agency reusable master template library for authorized client workspaces. |
| F39-16 | Explicit authorized copy only; source and destination permissions and plan eligibility verified, private references/assets remapped or reviewed. |
| F39-17 | Independent client branding, pricing, data and configuration; no cross-client automatic updates. |
| F39-18 | Using a template preserves original reusable config, including form-specific overrides. |
| F39-19 | Editing template affects future copies only; no automatic sync to existing forms. |
| F39-20 | Downgrade preserves all templates; restrict additional creation when over allowance; use premium features subject to plan; view/delete/restore eligible work safely. |
| F39-21 | Server-side limits, entitlement and transactional counting; no direct API bypass. |
| F39-22 | Existing workspace role permissions govern view/edit/use/delete. |
| F39-23 | Tenant isolation; no access to unrelated clients or templates. |
| F39-24 | Lightweight structured config, authorized asset reuse without exposing private storage or broken references; no unnecessary duplicate image storage. |
| F39-25 | Responsive searchable cards/list and touch-friendly actions; target reuse within 2–3 interactions after locating. |
| F39-26 | Deleting/editing/archiving library entry cannot alter historical quotation records. |
| F39-27 | Reuse official template schema/rendering/config validation; no marketplace/collaboration engine. |
| F39-28 | Test save/reuse/duplicate/edit/delete/restore, quota, downgrade, cross-plan/workspace, customer-data exclusion, persistence and mobile. |

### 10.2 Stage implementation and closure boundary

Templates are independent reusable configurations, not customer records. Source/destination authorizations and asset access must be checked; explicit copy only. Quotas count stored reusable work per approved retention policy; archive cannot be a loophole. No global marketplace or live sync.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 11. Stage 3.10 — Reusable services and packages

### 11.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F310-01 | Workspace service library stores reusable service name, optional description, rate, unit and eligible pricing method. |
| F310-02 | Reusable package library combines services, quantities and explicit included/optional components. |
| F310-03 | Simple creation: name, charging method and valid rate; description optional; industry defaults and regional units. |
| F310-04 | Recommend relevant industry services; no mandatory separate library setup. |
| F310-05 | Custom named services with editable descriptions, prices and supported fields. |
| F310-06 | Use PC05/06/09/10/24 and other eligible existing capabilities; no package engine duplication. |
| F310-07 | Fixed package price including specified services, calculated once. |
| F310-08 | Combined service price using configured included quantities and eligible rates. |
| F310-09 | Fixed and percentage package discounts, deterministic order and scope; prevent negative totals. |
| F310-10 | Optional package extras, explicit quantities and separate charges where not included. |
| F310-11 | Eligible advanced package pricing (cost-plus/margin/quantity combinations) via simple settings or Agency conditions, no raw formula. |
| F310-12 | Create new service directly inside builder, use saved service or saved package. |
| F310-13 | Optional save-for-future-use action, no separate mandatory setup or extra wizard. |
| F310-14 | Independent form-specific price, description, quantity and eligible condition overrides; original library unaffected. |
| F310-15 | Central default price update affects new copies, not live or issued quotations. |
| F310-16 | Offer explicit selected-draft price update, preview changes, preserve intentional overrides unless confirmed; no automatic synchronization. |
| F310-17 | Published forms retain prices until validated republication; issued quotes unchanged. |
| F310-18 | Prevent double charge for already-included service, using explicit component identity and quantity rather than display name. |
| F310-19 | Support legitimate extra quantities (additional albums, hours, photographers) explicitly beyond included quantity. |
| F310-20 | Search service/package library by name and relevant metadata. |
| F310-21 | Optional categories for organization; not an ERP or inventory system. |
| F310-22 | Edit and duplicate independent service/package config; revalidate references. |
| F310-23 | Disable/re-enable, archive/restore with saved settings and current eligibility; no quota bypass. |
| F310-24 | Dependency-aware deletion; preserve existing copied configurations and historical records; protect package references. |
| F310-25 | Service limits 10/30/100/300 and package limits 2/10/30/75 for Free/Starter/Growth/Agency. Apply centrally configurable limits only to reusable libraries. Share Agency capacity across authorized workspaces. |
| F310-26 | Downgrades and add-on cancellations preserve saved items. Restrict creation above capacity and reuse of ineligible pricing capabilities. Preserve draft and historical prices. |
| F310-27 | Agency master service/package library across explicitly authorized client workspaces. |
| F310-28 | Authorized cross-workspace copies validate source/destination rights, current plan, assets and references; no implicit access. |
| F310-29 | Each client has independent prices, currency, tax, data and branding; no cross-client auto-sync. |
| F310-30 | Review or convert incompatible units/currency explicitly; never relabel rates silently or invent FX. |
| F310-31 | Workspace role authorization and tenant isolation on CRUD, copy and pricing requests. |
| F310-32 | Private costs, markup and margins restricted to authorized business users; never public config, quote or email. |
| F310-33 | Historical quotations and price breakdown remain immutable. |
| F310-34 | Simple desktop search/table and mobile cards/touch editor; accessible selection and compact summary. |
| F310-35 | Lightweight config storage, reuse assets with proper access; no stock/supplier/ERP/scheduling/purchase-order subsystem. |
| F310-36 | Targeted tests: CRUD/reuse, overrides, package discounts, included vs extra quantities, dependency deletion, price updates, quota/downgrade, currency/units, authorization and devices. |
| F310-37 | Library setup never mandatory before first sample or first quotation publication. |
| F310-38 | Reuse shared pricing, template, condition and persistence infrastructure; no new paid service. |

### 11.2 Stage implementation and closure boundary

Growth and Agency can request additional package capacity in blocks of 10 at USD $2 per month per block. Keep block size, price and active entitlement centrally configurable. Pending requests do not increase capacity. Enforce active capacity server-side and defer payment collection and subscription billing to the billing phase.

Services and packages reuse supported calculations. Photography package $1,499 plus two $150 extra hours = $1,799 if drone and album are included. Explicit copy/update selected drafts with no override loss; no automatic live price propagation. Test plan limits with synthetic users; no inventory/ERP.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 12. Stage 3.11 — Real-time live preview

### 12.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F311-01 | Integrated live preview in the same quotation builder, all plans. |
| F311-02 | Use actual shared customer renderer and production-compatible public-safe config, not decorative mock. |
| F311-03 | Use universal exact monetary pricing engine and same rule semantics; server authoritative for submission. |
| F311-04 | Immediate name/logo (after upload), colour/font/layout and branding changes. |
| F311-05 | Immediate price/service/add-on/tax changes; no refresh/save/publish required. |
| F311-06 | Reflect field additions/removals, labels, options and order. |
| F311-07 | Evaluate conditions and applicable validation/charges immediately. |
| F311-08 | Desktop preview at representative viewport sizes. |
| F311-09 | Tablet preview at representative medium-width touch layout. |
| F311-10 | Mobile preview at actual responsive viewport, not shrunk desktop. |
| F311-11 | Representative embed container preview; actual external integration tests Phase 4. |
| F311-12 | Full-screen preview without editor controls. |
| F311-13 | Separate edit selection mode and test-as-customer interaction mode; clear navigation. |
| F311-14 | Simulate customer journey: choices, estimate, synthetic contact, result and confirmation; no real submission. |
| F311-15 | Preview quotation document using existing document path where supported; SAMPLE/TEST, no actual formal issuance. |
| F311-16 | Preview supported customer email content without sending; later email work remains in assigned phase. |
| F311-17 | Exact estimate preview with reconciled breakdown. |
| F311-18 | Estimated range preview with valid bounds and clear indicative label. |
| F311-19 | Manual review preview with no invented total; no firm auto-issue for range/manual. |
| F311-20 | Anonymous sample starts with prepared form, no mandatory builder configuration; preserve on signup. |
| F311-21 | Reset test selections/defaults and sample contact data only, never business config. |
| F311-22 | Preserve compatible test selections across device/design changes; clear/revalidate invalid or hidden values. |
| F311-23 | Clearly distinguish draft from actual published view; no live mutation by testing. |
| F311-24 | Contextual validation while editing, no popups on each incomplete keystroke; optional neutral suggestions private. |
| F311-25 | Invalid/incomplete calculation must not show misleading final price; explain unavailable estimate. |
| F311-26 | All plans preview eligible premium templates/capabilities; entitlement enforced on actual publication. |
| F311-27 | Agency/founder can author and preview custom conditions; regular users can experience predefined template behaviour, not custom editor. |
| F311-28 | Local lightweight rendering/calculation and condition evaluation; target <200ms representative calculation. |
| F311-29 | No database operation per typing/selection; debounce actual persistence 3.13; minimize assets/network. |
| F311-30 | Isolate preview from genuine business activity, including anonymous and authorized paths. |
| F311-31 | No real leads, customer emails, formal issuance or acceptance generated by preview. |
| F311-32 | No consumption of genuine quotation/enquiry allowances; separate bounded abuse protection. |
| F311-33 | Exclude test events from genuine lead/revenue analytics; labelled aggregate funnel events separately where appropriate. |
| F311-34 | Role/workspace isolation for draft and published preview; no unauthorized private config. |
| F311-35 | Exclude private costs, margins, internal suggestions and test data from customer-facing rendering and payload. |
| F311-36 | Responsive accessible controls, labels, keyboard/focus and touch; no horizontal overflow at 320px+. |
| F311-37 | Measure representative speed and Core Web Vitals targets; device simulation does not replace compatibility tests. |
| F311-38 | Focused tests for real rendering, conditions/pricing parity, invalid config, device switch/reset, premium preview, unauthorized access, side effects and history. |

### 12.2 Stage implementation and closure boundary

Preview is the real renderer, not a second visual implementation. All regular plans receive full standard preview; protected editor only for Agency/founder. No real lead, quote, acceptance, email or analytics side effects; existing document/email preview only where supported, later-phase features not built prematurely.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 13. Stage 3.12 — Pricing Testing Studio

### 13.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F312-01 | Automatic mathematical/configuration validation for all plans, no customer testing burden. |
| F312-02 | Simple optional example price verification in normal preview/publish flow; no separate regular-user test dashboard. |
| F312-03 | Advanced Pricing Testing Studio exclusively Agency and founder administrators; backend authoring/execution gated. |
| F312-04 | Founder tests official template configurations using same test engine as Agency. |
| F312-05 | Predefined industry scenarios (small/standard/large, relevant add-ons and boundaries). |
| F312-06 | Independent expected fixtures for all released templates; don't derive expected from same function under test. |
| F312-07 | Recalculate example customer scenarios with current owner rates, not original sample rates. |
| F312-08 | Cover all 32 pricing capabilities, relevant invalid/boundary inputs and outcomes. |
| F312-09 | Test interacting capabilities and deterministic calculation stages. |
| F312-10 | Boundary checks: tier edges, minimum/maximum, date/season, count/measurement; unusual valid results are private neutral suggestions only. |
| F312-11 | Agency expected versus actual exact minor-unit totals/outcomes and breakdown; clear mismatch. |
| F312-12 | Explain actual charges, discounts, taxes and indicative deposit; no private cost/margin disclosure to end customer. |
| F312-13 | Verify exact arithmetic, precision and line reconciliation including JPY/USD/KWD. |
| F312-14 | Test included services and duplicate activations; explicit extra quantities allowed. |
| F312-15 | Conditional pricing matches only applicable visible values; dependency/conflict validation. |
| F312-16 | Exact/range/manual outcome tests; no misleading total or automatic firm issue for manual/range. |
| F312-17 | Currency, unit, tax, local date/time consistency and conversion validation. |
| F312-18 | Separate blocking technical errors from nonblocking neutral suggestions; unusual valid prices never require acknowledgement. |
| F312-19 | Short informative private suggestions (e.g. 'Your discount is unusually high.'); no instruction ('Please confirm'), repeated popup, notification, automatic price change or forced confirmation. Genuine technical errors provide actionable help. |
| F312-20 | Automatic authoritative readiness checks; valid sample rate review and applicable security/entitlements; no mandatory manual test execution by regular users. |
| F312-21 | Free/Starter/Growth never create/manage custom tests or manually run batches; app automatically checks required validation. |
| F312-22 | Agency/founder create/edit/duplicate custom test inputs, expected outcome/amount and required scenarios without code. |
| F312-23 | Save reusable Agency test configurations within authorized workspace; synthetic data only. |
| F312-24 | Individual/selected bounded batch tests; no general test management platform. |
| F312-25 | Link required test results to exact config version and engine semantics; scope to authorized form. |
| F312-26 | Invalidate affected pass results after material pricing changes; do not invalidate for unrelated cosmetic changes. |
| F312-27 | Run relevant checks only during edit; avoid entire suite on logo/button changes; authoritative gate before publication. |
| F312-28 | Server validates trusted configuration and required current results, not client PASS flag. |
| F312-29 | Reuse pricing engine with independent oracle/fixtures; no mandatory separate test engine. |
| F312-30 | Test data isolated and synthetic; explicitly TEST/SAMPLE, never real customer records. |
| F312-31 | No real enquiries, emails, formal quotations or acceptance from testing. |
| F312-32 | Protect genuine quote and enquiry allowances; separate bounded abuse controls. |
| F312-33 | Exclude test activity from genuine business analytics. |
| F312-34 | Role/workspace isolation, Agency-only studio APIs and founder separate platform authority. |
| F312-35 | Private suggestions, warnings, test results, internal costs and rules excluded from customer-facing UI, public API, embed, PDF and email; not just CSS-hidden. |
| F312-36 | Testing never modifies published config or issued historical quotations. |
| F312-37 | Bound automated scenario count and batch size; lightweight local checks, no DB write per preview, prevalidated sample config. |
| F312-38 | Mobile and desktop usable; advanced studio responsive, regular workflow simple. |
| F312-39 | Targeted tests: all plan boundaries, math, version invalidation, mandatory mismatch, optional suggestion nonblocking/private, side effects and cross-tenant authorization. |
| F312-40 | No new paid testing/AI services; no mandatory AI processing. |

### 13.2 Stage implementation and closure boundary

Agency/founder testing studio only; everyone receives automatic checks and normal preview. Keep optional suggestions private, neutral and nonblocking. Required saved custom tests are version-bound. Example valid 70% discount on $200 gives $60; suggestion may say “Your discount is unusually high.” No mandatory response. Tier 9 × $10=$90, 10 × $8=$80 valid whole-volume; do not block or silently change. Independent expected fixture for $1,999 less 10% = $1,799.10, plus 5% tax rounded = $1,889.06; indicative 25% deposit $472.27 (not extra charge). Exact reconciliation required.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 14. Stage 3.13 — Autosave, recovery and conflict protection

### 14.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F313-01 | Automatically save draft edits to fields, prices, services, design, region, template and conditions; no repeated Save button. |
| F313-02 | Debounce approximately 1–2s after editing stops; batch changes, avoid per-keystroke writes; preserve pending navigation changes. |
| F313-03 | Subtle truthful save indicator: saving, server-confirmed saved, offline/pending or failed; never falsely claim saved. |
| F313-04 | Continue editing from dashboard after reload/relogin; restore latest acknowledged config and authorized recoverable pending edits. |
| F313-05 | Restore last confirmed revision and optionally last editor section; clearly distinguish pending changes. |
| F313-06 | Temporary internet interruption: loaded config and local preview usable where supported; publishing, uploads, formal issuance need network. |
| F313-07 | Secure minimal local recovery data keyed by user/workspace/form; no credentials or unnecessary confidential records; don't promise full offline mode. |
| F313-08 | Reconnect and sync safely with revision check, validation, authorized session and idempotent retries. |
| F313-09 | Bound retry/backoff for transient failures; no infinite writes; display actual failure. |
| F313-10 | Undo common editing changes (price, field, reorder, remove draft service). |
| F313-11 | Redo supported operations; invalidate redo on new branch of edits. |
| F313-12 | Bound local editing history; no database snapshot for every action. |
| F313-13 | Detect competing edits from multiple tabs using revision validation. |
| F313-14 | Cross-device stale draft protection; no silent older overwrite. |
| F313-15 | Growth/Agency multi-user editing protection, independent forms allowed; permission revoked mid-edit blocks save. |
| F313-16 | Server atomic compare-and-update revision; client version isn't authoritative; reject stale saves. |
| F313-17 | Do not silently overwrite newer successful edits, even after offline reconnection. |
| F313-18 | Conflict UI only for actual conflict: open latest or preserve pending separately subject to permissions/limits; no technical jargon. |
| F313-19 | Retain recoverable conflicting changes until explicitly resolved/discarded; never claim recovered if not persisted. |
| F313-20 | Autosaved draft remains isolated from public immutable version. |
| F313-21 | Autosave never publishes automatically. |
| F313-22 | Issued quotation amounts, config and audit/history preserved. |
| F313-23 | Basic saving/recovery/undo/conflict protection for all subscription plans; team-specific use when eligible. |
| F313-24 | Isolate pending data by workspace/client; switching accounts/workspaces cannot reveal previous user's work. |
| F313-25 | Server role, entitlement and tenant checks on every protected save; incomplete drafts allowed but invalid publication blocked. |
| F313-26 | Clear/protect recovery data on logout/account switch; bound local retention; no PII/secret exposure; assess shared device risks. |
| F313-27 | Measure bounded writes on rapid changes; save only actual changes, use batching, no extra infrastructure. |
| F313-28 | Reuse Supabase/current persistence and revision infrastructure; no parallel store. |
| F313-29 | Responsive mobile/Windows/macOS editing, accessible status and recovery actions. |
| F313-30 | Test refresh/close, network interruption, failed save, retries, undo/redo, stale two tabs/users, authorization, workspace switch, published protection and write counts. |
| F313-31 | No repetitive success notifications; prominent warning only when genuine risk of loss or necessary conflict decision. |
| F313-32 | No Google Docs-style real-time collaboration or full offline application required. |

### 14.2 Stage implementation and closure boundary

Draft save and offline recovery must not imply durable persistence without server acknowledgement. Retain pending changes securely where possible; never claim impossible recovery. Revision-based compare-and-update, no real-time collaboration; separate recovery if conflict, no silent overwrite. Fail safely when quota or permission prevents separate draft.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 15. Stage 3.14 — Publishing, version history and restoration

### 15.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F314-01 | Publish reusable quotation generator (not identical formal customer quote) via one clear action after checks; separate Issue/Send individual formal quotation workflow. |
| F314-02 | Automatic server readiness validation; block invalid config/security/entitlement/required current tests, not optional pricing suggestions; owner review actual sample rates before initial live publish. |
| F314-03 | Show successful publication only after atomic persistence; immediate clear next actions. |
| F314-04 | Provide stable hosted public generator link and copy action on success; discoverable in dashboard. |
| F314-05 | Handoff to existing website integration, share, QR where supported; full external integration Phase 4, no fake success or duplicate implementation. |
| F314-06 | Mandatory stable public identifier/link across edits, republishes, appearance and restore; no reinstall required. |
| F314-07 | Draft changes do not affect live customers until explicit publication. |
| F314-08 | Atomic transaction creates complete immutable version and switches active pointer; no partially exposed config. |
| F314-09 | Failed publication preserves previously working public version and draft; report accurately. |
| F314-10 | Immutable published snapshots include relevant config, engine/schema version and assets; compatible readers. |
| F314-11 | Simple publication history for each generator with current live marker. |
| F314-12 | Automatic timestamp, responsible actor and concise change metadata; no mandatory release note. |
| F314-13 | Preview previous version using shared renderer, authorized access only. |
| F314-14 | Restore selected version as new draft; preserve current live and any pending draft before confirmed replacement. |
| F314-15 | Revalidate restoration with current security/entitlements/engine compatibility; republish as new immutable version, never rewrite old one. |
| F314-16 | Restoration and pause/resume do not change stable generator link. |
| F314-17 | Reject stale/changed public submissions safely using trusted version; preserve compatible selections. |
| F314-18 | If estimate/config materially changes, display new amount/requirements and require end-customer review before submission; no silent price substitution. |
| F314-19 | Individual issued formal quote retains original amount, terms, validity, customer-specific secure link and snapshot; no recalculation from current generator. |
| F314-20 | Pause generator with professional unavailable message; reject new submissions server-side. |
| F314-21 | Resume eligible paused form, preserving stable link and valid published version; check entitlement. |
| F314-22 | Archive/retire without deleting issued records; exclude from active usage per approved policy; preserve secure retrieval. |
| F314-23 | Editable unavailable message and optional safe alternate contact method. |
| F314-24 | Restorable previous versions per generator excluding current: Free 5, Starter 15, Growth 30, Agency 50; centrally configurable. |
| F314-25 | Retention pruning must never delete data required for historical quotes, security/audit or live version; downgrade does not immediately destroy work. |
| F314-26 | Use approved workspace owner/manager/member permissions for publish/pause/restore/delete; server enforced; don't expand role policy silently. |
| F314-27 | Agency authorized client workspace only; Agency plan does not grant founder or unrelated workspace access. |
| F314-28 | Enforce current subscription rules on publication/restore/resume and limits, protect premium preview/draft. |
| F314-29 | Downgrade retains draft/history; do not silently remove premium rules from live; grace/live transition policy pending commercial approval. |
| F314-30 | Idempotent duplicate publish requests; one intended version, safe retries. |
| F314-31 | Revision checks prevent stale draft publication and concurrent overwrites; validate exact revision. |
| F314-32 | Invalidate public cache safely after pointer/status change; stale client cannot submit obsolete price; no cross-tenant cache leakage. |
| F314-33 | Public projection excludes internal costs, margins, suggestions, rule authoring details, unpublished configs and secrets. |
| F314-34 | Responsive publish/history/restore actions, mobile copy/share, accessible and touch-friendly. |
| F314-35 | Store meaningful published versions only, bounded restoration retention and immutable required snapshots; no per-keystroke version bloat. |
| F314-36 | Reuse database, entitlement, validation, renderer and persistence; no separate deployment platform. |
| F314-37 | Minimal publication process; non-intrusive suggestions; only essential technical or business action confirmations. |
| F314-38 | Tests first publish, stable link, failed/duplicate/concurrent publish, restore new version, pause/resume/archive, stale customer review, authorization, public projection, history, retention and mobile. |

### 15.2 Stage implementation and closure boundary

Reusable generator vs individual formal quote distinction is mandatory. Stable public identifier across normal update/restore/pause/resume, actual atomic pointer change and authoritative stale-price review. Do not claim external embed, QR or later communication complete unless verified. Retain issued historical snapshots independently of restorable version caps.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 16. Stage 3.15 — Founder Product Management Studio

### 16.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F315-01 | Protected founder-only platform administration, reuse existing app; no separate infrastructure. |
| F315-02 | Manage industry IDs, names, descriptions/categories, enable/retire and defaults; preserve references. |
| F315-03 | Create new official template using supported no-code components; choose industry, tier, layout, capabilities and outcome. |
| F315-04 | Duplicate official template independently with remapped references and tests. |
| F315-05 | Reuse customer visual builder with additional authorized administrative controls. |
| F315-06 | Manage industry essential/optional pricing defaults and recommendations, editable sample rates. |
| F315-07 | Manage default fields, options, validation and organization via existing field schema. |
| F315-08 | Advanced predefined conditional configuration via shared Agency/founder rule editor; regular users experience automatically. |
| F315-09 | Central configurable feature/plan eligibility; draft/review/activate validated changes, no live billing side effect. |
| F315-10 | Manage approved seat, form, quote, template, service/package, version and other allowances; no unauthorized finalization of pending policy. |
| F315-11 | Manage existing 32 capability metadata: names, descriptions, help, defaults, industry recommendations, compatibility/availability; preserve IDs. |
| F315-12 | Market config management of approved countries, currencies, units, timezones, date/phone/postal and tax labels; no automatic rate/compliance assertion. |
| F315-13 | Add supported industries and markets without code for existing primitives; commercial market activation still needs approval. |
| F315-14 | Reusable design themes: colors, typography, spacing, layout, buttons, optimized licensed assets independent of pricing. |
| F315-15 | Reuse Agency advanced testing studio; test regional/plan configurations, exact scenarios and customer journey. |
| F315-16 | Official template release gate requires valid config, independent fixtures and visual/accessibility checks; no incomplete templates released. |
| F315-17 | Save official template draft privately without catalogue publication. |
| F315-18 | Publish/retire validated templates; prevent new use when retired while preserving existing customer forms. |
| F315-19 | Official version history and restore as new validated version; no rewrite of history. |
| F315-20 | Global defaults/template/theme updates do not silently change customer pricing, overrides or published forms. |
| F315-21 | Synthetic Free/Starter/Growth/Agency/founder accounts; controlled environment, no real payment or impersonation. |
| F315-22 | Aggregate privacy-conscious usage signals: previews, samples, template selection/publish, capability usage, premium exploration, abandonment; reuse analytics later, no confidential business/customer data. |
| F315-23 | Separate founder platform authorization from subscriptions and workspace roles; server checks on all admin endpoints. |
| F315-24 | Strong authentication/MFA for founder admin, verify enforcement in supported environment, fail safely if unavailable. |
| F315-25 | Auditable global changes with actor, timestamp, config version and approved scope; no secret/PII logs. |
| F315-26 | Global configuration draft/review/test/explicit activation; validate compatibility and protect current live customer behavior. |
| F315-27 | Deny all non-founder platform admin access including Agency; no unrestricted customer data access or impersonation. |
| F315-28 | Responsive mobile/desktop founder management, previews, tests and routine catalogue actions; accessible controls. |
| F315-29 | Demonstrate no-code new industry/template creation, test and activation without source/SQL edits or redeployment for supported primitives. |
| F315-30 | No arbitrary executable formulas, scripts, unrestricted SQL or generic application builder; new math/integration/field primitive requires engineering review/code/tests. |
| F315-31 | Reuse engine, renderer, config registry, tests, entitlement, auth/persistence; no mandatory paid service or AI generation. |
| F315-32 | Tests admin authorization/MFA/audit, create/duplicate/test/publish/retire/restore, global change protection, responsive experience and independent no-code expansion. |
| F315-33 | Founder no-code feature composition: named business feature with existing supported pricing/field/condition/layout primitives, safe metadata and config schema. |
| F315-34 | E.g. bulk order discount or corporate loyalty discount as eligible configured threshold + PC09/10 or supported tiers; test threshold, scope, combination and no duplicate charges; not a new math engine. |
| F315-35 | Feature draft/activate/disable lifecycle, safe versioning and preserve existing eligible configurations; no arbitrary runtime code. |
| F315-36 | Assign industry recommendations and plan eligibility centrally; enforce server-side; no Agency-only authoring expansion or unauthorized plan changes. |
| F315-37 | Internal feature testing via synthetic profiles and independent expected fixtures before activation; no live customer/billing impact. |
| F315-38 | Version feature configuration and restore validated prior config as new revision; audit and compatibility review. |
| F315-39 | Global feature changes preserve customer overrides, published versions, historical prices and safe downgrade/retirement behavior. |
| F315-40 | No-code product help/FAQ content management and contextual help; notification template configuration using supported existing channels only; full support ticket/dashboard and new delivery infrastructure deferred to approved support workstream. |

### 16.2 Stage implementation and closure boundary

No-code new features are composition of supported primitives and customer-facing metadata. Example bulk discount configured via minimum quantity + supported percentage discount; assign eligible plans and recommended industries, test then activate. No arbitrary formula engine. Customer support tickets/dashboard are deferred to agreed workstream; help-content management only here. No live billing or unrestricted admin access.

Work only on this authorized stage; inspect affected code, reuse verified implementation and evidence, fix applicable gaps, run focused functional/security tests (full integrated regression only at 3.16), update existing STATUS.md, commit/push reviewed work on authorized branch and stop for founder review. Report real evidence and blockers; no duplicate docs or premature phase sign-off.


## 17. Stage 3.16 — Integrated testing, evidence and sign-off

### 17.1 Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F316-01 | Trace every F31 through F316 requirement to grouped implementation and evidence; reuse overlap, no 598 separate systems/tests. |
| F316-02 | Classify VERIFIED WORKING/PARTIAL/MISSING/UNVERIFIED/DEFERRED/BLOCKED with actual supporting evidence, not code presence or test counts alone. |
| F316-03 | End-to-end visitor/sample/signup/preserve config, Free publish, Starter options, Growth team/library, Agency custom/workspace, end customer and founder journeys; later integration boundaries explicit. |
| F316-04 | First-time usability: representative unaided sample within 60s, basic publication within 5min, value understood ~30s, >=90% sample completion target; real user evidence before release; no invented measurement. |
| F316-05 | Anonymous sample is immediately usable without signup/payment, SAMPLE only, no formal issuance/real lead/email; preservation after signup verified. |
| F316-06 | All PC01–32 individually and applicable combinations, positive/negative/boundary tests; PC33–40 deferred. |
| F316-07 | Independent expected golden fixtures, exact decimal amounts and outcome; no self-referential expected values. |
| F316-08 | Combined pricing order, reconciliation, tax/tip/deposit, JPY/USD/KWD precision; test cleaning and photography fixtures from 2.4. |
| F316-09 | Bulk discount, whole-volume/graduated tiers and threshold edges; valid unusual outcomes private neutral suggestion only; no confirmation. |
| F316-10 | Functional, pricing and visual quality for all 60 planned templates; automated common checks across catalogue, each visual check, representative manual layouts; incomplete template not counted. |
| F316-11 | Free/Starter/Growth/Agency server entitlement/limits below-at-above, direct API spoofing, premium preview and downgrade preservation; pending policy not live activated. |
| F316-12 | Synthetic Free, Starter, Growth Owner/Manager/Member, Agency Owner/Member, Founder Admin and anonymous external customer; independent tenant/client fixtures, no real billing. |
| F316-13 | Cross-tenant/workspace/client isolation including data APIs/RLS, storage, cache, copy and account switching; deny unauthorized access. |
| F316-14 | Six market groups, approved Europe countries only; currency, units, conversion, timezone/DST, locale/contact/date and owner-configured tax; unresolved country list explicit blocker for activation. |
| F316-15 | Windows/macOS/Android/iPhone/iPad mobile and desktop workflows, 320px+ viewport, touch/keyboard and genuine responsive renderer. |
| F316-16 | Chrome/Edge/Firefox Windows, Safari/Chrome/Firefox macOS, Chrome Android, Safari iOS/iPadOS as applicable; actual vs simulated coverage recorded; full embed Phase 4. |
| F316-17 | WCAG 2.2 AA target with keyboard/focus/label/contrast/error/manual checks; record gaps, not compliance claim from automated scanner alone. |
| F316-18 | Backend auth/RLS and server validation: tampered prices, stale configs, forged plan/roles, unauthorized publish/admin/Agency, malformed inputs and unsafe content. |
| F316-19 | No public private cost/margin, internal suggestions, test results, draft/tenant data or secrets in UI/API/embed/PDF/email/logs. |
| F316-20 | Autosave, reload, offline/reconnect, failed save/retry, protected pending state and undo/redo; no false success. |
| F316-21 | Concurrent edits/tabs/team and atomic revision safeguards; preserve latest and pending versions safely. |
| F316-22 | Atomic first publish, failure, duplicate request, pause/resume, cache, restore and republish as new version; no live interruption. |
| F316-23 | Mandatory stable public generator link across update/restore; external integration full gate Phase 4; stale end customer review if changed. |
| F316-24 | Issued customer-specific quotation immutable, original price/currency/terms/snapshot/validity; no automatic historical recalculation. |
| F316-25 | Measure representative pricing <=200ms, LCP <=2.5s, INP <=200ms, CLS <=0.1, autosave 1–2s, requests/assets/storage; eventual p75 real-user CWV, no scalability claim from small tests; zero mandatory AI calls. |
| F316-26 | Founder uses studio only to create test industry, duplicate template, compose bulk discount, assign entitlement, configure design, test, preview, publish test catalogue, verify profile, retire/restore; no source or direct SQL changes. |
| F316-27 | Reuse valid existing evidence with commit/env/config relevance; targeted gap checks, no repeat audit or unnecessary duplicated docs. |
| F316-28 | Complete integrated Phase 3 regression once, plus affected retests after fixes; actual unit/integration/E2E/security/build/migration/compatibility results; later external/payment gates separate. |
| F316-29 | Update existing STATUS.md concisely with grouped IDs, actual commands/results, commit, first unfinished item, blockers and evidence gaps; no separate repeated reports. |
| F316-30 | Synchronize reviewed work to authorized GitHub branch, record commit/push evidence; stop for founder sign-off, no mandatory missing/partial/unverified/blocked requirements accepted as complete; explicit approved deferrals only. |

### 17.2 Stage implementation and closure boundary

No automatic phase sign-off. Full integrated regression once after applicable scope is implemented, with targeted retest after fixes. Any missing/partial/unverified/blocked mandatory Phase 3 item prevents technical sign-off unless explicitly deferred by founder. Real-device/real-user gaps and external/market/billing gates must be honest. Record actual commands, outcomes, migration/build status, commit, grouped traceability and limitations in existing STATUS.md. Stop for founder review.

## Appendix A — Canonical 30-industry / 60-template catalogue and pricing recommendations

Source: InstantQuote_Master_Knowledge_v2.2.md, Industry & Template Development Specification, lines 849–916; pricing suggestions/outcomes from approved 3.6 discussion. Template IDs and tiers preserved. Each row contains two templates; the second is Growth. The basic/advanced pricing descriptions are recommendations, **not final plan entitlements or proof of implemented pricing**. Map to existing supported PC primitives; e.g. weight-based quantity uses validated explicit units, entered distance is not route API, unsupported advanced operations stay deferred. All owner rates editable and independently validated. No new segments added to launch scope.

| Industry | First template / tier | Second template / tier | Input ideas | Design direction | Basic pricing | Additional options | Recommended outcome |
|---|---|---|---|---|---|---|---|
| Home cleaning | TPL-CLN-001: Standard home cleaning (Free) | TPL-CLN-002: Deep / recurring cleaning (Growth) | bedrooms, bathrooms, frequency, oven/window add-ons | Fresh teal, light cards | Fixed, room quantity, add-ons | Frequency, bundles | Exact |
| Commercial cleaning | TPL-COM-001: Office cleaning estimate (Free) | TPL-COM-002: Commercial contract estimate (Growth) | floor area, frequency, room count, extra sanitization | Clean blue, structured | Area, labour, quantity | Frequency, margin | Range |
| Carpet cleaning | TPL-CRP-001: Room-based carpet cleaning (Free) | TPL-CRP-002: Carpet and upholstery packages (Growth) | rooms, material, stain treatment, stairs | Soft neutrals, service cards | Room quantity, fixed | Material pricing, bundles | Exact |
| Window cleaning | TPL-WIN-001: Residential windows (Free) | TPL-WIN-002: Multi-storey window cleaning (Growth) | window count, panes, access, storeys | Airy sky blue | Window quantity, fixed | Height surcharge, matrix | Exact |
| Move-in/out cleaning | TPL-MOVC-001: Move-out cleaning (Starter) | TPL-MOVC-002: End-of-tenancy deep clean (Growth) | rooms, property size, add-ons, condition | Bright modern | Area, room quantity, package | Bundles, condition surcharge | Exact/range |
| Car detailing | TPL-AUT-001: Basic car detailing (Free) | TPL-AUT-002: Premium interior/exterior detailing (Growth) | vehicle size, package, condition, add-ons | Dark charcoal, bold accents | Package, add-ons, vehicle type | Matrix, repeatable groups | Exact |
| Car washing | TPL-WASH-001: Mobile wash (Free) | TPL-WASH-002: Fleet wash estimate (Growth) | vehicle count, type, wash package, frequency | Crisp blue | Quantity, package | Frequency, fleet pricing | Exact |
| Ceramic coating | TPL-CER-001: Single vehicle coating estimate (Starter) | TPL-CER-002: Multi-stage coating and protection (Growth) | vehicle size, prep stages, coating package | Glossy dark | Package, vehicle type | Matrix, bundles | Range |
| Pressure washing | TPL-PW-001: Driveway washing (Free) | TPL-PW-002: Exterior/patio washing bundle (Growth) | surface, area, condition, add-ons | High contrast, blue | Area, fixed | Minimum, bundles | Exact |
| Landscaping | TPL-LAND-001: Garden maintenance (Free) | TPL-LAND-002: Landscape project estimate (Growth) | area, labour, materials, waste, conditions | Natural green | Area, labour, materials | Margin, frequency | Range |
| Lawn care | TPL-LAWN-001: Lawn mowing (Free) | TPL-LAWN-002: Seasonal lawn care plan (Growth) | area, frequency, edging, waste | Grass green | Area, fixed | Frequency, seasonal | Exact |
| Pest control | TPL-PEST-001: Initial inspection estimate (Starter) | TPL-PEST-002: Recurring treatment estimate (Growth) | property size, pest type, frequency, manual inspection | Earth tones | Property size, package | Frequency, seasonal | Range/manual |
| Painting | TPL-PAINT-001: Room painting (Free) | TPL-PAINT-002: Whole-home paint estimate (Growth) | area, coats, paint grade, prep, height | Warm palette | Area, labour, materials | Measurements, repeatable groups | Range |
| Flooring | TPL-FLOOR-001: Flooring area estimate (Free) | TPL-FLOOR-002: Floor removal and installation (Growth) | area, material, waste %, removal | Wood neutrals | Area, materials | Measurement, markup | Range |
| Fencing | TPL-FENCE-001: Fence installation estimate (Starter) | TPL-FENCE-002: Fence replacement and gates (Growth) | length, material, gate count, removal | Natural brown | Length, materials, quantity | Labour, margin | Range |
| Handyman | TPL-HAND-001: Hourly handyman (Free) | TPL-HAND-002: Multi-task repair estimate (Growth) | hours, task type, materials, manual fallback | Practical slate | Hourly, fixed, materials | Setup fees, cap | Exact/manual |
| Photography | TPL-EVT-001: Basic photography package (Free) | TPL-EVT-002: Wedding photography (Growth) | package, extra hours, event date, album/video add-ons | Ivory, editorial | Package, hourly, add-ons | Seasonal, deposit, bundles | Exact |
| Videography | TPL-VID-001: Event filming estimate (Starter) | TPL-VID-002: Commercial video production (Growth) | hours, crew, editing, deliverables | Cinematic dark | Hourly, package | Deliverables, margin | Range |
| Catering | TPL-CAT-001: Per-guest catering (Free) | TPL-CAT-002: Wedding catering package (Growth) | guests, menu, staff, rentals, dietary options | Warm food imagery | Per-person, package | Graduated tiers, bundles | Exact |
| Event planning | TPL-EVENT-001: Basic event coordination (Starter) | TPL-EVENT-002: Full event planning (Growth) | guest count, package, hours, vendors/manual fallback | Elegant editorial | Package, quantity | Margin, conditional pricing | Range/manual |
| Web design | TPL-WEB-001: Small website estimate (Free) | TPL-WEB-002: E-commerce website estimate (Growth) | pages, features, revisions, integrations | Modern digital | Fixed, quantity, package | Bundles, margin | Range |
| Graphic design | TPL-GRAPH-001: Logo design estimate (Free) | TPL-GRAPH-002: Brand identity package (Growth) | deliverables, concepts, revisions, rush | Creative colour | Package, quantity | Rush surcharge, bundles | Exact |
| Digital marketing | TPL-MKT-001: Campaign service estimate (Starter) | TPL-MKT-002: Monthly marketing retainer (Growth) | channels, deliverables, hours, term | Contemporary business | Package, duration | Frequency, markup | Exact/range |
| Consulting | TPL-CONS-001: Consultation estimate (Free) | TPL-CONS-002: Project advisory estimate (Growth) | hours, sessions, package, manual quote | Professional navy | Hourly, fixed | Maximum cap, packages | Exact/manual |
| Equipment rental | TPL-EQ-001: Daily equipment rental (Free) | TPL-EQ-002: Multi-equipment rental (Growth) | equipment type, quantity, duration, delivery | Industrial clean | Duration, quantity | Deposit, delivery surcharge | Exact |
| Furniture/party rental | TPL-FURN-001: Furniture rental estimate (Starter) | TPL-FURN-002: Event rental bundle (Growth) | item count, rental days, delivery, setup | Lifestyle editorial | Duration, quantity | Bundles, setup fees | Exact |
| Moving services | TPL-MOVE-001: Local moving estimate (Free) | TPL-MOVE-002: Multi-room moving estimate (Growth) | rooms, labour hours, entered distance, manual fallback | Clear logistics blue | Distance, hourly, quantity | Repeatable groups, surcharge | Range |
| Delivery/courier | TPL-DEL-001: Local delivery estimate (Starter) | TPL-DEL-002: Multi-stop courier estimate (Growth) | entered distance, weight, stops, urgency | Clean logistics | Distance, quantity | Weight-based rates, urgency | Exact |
| Printing | TPL-PRINT-001: Standard print estimate (Starter) | TPL-PRINT-002: Bulk print production (Growth) | quantity, paper, size, colour, tier | Graphic bold | Quantity, fixed | Graduated tiers, matrix | Exact |
| Pet grooming | TPL-PET-001: Basic grooming (Free) | TPL-PET-002: Multi-pet grooming package (Growth) | pet size, service, coat condition, add-ons | Friendly pastels | Package, pet size | Matrix, bundles | Exact |

## Appendix B — Execution checkpoints and requirement coverage

Use this table to select the next authorized stage; do not assume earlier tasks are implemented simply because planning was approved. Existing Codex reports are not independent verification. Read only the relevant section and shared decisions, inspect scoped code and tests, reuse valid evidence and continue from actual STATUS.md.

| Development stage | Document section | Requirement range | Count |
|---|---:|---|---:|
| 3.1 | 2 | F31-01–F31-31 | 31 |
| 3.2 | 3 | F32-01–F32-32 | 32 |
| 3.3 | 4 | F33-01–F33-40 | 40 |
| 3.4 | 5 | F34-01–F34-53 | 53 |
| 3.5 | 6 | F35-01–F35-48 | 48 |
| 3.6 | 7 | F36-01–F36-36 | 36 |
| 3.7 | 8 | F37-01–F37-30 | 30 |
| 3.8 | 9 | F38-01–F38-44 | 44 |
| 3.9 | 10 | F39-01–F39-28 | 28 |
| 3.10 | 11 | F310-01–F310-38 | 38 |
| 3.11 | 12 | F311-01–F311-38 | 38 |
| 3.12 | 13 | F312-01–F312-40 | 40 |
| 3.13 | 14 | F313-01–F313-32 | 32 |
| 3.14 | 15 | F314-01–F314-38 | 38 |
| 3.15 | 16 | F315-01–F315-40 | 40 |
| 3.16 | 17 | F316-01–F316-30 | 30 |
| **Total** | | | **598** |

### Stage gate and evidence format

- Existing STATUS.md is the compact operational checkpoint, not this requirements file. Map related IDs to one implementation and one or more appropriate checks; report VERIFIED WORKING, PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED with evidence. Do not mark all 598 as implemented from catalogue presence or unit test counts.
- Record authorized branch, reviewed commit/push, actual commands/test outcomes, relevant migration/build result, scope and first unfinished item; record specific environment/device/permission limitations. Preserve valid prior evidence and retest changes only until 3.16. Stop after the authorized stage.
- Manual founder review is required for the stage/phase sign-off. Later Phase 4 integration, Phase 5 beta support and Phase 6 commercial activation remain separate. Do not use this file to activate paid services or deploy.

### Reconciliation notes (author disclosure)

- Existing revision 0.2 entries F31–F33 retained with targeted wording amendments to align later Agency-only conditional editor, neutral pricing suggestions, restricted initial market selector and no actual Agency billing. Section references for existing stage 3.1–3.3 remain stable.
- 3.16 example cleaning fixture uses exact pre-round discount $52.875 on $352.50, giving $299.625 -> $299.63 half-up. Earlier illustrated displayed discount $52.88 and total $299.63 do not reconcile if independently rounded. Use approved reconciliation semantics, e.g. allocate displayed discount $52.87 or separately expose a $0.01 rounding adjustment as appropriate to existing contract; do not change authoritative golden total or silently conceal difference. Test the breakdown.
- No new final European shortlist or precise per-industry PC entitlement split inferred; prior 12/24/32 proposal inconsistent and unapproved. Agency pool interpretation for service/package quotas and commercial seats remain review boundaries.
- The approved plan includes new advanced Agency capabilities in development, without commercial activation. All standard regular paid users retain simple configuration. The founder studio is configuration composition, not arbitrary no-code software development.
- This document consolidates approved discussion into implementation-oriented acceptance language; it is not a transcript, and no repository code, test execution, real usability measurement or production state was verified by its author.
