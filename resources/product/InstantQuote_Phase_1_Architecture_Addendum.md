# InstantQuote | Phase 1 Architecture & Implementation Addendum

**Baseline:** InstantQuote_Master_Knowledge_v2.2.md • **Addendum:** Phase 1 / 28 November 2026
**Status:** Founder accepted discussions 1.1–1.7; Phase 1.8 initial commercial configuration decisions P1.8-C01/C02 added on 28 November 2026; final consolidation for review. Planning decisions are not implementation verification or release authorization.

## 0. Authority and efficient agent usage

This is the single Phase 1 delta to the existing v2.2 knowledge pack, not a replacement for the Phase 0 requirements. Retain M01–M20, Mxx-Rxx, F01–F40 and N01–N10 identifiers, PESR-001–016 and their detailed requirements and acceptance criteria. PESR-017 remains deferred. Only explicit later decisions supersede earlier requirements. Proposed physical designs, prices, limits and estimates are not verified commitments. In case of ambiguity, record the gap; never silently drop scope. Do not duplicate the backlog, recreate a master pack or repeatedly process all documents. Use this addendum and the relevant v2.2 section only when applicable to the task. AGENTS.md governs permanent agent rules; STATUS.md describes actual code progress; GitHub is source of truth for committed implementation. Preserve existing working functions, tests and data. No automatic deployment, paid service activation or destructive operations. No wholesale schema/code rewrite. This file does not grant production authorization.

Scope: 20 modules; 74 proposed screen groups (not necessarily URLs); extensible pricing library PC01–40 (32 intended launch capabilities subject to feasibility/validation, 7 P1 and 1 P2); 60 validated templates target (20 free/40 premium) across 25+ industries, not hard industry restrictions; all eight AUTH requirements; 16 active PESR categories. Quality takes precedence over count. V2.2 original requirements remain binding; this document adds or clarifies them. The source is searchable but raw byte materialization was unavailable. Full individual requirement-level reconciliation, live schema and repository verification remain open; do not claim exhaustive traceability or sign-off from this document alone.

## 1. Phase 1.1 — Development direction

- AUTH01 email/password; AUTH02 real email verification; AUTH03 email OTP; AUTH04 Google sign-in; AUTH05 mobile/SMS OTP; AUTH06 password recovery; AUTH07 secure sessions; AUTH08 login abuse and rate limiting. All are approved pre-launch requirements. Mailpit local testing; activate real providers before launch, and before real beta data where needed. Provider selection, identity linking, supported SMS destinations and costs need verification. No insecure account merge or duplicate identities.
- Parallel planning and development approved. Keep STATUS.md aligned with approved changes only where remaining dependencies change. Preserve completed work, verify rather than restart; flag critical architectural/security gaps immediately. Core app before native platform plugins; hosted link, universal inline embed, popup and diagnostics designed early. WordPress first native connector P0, others based on demand and existing priorities; no guaranteed marketplace approval. Avoid proprietary assumptions about platform support.
- AP01 modular monolith; AP02 configuration-driven; AP03 shared design system; AP04 secure multi-tenant; AP05 replaceable providers; AP06 shared pricing engine; AP07 backward compatibility; AP08 lightweight widgets; AP09 automated operations; AP10 incremental scaling; AP11 self-service customization; AP12 professional naming.
- Naming: React components PascalCase; functions/variables camelCase; feature directories kebab-case where consistent with repo; plural snake_case tables, snake_case columns; resource-oriented API routes; descriptive test names, conventional commits. Follow current migration conventions. Do not churn existing names merely for style. Domain terms: Template = reusable starting config; Quote Form = reusable business-specific questionnaire; Draft = editable unpublished config; Published Version = immutable active config; Estimate = indicative price; Quotation = formally issued proposal; Enquiry = request; Lead = tracked sales opportunity; Widget = embedded/popup form; Workspace = business account.
- Priority: independent server recomputation, isolated data, immutable quotation pricing, duplicate prevention, private PII, lightweight embed and compatible versions. Do not repeatedly audit, duplicate docs, rebuild working features, or compromise UX/QA to save agent usage.

## 2. Phase 1.2A — Customer experience and product flows

### Universal UX and functionality
UX01 nontechnical usability; UX02 professional design; UX03 minimum steps; UX04 progressive disclosure and simple navigation; UX05 live preview; UX06 responsive desktop/tablet/mobile; UX07 autosave and recovery; UX08 actionable errors; UX09 self-service assistance; UX10 consistent quality across industries; UX11 transparent limits and pricing; UX12 accessibility. These apply throughout the app.

FD01 clear primary action; FD02 avoid repeated data entry; FD03 preserve unfinished work; FD04 meaningful loading/empty/success/error states; FD05 disclose entitlement before effort; FD06 enforce roles/entitlements server-side; FD07 keyboard and responsive layouts; FD08 safe recovery; FD09 contextual help; FD10 truthful metrics/results; FD11 confirm destructive actions; FD12 reuse components and workflows. Also handle offline, stale version, expired session, permission, usage limit and maintenance states. No arbitrary HTML, CSS or scripts from customers. Templates may look very different through supported configuration, not bespoke forks. Free templates equal premium visual quality; premium value is advanced capabilities and entitlements, not degraded free design.

### Journeys (approved)
1. Prospect discovers via organic search/WordPress/referral, browses industry pages/free tools/templates/demos without signup. Can customize template or start blank and generate watermarked sample quote/PDF before registration. Temporary browser-only non-PII draft, proposed seven-day expiry; no official references, acceptance links, sending, live publication or real lead capture anonymously. Watermark is a deterrent, not tamper-proof. After authentication validate entitlement and import into authorized workspace idempotently, resume exact activity. Inform visitor about expiry/local-device limitations. Use synthetic customer data for anonymous previews. Rate-limit costly PDF work; avoid server storage of anonymous drafts where practical.
2. Business onboarding adapts to goal: manual quote for an existing customer, embed on website, share hosted form, or explore. Skip/resume nonessential setup; don't force website form setup for manual quotations. Dashboard adapts to activation stage, displays actual views/enquiries/quotes/conversion and owner-reported won value (not collected revenue). Quick actions, relevant help and guided onboarding.
3. Registered owner chooses official free/premium template or blank, edits logo/colours/fonts/cover/layout/questions/price/conditions/contact options, tests, previews, publishes, integrates. My Templates: save/duplicate/reuse private workspace configuration with history; respect premium feature entitlement. No public user marketplace initially. Preview/customize/save premium draft before subscription, disclose restrictions early; publishing gated by plan.
4. End customer opens hosted link, iframe or popup; enters requirements; gets exact estimate, range or manual request; provides necessary contact info; submits; confirmation only after persisted. No account, no ads, business's brand primary, no guaranteed booking or actual deposit collection. Business captures existing website/social/referral traffic; product does not supply leads or guarantee demand.
5. Business handles existing phone/email/WhatsApp enquiries manually without public form. Manual quote uses saved services or custom line items, taxes/discount/validity/terms. Enquiry-to-quote prefills known details. Generate PDF and secure online link; independent formal quote identity. Configurable opt-in automatic issuance only for exact validated price and satisfied owner-defined conditions, terms and entitlement. Range/manual cases require review. No fabricated price or booking availability.
6. Customer accepts/declines/requests changes or contacts business via configured call, WhatsApp and email links. Lightweight revision request not full messaging platform. Business alone authorizes new prices; each reissue creates immutable revision and supersedes old action links. Acceptance ≠ booking confirmation ≠ won business ≠ payment received. Preserve independent lifecycles and notify relevant parties.
7. Integration: Publish → Choose platform → Copy/install → Verify → Complete; hosted link, inline, popup, QR; verify independently config loads, widget detected, lead persisted, notification status; label synthetic tests, unknown never success. Stable public ID across republishing, old active browser version must reconfirm updated price. Native plugins after core; test supported platform plans and actual compatibility.
8. Founder: separate MFA-protected admin; customer/support/financial/growth/usage/email/security/incident controls with actual metrics and audited authorization; no silent impersonation. Use existing provider dashboards where sufficient. Ad policy: at most one discreet eligible free-owner dashboard placement, no ads in paid accounts, customer-facing forms/quotes, signup, builder, emails. Public education/tool placements previously optional; disabled pending further explicit review. No private lead data to ad provider. Pilot with holdout, kill switch, stop if customer harm. Keep customer and founder interfaces separate.

