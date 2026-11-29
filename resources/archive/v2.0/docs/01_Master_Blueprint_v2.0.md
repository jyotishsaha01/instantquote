# 01 | InstantQuote — Master Development Blueprint v2.0

28 November 2026 • Phase 0 planning baseline • Temporary product name • Founder approval pending for final gate

## 1. Product charter
InstantQuote is an industry-independent, no-code quotation-to-conversion SaaS. A business configures prices and branding, publishes a hosted form or embeds it in its website, receives enquiries, sends quotes and follows up. An end customer gets a clear estimate without registering. A founder manages one platform, not separate client applications. The wedding photography demo is a design-quality reference for EVERY industry, not a niche-selection decision. Free templates must look equally professional.

US and UK first, global architecture; broad template coverage, focused early outreach to cleaning, car detailing, pressure washing and other niches as evidence warrants. Target 25+ industries and 60 validated templates (20 free / 40 premium); quality gate takes precedence over raw count. Organic first: no Meta spend until repeatable economics are established. Prototype cash cap INR 5,000; initial fixed monthly target INR 6,000; paid launch may cost more. No full CRM/ERP, inventory, payroll, native apps, mandatory AI or client-specific development. Lightweight leads, quote acceptance, booking requests and follow-ups are in scope. End-customer deposits, live availability, advanced white label and integrations are later, not implicit in V1.

## 2. Authority and change control
This pack replaces the planning baseline of v1.0, retaining F01–F40 and N01–N10 as traceability aliases; M01–M20 and Mxx-Rxx are canonical feature identifiers. PESR is the parallel strategy register, not a second duplicate backlog. 03 defines acceptance; 04 defines templates; AGENTS.md directs Codex; 06 records open gates. New conflicts or ambiguities become decision records, never silent scope reductions. Proposed numbers/technical decisions need validation. Do not treat this pack as proof of customer demand or functioning software.

## 3. Customer journeys
- Prospect: useful public demo → browse templates/pricing → signup → verify → guided onboarding.
- Owner: workspace → choose template or blank → personalize → configure rules → test → publish → embed or link → receive lead → quote/PDF → customer acceptance → owner confirms booking → mark outcome → analytics → billing.
- Customer: hosted/inline/popup form → accessible questions → price/range/manual mode → contact details and request → confirmation → optional secure quote acceptance link. No account, no claimed reserved slot or charged deposit in V1.
- Admin: MFA → template authoring/QA/publish → account and billing health → audited support actions → resource and incident monitoring. No silent impersonation.

## 4. Module inventory and dependencies
| ID | Module | Release | Scope | Dependencies |
| --- | --- | --- | --- | --- |
| M01 | Marketing website | 0.4 | Homepage, pricing, industry landing pages, help and legal | M02, M03 |
| M02 | Template marketplace | 0.2–0.4 | Search, filters, free/premium previews, library | M07–M10, M19 |
| M03 | Free business tools | 0.4 | Standalone quote, margin, hourly, pricing, QR tools | M09, M12 |
| M04 | Organic growth | 0.4/1.1 | SEO, onboarding, acquisition tracking; later referrals and agencies | M01–M03, M17 |
| M05 | Account management | 0.1 | Auth, workspace, profile, roles | M20 |
| M06 | Business dashboard | 0.1–0.3 | Onboarding, quick actions, metrics and navigation | M05, M14, M17 |
| M07 | Branding studio | 0.1 | Logo, colours, fonts, cover images, themes | M05, M20 |
| M08 | No-code form builder | 0.2 | Fields, order, conditions, autosave, preview | M05, M07, M09 |
| M09 | Universal pricing engine | 0.2–0.4 | 20 deterministic pricing capabilities | M20 |
| M10 | Testing and publishing | 0.2 | Validation, test studio, versioning and rollback | M08, M09 |
| M11 | Public quote experience | 0.2 | Hosted and embedded interactive estimator, contact capture | M07–M10 |
| M12 | Website integration | 0.2–0.4 | Iframe, popup, link, QR, diagnostics, WordPress connector | M10, M11 |
| M13 | Quotation management | 0.3 | Quote references, manual quotes, PDF, accept/reject, expiry | M09, M14 |
| M14 | Lightweight lead management | 0.2 | Enquiries, statuses, notes, search, CSV | M05, M11 |
| M15 | Sales automation | 0.3–0.4 | Notifications, configurable follow-up and suppression | M13, M14 |
| M16 | Booking and integrations | 0.3/1.1/2.0 | Preferred time, service area; later calendar, webhooks, deposits | M13–M15 |
| M17 | Analytics and ROI | 0.3–0.4 | Funnel, owner-reported wins, acquisition, usage | M11, M14 |
| M18 | Subscriptions | 0.4 | Plan entitlements, quotas, payment lifecycle | M05, M20 |
| M19 | Founder administration | 0.2–0.4 | Internal template studio, health, billing, usage and audit | M05, M08–M10, M18 |
| M20 | Security and reliability | All | RLS, authorization, backups, privacy, CI, monitoring | Cross-cutting |

