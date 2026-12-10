# InstantQuote — Phase 3.8.1 Implementation Addendum

**Revision:** 1.0 | **Date:** 30 November 2026 | **Authorization:** founder requested immediate five-industry expansion before 3.9 | **Technical status:** not verified / not implemented by this document | **New stage requirements:** 50 | **Previously agreed search requirements carried forward:** 6

## 1. Purpose, precedence and execution

This is a small, standalone delta to `InstantQuote_Phase_3_Implementation_Addendum.md` Revision 1.0 (598 entries). It adds stage 3.8.1 between 3.8 and 3.9. Source: that document's sections 1–9, Appendix A, stage 3.15/3.16, and the founder's subsequent discussion about missing customer segments, premium visual design, visibility defects and intelligent search. The founder has authorized five new industries, their full applicable product functionality and templates now, rather than waiting for Founder Studio. All original 598 requirements and IDs remain intact except the explicitly superseded numerical catalogue targets. No need to rewrite the original file or regenerate a knowledge pack.

- Read AGENTS.md, current STATUS.md and this delta once. Consult only relevant existing Phase 3 sections if necessary. Inspect the actual current branch and changed paths; preserve existing user work. Use the authorized `milestone-2/foundation` branch if still current; do not switch/reset automatically. Reuse current implementation and evidence rather than another whole-repo audit.
- Preserve the original 30 industries, 60 official templates, stable IDs, approved visual work, visibility fix, customer overrides, existing drafts/published versions, issued quotes, permissions and commercial policy. If original final 15 designs are still incomplete, report separately and do not misrepresent completion; do not silently regenerate them as part of this stage.
- Expand through the existing industry registry, pricing capability registry, configuration schema, entitlement resolver, builder, shared renderer and current persistence/services. No industry-specific app, separate pricing engine, new data silo, paid service or mandatory external API. Only additive migration if genuinely needed, consistent with repository conventions and safe in authorized non-production environment.
- Implement the new industries and all ten templates end-to-end: onboarding, defaults, catalogue, sample, preview, editing, authorized publication and applicable enquiry/quote data flow. Reuse existing workflows; full embedding (Phase 4), private template library (3.9), future library/preview/studio/publishing improvements (3.10–3.15) remain in their original stages. Provide configuration compatibility and coverage in those stages, not early duplicate implementation.
- Finish five industry pairs in small checkpoints (recommended two or three industries per commit if practical); do not require founder approval between pairs. Push reviewed completed work to the authorized branch, update the existing STATUS.md only, stop at 3.8.1 boundary. No production deployment, paid activation, destructive reset, new documentation or broad regression.
- Unlike artwork-only batches, this stage adds monetary and conditional functionality. Run focused independent pricing fixtures, validation, affected-path entitlement/security checks, and a lightweight actual browser verification of all ten gallery cards and sample/preview paths. Reuse existing tests; no unrelated suites. Full cross-device/accessibility/performance/integrated regression remains 3.16. Never mark skipped or failed checks as pass.

### 1.1 Explicit scope delta

| Existing baseline | New target | Effect |
|---|---|---|
| 30 industry segments | 35 | Add exactly five stable industry records. |
| 60 official templates | 70 | Add exactly ten stable templates (two per new industry); original IDs untouched. |
| 20 Free / 10 Starter / 30 Growth | Proposed 25 Free / 10 Starter / 35 Growth | One essential Free and one advanced Growth template per new segment; preview all. Subject to existing authoritative entitlement policy; not a global access-policy change. |
| PC01–32 launch capabilities | PC01–32 | Reuse existing capabilities, no PC33–40 activation. |
| 3.8 → 3.9 | 3.8 → 3.8.1 → 3.9 | Intelligent search UI remains 3.9; new metadata now. |
| 598 requirements | 648 including 3.8.1; 654 including six agreed search entries | 50 new stage IDs and 6 search IDs; counts are requirement labels, not implementation estimates. |

