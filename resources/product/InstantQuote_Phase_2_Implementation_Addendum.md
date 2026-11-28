# InstantQuote — Phase 2 Implementation & Gap Closure Addendum

**Revision:** 1.1 — sequential stage execution | **Requirements discussion:** signed off by founder | **Technical sign-off:** pending

**Purpose:** Complete missing and partially implemented Phase 2 foundation capabilities in the existing application, without rebuilding working features or losing later-phase development. This document is the authoritative Phase 2 discussion addendum. It does not replace the master product requirements, Phase 1 architecture, repository instructions, or current implementation checkpoint. It is not evidence that a feature is implemented.

## 1. Instructions to every development agent

- Read `AGENTS.md`, the existing `STATUS.md` (at its actual repository path), and this addendum once for the gap-closure effort. Consult the master knowledge and architecture documents only for specific unresolved dependencies. Do not generate a new knowledge pack, duplicate status file, or full repository audit.
- Preserve the current authorized branch, working tree, later-phase features, existing migrations, UI conventions, APIs, and tests. Identify and record the actual current checkpoint before changing anything. Do not reset the repository to an older phase, revert user changes, or renumber existing implementation tasks. Do not assume a previously reported commit or test count is still current.
- Use the existing Next.js/TypeScript and Supabase architecture, subject to actual repository evidence. Reuse existing tables, services, components, validators, tests, and authorization helpers. Do not introduce a second authentication system, database, CRM, paid provider, or new infrastructure without approval. Verify relevant official documentation and installed versions when changing integrations.
- Classify each requirement group as VERIFIED WORKING (existing implementation plus relevant evidence), PARTIAL, MISSING, UNVERIFIED, DEFERRED or BLOCKED. Inspect only relevant code, migrations, UI and tests. Run targeted checks only when evidence is absent, stale, or affected by changes. Existing UI alone is not evidence of secure backend functionality. Existing test counts alone do not prove specific coverage.
- Skip new implementation of VERIFIED WORKING features; preserve and include in appropriate regression coverage. Complete PARTIAL features in place. Implement MISSING in the currently authorized stage. For UNVERIFIED, perform the smallest meaningful check; do not automatically rebuild. DEFERRED features must remain clearly tracked, not counted as implemented. BLOCKED means report the exact dependency and next action, not pretend success.
- Keep changes small, independently testable and reviewable. Run focused functional/security tests on changed paths. Perform integrated regression once at Phase 2 closure, not after every small task. Do not compromise security or monetary accuracy to save resources.
- Use existing repository conventions for database migrations. Never reset/drop production data, deploy production changes, enable paid services, push an unapproved branch, or overwrite the master documentation. Use synthetic test accounts/data in authorized non-production environments. Keep secrets out of source code, logs and client bundles. If migration or provider work requires access not granted, report it as blocked.
- Maintain one lightweight checkpoint in existing STATUS.md. A short gap table may be maintained there for this effort, then summarized at closure. Avoid generating another permanent report. Record actual tests and commit/checkpoint, not fabricated evidence. Stop at the end of the currently authorized stage; no automatic stage or phase sign-off, or unrelated next-phase development. Obtain founder approval before starting the next stage.

### Status and scope interpretation

The founder approved completion of the requirements discussion, not implementation. The founder explicitly observed missing workspace switching/security (2.4), multi-user/role functionality and team-limit UI (2.5), and requested implementation of 2.7, 2.8 and 2.9. These are gap signals, not proof that all corresponding backend code is absent. Phase 2.6 security is unverified. Phase 2.1–2.3 were discussed but not technically verified in this review. Preserve any existing logo upload, invitations, owner protections, quotation, publishing, PDF/email and other later features if working.

IDs below are local traceability labels for this addendum, not replacements for existing task IDs. Map existing IDs only where necessary. Mandatory means required for the applicable foundation capability; release gates and proposed/deferred refinements are separately marked. Where older discussions conflict, follow the latest founder-approved product decision; do not silently reinterpret or implement an unapproved commercial proposal.

## 2. Detailed functional and technical requirements

### 2.1 Application foundation and environment configuration — targeted verification

