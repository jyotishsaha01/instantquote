# InstantQuote implementation status

## Current checkpoint

Phase 5 conversion continues on `milestone-2/foundation`. Follow [Master Knowledge v2.2 and the Phase 1 addendum](../resources/README.md) for task requirements and Git for the latest committed revision. Phase 0 competitor evidence is [preliminary](research/P0-01-competitor-benchmark.md). Customer demand validation stays open.

## Completed

- Foundation at `9fdade5`, role enforcement at `f12d637`, and invitations at `ce96517`. Local auth, workspace profiles, branding and tenant roles verified. [Historical verification](progress.md)
- P3-02 and P3-03. Persistent drafts, independent forms, immutable published versions, archive, restore, hosted links and inline embeds verified.
- P4-02 at `c5daec9`. Server-recomputed enquiry snapshots, stale reconfirmation, duplicate prevention and isolated Mailpit retries verified. [Requirement-to-test evidence](requirements-traceability.md#evidence-and-approval-register)
- Workspace time zones at `f3f0199`. Country picker, saved IANA zone, DST and immutable publication timestamp tests passed.
- Phase 5.2 at `909bc16` (`M13-R01`, `P1.8-C02`). Owners and admins can issue one initial formal quotation per saved exact estimate. The server verifies pricing and enforces five distinct Free issues per workspace per UTC month.
- Phase 5.4 at `45c9f80` (`M13-R02`). Branded PDFs use the immutable issued snapshot and retained logo. Repeat downloads leave the issuance allowance unchanged.
- Phase 5.5 at `780fde6`. Customer links grant access to the issued snapshot and PDF until replacement, revocation, supersession, or expiry.

- Internal quotation outcomes. Workspace managers can record open, won, declined and lost with revision-linked history and stale-edit protection. Customer acceptance remains independent.

## Current task

**Phase 5.7 and 5.8 customer quotation options** (`M13-R03`, `M13-R04`, `QP08`, `CUS06/CUS07`) are complete locally under the approved refinement. Customer actions are viewing, PDF download, optional online acceptance, and enabled WhatsApp, email or telephone links. Acceptance records one timestamp per issued version. Questions, negotiation and revision discussions use the enabled contact channels. Declined and lost outcomes and quotation revisions belong to the workspace workflow. [Integration tests](../tests/foundation.integration.mjs)

**P4-03 enquiry follow-up** (`M14-R01`, `F20`) is complete locally. Workspace managers can search and filter saved enquiries, update notes and status, and view recent status changes. Version checks protect against stale edits.

## Next tasks

1. Phase 5.1. Create standalone manual quotations with server-verified pricing.
2. Phase 5.9. Issue immutable revisions and supersede prior quotation links.
3. Phase 5.15. Add conversion reporting from recorded quotation and enquiry outcomes.
4. Phase 5.3. Reuse saved services when preparing manual quotations.
5. Phase 5.6. Issue eligible exact quotations automatically when enabled.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Direct manual quotations and repricing, persistent formal drafts, revisions, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- PDF export rejects characters outside the embedded font's coverage to preserve document fidelity. Additional script coverage remains open.
- Migration `20261128233000` applied locally. `npm test` passed 11 tests. `npm run test:integration` passed 48 scenarios, including `TC-M13-R03-03` for optional acceptance, validated contact settings, concurrent retries and preserved records. Type checking, build and local Supabase security advisors passed.
- Chrome at 320px verified enabling and disabling contact links, customer acceptance, the business receipt, PDF access and invalidation after revocation.
- Migration `20261128234000` passed local security checks. Twelve unit tests and 22 scoped enquiry integration scenarios passed, including `TC-M14-R01-01`. Type checking, build and mobile Chrome search and follow-up persistence passed.
- Migration `20261128234500`, the outcome unit test, 23 scoped integration scenarios including `TC-M13-OUTCOME-01`, type checking, build, local security advisors and the mobile Chrome outcome check passed.