Targets: understand product in 30s; registration form under 1m (delivery excluded); select template under 1m; basic branding under 2m; basic pricing under 3m; simple first publish under 5m overall; standard integration under 2m when website access available; price update under 1m; ≥80% novice users independently complete onboarding; no mandatory calls/coding, no horizontal overflow at 320px, no loss of confirmed saved work in recovery tests, WCAG 2.2 AA target. Targets not achieved claims. Reuse shared tokens, forms, dialogs, tables, cards, status/error components; palette examples are not mandated redesigns.

## 3. Phase 1.2B/C — Master screen inventory and functional acceptance

Stable screen IDs; each row is a screen group, tab, dialog, workflow or state, not a demand for a dedicated page. All groups represented for P0 scope; later individual features retain P1/P2. Common FD/UX/security criteria apply to every row. Screen-level API/role contracts need task-specific confirmation. Suggested owner navigation: Overview, Quote Forms, Templates, Enquiries, Quotations, Bookings, Automation, Analytics, Integrations, Settings, Subscription, Help & Support. Create new quick action. Account/branding/workspace/regional settings nested. Test usability; do not expose 74 items in sidebar.

| ID | Experience | Function and minimum acceptance | Modules |
|---|---|---|---|
| PUB01 | Homepage | Clear value, interactive demo, Create Quotation and Explore Templates; immediate anonymous use | M01–03 |
| PUB02 | Features | Actual available capabilities and examples; honest claims | M01 |
| PUB03 | Pricing | Monthly/annual, limits, comparison/FAQs; transparent | M01,M18 |
| PUB04 | Industries | Search/browse categories | M01,M02 |
| PUB05 | Industry details | Unique useful content, relevant demos and tools | M01–04 |
| PUB06 | Template marketplace | Free/premium search/filter/sort, accessible before registration | M02 |
| PUB07 | Template details | Interactive demo, customization, entitlement disclosed | M02 |
| PUB08 | Free quotation generator | Logo/sample info/line items/tax/discount, watermarked PDF, no account or live issuance | M03,M13 |
| PUB09 | Free tools directory | Discover functioning calculators | M03 |
| PUB10 | Individual tools | Quote, service pricing, margin, hourly, discount, break-even, industry tools, package builder, QR; shared logic, accurate | M03,M09,M12 |
| PUB11 | Integrations | Platform compatibility and actual guides, limitations | M01,M12 |
| PUB12 | Help centre | Searchable published help, contextual tutorials | M01,M19 |
| PUB13 | Contact us | Validated support/sales/feedback, spam protection | M01,M19 |
| PUB14 | Legal centre | Applicable terms/privacy/refund/cancellation/cookies/data-processing; versioned policies | M01,M20 |
| PUB15 | Public system status | Independent truthful service/incident state | M20 |
| AUTH-S01 | Registration | Name/email/password and supported methods, no duplicate identity | M05 |
| AUTH-S02 | Login | Password, Google, email and SMS OTP, secure session | M05 |
| AUTH-S03 | Email verification | Expiring verification, resend limits | M05 |
| AUTH-S04 | Email OTP | Secure verification and rate limits | M05 |
| AUTH-S05 | Mobile OTP | Country code/number/OTP, cost and abuse controls | M05 |
| AUTH-S06 | Forgot password | No account enumeration | M05 |
| AUTH-S07 | Reset password | Valid token, secure reset/session handling | M05 |
| AUTH-S08 | Draft recovery | Validated import/discard, idempotent, authorized workspace | M03,M05 |
| OWN01 | Onboarding | Objective-based guided/resumable/skip setup | M06 |
| OWN02 | Overview | Stage-aware actual metrics/recent activity, eligible ad slot only | M06,M17 |
| OWN03 | Business profile | Contact, locale, timezone, currency, units, tax defaults persist | M05 |
| OWN04 | Branding studio | Logo, cover, colours, typography, layout, preview; safe uploads | M07 |
| OWN05 | Quote Forms | List/create/filter/duplicate/edit/archive/unpublish; preserve history | M08,M10 |
| OWN06 | Template selection | Free/premium/blank, disclose gates | M02 |
| OWN07 | My Templates | Private create/save/duplicate/reuse, scoped access and versioning | M02,M08 |
| OWN08 | Universal form builder | Reorder/edit questions, design/conditions/contact/quote settings, autosave | M08,M07 |
| OWN09 | Pricing configuration | Industry defaults, add/remove/disable/configure capabilities, no code | M09 |
| OWN10 | Pricing testing studio | Expected/actual, breakdown, automatic fixtures, reject invalid publish | M10 |
| OWN11 | Preview studio | Responsive live preview, no live data side effects | M08,M10 |
| OWN12 | Publishing/version history | Atomic version, restore/unpublish, unchanged historical quotes | M10 |
| OWN13 | Integration centre | Link/iframe/popup/QR, instructions, truthful diagnostics | M12 |
| OWN14 | Enquiries | Search/filter/sort/manual create/export/status | M14 |
| OWN15 | Enquiry details | Contact/answers/estimate/notes/history, prefill quote | M14,M13 |
| OWN16 | Quotations | Filter/search and independent lifecycle | M13 |
| OWN17 | Create quotation | Manual/custom/catalogue line items, quantities/rates/tax/terms/validity | M13,M09 |
| OWN18 | Quotation details | PDF, secure link, acceptance, revision, negotiation history | M13 |
| OWN19 | Sales automation | Issuance settings, emails, schedules, follow-up stop conditions | M15,M13 |
| OWN20 | Booking requests | Preferred date/time, owner confirm/cancel; no live availability promise | M16 |
| OWN21 | Business analytics | Views/estimates/leads/acceptance/won value, date filters and timezones | M17 |
| OWN22 | Subscription and usage | Limits, history, invoices, plan changes, cancel without support; safe transition | M18 |
| OWN23 | Workspace management | Invitations, switch, roles/remove; protect last owner | M05,M20 |
| OWN24 | Account and security | Identity, recovery, data export/delete, privacy; reverify sensitive actions | M05,M20 |
| OWN25 | Help/support | Contextual knowledge, diagnostics, tickets/attachments/replies/feedback | M19 |
| CUS01 | Hosted form | Dynamic questions and estimate, no account | M11,M12 |
| CUS02 | Embedded form | Responsive isolated iframe, same engine | M11,M12 |
| CUS03 | Popup widget | Accessible open/close/focus, same form | M12 |
| CUS04 | Customer information | Necessary contact/preference/privacy, secure submit | M11,M14 |
| CUS05 | Estimate summary | Accurate breakdown and exact/range/manual mode; disclaimer | M09,M11 |
| CUS06 | Formal quotation | Snapshot, brand, terms, PDF and contact | M13 |
| CUS07 | Quotation response | Accept/decline/request revision/contact, secure actions | M13 |
| CUS08 | Confirmation | Truthful persisted result only | M11,M13 |
| CUS09 | Unavailable/expired | Safe explanation and fallback contact where allowed | M11,M13 |
| ADM01 | Founder overview | Actual reconciled accounts/MRR/costs/urgent incidents | M19 |
| ADM02 | Customer accounts | Search/filter plan/status/country, restricted | M19 |
| ADM03 | Account details | Scoped usage/billing/support, audited actions | M19 |
| ADM04 | Master template studio | No-code create/duplicate/categorize/industry pricing defaults | M19,M02,M09 |
| ADM05 | Template quality/publishing | Test/approve/version/publish/retire/restore | M19,M10 |
| ADM06 | Billing administration | Reconciliation/refunds/failures, verified events and audit | M18,M19 |
| ADM07 | Financial performance | Actual gross/net revenue, refunds/fees/expenses/margin, not projections | M19 |
| ADM08 | Growth analytics | Acquisition, activation, conversion, retention, churn, country/industry; capability adoption | M04,M17,M19 |
| ADM09 | Infrastructure usage/cost | Actual spend and budget alerts | M19,M20 |
| ADM10 | Email operations | Queue/sent/failed/bounce/suppression, safe retries | M15,M19 |
| ADM11 | Support administration | Tickets/category/severity/replies/feedback, privacy-safe | M19 |
| ADM12 | Knowledge base admin | Draft/edit/publish/archive articles without code | M19 |
| ADM13 | Advertising management | Free-dashboard pilot, holdout/impact/kill switch | M19 |
| ADM14 | System health | Actual app/DB/email/billing/widget availability | M20 |
| ADM15 | Backup and incidents | Backup and restore evidence, incident history and safe recovery | M20 |
| ADM16 | Security and audit | Privileged action events/alerts, restricted and redacted | M20 |
| ADM17 | Platform configuration | Markets, capabilities, entitlements, flags, emergency controls; legal policy versions/acceptance/privacy request management as compliance subview | M19,M20 |

