# InstantQuote implementation status

## Active phase

Phase 3.4 is the only active development priority. Use [Section 5 of the Phase 3 Implementation Addendum, Revision 1.0](../resources/product/InstantQuote_Phase_3_Implementation_Addendum.md#5-stage-34--dynamic-no-code-quotation-builder). Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

## Current and next stage

**Signed off · 2.1 Application Foundation and Environment Configuration.** Founder approved the [verification at `9c8321a`](https://github.com/jyotishsaha01/instantquote/blob/9c8321a775203705bde8eb25d0c5c143197434d9/docs/STATUS.md).

**Signed off · 2.2 Supabase Backend Integration.** Founder approved the [verification at `91fa339`](https://github.com/jyotishsaha01/instantquote/blob/91fa339cb25fd26c8b5d38e32ec3bd7e1e0db59b/docs/STATUS.md).

**Signed off for local development · 2.3 Authentication and Account Management.** The [verification at `77fdce2`](https://github.com/jyotishsaha01/instantquote/blob/77fdce28af138be3bf30be4be222988422c17857/docs/STATUS.md) records the production email and account security release gates.

**Signed off for local development · 2.4 Business Workspace Management.** The [workspace checkpoint at `cafc403`](https://github.com/jyotishsaha01/instantquote/blob/cafc4038c915469601e038f23f220096e33b1c30/docs/STATUS.md) and F24-05 acceptance check confirm live enquiries, issued quotations, usage and dashboard counts stay scoped during switching. Repeated sample enquiries are browser fixtures. Local demo publications are excluded from the live published-page count.

**Signed off for local development · 2.5 Team Invitations, Roles and Permissions.** The [approved Member scope at `0ae51c2`](https://github.com/jyotishsaha01/instantquote/blob/0ae51c2302ed9de1de30eca81f4a6899c6e6c9b0/docs/STATUS.md) passed API, database and 360 px Chrome checks. Owners and Managers retain issuance, pricing configuration and publishing. Team administration remains Owner-only.

**Signed off for local development · 2.6 Multi-tenant Security and Isolation.** Founder approved the [verification at `6a7b8c8`](https://github.com/jyotishsaha01/instantquote/blob/6a7b8c885dd402d3b1c6a73945bf33691541dd30/docs/STATUS.md).

**Signed off for local development · 2.7 Business Profile and Branding.** Founder approved the [branding checkpoint at `1a5721d`](https://github.com/jyotishsaha01/instantquote/blob/1a5721dcf3d658362e10c2efee7e3d9fda0ae5fe/docs/STATUS.md).

**Signed off for local development · 2.8 Business Dashboard and Customer Onboarding.** Founder approved the [dashboard and onboarding checkpoint at `361b015`](https://github.com/jyotishsaha01/instantquote/blob/361b0152e5c3bbb295622abbf3bbfd8977c640c1/docs/STATUS.md). The onboarding timing targets still need real-user validation.

**Signed off for local development · 2.9 Persistent Database Storage and Data Management.** The [persistence checkpoint at `ef6e4f1`](https://github.com/jyotishsaha01/instantquote/blob/ef6e4f1609292ab2d265e1c781aaf3259f879042/docs/STATUS.md) records the verified autosave, export and deletion behavior.

**Phase 2 closure checkpoint · 2.10.** Founder authorized Phase 3.1 after the [local closure evidence at `6ba6ea5`](https://github.com/jyotishsaha01/instantquote/blob/6ba6ea5ed63516b3ebc4c0e3f13a9c3df786f5fa/docs/STATUS.md).

**Completed · 3.1 Shared Universal Pricing Engine.** The [Phase 3.1 checkpoint at `064028e`](https://github.com/jyotishsaha01/instantquote/blob/064028eef3081338079b8b01b3f81a607b711cc2/docs/STATUS.md) retains functional requirements and verification evidence.

**Completed · 3.2 Versioned Pricing Capability Library.** The [Phase 3.2 checkpoint at `b837884`](https://github.com/jyotishsaha01/instantquote/blob/b8378845df23dc314314a18bff251bb979758130/docs/STATUS.md) retains the PC01–32 and policy verification evidence.

**Completed · 3.3 No-Code Form Fields.** The [Phase 3.3 checkpoint at `f826658`](https://github.com/jyotishsaha01/instantquote/blob/f8266584aec8ccebbfd379a19f8ee6c499ab5309/docs/STATUS.md) retains the 26-field, market and verification evidence.

**Current · 3.4 Dynamic No-Code Quotation Builder.** Implemented and verified locally. Awaiting founder review.

**Next · 3.5 Conditional Logic and Dependencies.** Await explicit approval.

## Stage 3.4 progress

| Requirements | Local result |
| --- | --- |
| F34-01–10, F34-12–17, F34-24–31, F34-34–35, F34-39 | Template, blank and duplicate drafts share the existing pricing and brand controls. Searchable library, field and section drag/reorder, mobile editor/preview, customer layouts, isolated pricing tests and 20-edit undo/redo work locally. Private templates, expanded testing and durable recovery remain in their approved stages. |
| F34-11, F34-18–23, F34-32–33, F34-36–38 | Verified contact settings, optional marketing consent, private formal quotation defaults and saved confirmation copy. New WHEN conditions require Agency or a trusted founder with MFA. Plan and tenant checks preserve existing conditions and live versions. Full compound conditions remain in 3.5. |
| F34-41–50, F34-52–53 | Anonymous template estimates use the shared engine. A bounded, encrypted 24-hour handoff binds the configuration to the verified account and imports it once into an authorized workspace. Aggregate counts cover sample, signup, publication, first external embed and genuine enquiries. Upgrade events await the approved commercial workflow. |

## Latest checks and blockers

- F34-40 · 26 focused unit tests passed with `node --test tests/dynamic-builder.test.ts tests/quote-fields.test.ts tests/pricing-library.test.ts tests/universal-pricing.test.ts tests/draft-autosave.test.ts`.
- 30 local integration tests passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(Phase 3.4 dynamic builder, sample handoff and Agency access|Phase 3.3 no-code fields and launch markets|Phase 3.2 pricing library policies and restricted data|Phase 3.1 trusted, versioned pricing on published forms|versioned quote forms and publication|persistent workspace quote drafts)$' tests/foundation.integration.mjs`.
- Chrome generated a sample from the landing page in 0.39 s at 320 px in local automation. It verified Mailpit signup, preserved pricing, mobile editor/preview, drag and keyboard reorder, undo/redo, and an Agency-edited condition. The isolated test and public two-step enquiry both produced £145.00.
- `npm run typecheck`, `npm run build -- --webpack` and `git diff --check` passed. Migrations `20261129103132` and `20261129104250` applied locally without a reset. Supabase security advisors reported no warnings.
- F34-51 remains open for representative first-time users, including the 60-second and 90% unaided goals. Europe country activation and exact commercial allocations remain pending. No local blocker for founder review.