Update numerical acceptance targets wherever applicable in subsequent execution (including F36, F38, F315 and F316 catalogue/fixture coverage); do not impose a hardcoded maximum of 70. F38-44's previous launch target of 60 is superseded by founder-approved expansion to 70. Original template tiers and all existing seat/form/quote/library limits remain unchanged. Exact per-industry Free capability split, Agency commercial terms, Europe country activation and unresolved downgrade policy remain as in parent addendum. If a proposed new tier conflicts with authoritative policy, preserve policy, allow safe sample, report the decision needed; never bypass server access checks. New IDs below are proposed canonical slugs/traceability, map to repository convention if collision and retain stable references thereafter.

## 2. Functional and technical acceptance register

| ID | Requirement / acceptance condition |
|---|---|
| F381-01 | Add five stable industry configurations (junk removal, HVAC, plumbing, electrical, roofing) to the shared registry and existing industry selection/onboarding; preserve previous records. |
| F381-02 | Add ten complete official templates with stable IDs, title, description, industry/category, version, minimum tier, release state, relevant sample configuration, and theme/asset references; use section 3. |
| F381-03 | Use proposed Free entry and Growth advanced tiers subject to current authoritative capability policy; server-enforce publication and usage, allow safe public preview, never expand global Free access silently. |
| F381-04 | Provide immediately usable editable industry default services, sample selling rates, packages, units, fields, add-ons, conditional rules, outcome and layout for each new segment. |
| F381-05 | Integrate defaults into current industry quick-start, scratch setup and template application; no separate wizard or mandatory configuration before sample. |
| F381-06 | Expose industry-specific essential pricing options through simple business language; progressively suggest one or two additional eligible options, searchable under existing library behavior. |
| F381-07 | Allow business owner to add/edit/duplicate/disable/re-enable/remove/reset eligible services and rules; preserve dependency validation and prior data; support custom names. |
| F381-08 | Allow supported pricing mode changes (exact/range/manual) and editable rates, service inclusions/exclusions, scope, quantities, thresholds, discounts and charges; never force an unsuitable firm quote. |
| F381-09 | Compose PC01–32 using common engine and schema; no arbitrary formulas, new algorithms, hardcoded segment engines or future capability activation. |
| F381-10 | Use predefined conditions available to all eligible plans; advanced custom WHEN–THEN authoring remains Agency/founder only, with existing MFA/role controls. |
| F381-11 | Exclude hidden, disabled and inapplicable inputs from charges, required validation and submitted answers; prevent duplicate charges and reject invalid references/cycles. |
| F381-12 | Junk removal basic: preset load sizes or item-based selling prices, accessible pickup, optional permitted items/add-ons, explicit pricing basis, minimum/service charge if configured. |
| F381-13 | Junk removal advanced: bounded item groups, quantity, load size, disposal/handling options, labour, site access and review fallback; no duplicate included items or mandatory volume computation. |
| F381-14 | HVAC basic: unit type/count, service package, maintenance/cleaning, add-ons and frequency where eligible, with fault/inspection fallback. |
| F381-15 | HVAC advanced: equipment selection/capacity category, units, labour, installation complexity, replacement/removal and optional materials, range/manual if assessment needed. |
| F381-16 | Plumbing basic: known standard services (e.g., drain clearing, fixture replacement, service visit), quantities, add-ons, clear call-out inclusion/exclusion and manual unknown-fault path. |
| F381-17 | Plumbing advanced: installation scope, fixture quantities, materials/pipe length where supported, labour, removal and access; manual/range for uncertain faults/hidden conditions. |
| F381-18 | Electrical basic: predefined routine service/fixture options, quantity, service visit and access; unspecified or hazardous work routes to review, never a safety diagnosis. |
| F381-19 | Electrical advanced: fixture/circuit scope categories, quantity, labour, materials, access, installation/removal, range/manual where inspection needed; no compliance certification. |
| F381-20 | Roofing basic: enquiry with roof type, problem category, approximate area optional, access/storeys, urgency and inspection request; unknown scope yields manual review not zero or fabricated total. |
| F381-21 | Roofing advanced: measured area, material grade, removal/disposal, labour/access, optional extras and verified scope; indicative range/manual when measurements or conditions are uncertain. |
| F381-22 | Use consistent, bounded, typed inputs and explicit units; validate numeric increments, min/max, unknown option, duplicate selection, invalid/negative/overflow values in browser and server. |
| F381-23 | Use existing PC14 range semantics or PC19 manual review for unknown work; disclose assumptions, non-binding status and applicable scope exclusions. Do not turn ranges into firm quotes automatically. |
| F381-24 | Use only supported measurement/distance inputs; regional unit/currency changes preserve meaning via explicit conversion or reviewed new rates; no route estimation, sensor or equipment sizing calculator. |
| F381-25 | Apply shared calculation ordering, rounding, itemized selling prices, mandatory/optional charges, tax and indicative deposit contract; independent expected fixtures in section 3; no payment collection. |
| F381-26 | Where using cost-plus/margin/materials, project only authorized selling amounts; private cost/rules/markup and diagnostics never leak via client config, public API, embed, PDF/email or logs. |
| F381-27 | Use existing regional defaults for enabled markets: local currency, units, labels, address, phone, date/time, timezone and editable tax terminology/rates; no invented market prices or compliance claims. |
| F381-28 | Use editable synthetic sample rates and no actual tax assumption by default; require existing actual-rate review before first live publication. Keep per-unit and package units unambiguous. |
| F381-29 | Collect only necessary enquiry/contact/service details with existing validation, privacy/consent and contact method; preferred visit date is request only, not booked appointment. |
| F381-30 | Add clear segment-specific CTA, outcome copy, inclusions, limitations, terms and confirmation; do not imply inspection, dispatch, emergency response, fixed final price or licensed certification. |
| F381-31 | Create ten visually distinct high-end professional themes tailored to actual industry; no wedding-template benchmark, random artwork, uniform recolor or banner-only output. |
| F381-32 | Use shared accessible responsive renderer with segment-appropriate step flow, service cards, price summary and contact; elegant typography, spacing, contrast and touch targets. |
| F381-33 | Use original AI-generated artwork for new imagery with recorded provenance; optimize format/size and avoid repeated generation; retain required third-party software notices centrally. |
| F381-34 | Connect correct artwork, theme, template ID, catalogue card, sample, preview and builder renderer using the fixed existing visibility mechanism; verify no placeholder on a completed template. |
| F381-35 | Ensure all ten appear correctly in applicable public/authenticated gallery, industry/tier filters, onboarding and existing exact/partial search; no fake availability when configuration is incomplete. |
| F381-36 | Provide bounded per-industry/template search metadata (names, synonyms, services, related segments, common regional variants); stable IDs; use section 5 for the 3.9 search contract. |
| F381-37 | Provide anonymous complete SAMPLE without signup/payment for every new template, including Growth; no genuine quote, enquiry, email, analytics or usage consumption from sample. |
| F381-38 | Preserve valid anonymous configuration through existing signup/transfer path; validate destination workspace, role, current tier and limits; never allow cross-tenant sample transfer. |
| F381-39 | Support existing eligible customization of branding, themes, sections, fields, service rates, terms and CTA; appearance-only switch preserves compatible pricing; full replacement requires preview/confirmation. |
| F381-40 | Copy official configuration into independent workspace drafts with stable/remapped references; official updates must not overwrite customer edits, live configurations or issued quote history. |
| F381-41 | Integrate with current authorized save/publish and public estimate/enquiry/quote workflow; reuse server-side validation and recomputation from trusted published version; reject spoofed price/plan/tenant/stale version. |
| F381-42 | Enforce tenant/role isolation, plan/capability access and existing allowances at protected boundaries; no direct API bypass, customer-facing private metadata or live commercial activation. |
| F381-43 | Keep new configurations versioned, portable and compatible with planned 3.9–3.15 reusable templates, services/packages, preview, testing, autosave, publishing and Founder Studio; no special-case code for those future stages. |
| F381-44 | Keep data/config and calculation lightweight; no per-keystroke network/AI calls or paid API; use existing performance targets and avoid adding image-heavy blocking loads. |
| F381-45 | Add independent expected pricing fixtures for all ten templates and selected combinations/edge cases; compare actual local and authoritative server results, including range/manual/hidden field paths. |
| F381-46 | Run focused cross-plan and two-tenant authorization checks, invalid/tampered input, old issued quote compatibility and confidential pricing exposure checks on affected paths; reuse existing evidence. |
| F381-47 | Verify actual gallery cards, sample and preview for each new template at narrow mobile and desktop sizes; check actual loaded assets and correct quote journey, not code presence alone. |
| F381-48 | Exercise each new industry onboarding/default path and editable regional presets across the five enabled markets plus synthetic Europe where not approved; verify currency/units/labels and no silent FX/tax. |
| F381-49 | Update existing STATUS.md with actual counts of valid configured, rendered and verified templates, requirement group status, checks and blockers, including original 60 outstanding review if any; carry all 70 into 3.16. |
| F381-50 | Commit/push scoped completed work on authorized branch, report checkpoint and exact unverified/deferred items, stop before 3.9; no automatic founder sign-off or production release. |