The legal/compliance subview under ADM17 is a consolidation recommendation to ensure the existing Phase 0 founder compliance requirement is not omitted; no extra screen count assumed. Confirm navigation in implementation. Keep PUB15 status independently available when main application is down. PUB10 calculators may each have SEO route where useful; avoid duplicate/thin content. Field controls: short/long text, number, select, radio, multiselect, checkbox, date/time, email, phone, slider, postcode/location text, info sections. Required/default/bounds/order/conditional visibility/price links. Accessible drag/drop and keyboard reorder. Builder editor and preview split desktop, accessible separate views mobile. No mandatory technical steps.

Proposed role matrix (verify against implemented roles before any change): Owner/Manager/Member can view workspace, draft forms and quotes and manage enquiries within assigned scope. Owner/Manager edit business/branding, publish/restore, issue/revise, configure automation, export. Member views brand/business and drafts but cannot issue/publish/export. Owner alone manages invites/roles, billing and workspace deletion; Manager may view team. Final granularity pending existing permission reconciliation; never silently broaden. Last Owner protected. Founder separate privileged authorization, MFA, reauthentication/confirmation for high-risk actions, audit; no automatic access through workspace Owner role. Public tokens narrowly scoped.

### Commercial configuration — decision P1.8-C01 (28 November 2026)
Founder delegated plan limits to the advisor and suggested five free formal quotations. The following is the selected initial launch configuration for development and beta validation; it supersedes the conflicting v2.2 preview-only PDF/acceptance entitlement. It is not a promise of verified unit economics or final public terms. Review measured costs and customer adoption before commercial activation; change only by explicit decision.

| Entitlement | Free | Starter | Growth |
|---|---:|---:|---:|
| Monthly price (USD) | 0 | 9 | 19 |
| Annual price (USD) | 0 | 90 | 190 |
| Active published forms | 1 | 3 | 10 |
| Monthly public form views | 1,000 | 10,000 | 50,000 |
| Monthly enquiries | 30 | 300 | 2,000 |
| Monthly distinct formal quotations issued | 5 | 100 | 500 |
| Monthly business email sends | 60 | 600 | 4,000 |
| Active team members including owner | 1 | 3 | 10 |
| Business workspaces | 1 | 1 | 1 |
| Private reusable templates | 3 | 25 | 100 |
| Official template publishing | Free library | Free + standard premium | All eligible released templates |
| PDF and secure quotation acceptance | Yes | Yes | Yes |
| Hosted links, embed, popup and QR | Yes | Yes | Yes |
| Pricing capabilities | Essential | Extended | All released P0 |
| Automated sales follow-ups | No | Up to 2 reminders per quotation sequence | Up to 5 reminders per quotation sequence |
| Analytics | Basic | Standard | Advanced |
| Support | Standard | Standard | Priority |
| Third-party ads | Eligible free dashboard only, subject to approved pilot | None | None |

Pricing capability entitlement (PC IDs): Free = PC01–20 plus PC23, PC29, PC30, PC32 (24); Starter = Free plus PC21, PC22, PC24–26, PC31 (30); Growth = Starter plus PC27–28 (32). All plans may customize eligible rules regardless of industry, and preview premium templates/rules before upgrading. Gate actual usage/publishing server-side; disclose restrictions before configuration, preserve drafts and previous issued records. These are launch tiers, not commitments to automatically include all future P1/P2 capabilities. Official template categories must be mapped to eligible capability sets. Free and premium designs have equal visual quality. Basic analytics: views, enquiries, quote counts, basic export; Standard adds per-form conversion and reporting; Advanced adds detailed funnel/outcome/owner-reported won-value breakdowns. All plans receive security-critical support. Agency $79/month or $790/year remains P1; earlier agency allowances (30 forms, 150k views, 6k enquiries, 12k emails, up to 10 workspaces) remain provisional for that later release; do not build agency billing now.

### Formal quotation allowance — decision P1.8-C02
Anonymous visitors can create watermarked SAMPLE documents only, no official issuance/acceptance or email. Registered Free workspaces may issue five genuine branded formal quotations each monthly period, with PDF, secure sharing, acceptance/decline and revision support, without a SAMPLE watermark. Count distinct formal quotations only on first successful issuance, not drafts, estimates, preview, repeat download, failed/retried requests or legitimate revisions of the same transaction. Manual and automated issuance share the same allowance; creating a new transaction requires a new quotation. Prevent quota circumvention, enforce scoped idempotency and atomic counters, cap abusive revision/PDF/send activity separately. At the limit preserve drafts, existing issued quotations, responses, downloads and exports; present clear upgrade/reset guidance; automatic issuance falls back to a saved enquiry/manual review when possible, never silently discard enquiries. No charge for excess usage without explicit purchase.

Usage reset: per workspace per monthly UTC calendar period for Free; paid monthly allowance periods aligned to billing-cycle anchor (including annual plans; not pooled annually); no rollover. Handle upgrade/downgrade/reset boundaries without granting duplicate allowances or deleting data. Invitations do not consume an active team seat until acceptance; reserve/check capacity atomically. Existing members/templates/forms above downgraded plan limit are preserved, with safe explicit restrictions and documented grace/fallback before enforcement; never lock out last owner or break historical quotation access. Usage warnings 70/90/100% (distinct from platform budget 50/75/90/100%). Count successful deduplicated enquiries and genuine customer form loads using documented abuse-aware measurement; distinguish test traffic. Business email budget covers customer/owner business notifications, quote messages and reminders; essential authentication/security/billing messages are separately protected and monitored, not blocked by business quota. A quota limit cannot cause silent lead loss: give clear fallback contact if capture unavailable, preserve persisted records and report delayed/unsent notifications. Finalize exact grace, metering and reset edge cases before implementing billing. No surprise charges. Basic tenant export remains free. Premium preview/edit/save allowed, publication/issuance gated as applicable. No paid activation without founder authorization and approved providers.

## 4. Phase 1.3 — System architecture

SA01 one app all industries; SA02 no duplicate logic/infrastructure; SA03 tenant isolation; SA04 config-driven forms; SA05 reusable pricing; SA06 compatible easy integration; SA07 low cost; SA08 replaceable providers; SA09 automated monitoring/recovery; SA10 incremental compatible evolution; SA11 global access; SA12 maintainability.

Modular monolith: existing Next.js/React/strict TypeScript/Tailwind, API/domain service boundary, Supabase PostgreSQL/Auth/Storage, shared pure pricing/validation code. Keep current repository structure unless necessary; conceptual app/ features/ components/ lib/ integrations/ supabase/ tests/ docs/. Provider candidates: Cloudflare Workers/CDN (actual runtime/PDF/auth callbacks/background jobs compatibility unverified); SES production email preferred, Mailpit local; supported SMS provider undecided; Paddle subscription candidate subject to merchant eligibility, alternative only as needed; lightweight PDF library verify runtime. No second live provider implementation just for abstraction. Separate application logic from provider integration. No microservices, Kubernetes, Kafka, separate per-tenant or per-industry DB, custom SMTP/auth, mandatory AI, paid maps or native mobile initially. No heavy CRM/ERP. Responsive web; one deployment and primary DB; region chosen by target-market latency, privacy and provider capability. CDN for public assets/config, never cache private records or owner sessions. Central locale, currency precision, timezone and units. UTC event timestamps and IANA timezone; preserve date-only fields. English dashboard with localization-ready resources; owner-configurable labels in local language; no automatic FX.