| ID | Requirement and acceptance condition |
|---|---|
| F21-01 | Existing application runs locally with documented commands; TypeScript and production build succeed; Git history and lockfiles preserved. |
| F21-02 | Environment configuration validated at startup; separate local/development and production configuration; no secrets in public environment variables or repository; safe example config. |
| F21-03 | Reuse established navigation, design system, error/loading/empty states and responsive layouts; no unnecessary framework changes. |
| F21-04 | Existing tests runnable; known current checkpoint and migration state recorded; production deployment is not part of this repair. |

### 2.2 Supabase backend integration — targeted verification

| ID | Requirement and acceptance condition |
|---|---|
| F22-01 | Existing Supabase Auth, PostgreSQL, Storage and server/client integration work with valid environment configuration. One shared database, scoped by workspace. |
| F22-02 | Version-controlled migrations, constraints and indexes match active schema. New schema changes additive/safe where possible, with data-preserving migration and rollback/forward-fix plan. |
| F22-03 | Data API grants and RLS restrict exposed tables; browser uses only publishable/appropriate public credentials. Privileged credentials server-only, narrowly scoped use. |
| F22-04 | Private storage access scoped; shared assets reused, authorized published assets deliberately public; validate file type and size. Errors handled safely. |
| F22-05 | Avoid costly queries; paginate, index membership/tenant lookups, use appropriate caching, and track storage/usage before launch. No new infrastructure by default. |
| F22-06 | Release gate: confirm backup coverage including stored object bytes, restore procedure and tested recovery; target daily backup, 7-day retention, RPO 24h/RTO 4h subject to provider and budget feasibility. Usage budget alerts at proposed 50/75/90/100% thresholds before commercial scaling. |

### 2.3 Authentication and account management — targeted verification

| ID | Requirement and acceptance condition |
|---|---|
| F23-01 | Email/password signup, verification, login/logout, password visibility and clear errors; no card, phone, GST or registration documents required for free signup. Registration form target under 1 minute, excluding delivery latency. |
| F23-02 | Forgot/reset password, expiring secure recovery links, duplicate account handling, safe generic responses, secure session renewal and protected routes. Verify identity server-side, not solely browser state. |
| F23-03 | Edit personal name and email, change password with appropriate reauthentication; account identity separate from business profile. Optional profile image if supported. |
| F23-04 | Rate limits, safe redirect allowlists, abuse protection when needed; no authorization from user-editable metadata. Revalidate sensitive actions and current workspace membership. |
| F23-05 | Release gate: real external verification/reset/invitation email delivery, appropriate production SMTP configuration (planned SES subject to approval), founder admin MFA, applicable privacy export/deletion with last-owner checks. Do not configure paid services without authorization. |
| F23-06 | Optional/deferred: Google sign-in if approved and useful; no mandatory SMS or other paid authentication channel. End customers do not need an account for public quotation flows. |

### 2.4 Workspace management — confirmed gaps

| ID | Requirement and acceptance condition |
|---|---|
| F24-01 | Separate personal account from workspace. Support membership in multiple independent businesses, with separate business profile, branding, quotations, leads, members and applicable entitlements. |
| F24-02 | Authorized creation of a workspace and initial owner membership in one transaction; no orphaned workspace, duplicate membership or unauthorized ownership. Existing single-workspace accounts retain their data. |
| F24-03 | Minimal setup: business name, industry, country, editable currency and timezone defaults. Website optional. Use ISO currency and IANA timezone, no hardcoded geography assumptions. |
| F24-04 | Dashboard workspace switcher lists only authorized workspaces and appropriate roles; switch without logout; restore authorized selection after refresh/login with safe fallback when access removed. |
| F24-05 | On switching, reset/isolate cache, in-flight requests, drafts, selection and permission state. All workspace-scoped screens and actions use correct workspace. Never rely on client-selected ID alone. |
| F24-06 | Authorized ownership transfer, leaving workspace, last-owner protection, and safe confirmation for destructive actions. Personal account deletion cannot accidentally delete shared workspace. Archive/reversible closure proposed, not a mandatory new feature. |
| F24-07 | Support server-side entitlement checks at the creation boundary. Until billing, preserve existing safe creation restrictions; allow multi-workspace testing with authorized synthetic data, do not allow unlimited free creation by default. Commercial limits deferred to billing approval. Invited membership is distinct from creating/owning a workspace. |