## 3. Industry and template specification

All sample values below are **fictional USD, no-tax test fixtures**, not market rates, local rate recommendations or actual service quotations. Existing supported semantics prevail. Values in other enabled markets are independently configured synthetic rates or explicitly reviewed owner values, not USD relabeling or automatic FX. Optional features are eligible suggestions; only use confirmed capabilities for the respective tier. If an advanced capability is not authorized in the proposed Free template, use a simpler supported equivalent and retain premium preview; report any policy conflict. Every template must include a complete sample, actual fields/conditions, editable pricing, correct renderer, contact/terms/privacy/CTA and independent fixture. For range cases, use the existing approved PC14 behavior; if calculated range endpoints are unsupported, use a configured scope-specific range or manual fallback rather than implement an unapproved algorithm.

### 3.1 Junk removal / rubbish clearance — JUNK

**Audience:** residential and commercial clearance firms, furniture/appliance removal and cleanouts. **Search metadata:** junk removal, rubbish removal, waste clearance, trash haul, furniture disposal, house clearance, office clearance, bulky waste, garage cleanout, haul away. Related: moving, commercial cleaning (not equivalent services).

| Template | TPL-JUNK-001 — Household junk removal (Free, proposed) | TPL-JUNK-002 — Commercial junk removal (Growth, proposed) |
|---|---|---|
| Services | Single bulky item, quarter/half/full load presets, permitted appliance/furniture add-on | Office clearance, furniture/equipment removal, permitted waste categories, labour/access, optional disposal fee |
| Fields and flow | Choose load OR item method; select size/count; permitted item types; pickup accessibility; location/contact | Choose scope; bounded item groups and quantities; handling/disposal options; labour hours; site access, estimated size, contact |
| Pricing | PC01/02/05/06/07/11/12/19, as entitled; mutually exclusive base modes | PC02/03/06/07/11/12/24/28/29/32 as applicable; explicit fee scope, no duplicate included items |
| Outcome | Exact for known allowed standard load; manual for unknown or unsupported waste | Exact for fully specified eligible itemized job; otherwise range/manual |
| Theme | Refined urban utility: cream/forest/ink, visual load-size cards, clean pickup summary | Industrial editorial: charcoal, muted amber, warehouse/office clearance imagery, structured scope and cost summary |
| CTA | Get my removal estimate | Request a clearance estimate |
| Fixture | Half-load $160 + permitted optional item $35 = **$195**; selecting item-only mode clears load charge; no add-on = $160 | 4 desks × $30 + 2 permitted cabinets × $45 + 2 labour hours × $50 + one $40 disposal fee = **$350**; zero groups and unsupported waste cannot silently produce $0 |