Template metadata/design/fields/pricing/conditions/contact/quotation/localization/tests/version are configuration-driven. Shared renderer for preview/hosted/iframe/popup; plugins reference stable public ID not duplicate engine. Active version pointer and cache invalidation on publish; old open form must reconfirm if stale. Immutable historical quote snapshot. Browser local calculations, server authoritative on submit. Public config must contain only public selling prices, never confidential cost/markup. Anonymous storage as above. Server API validates session/membership/role/entitlements/input, then business services/DB. Durable transactional outbox (lead, estimate, usage, notification committed together); bounded background retries with idempotency and actual provider delivery states. Schedule DB-backed processor initially, select implementation after compatibility verification. Do not promise exactly-once external email. Billing verified webhooks and authoritative reconciliation. Separate local/staging/prod credentials and data; test and rollback. No paid activation without authorization.

Lightweight principle mandatory: minimize dependencies, query payload, image bytes and bundle size; cache immutable public configs; paginate, selective indexes, aggregate analytics, bound rule complexity and request abuse; per-active-business cost tracking; continuously protect performance without reducing required functionality/security/UX. P1.3 E01–16 correspond to above modularity, config, engine, lifecycles, anonymous drafts, tenant, auth, integration, providers, outbox, cache, widget, internationalization, environments, scaling and incremental refactor; E17 lightweight permanent, E18 budgets, E19 dependencies, E20 regressions, E21 cost per active business, E22 no quality/security trade-off.

## 5. Phase 1.4 — Database and API contracts

DB01 shared PostgreSQL; DB02 no industry tables; DB03 avoid duplication; DB04 immutable history; DB05 tenant scope; DB06 constraints; DB07 flexible configurations; DB08 exact money; DB09 efficient queries/index/storage; DB10 internationalization; DB11 export/retention/deletion; DB12 backward-compatible migrations.

Hybrid relational + validated JSONB. Structured columns for relationships, tenant, states, money and frequently queried data. JSONB for versioned flexible fields, price rules, design and immutable breakdowns. Object storage for files. Logical entities below are NOT mandated table names or a migration plan; reconcile equivalent existing objects first. Avoid duplicate tables, unnecessary denormalization or unbounded logs.

| Domain | Candidate entities / responsibility |
|---|---|
| Identity | auth.users, profiles, workspaces, workspace_memberships, workspace_invitations, business_profiles |
| Templates/config | brand_assets, templates, template_versions, quote_forms, form_drafts, form_versions, pricing_test_cases, service_catalog_items; official vs private visibility, versioned capability config |
| Transactions | leads, lead_events, estimate_snapshots, quotes, quote_versions, quote_action_tokens, quote_events, booking_requests |
| Notifications | notification_outbox, notification_attempts, email_templates, automation_rules, followup_jobs, suppression_records |
| Billing | plans, plan_entitlements, subscriptions, usage_counters, billing_webhook_events, billing_transactions, usage_alerts |
| Analytics | analytics_events, analytics_daily, acquisition_attribution |
| Operations | support_tickets/messages, help_articles, customer_feedback, infrastructure_usage, advertising_experiments, platform_settings, feature_flags, audit_events, incident_records, backup_checks |
| Compliance | Policy versions, agreement acceptance records, separate consent and privacy requests; reuse existing equivalent structures, not necessarily separate tables |

Relationships: user many-to-many workspaces via unique memberships; workspace one-to-many forms, leads, quotes, assets and bookings. Form one-to-many immutable versions, one editable draft, active publication pointer. Estimate references submitted answers + source form version and engine. Formal quotation can be independent or linked to enquiry and estimate; multiple quote revisions; token scoped to authorized current revision/action and expiry. Booking may be request linked to enquiry or quote; maintain independent state. Preserve snapshot of business/customer details, brand reference/version, lines/quantity/units, taxes, adjustments, amount, currency, terms/validity, issuer, timestamps, source version, engine version; PDF and online document same issued snapshot. Historical assets preserved while referenced subject to retention. Restore publishes a new version event, no overwrite. Enquiry states new/contacted/won/lost; quotation draft/issued/changes requested/accepted/declined/expired/superseded; booking requested/confirmed/cancelled/completed. Final transition contracts enforce concurrency and revocation; acceptance not collected money.

Tenant-owned records workspace-scoped; composite FK or equivalent integrity constraints forbid cross-tenant relationships. Unique membership/invitations, last owner protection under concurrency. RLS on exposed schemas, restricted object grants, explicit role checks and scoped storage. Never trust user-editable metadata or stale role claims for sensitive authorization; never expose privileged keys in browser. Public read only sanitized published data; lead submission via validated API; private quote view/action via high-entropy expiring, revocable tokens (store digest; do not log secrets). Founder uses least-privilege audited paths. Privileged DB functions/views require deliberate grant/authorization review; prefer invoker. Test two-tenant read/write, storage and indirect access. Secure upload actual content/type/size, re-encode images, optimize, cleanup unreferenced assets; public only approved template and published brand assets; private PDF/support/export; expiring access. No arbitrary URL fetching. Data export safe CSV escaping; retention/deletion reviewed by data category and lawful obligations; immutable financial history not unlimited PII retention. Raw analytics and logs bounded; aggregate; no raw provider log duplication. Use exact decimal arithmetic/intermediate values and integer minor-unit finalized totals, currency-specific precision; validate bounds and units. No card data.

API contracts (candidate; reuse equivalent actual endpoints; no empty endpoints):
- Account: GET/POST /api/workspaces; PATCH /api/workspaces/:id; GET /api/workspaces/:id/members; POST /api/workspaces/:id/invitations; PATCH/DELETE /api/workspaces/:id/members/:memberId. Reuse Auth APIs.
- Template/form: GET /api/templates and /api/templates/:id; POST /api/my-templates, PATCH /api/my-templates/:id; POST /api/forms, GET /api/forms/:id, PATCH /api/forms/:id/draft; POST /api/forms/:id/test, /publish, /restore, /unpublish; POST /api/drafts/import. Draft revisions optimistic locking; 409 stale. Publish validates refs/rules/test cases/entitlements atomically. Restore validates supported version.
- Public: GET /api/public/forms/:id (sanitized active config); POST /api/public/forms/:id/estimate only as needed, not every interaction; POST /api/public/forms/:id/leads (recompute, stale reconfirm, anti-abuse, idempotency); GET /api/public/quotes/:token, POST /api/public/quotes/:token/decision or /revision-request (scoped revision/expiry, replay/concurrency control, reject superseded). No customer login or owner session in embed.
- Owner: GET/POST /api/leads, PATCH /api/leads/:id, GET /api/leads/export; GET/POST /api/quotes, PATCH /api/quotes/:id/draft; POST /api/quotes/:id/issue or /revise; GET /api/quotes/:id/pdf. Preserve historical references. Separate grouped contracts for automation, booking, analytics, usage, support, admin and status. Billing POST /api/billing/checkout and /webhook (server-selected plan, signed raw payload, dedupe, authoritative state). Do not expose arbitrary internal operations as public endpoints.
- Server request: authenticate/public scope, authorize, validate payload and plan, domain logic, transaction, return true persisted outcome and appropriate audit. Derive tenant from verified membership not client assertion. Public submit checks active version, validates answers, recomputes, checks quotas/abuse, uses durable scoped idempotency key with mismatched-payload rejection; atomically save lead/estimate/usage/outbox. If auto issuance succeeds, persist formal snapshot before reporting issued; otherwise report enquiry saved/manual review. Email failure cannot lose lead. Concurrent usage/acceptance/draft/version changes tested. Stale, quota, denied, conflict, expired, unavailable and retry errors safely handled. No raw secrets in errors/logs.
- Migration: inspect affected existing objects only; reconcile gap; additive or expand-contract migration, local test, verify regression and rollback, reviewed commits, checkpoint update. Never reset existing customer DB to match a document. Before real implementation check current Supabase docs, exposed schemas, grants/RLS, CLI version and applicable security guidance. Physical ERD, RLS policy SQL, full request/response schemas, migration and data retention durations still require implementation-specific review.

P1.4 E01–18 preserved through DB principles, hybrid/config-driven data, unified templates, immutable snapshots, independent lifecycle, exact money, storage, tenant constraints, centralized entitlements, atomic outbox, idempotency, API contracts, aggregation/retention, concurrency, migrations, image cleanup and secure quote links/revision.

## 6. Phase 1.5 — Extensible pricing capability library

