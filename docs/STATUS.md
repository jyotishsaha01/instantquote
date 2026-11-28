# InstantQuote implementation status

## Current checkpoint

Phase 5 conversion has started on `milestone-2/foundation` from verified checkpoint `c5daec9`. Follow [Master Knowledge v2.2 and the Phase 1 addendum](../resources/README.md) for task requirements and Git for the latest committed revision. Phase 0 competitor evidence is [preliminary](research/P0-01-competitor-benchmark.md). Customer demand validation stays open.

## Completed

- Foundation at `9fdade5`, role enforcement at `f12d637`, and invitations at `ce96517`. Local auth, workspace profiles, branding and tenant roles verified. [Historical verification](progress.md)
- P3-02 and P3-03. Persistent drafts, independent forms, immutable published versions, archive, restore, hosted links and inline embeds verified.
- P4-02 at `c5daec9`. Server-recomputed enquiry snapshots, stale reconfirmation, duplicate prevention and isolated Mailpit retries verified. [Requirement-to-test evidence](requirements-traceability.md#evidence-and-approval-register)
- Workspace time zones at `f3f0199`. Country picker, saved IANA zone, DST and immutable publication timestamp tests passed.

## Current task

**Phase 5.2 enquiry-to-formal quotation** (`M13-R01`, `P1.8-C02`, `M20-R01`). Owners and admins can issue one initial formal quotation from a saved exact estimate and reopen its private immutable record. The server checks the breakdown and enforces five distinct Free issues per workspace per UTC month. [Integration tests](../tests/foundation.integration.mjs)

## Next tasks

1. Phase 5.4. Generate a branded PDF from the issued snapshot.
2. Phases 5.5 and 5.7. Add secure customer links with expiry and version-scoped acceptance or decline.
3. P4-03. Persist enquiry statuses and notes with scoped search and status history.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Direct manual quotations and repricing, persistent formal drafts, revisions, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- Migration `20261128220000` applied locally. `npm test` passed 11 tests. `npm run test:integration` passed 41 scenarios, including `TC-M13-R01-01`, `TC-P1.8-C02-01` and `TC-M20-R01-07`. `npm run typecheck`, `npm run build` and local Supabase security advisors passed.
- Mobile Chrome at 320px verified hosted enquiry to issuance, the same reference after reload, retained branding after a logo change, and denial of public logo access.