**Special conditions:** do not solicit hazardous waste handling instructions or imply acceptance of chemicals, asbestos, batteries or other restricted items; unsupported items go to business review or unavailable. Load categories are named presets, not an automatic cubic-volume calculation. If item price already includes handling/disposal, hide or exclude duplicate fee. No dispatch or waste-tracking functionality.

### 3.2 HVAC / air conditioning and heating — HVAC

**Audience:** AC servicing, heat-pump and heating/cooling contractors. **Search metadata:** HVAC, aircon, air conditioning, AC service, AC repair, air conditioner, heating and cooling, heat pump, furnace, split AC, ducted AC, ventilation, maintenance. Related: electrical, plumbing, handyman; recommend only on meaningful service overlap.

| Template | TPL-HVAC-001 — AC servicing estimate (Free, proposed) | TPL-HVAC-002 — HVAC installation estimate (Growth, proposed) |
|---|---|---|
| Services | Routine unit service, cleaning, filter add-on; inspection/service visit | Replacement or new install, equipment category, install labour, removal, optional accessories/maintenance |
| Fields and flow | Choose unit type and service; count; optional filter; known condition vs unknown fault; requested date/location/contact | System category, owner-defined capacity category, count, install/replacement, site/access, existing infrastructure, accessories, contact |
| Pricing | PC01/02/05/06/12/19, eligible frequency PC23 optional | PC02/05/06/07/12/14/19/24/27/29/32 where supported; labour/materials or package, not both for same inclusion |
| Outcome | Exact routine service; uncertain fault manual | Indicative range or manual by default for site-dependent installations; fully scoped example exact if explicitly selected |
| Theme | Premium airy technical: frost/blue/ink, service cards, calm equipment imagery | Architectural technical: deep navy/steel, system selection panels, clear inclusions and estimate summary |
| CTA | Get my AC service estimate | Request an installation estimate |
| Fixture | 2 units × $80 + 2 filters × $15 = **$190**; filter off = $160; unknown fault -> manual, no final total | Fully scoped sample: 2 equipment units × $900 + 2 installs × $250 + $100 removal once = **$2,400**; configured alternative range $2,200–$2,800; unknown site -> manual |

