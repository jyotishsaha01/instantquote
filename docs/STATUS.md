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

- Phase 5.6 (`P1.8-C02`, `OWN19`). Opted-in published forms issue eligible server-priced quotations with workspace-local validity, business terms and optional acceptance. Duplicate submissions reuse the link. Amount, allowance or issuance failures leave the enquiry in the inbox for review.

- Phase 5.10 (`M15-R03`, `F32`, `EA06`). Workspace managers can edit and preview a reusable quotation email, prepare a message from an issued quotation, and send a local test to their verified sign-in address.

## Current task

Phase 5.10 complete. Development is paused pending the Phase 2 review. The approved task queue remains below.

## Next tasks

1. Phase 5.11. Schedule configurable quotation follow-ups.
2. Phase 5.12. Complete quotation email retry and suppression.
3. Phase 5.13. Add booking requests and business-managed booking status.
4. Phase 5.16. Add no-code popup integration.
5. Phase 5.17. Add downloadable QR codes for published forms.

## Blockers and latest checks

- Local workspace issuance uses the Free allowance. Initial enquiry repricing, paid entitlements and production provider approvals remain open. Run `npm run notifications:worker` alongside the local app for Mailpit delivery.
- PDF export rejects characters outside the embedded font's coverage to preserve document fidelity. Additional script coverage remains open.
- Earlier Phase 5 verification remains in commits `5685a2c`–`be8c800` and [the integration suite](../tests/foundation.integration.mjs). Paid reporting and production traffic validation remain open.
- Migration `20261129001000`, 20 unit tests, 27 scoped integration scenarios including `TC-M13-AUTO-01`, type checking, the Webpack build and local security advisors passed. Mobile Chrome verified publishing, opening the secure quotation from an embedded form and recording acceptance.
- Migration `20261129001500`, five focused unit tests, `TC-M15-R03-01` and `TC-M15-R03-02`, type checking, the Webpack build and local Supabase security advisors passed. Chrome at 320px verified saving and reopening the template, Mailpit capture, preparing an email for an issued quotation and PDF download. Production sender verification and customer email delivery remain pending. Full regression and end-to-end testing are reserved for phase review.
