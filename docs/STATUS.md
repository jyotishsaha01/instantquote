# InstantQuote implementation status

## Current checkpoint

Phase 5 conversion continues on `milestone-2/foundation`. Follow [Master Knowledge v2.2 and the Phase 1 addendum](../resources/README.md) for task requirements and Git for the latest committed revision. Phase 0 competitor evidence is [preliminary](research/P0-01-competitor-benchmark.md). Customer demand validation stays open.

## Completed

- Foundation at `9fdade5`, role enforcement at `f12d637`, and invitations at `ce96517`. Local auth, workspace profiles, branding and tenant roles verified. [Historical verification](progress.md)
- P3-02 and P3-03. Persistent drafts, independent forms, immutable published versions, archive, restore, hosted links and inline embeds verified.
- P4-02 at `c5daec9`. Server-recomputed enquiry snapshots, stale reconfirmation, duplicate prevention and isolated Mailpit retries verified. [Requirement-to-test evidence](requirements-traceability.md#evidence-and-approval-register)
- Workspace time zones at `f3f0199`. Country picker, saved IANA zone, DST and immutable publication timestamp tests passed.
- Phase 5.2 at `909bc16` (`M13-R01`, `P1.8-C02`). Owners and admins can issue one initial formal quotation per saved exact estimate. The server verifies pricing and enforces five distinct Free issues per workspace per UTC month.

## Current task

**Phase 5.4 branded PDF** (`M13-R02`, `F27`, `TD08`, `GM16`, `LD10`) is complete locally. Owners and admins can download a PDF from the issued quotation. It renders the immutable snapshot and retained logo, with private access and per-process render limits. Repeat downloads leave the issuance allowance unchanged. [Integration tests](../tests/foundation.integration.mjs)

## Next tasks

1. Phase 5.5. Add secure, expiring and revocable customer links to issued quotations.
2. Phase 5.7. Add version-scoped customer acceptance or decline.
3. P4-03. Persist enquiry statuses and notes with scoped search and status history.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Direct manual quotations and repricing, persistent formal drafts, revisions, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- PDF export rejects characters outside the embedded font's coverage to preserve document fidelity. Additional script coverage remains open.
- `npm test` passed 11 tests. `npm run test:integration` passed 43 scenarios, including `TC-M13-R02-01/02` for snapshot fidelity, Free allowance, authorization and throttling. `npm run typecheck`, `npm run build` and dependency audits passed.
- Chrome at 320px downloaded the issued PDF after a logo change. The extracted and rendered file retained the original logo, reference, customer details, amounts and terms. Separate fixtures verified localized dates, signed prices and multi-page terms.