### 2.5 Team invitations, roles and permissions — confirmed gaps

| ID | Requirement and acceptance condition |
|---|---|
| F25-01 | Multiple authenticated users per workspace. Membership uniquely links identity and workspace. Roles Owner, Manager, Member; platform founder admin separate. |
| F25-02 | Owner-managed Team screen: view members, invite by email, assign Manager/Member, show pending invitation status, resend/cancel, change roles and remove users. Preserve existing UI and working functionality. |
| F25-03 | Secure expiring single-use invitations; enforce intended verified email, correct workspace and role; prevent duplicate pending invitations/memberships; atomic acceptance; cancelled/expired/replayed/wrong-email invitations denied. Seven-day expiry is proposed; reuse existing safe expiry if present. |
| F25-04 | Existing or new user logs in/creates verified identity then accepts invitation. Workspace available in switcher. No subscription purchase required merely to accept a valid invitation. |
| F25-05 | Enforce permissions on API/database and UI. Prevent self-promotion, unauthorized invitation, role change, owner transfer or member removal. Last-owner protection must hold even under concurrent requests. |
| F25-06 | Membership removal and role changes enforced on subsequent protected requests even with existing login/JWT. Revalidate access using authoritative membership records; do not rely solely on stale role claims. |
| F25-07 | Record security-sensitive invitations, removals and role/ownership changes in existing audit mechanism or minimal protected audit record. Owner-visible audit history UI is a proposed refinement. |
| F25-08 | Billing phase: enforce actual approved seat limits atomically and show current usage/allowance, including how pending invitations are counted. Do not hardcode illustrative subscription plans. |

**Permission baseline (proposed detailed matrix; use existing approved matrix if present, and report material conflicts rather than silently broadening access):**

| Action | Owner | Manager | Member |
|---|---|---|---|
| View authorized workspace / switch | Yes | Yes | Yes |
| Edit business profile and branding | Yes | Yes | No |
| Browse templates | Yes | Yes | Yes |
| Create/edit/publish quotation forms and pricing | Yes | Yes | No |
| Create/send formal quotations; manage enquiries | Yes | Yes | Yes |
| Configure automation, view analytics, export business data | Yes | Yes | No |
| Invite/remove users, change roles | Yes | No | No |
| Transfer ownership/delete workspace | Yes, with safeguards | No | No |
| Manage subscription/invoices | Yes | No | No |
| View security audit history | Yes | No | No |
| Access unauthorized workspace | No | No | No |

Prefer three predefined roles; do not build a custom permission editor. UI hiding is convenience only, not authorization. Role features for later modules must remain governed by the same policy when those modules exist.

### 2.6 Multi-tenant security and isolation — critical verification/repair

| ID | Requirement and acceptance condition |
|---|---|
| F26-01 | All private tenant-owned data is scoped by workspace; enforce membership and action permissions across reads/writes/deletes, API routes, server actions, storage, database functions and views. Shared templates are read-only to business users. |
| F26-02 | Enable appropriate RLS on exposed tables; policies restrict rows using authoritative membership, with insert/update checks preventing tenant reassignment. Restrict grants and privileged functions/views; no broad service-role workaround. |
| F26-03 | Database relationships prevent cross-tenant references; use workspace-aware keys/constraints as appropriate. Transactions enforce membership/ownership invariants. Index authorization lookups. |
| F26-04 | Private files scoped by workspace with authorized access and safe replacement/deletion. Signed links or other appropriate controls for private PDFs. Published brand assets may be public only by deliberate design. |
| F26-05 | Cache, queries, in-flight operations, exports, notifications and background processing must not cross tenant boundaries. Recheck removed/demoted members. |
| F26-06 | Public hosted/embed forms expose only approved published configuration; no draft/private customer data. Validate submission schema, rate limit/abuse controls, compute prices server-side, and prevent duplicate submission. Formal quote links are securely scoped and revocable/expiring where applicable. |
| F26-07 | No private data in logs, client bundles or public errors. Use least privilege; founder access is narrowly controlled and audited. Validate direct API/database access, not just navigation. |

### 2.7 Business profile and branding — founder requested completion

