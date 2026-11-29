# InstantQuote implementation status

## Active phase

Phase 2 foundation is the only active development priority. Use the [Phase 2 Implementation Addendum, revision 1.1](../resources/product/InstantQuote_Phase_2_Implementation_Addendum.md). Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

## Current and next stage

**Signed off · 2.1 Application Foundation and Environment Configuration.** Founder approved the [verification at `9c8321a`](https://github.com/jyotishsaha01/instantquote/blob/9c8321a775203705bde8eb25d0c5c143197434d9/docs/STATUS.md).

**Signed off · 2.2 Supabase Backend Integration.** Founder approved the [verification at `91fa339`](https://github.com/jyotishsaha01/instantquote/blob/91fa339cb25fd26c8b5d38e32ec3bd7e1e0db59b/docs/STATUS.md).

**Signed off for local development · 2.3 Authentication and Account Management.** The [verification at `77fdce2`](https://github.com/jyotishsaha01/instantquote/blob/77fdce28af138be3bf30be4be222988422c17857/docs/STATUS.md) records the production email and account security release gates.

**Signed off for local development · 2.4 Business Workspace Management.** The [workspace checkpoint at `cafc403`](https://github.com/jyotishsaha01/instantquote/blob/cafc4038c915469601e038f23f220096e33b1c30/docs/STATUS.md) and F24-05 acceptance check confirm live enquiries, issued quotations, usage and dashboard counts stay scoped during switching. Repeated sample enquiries are browser fixtures. Local demo publications are excluded from the live published-page count.

**Signed off for local development · 2.5 Team Invitations, Roles and Permissions.** Founder approved Member access to routine enquiries and unissued customer quotation drafts. Owners and Managers retain issuance, pricing configuration and publishing. Team administration remains Owner-only.

**Current · 2.6 Multi-tenant Security and Isolation.** Founder approved targeted verification and fixes after the 2.5 permission check.

## Stage 2.5 progress

| Requirement | Result |
| --- | --- |
| F25-01, F25-05–F25-06 | Members can view enquiries, save follow-ups and prepare unissued customer quotation drafts in their workspace. UI, API and database protect issuance, live pricing, publishing and administration. Current membership gates writes and concurrent team changes preserve the last owner. |
| F25-02–F25-04 | Owners can send, resend and cancel pending invitations. Resend rotates the seven-day link with the existing recipient and role. Acceptance verifies the email and updates membership and active workspace in one transaction. |
| F25-07 | Owner-only recent activity records invitation events, role changes, removals and departures without recording invitation secrets. The latest 25 events are shown in workspace time. |
| F25-08 | Subscription seat limits and allowance visibility remain deferred to billing. |

## Latest checks and blockers

- `npm run typecheck`, `npm run build -- --webpack` and 7 targeted unit tests passed. Migration `20261129003000` applied locally. Supabase security advisors reported no warnings.
- 15 targeted integration scenarios passed. Run `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(business workspace management|workspace invitations and owner-managed team changes|workspace role enforcement and tenant isolation)$' tests/foundation.integration.mjs`.
- Chrome desktop and 360 px passed the live versus demo count check and separate-account tests for Owner, Manager, Member and outsider access, invitation rotation and cancellation, role changes, history and revoked access.
- The approved scope passed 6 workspace scenarios, including Member writes, cross-workspace record denial, direct database guards and Owner issuance. The 360 px Chrome walkthrough passed Member follow-up and draft saving, followed by Owner issuance. Migration `20261129003500` applied locally. Production email delivery remains subject to the existing release gate.
