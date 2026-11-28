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
- Phase 5.1 (`M13-R01`, `P1.8-C02`). The Quotations workspace supports standalone draft save/resume and issues server-priced documents with lines, fixed discounts/taxes, terms, validity, PDF and optional sharing. Manual and enquiry issuance share the Free allowance.
- Customer quotation options under the approved refinement (5.7–5.8). Customer view, PDF, optional acceptance and enabled WhatsApp, email and telephone links verified.
- P4-03 (`M14-R01`, `F20`). Saved enquiry filters, notes, versioned status and recent status history verified.
- Phase 5.9 (`M13-R01`, `QP07–QP09`). Workspace managers can issue a revised price, validity date or terms. Prior versions, PDFs and acceptance receipts stay available privately. Superseded customer links stop working.

- Phase 5.15 (`M17-R01/R02`, `CA08`). Conversion reports deduplicated form views, estimates, saved enquiries, distinct issued quotations, acceptance and owner-reported won value by currency in the workspace time zone. Private preview and signed-in workspace-member traffic are excluded.

- Phase 5.3 (`OWN17`, `M13-R01`). Workspace managers can create, find, archive and restore saved services. Manual quotations copy price and description in the selected currency so later catalogue edits preserve issued records.

## Current task

Phase 5.6. Issue eligible server-verified exact quotations automatically on opted-in forms.

## Next tasks

1. Phase 5.10. Add quotation email templates.
2. Phase 5.11. Schedule configurable quotation follow-ups.
3. Phase 5.12. Complete quotation email retry and suppression.
4. Phase 5.13. Add booking requests and business-managed booking status.
5. Phase 5.16. Add no-code popup integration alongside the existing hosted links and embeds.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Initial enquiry repricing, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- PDF export rejects characters outside the embedded font's coverage to preserve document fidelity. Additional script coverage remains open.
- Migration `20261128233000` applied locally. `npm test` passed 11 tests. `npm run test:integration` passed 48 scenarios, including `TC-M13-R03-03` for optional acceptance, validated contact settings, concurrent retries and preserved records. Type checking, build and local Supabase security advisors passed.
- Chrome at 320px verified enabling and disabling contact links, customer acceptance, the business receipt, PDF access and invalidation after revocation.
- Migration `20261128234000` passed local security checks. Twelve unit tests and 22 scoped enquiry integration scenarios passed, including `TC-M14-R01-01`. Type checking, build and mobile Chrome search and follow-up persistence passed.
- Migration `20261128234500`, the outcome unit test, 23 scoped integration scenarios including `TC-M13-OUTCOME-01`, type checking, build, local security advisors and the mobile Chrome outcome check passed.
- Migration `20261128235000`, 14 unit tests, 24 scoped integration scenarios including `TC-M13-R01-02`, type checking, local security advisors and the manual quotation flow on mobile Chrome passed. The Next.js production build passed with `--webpack` after the sandbox blocked Turbopack's internal port.
- Migration `20261128235500`, 16 unit tests, 24 scoped integration scenarios, type checking, the Webpack build and local security advisors passed. The mobile Chrome flow verified revised pricing, old link supersession and historical PDF downloads at 320px.
- Migration `20261129000000`, 18 unit tests, 25 scoped integration scenarios including `TC-M17-R01-01`, type checking, the Webpack build and local security advisors passed. Mobile Chrome verified deduplication on reload, saved conversion counts and date selection. Paid reporting and production traffic validation remain open.
- Migration `20261129000500`, 19 unit tests, 26 scoped integration scenarios including `TC-OWN17-01`, type checking, the Webpack build and local security advisors passed. Mobile Chrome verified service search, reuse, issuance and PDF at 320px.