**Special conditions:** filter quantity may follow unit count only when selected and supported; prevent duplicates for bundled filters. Capacity is an editable category selected from business-provided options, not a calculated cooling-load/sizing recommendation. No refrigerant handling guidance, fault diagnosis, energy saving promises or guaranteed performance. Urgent requests do not promise dispatch.

### 3.3 Plumbing — PLUMB

**Audience:** independent plumbers, maintenance and fixture installation firms. **Search metadata:** plumber, plumbing, pipe repair, drain cleaning, blocked drain, tap repair, faucet, toilet, sink installation, water heater, leak repair. Related: handyman and HVAC only for overlapping services.

| Template | TPL-PLUMB-001 — Plumbing service estimate (Free, proposed) | TPL-PLUMB-002 — Plumbing installation estimate (Growth, proposed) |
|---|---|---|
| Services | Known routine drain/fixture services, visit fee only if not included, optional known add-ons | Fixture installation/replacement, eligible pipe length/material selections, labour, removal and disposal |
| Fields and flow | Known task type, fixture count, issue known/unknown, service address, contact | Scope and fixture group, quantity, supplied-by-business/customer, material category, entered length, labour, accessibility, contact |
| Pricing | PC01/02/05/06/07/12/19 | PC02/03/06/07/12/14/19/28/29/31/32; explicit labour/material inclusions |
| Outcome | Exact known routine scope, manual unknown fault | Range/manual for unknown site, exact for validated standard scope if configured |
| Theme | Trustworthy refined blue/white, fixture/service cards and transparent fee summary | Contemporary architectural teal/slate, structured installation choices, materials and labour summary |
| CTA | Get my plumbing service estimate | Request a plumbing installation estimate |
| Fixture | 2 routine fixtures × $70 + nonincluded $35 visit = **$175**; included visit = $140; unspecified leak -> manual | 2 fixtures × $120 + 3 labour hours × $60 + $30 nonincluded removal = **$450**; if customer provides fixtures, price = $210; uncertain scope -> manual |

**Special conditions:** distinguish material supplied by business from customer-supplied; no charge for nonprovided item. Urgent leaks/unknown conditions routed to review; no emergency-service guarantees or safety/repair instructions. No implicit gas work, regulatory certification or automatic fault detection.

