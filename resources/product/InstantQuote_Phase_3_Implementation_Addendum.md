# InstantQuote — Phase 3 Implementation & Gap Closure Addendum

**Revision:** 0.2 — stages 3.1–3.3 | **Requirements:** founder-approved direction; detailed entitlement allocation pending | **Technical sign-off:** pending

## 1. Purpose and execution rules

Implement the agreed Phase 3.1–3.3 scope in the existing application. This is an incremental Phase 3 addendum, to be extended after later stage discussions, not a new master blueprint or evidence of completion. Sources: Phase 1 Architecture Addendum (sections 6 and Phase 3 roadmap), Phase 2 Implementation Addendum v1.1 (sequential execution), and the subsequent founder discussions of 3.1, 3.2 and 3.3. Latest explicit founder decisions override older proposals. Preserve existing canonical M09-R01–20 / PC01–20 IDs and repository task numbering; F31/F32/F33 are local traceability labels.

- Read AGENTS.md, existing STATUS.md and this addendum once. Consult relevant master/architecture requirements only for unresolved dependencies. Identify current authorized branch, diff and checkpoint; inspect only stage-relevant code and tests. Do not conduct another full repository audit or create duplicate docs/status files.
- Classify grouped requirements VERIFIED WORKING, PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED. Preserve verified working code, repair partial features, implement missing applicable features, and verify uncertain features with the smallest meaningful checks. Never equate a UI, test count or code presence with completion.
- Reuse current engine, UI, schema, RLS, auth, APIs, validation and tests. Preserve later-phase functionality, historical records, existing design and user changes. One engine, no per-industry code, no parallel pricing system. Prefer existing dependencies. Selective open-source reuse only if genuinely beneficial and license/provenance reviewed; retain required notices. No arbitrary external code import, paid service, new infrastructure or production migration/deployment without authorization.
- Work on authorized stage only. A minimal prerequisite from another stage may be implemented if essential, with traceability; defer full builder/studio/UI work to its original stage. Run focused tests including changed-path security and monetary accuracy. Broader integrated Phase 3 regression at 3.16; additional affected-path regression when needed. Use synthetic data, authorized non-production environment. No destructive resets, secrets in client/logs, unapproved remote changes or pushes.
- Update existing STATUS.md concisely: stage, grouped requirement IDs and actual evidence, first unfinished item, blockers/deferred, next stage; include actual commands/results and commit/checkpoint if available. No repeated reports. Preserve interrupted work; resume from first unfinished item. Stop at each authorized stage boundary for founder review. Do not claim phase sign-off or implement subsequent stages automatically.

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
| F31-25 | Premium-only advanced custom rule compositions (safe supported operations, not arbitrary code); capability-level configuration and entitlements in 3.2; richer builder in 3.4/3.7. |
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
| PC13 | Whole-volume tiers: 1–9 at $10, 10+ at $8; 9=$90, 10=$80. Warn owner about decreasing total, not silently change to graduated pricing. Reject ambiguous bands. |
| PC14 | Estimated range $200–250; validate lower ≤ upper; no auto firm issuance. |
| PC15 | Duration: 3 days × $50 = $150; explicit units and bounds. |
| PC16 | Distance: 12 entered miles × $2 = $24; no maps API. |
| PC17 | Seasonal: configured date/period and rate or adjustment; workspace timezone, boundaries and overlapping period rules. |
| PC18 | Deposit: 25% × $1,499 = $374.75; not an extra charge; no collection. |
| PC19 | Manual: unresolved quote requires business review; no invented price. |
| PC20 | Currency and tax: exact currency precision, named applicable taxes; owner-configured, no automatic FX/tax advice. |

### 2.3 Calculation contract and financial integrity