## 5. Architecture baseline (proposed, confirm in Phase 1)
Modular monolith: Next.js + strict TypeScript + Tailwind CSS; PostgreSQL with Supabase Auth/Storage/RLS; shared pure pricing and schema package; server API and notification outbox; Resend candidate; Cloudflare Workers candidate (verify Next.js runtime, PDF generation, cron and storage compatibility); GitHub private repository; Playwright + unit/integration tests. Paddle first candidate, alternative subject to Indian merchant approval. No production credentials or paid subscriptions in planning. Pin compatible versions after official doc review. Deployment region, data processing/transfer, provider terms, backup tier and PDF runtime are open. Use minimal dependencies and no arbitrary user code.

Logical data flow: public/owner/admin UI → API validation/authorization → domain services → shared deterministic pricing package → DB. Public render uses sanitized published config and cache keyed by immutable version. Lead + quote snapshot + notification outbox created atomically. Worker sends/retries idempotently. Billing webhooks verified and deduplicated, entitlement checked server-side. Public form iframe is isolated from admin session. Design for provider substitution, not premature microservices.

Data model (conceptual, not approved DDL): workspaces/memberships; brand_assets; templates/template_versions; forms/form_drafts/form_versions; pricing_test_cases; leads/quote_snapshots/quote_versions; quote_acceptance_tokens; booking_requests; lead_events; analytics_events; notification_outbox/followup_jobs; suppression_records; subscriptions/plan_entitlements/usage_counters/webhook_events; audit_events. Every tenant-owned row and storage object carries workspace scope; composite foreign keys prevent cross-tenant associations. Public IDs are random; public slugs unique; immutable published config and quote snapshots record engine version, amounts, currency, timestamps and owner decisions. No payment card data. Retention and deletion policy must define lawful retention of immutable records versus personal-data erasure.

API contracts to specify in Phase 1:
| Endpoint (candidate) | Access | Contract |
| --- | --- | --- |
| GET /api/templates | public | Published template metadata + synthetic demo config; no tenant data |
| POST /api/forms | owner | Create draft; validate membership and quota |
| PATCH /api/forms/:id/draft | owner | Schema validation + optimistic revision; 409 conflict |
| POST /api/forms/:id/publish | owner | Validate rules, entitlement, atomic immutable version |
| GET /api/public/forms/:id | public | Sanitized active config/version; cache, safe unavailable fallback |
| POST /api/public/forms/:id/estimate | public | Validate answers and version; no contact needed |
| POST /api/public/forms/:id/leads | public | Recompute; reject stale version; idempotency key; transaction + outbox |
| GET/PATCH /api/leads/:id | owner | Scoped list/detail and allowed transition; export separate |
| POST /api/quotes/:id/send | owner | Persist snapshot and enqueue; signed expiring public action link |
| POST /api/public/quotes/:token/decision | public token | Expiry and one-time decision; acceptance is not confirmed booking |
| POST /api/billing/checkout | owner | Server-selected plan; sandbox initially |
| POST /api/billing/webhook | provider | Raw signature check; deduplicate; reconcile authoritative provider state |

## 6. UI route inventory
Public: homepage, features, pricing, templates/search, template detail/demo, free tools, integrations, help, contact/legal. Auth: signup/login/verify/forgot/reset. Owner: onboarding, dashboard, profile, branding, forms, choose template, builder, rules, tests, preview, publish/integrate, quote list/detail, lead list/detail, automation, booking requests, ROI analytics, billing, settings. Customer: /q/[slug], /embed/[publicId], popup, contact, summary, accept/reject, confirmation. Admin: overview, customers, billing, template studio/publish, revenue/acquisition, usage/email/system health, support and audit. Reuse components; screen types are not distinct codebases. Route structure provisional.

