# 05 | Codex Development Instructions & Execution Playbook

Version 2.0 • Use root AGENTS.md as durable repository guidance; this file expands execution procedure. This pack does not contain application source code. Do not create external accounts, enable billing or deploy by importing it. If repository already exists, merge instructions manually rather than replace its existing AGENTS.md or overwrite working files.

## 1. Setup
1. Use the private GitHub repository. Extract any development pack locally and review conflicts before merging its instructions with owner approval. Check `git status` and the current branch before changes. Keep secrets and .env files out of Git and protect any third-party code and data from unauthorized disclosure.
2. Open the repository in Codex, not the ZIP itself. Ask for Phase 1.1 inventory/design task using `START_PHASE_1_PROMPT.md`. Use a strong coding/reasoning model available in your Codex interface; high effort for architecture/security/complex pricing, moderate for routine bounded tasks. Model names and availability may differ; do not assume plan access. Review each result before continuing.
3. Read official documentation before choosing dependencies, hosting runtime, Supabase setup, auth/RLS, email and billing. Verify licenses and costs. Keep local/staging separate from production and use test credentials only after approval. Never share real keys in chat. No full app in one prompt.

## 2. Phase 1 design tasks (no implementation)
| Task | Deliverable | Acceptance |
| --- | --- | --- |
| 1.1 | Repository audit + project inventory | Identify greenfield vs existing, actual stack, current files, git status, instructions; no changes except planning docs if approved |
| 1.2 | UX design + screen map | Owner/customer/admin flows, state diagrams, reusable design tokens and varied template wireframes; accessibility and mobile |
| 1.3 | System architecture ADRs | Modular monolith, hosting compatibility, provider alternatives, data region, cost and dependency choices |
| 1.4 | Data model + API contracts | ERD, scoped FK/roles, RLS policy matrix, storage, versioning, idempotency, endpoint schemas |
| 1.5 | Pricing specification + fixtures | 20 rule semantics, order, money, currency/tax, conditional graph, golden cases |
| 1.6 | Threat model and test strategy | Attack surfaces, tenant isolation, session/role, upload, embed, webhooks, PII, rate limit, CI and recovery |
| 1.7 | Implementation work breakdown | Tasks by ID, dependency, release, acceptance, budget, migration/rollback and evidence plan |
| 1.8 | Phase 1 sign-off | Founder reviews docs, decisions and risks and approves the design. Founder-approved development can proceed in parallel. |

## 3. Repeatable task prompt
“Read AGENTS.md and applicable docs. Work only on task [ID] for requirements [IDs]. First inventory existing code and report plan, scope, dependencies, security/cost risks and tests. Do not rewrite unrelated files or add paid services. After authorized implementation, run tests/lint/typecheck/build as relevant, show actual results and evidence. Update STATUS and decision log; summarize changed files, unmet acceptance criteria, blockers and next task. Stop before advancing or deploying; request sign-off.”

## 4. Evidence and review discipline
Use private feature branches (only after approval), small commits, code review and rollback strategy. Do not commit secrets or build artifacts. Review migrations before applying; local/staging first. Tests include actual two-tenant isolation, version snapshot, stale/tampered totals, idempotent lead/email, entitlement/webhook cases, browser/accessibility and restore checks. Test evidence includes command, environment, commit, status and artifact path. A mock UI or skipped test is not a pass. Phase report includes PESR impact, cost, risks, decision IDs and approval. In a blocked task preserve all work, explain limitation and propose smallest next step.

Reference: OpenAI official Codex workflow guide (AGENTS.md repository guidance): https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex . Recheck current product documentation for model/CLI availability before use.