| ID | Requirement and acceptance condition |
|---|---|
| F27-01 | Workspace profile: business name, industry, country, currency, timezone; optional email, phone, website, address, description, tax registration, quotation validity and business terms. Social links optional proposal. Fields persist and populate applicable customer-facing outputs. |
| F27-02 | Global branding: logo upload/replace/remove, primary/secondary/background/text colours, readable contrast, supported font selection, cover image, safe button styles and CTA. Use existing image/branding components; no custom arbitrary HTML/CSS/JS. |
| F27-03 | Workspace defaults inherited by forms; individual template/form overrides where supported. Reset override to inherited/default configuration. Reuse template customization rather than rebuild a design engine. |
| F27-04 | Desktop/mobile preview uses same rendering rules as customer-facing form. Preserve responsive layout, keyboard access, contrast and safe fallback values. |
| F27-05 | Branding persists across sessions/devices, loads correct workspace, scoped asset access. Validate content type, size and safe formats. Proposed stored limits: logo/profile image 250 KB, cover/template image 1 MB; preserve existing approved upload limits and compress when practical. |
| F27-06 | Apply branding to hosted and embedded forms, applicable quote PDFs, emails and customer-facing quote/confirmation pages. Do not alter previously issued historical quotation snapshots. Draft changes do not silently change published forms. |
| F27-07 | Advanced layout options and removal of InstantQuote branding are billing/design refinements. Implement only approved basic layout options now; enforce paid branding removal once entitlements are active. Do not hardcode plan rules. |

### 2.8 Dashboard and onboarding — founder requested completion

| ID | Requirement and acceptance condition |
|---|---|
| F28-01 | Professional workspace dashboard, responsive at small screen sizes, with accurate business identity, accessible navigation and helpful loading/error/empty states. Reuse existing layout. |
| F28-02 | Guided resumable onboarding: create workspace, business setup, branding, select relevant template, configure/test pricing, publish, share/embed, submit test enquiry. Skip optional steps; completion driven by persisted actual actions, not arbitrary checkboxes. Dismiss and resume. |
| F28-03 | Core usability targets: registration form about 1 minute; first basic template-based publication about 5 minutes; embed about 2 additional minutes. These are unvalidated targets; measure with real users before claiming success. |
| F28-04 | Quick actions point to working screens (create/edit form, browse templates, view leads, share/integrate). Role-aware navigation; hide or clearly mark unavailable features; backend remains authoritative. |
| F28-05 | Display real workspace-scoped counts for existing active/draft forms and enquiries, recent enquiries/activity, and appropriate empty states. No fabricated metrics or placeholders presented as live data. |
| F28-06 | Analytics phase: view counts, accepted quotes, won/lost internal statuses, conversion definition, reported won value (not verified revenue), best-performing forms, charts/date filters. Compute only from available evidence; no double counting. |
| F28-07 | Billing phase: actual plan usage, remaining allowance, renewal information, quota warnings and upgrade path. Reuse real entitlement service, not hardcoded examples. |
| F28-08 | Notifications/help: reuse existing application events, surface actionable enquiry/invitation/quote acceptance/email failure and integration notices where implemented. A full notification centre is a proposed refinement, not a new foundational event platform. Contextual self-service help, no mandatory calls. |

### 2.9 Persistent storage and data management — founder requested completion