PE01 one engine all industries; PE02 no user code/formula required; PE03 deterministic inputs/results; PE04 exact decimal/fixed-point arithmetic; PE05 local preview; PE06 authoritative server; PE07 explainable breakdown; PE08 configurable rules/conditions; PE09 currencies/taxes/units; PE10 immutable issued price; PE11 block invalid publish; PE12 safe manual fallback; PE13 lightweight, no mandatory AI/paid calculation APIs. Pricing capability count is not capped. PC01–20 alias existing M09-R01–20 exactly, not a replacement. PC21–40 additions extend M09; assign canonical requirement sub-IDs in focused implementation reconciliation, not conflicting IDs. 32 intended launch capabilities (subject to feasibility/testing), 7 P1, 1 P2. Each capability has config schema, no-code UI, deterministic semantics, validation, compatibility, automated fixtures, entitlement and version support. Some are presets/compositions of the same primitive. Do not implement 40 separate engines.

| Capability | Priority | Expected behavior / example |
|---|---|---|
| PC01 Fixed | P0 | $100 fixed = $100 |
| PC02 Quantity | P0 | 3 × $25 = $75 |
| PC03 Hourly | P0 | 2.5 × $80 = $200; validate increment |
| PC04 Area | P0 | 50 sq ft × $2 = $100; units explicit |
| PC05 Package | P0 | Select $1499 package once |
| PC06 Optional add-ons | P0 | $30 + $40 = $70; deselected zero |
| PC07 Fixed surcharge | P0 | $100 + $50 = $150 |
| PC08 Percentage surcharge | P0 | $100 + 20% = $120 |
| PC09 Fixed discount | P0 | $100 − $30 = $70; floor zero |
| PC10 Percentage discount | P0 | $100 − 15% = $85 |
| PC11 Minimum charge | P0 | $95 becomes $100; $165 unchanged |
| PC12 Conditional | P0 | SUV adds $30 only when applicable; hidden values excluded |
| PC13 Tiered whole-volume | P0 | 1–9 × $10; 10+ × $8; 9=$90, 10=$80; warn decreasing total |
| PC14 Estimated range | P0 | $200–250; reject inverted range; no automatic firm issue |
| PC15 Duration | P0 | 3 days × $50 = $150; explicit unit and bounds |
| PC16 Distance | P0 | 12 entered miles × $2 = $24; no route API |
| PC17 Seasonal | P0 | Configured date interval/adjustment; timezone and boundary validation |
| PC18 Deposit estimate | P0 | 25% of $1499=$374.75; no collection; not added to total |
| PC19 Manual fallback | P0 | Unsupported condition requests review, no invented total |
| PC20 Currency and tax | P0 | Exact minor units; configurable named inclusive/exclusive taxes, no FX or tax advice |
| PC21 Graduated tiers | P0 | First 9 × $10 + next unit × $8=$98 at 10 units |
| PC22 Maximum price cap | P0 | Cap applicable charge at $500; reject conflicting min/max and define scope |
| PC23 Service frequency | P0 | Weekly/fortnightly/monthly rate or discount; explicit per-visit vs recurring amount |
| PC24 Bundle | P0 | Three services together $200; prevent duplicate component charges |
| PC25 Cost-plus markup | P0 | $100 cost ×1.30=$130; confidential cost inputs private |
| PC26 Target profit margin | P0 | $100/(1−0.20)=$125; valid margin below 100%; cost private |
| PC27 Pricing matrix | P0 | Vehicle type × detailing package selects configured selling rate |
| PC28 Repeatable groups | P0 | Multiple room/vehicle/property groups independently priced; bounded cardinality |
| PC29 Labour and materials | P0 | Labour hours × rate + material quantities × rates |
| PC30 Per-person | P0 | 100 guests × $30=$3000 |
| PC31 Measurement | P0 | Length × width × configured rate; validate units/conversions |
| PC32 Setup/one-time fee | P0 | Add $50 installation once, no accidental repeated charge |
| PC33 Advanced lookup tables | P1 | Large multi-product or size price datasets; bounded validation |
| PC34 Promotional coupon | P1 | Valid code, scope/expiry and usage checks |
| PC35 Zone-based pricing | P1 | Owner-defined postcode/service zone rate |
| PC36 Customer-specific pricing | P1 | Authorized customer or corporate special rates |
| PC37 Recurring projections | P1 | Monthly/annual estimate, not subscription charge |
| PC38 Combined measurements | P1 | Volume/perimeter and supported dimensions |
| PC39 Advanced no-code calculation builder | P1 | Visual supported operations only, bounded and safe; no executable formulas |
| PC40 Automatic route distance | P2 | Mapping provider only with demand, cost and privacy approval |

Pricing Capability Library: industry defaults are recommendations, never restrictions. Start with relevant rules preconfigured (sample rates explicitly labeled); add/remove/disable/re-enable/configure and combine eligible supported rules, preserve disabled config, test before publish. Progressive disclosure hides advanced rules until requested. Warn destructive changes and preserve draft; published version remains unchanged. Capability metadata includes ID/version, schema, display controls, allowed combination/scope and tests. Founder sets industry defaults, plan visibility, template rules and version compatibility, monitors aggregate usage. Adding a new calculation primitive requires controlled code and testing; assembling existing rules remains no-code. No arbitrary JS/eval/formulas. Feature disable cannot silently change published prices; use safe version policy/emergency procedures. Public selling config excludes confidential costs, margin, internal markup; derive public price during config or calculate privately server-side when needed, never leak cost to support logs or public API.

Default examples (customizable, not exclusive): cleaning base/rooms/baths/add-ons/frequency/minimum; wedding photography packages/hours/add-ons/season/deposit; detailing package/vehicle matrix/conditional/add-ons; landscaping area/labour/material/minimum; catering guest count/menu/tier/add-ons; moving entered distance/hour/measurement/labour; pest property size/type/frequency; plumbing callout/labour/material/emergency; electrical labour/quantity/material/setup; construction measurement/labour/material/range/manual; rental duration/quantity/deposit/setup; consulting hour/package/project/discount; printing quantity tier/dimensions/finish/setup; event package/guests/season/add-ons; grooming pet type/size/package/condition; commercial cleaning area/frequency/labour/bundles. Other official and private templates reuse library; no per-industry code. Advanced dimensions beyond PC31 may be deferred to PC38; defaults must not expose unreleased capabilities as available.

Calculation contract: normalize bounded explicit inputs/units, evaluate conditions/dependencies/package/tier/season; base + unit charges + add-ons + fixed surcharges; percentage surcharges non-recursive against defined subtotal; fixed discounts then deterministic sequential percentage discounts; zero floor, configured minimum and maximum constraints; configured taxes; exact final minor-unit half-up default, reconcile display lines (jurisdiction-specific rules require explicit review); deposit computed separately from finalized total. Exact/range/manual are price outcomes, auto issue is independent opt-in issuance setting. Unknown conditions or unsupported combinations safely manual or validation failure; no hidden field prices. Reject cycles, missing refs, invalid numerics, overflow, negative/invalid amounts, duplicate selections, stale forms and incompatible rules. Use exact decimal/integers, not JS binary float. No arbitrary rule ordering initially; define scopes and determinism. Maximum cap pre/post-tax scope, interaction with minimum, bundle and adjustments, multiple-tax applicability/inclusive/exclusive combinations, fractional rounding and repeated groups require explicit acceptance fixtures before implementation; no claim these detailed semantics are finalized. Initial proposed non-compounding multiple-tax model; test jurisdictional needs, no global tax compliance guarantee. Quote currency independent of subscription and settlement; USD/GBP/EUR/AUD/AED/INR examples; support zero- and three-decimal precision (JPY/KWD fixtures). Owner configures taxes and terminology; no conversion when currency changes.

