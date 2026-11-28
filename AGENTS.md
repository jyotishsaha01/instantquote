# AGENTS.md — InstantQuote development rules

## Mission and authority
Build one lightweight, configurable, multi-tenant, no-code quotation-to-conversion SaaS for global service businesses. Use the [resource index](resources/README.md) and the [v2.2 master](resources/product/InstantQuote_Master_Knowledge_v2.2.md) for current product requirements. Preserve M01–M20, Mxx-Rxx, F01–F47, N01–N10 and the PESR crosswalk. Follow direct founder approvals for scope, development, spending and release. Use the [decision and conflict log](resources/CHANGELOG.md) when sources disagree. Founder-approved development can proceed alongside planning.

**Active development priority.** Follow the [Phase 2 Implementation Addendum](resources/product/InstantQuote_Phase_2_Implementation_Addendum.md) and work only on the founder-authorized stage identified in [STATUS.md](docs/STATUS.md). Obtain explicit approval before advancing through stages 2.1–2.10. Preserve the later-phase checkpoint and keep later-phase work paused through Phase 2 technical sign-off.

## Non-negotiable constraints
- Inspect existing files, git status, instructions, dependencies and repo conventions before changes. Preserve working code and user changes; no reinitialization, deletion, destructive migration, force push or auto merge.
- One bounded task per run. Plan and identify requirement IDs, dependencies and acceptance tests first; implement only authorized scope. No full CRM, ERP, payroll, native apps, mandatory AI or separate tenant codebases. Shared components/config and deterministic pricing; no arbitrary eval/HTML/CSS.
- Proposed stack Next.js/TypeScript/Tailwind, PostgreSQL/Supabase, provider adapters; verify current official docs/runtime compatibility and versions before implementation. Pin dependencies/lockfile; no unnecessary libraries. Use local fixtures/sandbox only by default. No paid services, production deployment, public launch, live billing, customer communications or real data without explicit approval. Never request or expose keys in prompts, commits or logs; server-only secrets; .env.example placeholders.
- Security is mandatory: workspace scoped authorization on server and DB, RLS for exposed tables, explicit least privilege grants, composite ownership constraints, no service-role key in browser, no user-editable metadata for authorization. Verify storage paths and two-tenant negative access. Validate public inputs, signatures, tokens and quotas; rate limit; escape output. No secrets/PII in logs. No security-definer shortcut; justify and restrict if unavoidable. Public only sees immutable published config. Do not trust client totals.
- Price engine: decimal/fixed-point deterministic math; defined order, rounding, conditional fields, versioned snapshots; validate server-side. Idempotent transactional lead + outbox; no silent drops. Quote acceptance is not confirmed booking or payment. Keep free designs professional, premium previews accessible, clear entitlements/grace.
- Premium UX across ALL industries, same design system; responsive/accessibility, keyboard, clear errors, autosave and preview; copy/paste/verify integration, hosted fallback. Wedding example is quality reference only. No competitor code/design copying or unlicensed assets.
- Keep costs within prototype INR 5,000 and target fixed INR 6,000/month; flag projected increases. No ads initially. Measure usage and protect public endpoints. Do not represent targets as achieved metrics.

## Required workflow
1. Use the private GitHub repository as the source of truth. Fetch and synchronize the current development branch before starting an approved task.
2. Read the applicable requirements and status. Reuse verified repository knowledge and test evidence. Cover scope, dependencies, targeted tests and risks, and stop at gates that still require approval.
3. Make the smallest coherent change and use existing test conventions. Target 85% application development, 10% essential testing and 5% documentation. Run the security checks the change requires. Record acceptance IDs, the exact verification commands and the actual results.
4. Keep progress and evidence updates concise. Review the outgoing changes for credentials, secrets and sensitive data, then commit and push the task's code, migrations, essential tests and progress updates to the corresponding development branch.
5. Obtain founder approval to advance to a new task, merge into `main`, deploy or spend. Record approved documentation changes in Git so Codex, Gemini and other tools can resume from the branch.

## Token Efficiency & Development Execution Policy

- Start with the [resource index](resources/README.md), [current status](docs/STATUS.md) and the assigned task. Use the [module map](resources/requirements/MODULE_MAP.md) to open only the requirements, PESR entries, source files and dependencies the task needs.
- Use the library as a reference. Reserve comprehensive reading, summarizing, auditing, reorganization and reconciliation for initial onboarding, significant requirement changes, major architecture decisions or an explicit request.
- Reuse approved plans, completed work and verified evidence. Repeat work or verification only for a technical reason such as a changed dependency, a regression risk or missing evidence.
- Prioritize working software, security, essential tests and defect resolution. Keep updates concise and change the docs when requirements, decisions, progress or evidence materially change.
- Preserve all approved requirements and mandatory security, legal and quality standards. Choose verification based on the change and its risks.
- Proceed directly when context and authority are sufficient. Ask only for decisions or approvals that are still required.