| ID | Requirement and acceptance condition |
|---|---|
| F29-01 | Supabase is authoritative for business profiles, workspaces, membership/roles, branding, quotation forms/pricing, drafts/published versions, enquiries, formal quotes and applicable implemented email/analytics/billing/audit settings. Reuse existing schema; introduce future-module tables only when needed. |
| F29-02 | Browser storage only for non-sensitive preferences, transient UI/preview or carefully scoped recovery. Never authoritative for permissions, business records or subscription state. Migrate existing persisted data safely if needed; no silent data loss or duplicate imports. |
| F29-03 | Save and reload across refresh, logout/login, browsers/devices. Autosave applicable editable configuration with debounce, visible saving/saved/error states and safe retry. Acknowledge saved only after database confirmation. Protect unsaved work on network interruption or switching. Avoid storing sensitive customer data in browser. |
| F29-04 | Draft and published versions distinct. Publish validates and atomically activates version; previous published records and issued quote snapshots retain original pricing, currency, relevant branding and terms. Reuse version/quote machinery if already implemented. |
| F29-05 | Use exact decimal/fixed-point pricing, authoritative server recalculation, stable currency context and existing supported pricing features. If prices change before submission, present updated amount and reconfirm where needed. No silent recalculation of issued quotes. |
| F29-06 | Use idempotent submission/appropriate uniqueness and transactions for duplicate enquiry and related writes; failures leave no orphaned records. Use revision checks or equivalent for conflicting concurrent edits. No complex real-time collaboration. |
| F29-07 | Basic exports of authorized customer/quote data and applicable personal data; appropriate confirmation, role/ownership and retention checks for deletions. Protect historical records and audit data. Full retention automation and applicable legal processes before release. |
| F29-08 | Paginate lists; index appropriate queries; optimize images, share assets, avoid excessive autosave writes, cache public configurations safely, aggregate analytics as needed. PDF generation/storage approach must preserve issued document fidelity. No speculative infrastructure. |

### 2.10 Testing and technical sign-off — mandatory closure gate

Use actual relevant test files and existing test commands. Add targeted tests for newly implemented or repaired requirements. At final closure, run integrated unit/integration/E2E as applicable, typecheck and production build. Use at least two synthetic workspaces, distinct owners, manager/member accounts, a multi-workspace user, and unauthenticated public visitor. Do not test with real customer data without permission.

| Gate | Required evidence |
|---|---|
| T01 Authentication | Registration/verification, login/logout, reset, expiry, protected access, safe errors; external email delivery release-gated if credentials unavailable. |
| T02 Workspace lifecycle | Creation/initial owner transaction, authorized switching/persistence, refresh/cross-device, no stale cache or in-flight leak, ownership/last-owner invariants. |
| T03 Team | Invite/accept/resend/cancel/expiry/replay/wrong email, duplicate prevention, role enforcement, member removal and immediate subsequent access denial. Concurrent ownership protection. |
| T04 Cross-tenant | A cannot read/insert/update/delete B private records, manipulate IDs, reassign tenant, export B data, access private files, or bypass through direct APIs/database views/functions. Anonymous access limited to explicitly public resources. |
| T05 Branding | Profile/logo/colour save, invalid files rejected, defaults/overrides, correct mobile preview and workspace isolation, consistency in existing customer-facing outputs. |
| T06 Onboarding/dashboard | Real counts and completion, correct navigation by role, useful empty/loading/error states, actual end-to-end first publish/share workflow, responsive layout. |
| T07 Data integrity | Refresh/cross-browser persistence, save failures/retry, conflicts, duplicate submissions, draft/publish separation, original historical price/version retained. |
| T08 Existing features | Regression on previously working quote builder/pricing, public hosted/embed forms, leads, formal quotation, PDF/email and acceptance/contact functionality where present. Latest product decision: no customer-facing Reject/Decline or dedicated revision-request feature; retain internal declined/lost state, business revisions, historical records, approved contact/acceptance options. |
| T09 Engineering | Existing automated suites, typecheck/build, migrations tested on authorized non-production data, no secrets or new high-risk dependencies, review and rollback plan. Report actual commands/results, failures and blockers. |

No sign-off if any critical tenant/authorization/data-integrity test fails or evidence is missing. A blocked external production provider is a separate release gate, not a passing result. Do not claim security certification. Founder approves technical sign-off after reviewing evidence.

## 3. Sequential stage execution — founder-approved revision 1.1

This section supersedes the previous five-package execution plan. Work through 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9 and 2.10 in that order. Start only the stage explicitly authorized by the founder. Do not perform a whole-phase gap audit at the start. For each stage, read its requirements and inspect only relevant implementation and existing test evidence, classify gaps, immediately implement or repair applicable missing/partial functionality, and run focused verification. Skip redevelopment of verified working functionality, not missing features. If every applicable requirement is verified, report evidence without unnecessary code changes. A missing or failing mandatory requirement blocks stage sign-off; distinguish approved deferred release gates from incomplete core functionality. Do not advance until the founder approves the stage. Preserve later-phase code and record its paused checkpoint; do not resume next-phase work until Phase 2 technical sign-off.