Golden tests (expected, not executed): cleaning base $50, room $25, bath $20, oven $30, windows $40, deep +50%, weekly −15%, min $100: 1/1=$100, 3/2=$165, oven=$195, windows=$205, deep=$247.50, weekly=$140.25, all extras+deep+weekly=235×1.5×.85=$299.63. Wedding signature $1499 + 2×$150 + $200=$1999; 25% deposit=$499.75. Add all PC01–32 unit, combination/boundary/negative cases, exact currency precision, hidden fields, cycles, version, stale/tamper and server/browser parity. PC13 cliff warning, PC21 graduated threshold, PC22 cap/min conflict, PC24 no double charge, PC25/26 privacy and margins, PC27 absent matrix cells, PC28 bounds, PC31 units, PC32 once-only. Require saved expected-vs-actual owner tests and official template fixtures; prepublish structural validation plus required test cases; failure blocks publish. No claim finite fixtures cover all possible business rules. Benchmark representative local calculations under 200ms; bound rules/fields/group sizes based on measurements. Quote snapshot includes engine version, config version, currency and exact breakdown; PDFs never recompute historical rates. Restore validates supported engine version.

P1.5 E01–15: principles, original capabilities, no-code, order, outcomes, issuance, international money/tax, conditional validation, tier warning/graduated, test studio, server authority, immutable versioning, fixtures, lightweight logic, shared use. E16–27: extensible library, industry presets, add/remove/configure, disable/re-enable, matrices, markup/margin, repeatable/bundles, founder defaults, usage analytics, compatibility validation, confidentiality, backward-compatible expansion. Map to PESR-002/003/007/008/009/014.

## 7. Phase 1.6 — Security, performance, quality and operations

SQ01 privacy/security by design; SQ02 zero cross-workspace exposure; SQ03 server authorization; SQ04 independent accurate prices; SQ05 abuse protection; SQ06 regression automation; SQ07 lightweight budgets; SQ08 monitoring; SQ09 recovery; SQ10 release blocks critical pricing/security; SQ11 graceful failures; SQ12 evidence. Security across network HTTPS/limits, authentication/session, authorization/RLS and scoped FK, validation/financial rules, monitoring/recovery. Threats: IDOR, role escalation, SQL injection (parameterized), XSS (escaping/CSP), CSRF as appropriate, SSRF (restrict external requests), malicious uploads, token guesses/replay, forged webhooks, duplicate/concurrent submits, bot/spam, resource abuse, dependency vulnerabilities, secret exposure and session takeover. Verify owner/manager/member role changes, last-owner concurrency, invitations; founder MFA and separate privilege. SMS destinations/rate/attempt limits and spend protection; risk-based challenge, don't impose CAPTCHA on every legitimate user. Public iframe isolated, validate origin/message; no owner cookie/secret in embed, no internal pricing config. Customer confirmation only after persistence. All private rows/assets/API scoped; test two tenants read/write and cross-reference, not just hidden controls.

Privacy/legal technical controls: minimum PII, accessible notices, separate marketing consent, versioned agreement acceptance with timestamp, owner pricing responsibility checklist, quote terms/disclaimers, opt-out and suppression, export/delete/retention, legal policy versions/material change acceptance, founder compliance views; no private data to advertisers. No sensitive tokens/PII in test logs. Real beta data requires applicable safeguards and privacy review. Professional review of launch markets/terms/data-processing, provider contracts and regional transfer remains open. No technical control is proof of legal compliance.

| Metric | Target / evidence |
|---|---|
| Public widget JS | <100KB compressed excluding images, where practical; define complete budget and measure representative bundle |
| Local pricing | <200ms representative workload |
| LCP / INP / CLS | ≤2.5s / ≤200ms / ≤0.1 at p75 once field data available; lab mobile/network beforehand |
| Accessibility | WCAG 2.2 AA target; keyboard/focus/screen-reader/contrast plus automated; 320px no horizontal scroll |
| Availability | 99.9% target, measured public workflow, not contractual SLA |
| Backups | Daily min, retention target ≥7 days; separate uploaded-file recovery |
| Recovery | RPO ≤24h, RTO ≤4h (latest PESR-015 BC11 supersedes older N06 8h); monthly and pre-major-release restore drills |
| Usability | Targets in section 2; real independent novice tests |

Cost monitor: actual provider usage/cost, per-account active business, threshold alerts 50/75/90/100% monthly platform budget (not guaranteed hard caps); dedupe alerts; preserve legitimate quote flow, throttle abuse and optional costly services first. Account usage warnings separately 70/90/100%, never silent lost lead. ₹5,000 prototype planning target, ₹6,000 initial monthly fixed target, not verified hard costs. Model 10k registrations vs active vs peak concurrency separately; example 30% active ×300 monthly views=900k views, assumed 3% conversion=27k enquiries, 54k initial email jobs at two per enquiry, plus auth/PDF/follow-ups. Not capacity proof. Workload stages 10/100/1k/10k/50k+ representative businesses, measure peak requests/concurrency/DB/outbox; scale when evidence warrants, not just row count. Keep provider dashboards when enough.

Testing pyramid: fast unit fixtures, targeted API/DB/provider integration and critical E2E. Existing unit framework + Playwright (browser/API), authenticated SQL/RLS/storage tests, axe-core and manual accessibility, Lighthouse and lightweight load testing where justified, dependency/secret scanning, GitHub CI. All 20 modules have acceptance tests; PC01–32 released capability/config/combination/boundary fixtures. Test Chrome/Firefox/Edge/Safari, Android Chrome/iOS Safari; WebKit not replacement for actual Safari. WordPress block/Elementor, Wix/Webflow/Squarespace/Shopify where supported, custom embed/popup, hosted fallback/social/QR. Verify supported platform/plan, real form loads, mobile, published update, persisted test enquiry, actual notification state. No universal compatibility claims. Required test evidence: requirement/test ID, commit/environment, expected/actual, status (Not run/Pass/Fail/Blocked), command/log/screenshot if relevant, defect, review/date; no fake pass.

| E2E | Critical journey |
|---|---|
| E2E01 | Anonymous quote → registration → recovery |
| E2E02 | Register → guided onboarding → publish |
| E2E03 | Template customize → pricing validation |
| E2E04 | Private template create → reuse → publish |
| E2E05 | Publish → embed → persisted enquiry |
| E2E06 | Enquiry → manual quote → PDF |
| E2E07 | Direct manual quote without form |
| E2E08 | Automatic issuance → acceptance |
| E2E09 | Request changes → revision → accept |
| E2E10 | Acceptance → booking confirmation → outcome |
| E2E11 | Price update → same widget → old quote unchanged |
| E2E12 | Email failure → retry → true delivery status |
| E2E13 | Upgrade → premium availability |
| E2E14 | Downgrade/cancel → safe entitlement transition |
| E2E15 | Invite → role change → permission enforcement |
| E2E16 | Support ticket → reply → resolution |
| E2E17 | Founder template → validate → public release |
| E2E18 | Export → controlled deletion |

CI per bounded task: type/lint, affected unit/integration/negative and regressions, build when relevant, actual evidence; full regression at release. Don't repeat full repo audit or entire E2E suite for small labels. Documentation ~5% agent effort, routine testing coordination ~10% where practical; never skip required correctness/security tests. Automate repetitive verification through CI. Critical (tenant leaks, corrupted quote, unauthorized access) and high (wrong price, lost lead, billing/broken primary journey) block release; medium/low individually review with rationale and owner approval. No unresolved unacceptable risk.

Operations: actual health checks public quote/API/DB/auth/SES/billing/outbox/backups; classify severity, dedup founder alerts, safe bounded retries, queue backlog; public status independent, actual incident history/root cause; backup and restore, separate file recovery; rollback runbook incl founder absence, vendor migration readiness. Email outage preserve enquiries/outbox; PDF outage preserve online quote; ads unavailable hide; analytics delayed don't block quotes; billing outage last verified entitlement with defined safeguards; DB outage honest failure/no persisted claim; embed fallback hosted where available; auto issuance failure preserve enquiry/manual review. No unsafe destructive recovery. Monitor actual recovery times; RPO24h can lose material enquiries, evaluate more frequent backup/PITR with paid customer usage. Retain all PESR-015 BC01–25 with existing priorities, including public status, runbook, migration readiness, P1 PITR evaluation, P2 failover/multi-region. 

Commercial gates: all P0 functionality and released pricing tests, no critical/high blockers, tenant isolation, auth providers, template design/pricing, supported integrations, subscription lifecycle, restore, measured performance/accessibility, privacy/commercial reviews, actual budget, independent beta feedback and founder go/no-go. WordPress approval external; explicit exception or postpone launch; no false listing claims. No release signoff on planning or build alone.