Normalize and validate inputs, units, config and references → evaluate applicable conditions/package/tier/season → base/units/hour/area/duration/distance + add-ons + fixed surcharges → percentage surcharges on defined nonrecursive subtotal → fixed discounts → deterministic sequential percentage discounts → zero floor → applicable minimum and supported maximum constraints (PC22 in 3.2) → applicable named taxes/optional charges according to explicit scope → reconcile exact currency rounding and breakdown → indicative deposit on documented basis, separately → exact/range/manual outcome. Custom mandatory charges belong in their configured surcharge stage; do not apply them twice. No arbitrary rule reordering; visual ordering is not calculation ordering. Tips separately itemized, default zero; determine explicit basis (e.g. eligible pre-tax amount) and tax applicability, and deposit inclusion/exclusion before enabling. Multiple tax interactions, inclusive tax extraction, fixed tax, cap scope, bundle adjustments, group rounding and range/deposit need explicit deterministic fixtures; reuse existing approved semantics if present. Do not silently introduce jurisdiction-specific assumptions. Block unsupported/ambiguous combinations; flag unresolved material semantics rather than claiming support. Default half-up rounding per architecture baseline, reconcile displayed lines to total. Test JPY (0), USD (2), KWD (3) decimals. Test no-tax, inclusive/exclusive, configured multiple taxes and custom tip/charge cases.

Country presets are terminology/currency suggestions only: India INR/GST; US USD/Sales Tax; UK GBP/VAT; Australia AUD/GST; Canada CAD/GST/HST/PST; UAE AED/VAT; Germany EUR/VAT; Singapore SGD/GST; Japan JPY/Consumption Tax. Other supported countries use editable appropriate fallback. No rates silently assigned. Distinguish business and customer locale; no automatic tax compliance claim. Industry defaults are suggestions: cleaning/detailing exact, photography exact/range, construction range/manual, consulting hourly/manual, catering per-person. Preserve valid owner customization and published snapshots.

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
| F32-10 | Premium-only named advanced custom compositions/presets using validated supported rules; preserve free standard configuration. |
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
| F32-29 | Premium-only advanced custom pricing; no arbitrary formulas. |
| F32-30 | Prevent industry-selection entitlement bypass; validate server-approved profile/template/form eligibility and changes. Do not invent a punitive industry lock or prevent legitimate business changes; defer exact policy for review if unresolved. |
| F32-31 | Preview premium functionality before purchase; retain saved configuration on upgrade/downgrade. |
| F32-32 | Central founder-managed entitlement metadata, protected change/audit and compatibility policy; management UI 3.15; no live commercial change without approval. |

### 3.2 Additional launch pricing capabilities PC21–32

| ID | Required behavior and test fixtures |
|---|---|
| PC21 | Graduated tiers: first 9 × $10 + 10th at $8 = $98. At 15 units = $138; unlike whole-volume $120. Validate bounds, gaps/overlaps, supported increments; explain cliff warnings for whole-volume. |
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

PC33 advanced lookup tables; PC34 promotional coupons; PC35 zone-based pricing; PC36 customer-specific pricing; PC37 recurring projections; PC38 combined measurements; PC39 advanced visual calculation builder (P1). PC40 automatic route distance (P2, only after demand, cost/privacy review). Agency cross-client reusable configuration later; no agency billing now.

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
| F33-21 | Essential industry fields and standard customization available to Free; advanced reusable configurations and eligible advanced pricing links premium, repeatable PC28 Growth under approved policy. Reuse centralized entitlement controls; exact allocations/limits pending. |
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

## 5. Sequential checkpoints and remaining roadmap

| Stage | Scope | Stop boundary |
|---|---|---|
| 3.1 | F31-01..31, PC01–20 | Applicable engine, price outputs, country/tax/tip/charges, security and version integrity verified; minimal dependencies and later UI mapped; founder reviews. |
| 3.2 | F32-01..32, PC21–32 | Versioned library, additional launch calculations, configuration, premium customization, entitlement infrastructure and compatibility verified; pending policy activation identified; founder reviews. |
| 3.3 | F33-01..40 | Applicable field controls, configuration, pricing connections, regional settings, persistence, entitlement and security verified; pending Europe activation/plan decisions identified; founder reviews. |

Later stage sequence (reference only, not authorized): 3.4 dynamic builder; 3.5 conditions; 3.6 industry defaults and final free catalogue review; 3.7 add/remove/disable/configure; 3.8 template config; 3.9 private templates; 3.10 reusable services; 3.11 preview; 3.12 pricing tests; 3.13 autosave/conflict; 3.14 publish/history/restore; 3.15 founder template studio; 3.16 integrated evidence/gate. Reuse earlier work and evidence at each applicable stage. This addendum covers only the discussed stages; extend once after subsequent requirements discussions. Preserve no-customer-Reject/Decline or dedicated revision-request decision; do not alter later quote workflows to add them. No code or live repository was inspected by the author of this document.