### 3.4 Electrical services — ELEC

**Audience:** electrical contractors, routine fixture/fitting installers and property-maintenance providers. **Search metadata:** electrician, electrical contractor, electrical installation, lighting installation, light fitting, socket, outlet, switch, wiring, rewiring, circuit, electrical repair. Related: handyman, HVAC when applicable.

| Template | TPL-ELEC-001 — Electrical service estimate (Free, proposed) | TPL-ELEC-002 — Electrical installation estimate (Growth, proposed) |
|---|---|---|
| Services | Known lighting/fixture fitting, standard service visit, optional extras | Multi-fixture installation, supported circuit scope categories, labour, materials, access/removal |
| Fields and flow | Select routine task and count; supply/access; known/unknown fault; location/contact | Installation scope, repeatable fixtures, item quantity, labour, material supplier, access, existing system, contact |
| Pricing | PC01/02/05/06/07/12/19 | PC02/03/06/07/12/14/19/27/28/29/32 as supported; no duplicated package inclusions |
| Outcome | Exact standard service; faults/unknown/hazardous work manual | Range/manual by default for complex work; exact validated standard package if configured |
| Theme | Crisp graphite/electric blue, strong contrast, functional service cards | Premium technical slate/copper, architectural lighting imagery, structured project scope and itemization |
| CTA | Get my electrical service estimate | Request an electrical installation estimate |
| Fixture | 3 known fittings × $45 + $25 nonincluded visit = **$160**; visit included = $135; unknown fault -> manual | 6 fixtures × $40 + 4 labour hours × $75 + $60 nonincluded material allowance = **$600**; no extra materials = $540; unknown system -> manual |

**Special conditions:** no electrical safety assessment, live-work instructions, circuit load calculations, code-compliance guarantee or implied authorization to perform regulated work. Collect high-level scope only. Manual review is not a priced zero-value quotation.

### 3.5 Roofing — ROOF

**Audience:** roof repair and replacement contractors. **Search metadata:** roofing, roofer, roof repair, roof leak, roof replacement, re-roof, roof tiles, shingle, metal roof, flat roof. Related: exterior washing or gutter cleaning only when actual services overlap; never treat washing as roof repair.

| Template | TPL-ROOF-001 — Roof repair enquiry (Free, proposed) | TPL-ROOF-002 — Roof replacement estimate (Growth, proposed) |
|---|---|---|
| Services | Repair scope enquiry, inspection request, optional clearly described owner-configured inspection fee | Measured roof replacement, material tiers, tear-off/disposal, access adjustments, optional extras |
| Fields and flow | Roof type, observed issue category, approximate size optional, storeys/access, urgency, location/contact | Owner/customer-entered measured roof area, unit, material grade, removal selection, access, known/unknown condition, contact |
| Pricing | PC19 default; optional PC01/05 only for explicitly separate inspection quote if entitled | PC04/06/07/12/14/19/27/29/31/32 as applicable; area price plus nonincluded removal, no automatic slope/roof sizing |
| Outcome | Manual repair estimate, no invented repair total; if optional inspection configured, show only separate inspection price | Indicative range or manual by default; exact itemized sample only for validated measured scope |
| Theme | Premium contractor exterior: stone/charcoal/terracotta, repair enquiry and trustworthy inspection flow | Architectural editorial: slate/sand, material cards, roof imagery, clear measurements and range summary |
| CTA | Request a roof repair estimate | Get a roof replacement estimate |
| Fixture | Unknown leak/repair scope -> **manual / no repair total**; if configured separate inspection $75, show $75 inspection only, not repair price or booked visit | Validated exact sample: 1,000 sq ft × $4 + 1,000 sq ft × $1 removal + $200 nonincluded disposal = **$5,200**; removal/disposal off = $4,000; configured alternative range $4,800–$5,800; unknown area -> manual |

**Special conditions:** no roof area inferred from building floor area, satellite imagery, pitch or photos. Do not require end customers to climb roofs or measure inaccessible areas. If a customer does not know area or condition, allow review without price. No structural/waterproofing guarantees or inspection certification. Use plain scope descriptions and safe contact flow.