P1.6 E01–20: principles, layers, auth/SMS abuse, tenant regression, widget security, financial safety, privacy, budgets, load, cost monitor, risk-based tests, module/journey coverage, browser/accessibility/integration, agent efficiency, CI, severity gates, monitoring, recovery, graceful degradation and evidence-based release. Map PESR-007/008/009/010/013/015.

## 8. Phase 1.7 — Dependency roadmap

DP01 preserve working code; DP02 dependency order; DP03 usable workflow increments; DP04 reuse; DP05 no repeated audits/docs; DP06 test/security with functionality; DP07 no premature paid services; DP08 GitHub source of truth; DP09 accurate STATUS; DP10 critical defects block; DP11 protect performance; DP12 customer value/commercial readiness. Historical work reported: local auth, workspace/invitations/roles, branding, forms, pricing foundation, drafts, publishing/history/restore, hosted/inline embed; database-backed enquiries and formal quotations latest status unknown. No claims current implementation verified. One focused reconciliation of current checkpoint and affected code; classify retain verified, enhance partial, test unverified, implement missing dependency-ready, defer future. Do not restart Phase 2. Parallel work allowed where dependencies safe. Task IDs below planning IDs; crosswalk existing tasks rather than force renumbering. P0 launch not next sprint. Early usable core and real beta validation before completing entire library. Commercial entitlements represented in architecture early; production billing later. Security/operability must precede real data, not postponed to commercial phase.

### Phase 2 / V0.1 foundation
- 2.1 reconcile existing foundation; 2.2 local auth/session; 2.3 tenant workspaces; 2.4 invitations/roles; 2.5 profiles/region; 2.6 shared UI; 2.7 dashboard; 2.8 branding/images; 2.9 security/CI; 2.10 evidence/gate. M05–07/M20. Gate: local login, verified two-tenant and role checks, profile and brand persistence, responsive UI, relevant regression. Real provider activation not required for synthetic local milestone.

### Phase 3 / V0.2 configuration
- 3.1 shared engine; 3.2 versioned pricing library; 3.3 no-code fields; 3.4 dynamic builder; 3.5 conditions; 3.6 industry defaults; 3.7 capability add/remove/disable/configure; 3.8 template config; 3.9 private templates; 3.10 reusable services; 3.11 live preview; 3.12 pricing tests; 3.13 autosave/conflict; 3.14 publish/history/restore; 3.15 internal template studio; 3.16 evidence/gate. M02/M08–10/M13/M19. Pricing groups: basic fixed/qty/hour/area/package/add-ons; adjustments surcharge/discount/min/max; dynamic conditions/tiers/frequency/season; specialized duration/distance/bundle/matrix/measurements; profit markup/margin/labour-material; financial range/manual/deposit/taxes/currency; repeatable groups/presets. Complete basic usable engine first; remaining launch additions verified before V1. Reference cleaning/wedding/detailing, then expand only after shared engine stable. Gate: no-code config, validated calculation, draft, publish, restore.

### Phase 4 / V0.2 enquiry workflow
- 4.1 public renderer; 4.2 browser calculation; 4.3 server recompute; 4.4 contact/submit; 4.5 persisted enquiries; 4.6 idempotency; 4.7 lead list/detail; 4.8 manual leads; 4.9 hosted links; 4.10 inline embed; 4.11 stable version update; 4.12 outbox; 4.13 local notification; 4.14 baseline analytics; 4.15 security/workflow gate. M09–12/M14–15/M17/M20. Gate: publish → customer estimate → validated submit → persisted lead and outbox → owner sees it; real browser embed, no stale/tamper/duplicate/cross-tenant bugs. Local mail is not production delivery proof.

### Phase 5 / V0.3 private beta and conversion
- 5.1 manual quote; 5.2 enquiry-to-quote; 5.3 service catalogue; 5.4 PDF; 5.5 secure online quote; 5.6 auto issuance; 5.7 accept/reject/expiry; 5.8 contact and revision request; 5.9 immutable revisions; 5.10 email templates; 5.11 follow-ups; 5.12 retry/suppression; 5.13 booking request; 5.14 enquiry history; 5.15 conversion analytics; 5.16 popup; 5.17 QR; 5.18 diagnostics; 5.19 objective onboarding; 5.20 anonymous quote; 5.21 draft import; 5.22 library expansion; 5.23 self-service help; 5.24 independent beta and improvements. M03/M05–06/M09/M12–17/M19. Gate: complete manual/public/automatic quote workflows, real nontechnical customer tests and WTP evidence; relevant privacy/security and real auth/email safeguards before beta data. Basic acquisition earlier if needed; don't await all 60 templates to test value. No public launch yet.

### Phase 6 / V0.4 candidate → V1.0 commercial
- 6.1 plans/entitlements; 6.2 usage; 6.3 checkout; 6.4 upgrade/downgrade/cancel; 6.5 webhook/reconciliation; 6.6 usage dashboard; 6.7 controlled ad pilot/kill switch. M18–19.
- 6.8 marketing; 6.9 public marketplace; 6.10 industry landing pages; 6.11 free tools; 6.12 SEO; 6.13 attribution; 6.14 public pricing/help/legal. M01–04.
- 6.15 WordPress native connector after core; 6.16 supported embeds; 6.17 guides; 6.18 compatibility verification. M12/M20.
- 6.19 admin dashboard; 6.20 accounts/billing admin; 6.21 financial/growth analytics; 6.22 cost monitor; 6.23 email diagnostics; 6.24 support tickets; 6.25 knowledge base; 6.26 audit/incidents; 6.27 backup/recovery; 6.28 global flags/emergency; 6.29 privacy/legal compliance functionality. M15/M17–20. Introduce earlier where needed; do not delay protections.
- 6.30 verify all approved auth methods in production-ready environment; 6.31 verify production SES; 6.32 approved billing integration; 6.33 target commercial library quality; 6.34 PC01–32 verification; 6.35 full regression; 6.36 performance/accessibility/recovery; 6.37 P0/PESR reconciliation; 6.38 cost/legal/commercial review; 6.39 founder go/no-go. Actual external production activation/payment/public release only with explicit approval. Gate section 7.

### Phase 7 / V1.1+ growth
- 7.1 agency; 7.2 referrals/partners; 7.3 additional native integrations; 7.4 calendar; 7.5 CSV import; 7.6 advanced lookup; 7.7 coupons; 7.8 zones; 7.9 customer rates; 7.10 recurring estimates; 7.11 advanced measurements; 7.12 visual calculation builder; 7.13 more templates; 7.14 localization; 7.15 conversion experiments. Prioritize based on retention/revenue, not automatic expansion; actual deposits, automatic route distance, CRM/webhooks, multi-region etc P2 subject to evidence. Preserve original P1/P2 scope and do not imply all future features scheduled.

Commercial validation: organic first, no paid acquisition until repeatable economics; US/UK initial focus, global architecture and other supported English-first markets subject compliance. Genuine independent registrations → publish → real enquiry/quote → first paid → renewal → retained 10/50/100. Earlier targets 15–20 owner interviews + agency interviews, WTP commitments, 5 beta publishes, 3 independent paid, ≥80% independent onboarding remain aspirational, not evidence. No guarantees on revenue, traffic, WTP or CAC. Cost monitor and actual margin before scale. ₹5k prototype, ₹6k initial fixed monthly target; separate actual fees/variable costs/tax/support; spend approval. SES, SMS, hosting, database and billing actual prices/eligibility/runtime to verify. No unnecessary paid tools/ads.

Agent: use appropriate model/effort (medium routine, high pricing/security/migrations, extra high only exceptional). One bounded task, relevant instructions/section only, scoped inspect, implement, test, evidence, commit when approved, update STATUS next. No repeating full master processing. Documentation maintenance ~5%, routine testing coordination ~10% practical target, required tests never skipped. Do not auto-merge/deploy or enable paid plans. P1.7 E01–15 preserved: DP standards, dependency order, usable increments, no restart, IDs, pricing groups, template expansion, early validation, core before plugins, STATUS, efficient agent, CI, revenue investment, release evidence, growth prioritization.

## 9. PESR and canonical module crosswalk

