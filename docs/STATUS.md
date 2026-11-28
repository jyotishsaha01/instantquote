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

## Current task

**Phase 5.5 customer quotation links** (`M13-R03` access, `M13-R04`, `M20-R01`, `QP07`, `CUS06/CUS09`) is complete locally. Owners and admins can create, replace or revoke a link to the current issued quotation. Customers can view and download the snapshot without signing in. The server stores the token digest only. Links expire after 30 days or at the end of the quotation's validity date in the workspace time zone, whichever comes first. [Integration tests](../tests/foundation.integration.mjs)

## Next tasks

1. Phase 5.7. Record one version-scoped customer acceptance or decline.
2. P4-03. Persist enquiry statuses and notes with scoped search and status history.
3. Phase 5.1. Create standalone manual quotations with server-verified pricing.
4. Phase 5.9. Issue immutable revisions and supersede prior quotation links.
5. Phase 5.8. Add customer contact and revision requests using the revision workflow.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Direct manual quotations and repricing, persistent formal drafts, revisions, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- PDF export rejects characters outside the embedded font's coverage to preserve document fidelity. Additional script coverage remains open.
- Migration `20261128230000` applied locally. `npm test` passed 11 tests. `npm run test:integration` passed 47 scenarios, including `TC-M13-R03-01/02`, `TC-M13-R04-01` and `TC-M20-R01-08`. Type checking, build and local Supabase security advisors passed.
- Chrome at 320px verified creating a link, opening it without cookies or a referrer, viewing the retained logo, downloading the PDF and denying access after revocation.