## 4. Shared regional, UX and data requirements

### 4.1 Market defaults (inherit existing approved configuration)

| Market | Currency | Tax label suggestion | Unit / wording examples |
|---|---|---|---|
| USA | USD | Sales Tax | sq ft, ft, lb; junk removal, faucet, outlet, AC/HVAC |
| UK | GBP | VAT | m²/metres or explicit supported imperial; rubbish clearance, tap, socket, heating |
| Australia | AUD | GST | metric; rubbish removal, aircon, electrician |
| India | INR | GST | metric or supported local preference; AC servicing, electrician, plumber |
| UAE | AED | VAT | metric; AC maintenance, plumbing, electrical maintenance |
| Europe | approved country's currency | VAT/local term | metric and localized terms; activate only approved country configuration |

These are suggestions, not actual tax rates, price benchmarks or legal compliance assurances. Use existing address, locale, phone, postal and IANA timezone controls. Real-rate review before publication, editable tax and units, correct formatting/precision, no automatic FX, no country activation beyond parent addendum. Multiple taxes and rounding follow shared approved contract. Use owner-defined service descriptions, consent and terms; legal/licensing suitability for real services is business responsibility. No location tracking, photo/file upload expansion, diagnosis, route API, CRM, booking, dispatch, inventory, payment or field-service workflow introduced.

### 4.2 Premium design and visibility checklist

- Each of the ten new designs has its own business-specific art direction, not a wedding design benchmark or a palette swap. Use professional original AI artwork relevant to actual service and distinct service cards/steps where useful. Avoid claims, labels or logos embedded in generated artwork. No banner-only template.
- Use shared accessible design system, readable text, strong hierarchy, spacing, coherent field grouping, helpful live price/estimate state, touch/keyboard support, no unrelated decorations or generic filler. Both proposed Free and Growth templates receive premium visual quality.
- Existing gallery visibility problem must not recur: register the template, reference correct local assets, ensure actual served asset loads, connect same configuration to public/authenticated gallery, anonymous sample, preview and editor. No stale cache/incorrect mapping counted as done. Preserve existing fix. Do not regenerate existing approved art. Keep optimized asset provenance and existing required legal notices; no assumption that AI imagery changes software license obligations.
- All applicable capabilities available from existing builder and owner settings, not static card screenshots. Include customer journey, valid inputs, conditional steps, amount/outcome summary, privacy/contact/CTA and sample confirmation. No live issuance from anonymous sample. Keep mobile 320px+ target and parent addendum performance/accessibility targets; full actual device verification later.

## 5. Intelligent search — metadata in 3.8.1, functional enhancement in 3.9

Previously agreed six search requirements are recorded here to avoid rewriting the full Phase 3 document. Do not count them as implemented in 3.8.1. Add normalized names, service tags, aliases and meaningful related IDs for the ten new templates now; extend the same metadata schema to existing records where necessary for compatibility, but do not redo the catalogue artwork or implement the full new search/ranking UI before 3.9. Search metadata should be version-compatible and usable by planned Founder Studio in 3.15. The new industries must be discoverable by current gallery filters and existing keyword search in this stage.

| ID | Requirement for 3.9 (except metadata now) |
|---|---|
| F38-45 | Shared lightweight intelligent search over official catalogue; normalized case, punctuation/spacing, exact then partial title/service/industry matches; preserve active filters or explain alternatives. |
| F38-46 | Industry/service synonyms and regional variants, not merely exact names; include housekeeping, marriage, logistics, packers and movers, aircon, rubbish removal, plumber, electrician and roof repair. |
| F38-47 | Bounded typo tolerance, e.g. photograpy or electrictian; short/ambiguous terms require conservative thresholds; stable ranking, no paid AI or embeddings. |
| F38-48 | When no exact match, rank genuinely related templates with a clear “No exact matches — related templates” label; do not present similar but unsuitable services as exact results; maintain entitlement labels and preview access. |
| F38-49 | If no credible relation, honest empty state with browse all, clear filters and start custom form actions; never random recommendations. Keep search responsive and avoid per-keystroke backend calls. |
| F38-50 | Configurable search metadata in existing registry; Founder Studio editing in 3.15, no second admin UI now. Private template search may reuse matching helpers in 3.9 only within authorized tenant scope; no cross-workspace leak. |