This category-level map supplements, not replaces, the detailed v2.2 requirements. Every original item remains in scope at its original priority unless explicitly superseded. During task reconciliation map each individual requirement to an implementation/test ID or explicit deferred/gap state; not all require screens. Do not count a category mapping as proof that every item is covered.

| PESR | Phase 1 coverage / modules and examples |
|---|---|
| 001 Acquisition/conversion | M02/M12–17; PUB06–08, OWN14–21, CUS01–08; manual/auto quote, WordPress, analytics, follow-ups |
| 002 Differentiation/UX | M02/M06–13/M19; anonymous try, goal onboarding, test studio, integration diagnostics, rollback, recovery and no-code flexibility |
| 003 Industry expansion | M02/M08–10/M19; 25+ industries/60 target, private templates, industry presets, reusable pricing library |
| 004 Template excellence | M07–10/M11/M13; design parity, branded PDF, responsive/accessible, industry terminology, actual QA and demos |
| 005 Organic growth | M01–04/M12/M17; SEO, useful public tools, registration-free demos, WordPress, consent-aware attribution |
| 006 Customer-friendly monetization | M02/M18; free/premium preview, clear limits, grace/fallback, cancellation and usage, provisional plans |
| 007 Modular architecture | All; AP/SA/DB/PE/DP, shared engine/UI, CI, reusable templates, lightweight provider boundaries |
| 008 Product excellence | All; FD/SQ, UX targets, golden cases, accessibility, test gates, no fake metrics |
| 009 Sustainability/legal | M18–20; actual cost/active business, budget, rate limit, legal centre/versions/consent/requests, reviewed compliance, provider verification |
| 010 Email | M15/M19; outbox, SES, retries/suppression, schedule, brand and diagnostics |
| 011 Ads | OWN02/ADM13; isolated eligible free dashboard placement only by default, pilot, no private data, kill switch |
| 012 Revenue-first | M04/M17–19; real paid and renewal milestones, spend validation, no ads acquisition before demand |
| 013 Support/operations | PUB12/OWN25/ADM09–12/14–17; help, contextual diagnostics, tickets, founder alerts, no-code articles |
| 014 Global | M05/M07–09/M13/M15/M17–20; currency precision, local dates/timezones, DST schedule/reporting, local language labels, provider/country controls |
| 015 Security/continuity | M20/all; layered security, two-tenant, MFA, budget alerts, RPO24/RTO4, backups, independent status, controlled recovery and migration readiness |
| 016 Launch/growth | M01–04/M12/M17–19; alpha/beta/launch gates, actual funnel/retention, WordPress, organic actions and feedback |
| 017 Acquisition-specific planning | Deferred; maintain basic maintainability/ownership records without adding acquisition workstream |

M01 public marketing (PUB01–05,11–15); M02 templates (PUB06–07,OWN06–07,ADM04–05); M03 free tools (PUB08–10,AUTH-S08); M04 organic growth (PUB01–12,ADM08); M05 accounts (AUTH,OWN03/23–24); M06 dashboard (OWN01–02); M07 branding (OWN04/08); M08 builder (OWN05/07–11); M09 pricing (OWN09/10/17,CUS05,ADM04); M10 test/publish (OWN10–12,ADM05); M11 customer experience (CUS01–05/08–09); M12 integration (PUB11,OWN13,CUS01–03); M13 quotation (OWN16–18,CUS06–07); M14 lead (OWN14–15,CUS04); M15 automation (OWN19,ADM10); M16 booking (OWN20/13); M17 analytics (OWN21,ADM08); M18 subscription (PUB03,OWN22,ADM06); M19 admin (ADM01–17,OWN25,PUB12); M20 security all surfaces/OWN23–24/ADM14–17/PUB15. Use existing requirement IDs, not a competing backlog.

## 10. Phase 1.8 — Decision reconciliation and remaining verification

The following are adopted design directions, not proof of implementation: all 1.1–1.7 decisions, 74 screen groups, permanent standards, anonymous sample flow, private templates, manual/automatic issue, negotiation/revisions, industry default capability library, 32+8 capability priorities, modular lightweight stack, data/API boundaries, security/test/ops strategy, dependency roadmap. User accepted each discussion and asked to advance. Details explicitly proposed during discussions remain provisional where not specified: anonymous draft 7-day expiry; exact roles/action permissions vs existing behavior; reusable catalogue scope; precise quota measurement, grace/downgrade and usage reset edge cases (initial plan prices, allowances, tier entitlements and genuine free quotation quota are decided in P1.8-C01/C02 above); detailed cap/tax/measurement/repeatable semantics; rule limits; folder/table/API names; hosting region/runtime, SMS provider, SES production access, billing provider merchant approval; ad pilot activation; retention/legal review; actual performance and operating costs. Do not resolve by inventing commitments. If conflicting priority or commercial impact, report smallest decision needed; no silent scope expansion or reduction.

Marked-point index: 1.2A E01–14 and D01–19 captured by UX, journey, public pages, anonymous drafts/transfer, manual and auto quote, dashboard, no-code, private templates, integration, contacts/revisions, design/admin/UX targets and STATUS. 1.2B D01–10 captured by stable IDs, preserved scope, new experiences, traceability, reuse, navigation, prefill, founder isolation, backend requirements, STATUS. 1.2C E01–15 captured by FD, objective onboarding, draft recovery, fields, enquiry conversion, service catalogue, independent lifecycle, usage transparency, brand parity, safe admin, permissions, states, global settings, decided free quota and traceability. 1.3 E01–22, 1.4 E01–18, 1.5 E01–27, 1.6 E01–20, 1.7 E01–15 mapped in respective sections. Existing AP and AUTH from 1.1 preserved. Do not create duplicate requirements for overlapping enhancements; extend existing PESR/canonical acceptance or link aliases.

Open Phase 1 verification gates:
- Reconcile every individual v2.2 requirement/PESR item (not just categories) with applicable screen/service, design and planned task/test; mark true gaps, P1/P2 deferrals and conflicts. Raw baseline export unavailable during addendum generation; retrieved source excerpts and current approved discussions used. Full item-by-item audit not certified.
- Reconcile current GitHub/local commit and actual STATUS with latest architecture; confirm existing schema/API/permissions and pricing capabilities, preserve verified work. No evidence of current code execution in this planning discussion. Physical ERD, detailed request/response and RLS matrices, feature contracts and migration risk finalized incrementally before related implementation.
- Resolve exact pricing/tax/role semantics and entitlement edge cases before affected feature tests; implement the selected initial P1.8-C01/C02 configuration without reopening the plan allowance decision unless evidence warrants a change. Verify provider docs/runtime/current costs/eligibility before paid/production integration. Actual load, recovery and usability evidence before corresponding releases.
- Commercial and privacy review and independent customer demand/WTP/retention still open. No market validation, production readiness, go-live or completed application certified.

**Phase 1 discussion sign-off recommendation:** 1.1–1.7 approved discussions; 1.8 consolidation delivered for founder review. Planning baseline ready to use incrementally subject to open verification; do not mark all technical design gates verified or claim 100% implementation. Phase 2+ task completion requires actual evidence. No repository, database, provider or STATUS mutation has been made by this addendum.

## 11. Codex handover (one-time reconciliation, not full audit)

Read existing AGENTS.md, STATUS.md and this addendum once for reconciliation. Keep existing v2.2 and current project files. Inspect latest branch/commit and only implementation areas relevant to the current/next dependency. Map actual completed work to approved phase/task IDs without renumbering or replaying old tasks. Focus on next customer-facing workflow and release-blocking gaps. Use relevant existing requirements, not entire knowledge pack every run. If necessary, update only affected STATUS entries: latest verified commit/branch, current milestone, baseline version/addendum, completed evidence references, current task/objective/requirements/dependencies/acceptance, next 2–3 tasks, blockers, actual tests and decisions. Preserve existing working features, migration history and tests. No empty placeholder modules, no unnecessary refactoring, no paid services, no production deployment, no wholesale re-audit. Report exact files affected, what is verified vs reported, next bounded implementation task and any dependency/security gap. After reconciliation, continue with next authorized implementation task and targeted tests; don't stop to generate repeated documentation. Founder review of material design conflicts before changing behavior. Future tasks read concise checkpoint + applicable requirements; update only when actual progress or approved decisions change. Do not overwrite this or v2.2 wholesale.