## 7. Development phases & release gates
| Phase | Output | Exit gate |
| --- | --- | --- |
| 0 / planning | Six documents, decision log, evidence backlog | Founder approves planning baseline. Track demand validation. |
| 1 / design | Repository inventory, UX, wireframes, ADRs, threat model, data/API schemas, cost estimate, implementation plan | Approve diagrams and contracts; no paid services or production changes |
| 2 / V0.1 | Auth, workspace, RLS, dashboard, branding, CI | Two-tenant negative tests and auth/branding tests pass |
| 3 / V0.2 | Form builder, template studio, shared engine, test/publish/rollback | Golden fixtures, draft recovery, no-code usability pass |
| 4 / V0.2 | Hosted/iframe, leads, email and baseline analytics | Real browser integration + persisted idempotent lead and retry; privacy before real data |
| 5 / V0.3 | PDF/acceptance, follow-ups, popup/diagnostics, booking, library, beta | Nontechnical owners test; documented willingness to pay; fix blockers |
| 6 / V0.4 → V1.0 | Billing, admin, SEO/tools, WordPress connector, all P0 quality and compliance | V1 launch checklist in 03; marketplace submission/approval external; founder approval before payments/public release |
| 7 / V1.1+ | Agency, referrals, calendar, Wix, expansion | Evidence-led prioritization, measured retention/CAC, budget approval |

Release mapping reconciles the earlier version plan with phase IDs: foundational V0.1; internal end-to-end V0.2; private beta V0.3; commercial candidate V0.4; V1.0 public. P0 is launch scope, not first sprint. P1/P2 are not silently moved into V1. Security and design run throughout. If marketplace approval delays launch, obtain explicit exception or postpone public launch; never claim listing live before approval.

## 8. Engineering operating method
Founder-approved development can run in parallel with planning. Each task references canonical requirement IDs, files, dependencies, planned tests and budget impact. Define done: code reviewed, tests actually executed and results recorded, no release blockers, docs and migration rollback updated, no secrets, user-facing demo and founder sign-off. Preserve known working features. Use one bounded task per Codex run and separate branch/commit; do not auto-merge, deploy or enable paid plans. Update decision log, status, evidence and PESR trace on every task. Never mark an unrun test as passed.

## 9. Commercial baseline
Free / Starter $9 / Growth $19 monthly; Agency $79 later. Annual $90/$190/$790 proposed. Free has one active form; paid 3/10/30. Free templates and all previews; paid standard/advanced per plan. Quotas are design assumptions, not approved entitlement commitments: views 1k/10k/50k/150k; leads 30/300/2k/6k; emails 60/600/4k/12k; agency workspaces 10. Server enforcement, explicit notices at 70/90/100%, controlled grace, fallback contact; never silently drop leads. No surprise charges. See 06 for budget, approvals and demand gates.

References for revalidation: original InstantQuote Master Blueprint v1.0 and Phase 0 conversation; https://supabase.com/docs/guides/database/postgres/row-level-security ; https://developer.wordpress.org/plugins/wordpress-org/detailed-plugin-guidelines/ ; https://www.w3.org/TR/WCAG22/ . No current provider approval inferred.

### Proposed plan entitlement matrix (confirm before V0.4)
| Capability | Free | Starter | Growth | Agency (later) |
| --- | --- | --- | --- | --- |
| Monthly / annual | $0 | $9 / $90 | $19 / $190 | $79 / $790 |
| Templates | 20 free + all previews | Free + standard premium | All | All |
| Active forms | 1 | 3 | 10 | 30 |
| Hosted/embedded forms, logo, QR | Yes | Yes | Yes | Yes |
| Full branding / remove SaaS credit | Basic branding; credits only as permitted | Yes | Yes | Yes |
| Lead management and basic export | Basic | Yes | Yes | Yes |
| PDF/acceptance | Preview | Yes | Yes | Yes |
| Conditional logic | Basic | Standard | Advanced | Advanced |
| Follow-ups | No | Limited | Full within quota | Full within quota |
| Analytics | Basic | Basic | Advanced | Advanced |
| Workspaces | 1 | 1 | 1 | Up to 10 proposed |

Free public tools candidate list: quote generator, service pricing, hourly rate, profit margin, discount, cleaning pricing, photography package, break-even, QR link and package pricing builder. First five core capabilities plus QR can share the same components; decide remaining standalone pages based on unique user value and search demand. No unverified SEO ranking claims.