Expected 3.9 examples: `rubbish removal` -> Junk removal; `aircon` -> HVAC; `faucet` -> Plumbing; `electrictian` -> Electrical; `shingle` -> Roofing; `logistics` -> Courier; `housekeeping` -> Cleaning; `marriage` -> relevant wedding photography/catering/event templates. `dentistry` should return no closely related result unless actual coverage exists. No search analytics implementation required now; privacy-conscious aggregated demand analysis can be considered separately.

## 6. Verification, completion and handoff

Use existing test harness and minimal affected-path checks, not a full repository audit. Independent expected values in section 3 must be encoded or checked against actual implementation; do not generate expected results from the same engine under test. Where actual range calculation is not supported, verify configured endpoints or manual outcome, not a made-up result. Test hidden options, inclusions, quantity boundaries, known/unknown scope, invalid inputs, applicable taxes and rounding, version preservation, tampered totals and correct server recomputation. Reuse existing policy/test helpers with synthetic Free, Starter, Growth, Agency, founder and two independent workspaces as relevant. Exercise approved regional defaults and explicit overrides (five enabled market groups plus synthetic Europe if country activation pending). Check ten actual gallery cards, loaded art, preview and sample at representative narrow/mobile and desktop widths. Record actual browser/environment; do not claim native devices, WCAG certification or real-user targets from local emulation.

| Gate | Evidence required before reporting stage complete |
|---|---|
| Catalogue | 35 industry records / 70 official target templates; ten new valid configurations, no duplicates; original 60 preserved and their outstanding design review explicitly recorded. |
| Business functions | Five onboarding/default paths, ten actual usable samples, relevant fields/rates/conditions, eligible edit/save/publish path and appropriate outcomes; no placeholders. |
| Monetary integrity | All ten independent fixtures and relevant invalid/conditional cases checked, browser/server parity where applicable, real-rate review intact. |
| Authorization | Current plan/tier and role boundaries, cross-tenant protection, public/private cost exposure and old history protection checked on changed paths. |
| Design visibility | Each new card and corresponding theme/sample/preview visibly correct in running app; founder visual review still required. |
| Handoff | Concise STATUS.md, grouped F381 IDs with VERIFIED WORKING/PARTIAL/MISSING/UNVERIFIED/DEFERRED/BLOCKED, actual commands/results, commit/push, first unfinished item; 3.9 search IDs pending. |

No broad regression, repeated audits, additional reports or production deployment. Full Phase 3 integrated gate in 3.16 now covers 35 industries and all 70 templates, all 32 supported pricing capabilities, representative market/plan/tenant/device combinations and any original 3.8 unverified visual work. Do not approve incomplete functionality or silently ignore blocked entitlement decisions. Stop at 3.8.1 after reporting the actual state. If resources expire, resume at first unfinished industry/template pair; no regeneration of completed artwork or duplicate tests with valid evidence.

## 7. Author decisions and limitations

- Founder explicitly requested these five missing industries and immediate comprehensive implementation. The proposed template names, IDs, Free/Growth split, example rates, condition choices, art directions and focused verification policy are author recommendations for implementation, not independently approved commercial decisions or evidence of current code. Preserve authoritative repository policy; flag conflicting/pending allocations rather than silently grant new capabilities.
- Original Phase 3 addendum was inspected directly. No repository, live application, final 15 redesigns, test execution, production deployment, actual regional selling rates or current GitHub commit were verified by this author. The new file changes requirements only. The existing Phase 3 addendum is unchanged.
- This delta records 50 new F381 entries and six previously agreed F38 search entries: 598 + 50 + 6 = 654 unique requirement IDs across both files. Do not add six twice or imply equal development effort per requirement. Search implementation is deliberately scheduled alongside 3.9; founder-managed editing remains 3.15.
