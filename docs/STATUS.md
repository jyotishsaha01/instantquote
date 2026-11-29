# InstantQuote implementation status

## Active phase

Phase 2 foundation is the only active development priority. Use the [Phase 2 Implementation Addendum, revision 1.1](../resources/product/InstantQuote_Phase_2_Implementation_Addendum.md). Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

## Current and next stage

**Signed off · 2.1 Application Foundation and Environment Configuration.** Founder approved the [verification at `9c8321a`](https://github.com/jyotishsaha01/instantquote/blob/9c8321a775203705bde8eb25d0c5c143197434d9/docs/STATUS.md).

**Signed off · 2.2 Supabase Backend Integration.** Founder approved the [verification at `91fa339`](https://github.com/jyotishsaha01/instantquote/blob/91fa339cb25fd26c8b5d38e32ec3bd7e1e0db59b/docs/STATUS.md).

**Signed off for local development · 2.3 Authentication and Account Management.** The [verification at `77fdce2`](https://github.com/jyotishsaha01/instantquote/blob/77fdce28af138be3bf30be4be222988422c17857/docs/STATUS.md) records the production email and account security release gates.

**Signed off for local development · 2.4 Business Workspace Management.** The [workspace checkpoint at `cafc403`](https://github.com/jyotishsaha01/instantquote/blob/cafc4038c915469601e038f23f220096e33b1c30/docs/STATUS.md) and F24-05 acceptance check confirm live enquiries, issued quotations, usage and dashboard counts stay scoped during switching. Repeated sample enquiries are browser fixtures. Local demo publications are excluded from the live published-page count.

**Signed off for local development · 2.5 Team Invitations, Roles and Permissions.** The [approved Member scope at `0ae51c2`](https://github.com/jyotishsaha01/instantquote/blob/0ae51c2302ed9de1de30eca81f4a6899c6e6c9b0/docs/STATUS.md) passed API, database and 360 px Chrome checks. Owners and Managers retain issuance, pricing configuration and publishing. Team administration remains Owner-only.

**Signed off for local development · 2.6 Multi-tenant Security and Isolation.** Founder approved the [verification at `6a7b8c8`](https://github.com/jyotishsaha01/instantquote/blob/6a7b8c885dd402d3b1c6a73945bf33691541dd30/docs/STATUS.md).

**Signed off for local development · 2.7 Business Profile and Branding.** Founder approved the [branding checkpoint at `1a5721d`](https://github.com/jyotishsaha01/instantquote/blob/1a5721dcf3d658362e10c2efee7e3d9fda0ae5fe/docs/STATUS.md).

**Current · 2.8 Business Dashboard and Customer Onboarding.** Local implementation and targeted verification are complete. Founder sign-off is pending.

**Next · 2.9 Persistent Storage and Data Management.** Begin only after explicit approval.

## Stage 2.8 progress

| Requirement | Result |
| --- | --- |
| F28-01, F28-04, F28-05 · M06-R02 | Responsive dashboard displays workspace identity, live and draft form counts, customer enquiries and recent publications. Quick actions respect roles. Demo records stay out of live activity, counts and the enquiry inbox. |
| F28-02 · M06-R01, PESR CD01/UX04 | Guided setup resumes from saved drafts and published versions, tracks pricing checks and copying a live link or embed, and validates a private test enquiry without creating a customer record or sending email. Branding is optional and the dashboard prompt can be dismissed per user and workspace. |
| F28-03, F28-06–F28-08 | Timing targets await real-user measurement. Advanced analytics, billing allowances and future notification features stay in their respective phases. Contextual guidance links to existing workflows. |

## Latest checks and blockers

- Applied migration `20261129040000` to the isolated local Supabase stack. `npm run typecheck`, `npm run build -- --webpack` and `git diff --check` passed.
- Nine unit tests passed. Run `node --test tests/quote-setup.test.ts tests/pricing.test.ts tests/workspace-timestamps.test.ts`.
- 40 targeted integration scenarios passed across three suites. Run `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(business workspace management|versioned quote forms and publication|published quote enquiries)$' tests/foundation.integration.mjs`. Verified workspace switching, role and cross-tenant rejection, stale versions, immutable publications and exclusion of test enquiries from the inbox and notification outbox.
- Chrome at 1180 px and 360 px passed dashboard and setup flows, resume after sign-in, embed copying, test and genuine enquiries, Member actions and demo separation.
- No local implementation blockers. Existing production release gates remain in effect.
