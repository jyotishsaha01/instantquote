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

**Current · 2.7 Business Profile and Branding.** Local implementation and targeted verification are complete. Founder sign-off is pending.

**Next · 2.8 Dashboard and Onboarding.** Begin only after explicit approval.

## Stage 2.7 progress

| Requirement | Result |
| --- | --- |
| F27-01 | Optional business phone, address, description, tax registration, validity and terms persist. New quotation drafts use the workspace validity and terms. Customer documents show the applicable issuer details. |
| F27-02–F27-05 | Workspace palette, fonts, button style and CTA persist, with per-form overrides and reset to inheritance. Desktop and mobile previews use the customer renderer with readable contrast. Logos and covers use workspace-scoped WebP storage and retain the 250 KB and 1 MB limits. |
| F27-06 | Hosted and embedded forms, confirmations, issued quotation pages and PDFs use saved branding. New publications and issued documents snapshot their appearance and keep referenced images. Local Mailpit previews carry branded HTML and a plain-text alternative. |
| F27-07 | Paid brand removal and advanced subscription customization remain deferred to billing. |

## Latest checks and blockers

- `npm run typecheck`, `npm run build -- --webpack` and 12 targeted unit tests passed. Run `node --test tests/branding.test.ts tests/business-profile.test.ts tests/quotation-email-template.test.ts`. Migration `20261129033837` applied locally. Supabase security advisors reported no warnings.
- 11 targeted integration scenarios passed. Run `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(F27 workspace branding and immutable customer outputs|versioned quote forms and publication|quotation email templates|F26-01/F26-02/F26-04/F26-05 revoked workspace sessions)$' tests/foundation.integration.mjs`. The branding suite also passed with explicit PDF cover verification.
- Chrome at 360 px and desktop passed image uploads, reset and inheritance, settings persistence, quotation defaults, hosted and embedded forms, enquiry confirmation and branded issued quotation.
- No local implementation blockers. Production email delivery remains subject to the existing release gates.