| Stage | Scope | Completion boundary |
|---|---|---|
| 2.1 | F21-01..04 | Existing application foundation, environment, build and test commands verified; checkpoint preserved. |
| 2.2 | F22-01..06 | Applicable backend integration, migrations, access and storage foundations verified; external release gates separately recorded. |
| 2.3 | F23-01..06 | Applicable authentication/account flows and server-side protection verified. |
| 2.4 | F24 | Workspace lifecycle and switching verified, with required membership, persistence and authorization protections. |
| 2.5 | F25 | Team membership, invitations and role permissions verified, including revocation and last-owner protection. |
| 2.6 | F26 | Cross-tenant, API, database, storage and public-flow security verified for applicable functionality. |
| 2.7 | F27 | Business profile, branding, persistence and applicable output consistency verified. |
| 2.8 | F28 | Workspace-aware dashboard, onboarding and real available data verified. |
| 2.9 | F29 | Remaining applicable persistence, data integrity, versioning and recovery requirements verified. |
| 2.10 | T01..T09 | Integrated regression, functional/security gates and actual evidence reviewed for founder technical sign-off. |

Dependency exception: implement the minimum necessary safe prerequisite from another stage when needed to complete the authorized stage (for example workspace-scoped persistence, membership checks and RLS before exposing workspace switching). Record the prerequisite and evidence under its original requirement ID; do not automatically approve or start that later stage. Reuse the evidence when its stage is reached. If a dependency cannot safely be resolved within the stage, report it as blocked and request a scope decision rather than bypassing security. On interruption, resume the first unfinished requirement from STATUS.md and current diff; do not restart. Preserve existing functionality, repository numbering and development checkpoint. Do not repeat a full regression for every stage; run targeted checks now and integrated regression at 2.10, with additional affected-path regression where changes warrant it.

## 4. Deferred commercial decisions and release gates

The following figures were discussed as proposals, not final approval: Free/Starter/Growth/Agency at $0/$9/$19/$79 monthly; proposed owned workspace limits 1/1/1/up to 10; proposed team allowance 2/3/10/30 (Agency across managed workspaces). Team allowance counts and workspace/subscription ownership model need final approval in billing. Do not implement contradictory free-workspace bypasses or hardcode these figures. Existing approved entitlements take precedence. UI plan usage must come from actual entitlement/counter data when active.

Advanced branding/layout, full analytics, notification centre, Google sign-in, automated retention and archive features are refinements, not blockers for foundation implementation unless explicitly approved. Production SMTP/email delivery, founder MFA, applicable export/deletion/privacy controls, tested backup/restore, billing entitlements, and external release checks remain commercial-release requirements. Distinguish deferred commercial requirements from missing core functionality.

## 5. Minimal STATUS.md update and agent handoff

Reuse the existing checkpoint format. Suggested compact addition during repair (do not create another STATUS.md):

- Current checkpoint: existing later-phase task/branch/commit, paused or completed as actually observed.
- Completed: founder-approved stages and requirement IDs verified/implemented, short evidence reference.
- Current task: active Phase 2 stage and first unfinished requirement; awaiting founder approval if verification is complete.
- Next tasks: remaining stages in sequence; original checkpoint resume target after Phase 2 technical sign-off.
- Blockers/latest checks: unresolved/deferred requirements, actual test commands/results, migration/credential constraints, relevant commit. Founder technical approval pending.

A compact gap map for the authorized stage can group IDs: `F24-01..05 | PARTIAL | existing evidence/gap | 2.4`. Keep it current only when status changes. No separate repeated audits, duplicated documentation, or inflated percentage completion. Do not mark "done" solely because code exists or a UI renders. Preserve the repository's existing test evidence and task numbering.

## 6. Approval record

Basis: Phase 2 requirements discussion and founder's manual observations in the current project conversation. Requirements discussion signed off; technical implementation, repository/database verification and commercial release approval outstanding. No repo inspection or code changes performed by this document's author. Exact legacy Phase 2 document path not established; supersede only a confirmed Phase 2-specific requirements document, and retain the master/architecture documents. In any conflict, stop only the affected requirement, state the conflict and proceed with independent approved work. Each stage requires founder review of its evidence before advancing; Phase 2 technical sign-off requires founder review of the integrated 2.10 evidence.
