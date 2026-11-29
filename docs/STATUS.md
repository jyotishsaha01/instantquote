# InstantQuote implementation status

## Active phase

Phase 3.6 is the latest completed development checkpoint. Use [Section 7 of the Phase 3 Implementation Addendum, Revision 1.0](../resources/product/InstantQuote_Phase_3_Implementation_Addendum.md#7-stage-36--industry-specific-pricing-defaults) and Appendix A. Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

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

**Completed · 3.4 Dynamic No-Code Quotation Builder.** The [Phase 3.4 checkpoint at `6cd961b`](https://github.com/jyotishsaha01/instantquote/blob/6cd961b2cfb2600bf26cb5513be294a2b7827fae/docs/STATUS.md) retains the builder, anonymous sample and registration handoff evidence.

**Completed · 3.5 Conditional Logic and Dependencies.** The [Phase 3.5 checkpoint at `d761d32`](https://github.com/jyotishsaha01/instantquote/blob/d761d326aac2124f27f1e9deeec4e7709fedd4ef/docs/STATUS.md) retains the browser and security evidence. Reverified from `11ff905`: 17 focused unit tests passed with `node --test tests/quote-conditions.test.ts tests/home-cleaning.test.ts tests/dynamic-builder.test.ts`, including scoped charge removal, discount and conflict fixtures. Four local checks passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^Phase 3.5 conditions, plans and immutable outcomes$' tests/foundation.integration.mjs`, covering synthetic Free, Starter, Growth and Agency plans, founder MFA, tenant and role boundaries, and immutable outcomes.

**Completed · 3.6 Industry-Specific Pricing Defaults.** All 30 approved segments have a functional starter configuration and anonymous sample. Home Cleaning remains at its verified configuration from [`11ff905`](https://github.com/jyotishsaha01/instantquote/commit/11ff905a2ac9839f7871cfba9b4be41b7260f245).

**Next · 3.7 Configurable Pricing Capabilities.** Await founder approval.

## Stage 3.6 progress

- F36-01–17, F36-22–23, F36-26, F36-28–33 · Shared defaults include editable fields, services, conditions, exact/range/manual outcomes and optional pricing recommendations. The catalogue retains all 60 planned IDs and tiers. All 30 configurations were checked across the five enabled launch markets.
- F36-18–19, F36-24–25, F36-27, F36-34–36 · Authorized users can add independent cross-industry services and restore defaults to a draft with confirmation. Template provenance and capability policy still control publishing. Saved and published pricing stays bound to its configuration and currency.

## Latest checks and blockers

- 61 focused unit tests passed with `node --test tests/industry-catalogue.test.ts tests/home-cleaning.test.ts tests/quote-conditions.test.ts tests/dynamic-builder.test.ts tests/universal-pricing.test.ts tests/quote-fields.test.ts`. Coverage includes 30 independent pricing fixtures, 150 market/template combinations and Wedding Signature pricing.
- 19 integration checks passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(Phase 3.6 catalogue defaults and reset|Phase 3.6 Home Cleaning template|Phase 3.5 conditions, plans and immutable outcomes|Phase 3.4 dynamic builder, sample handoff and Agency access|Phase 3.2 pricing library policies and restricted data)$' tests/foundation.integration.mjs`. Verified all four synthetic plans, founder MFA regression, hidden-answer rejection, template relabel protection, scoped reset authorization and immutable live prices.
- Chrome at 320 px verified industry search and conditional regional prices. At 1320 px it verified workspace template selection, cross-industry services and confirmed draft reset. `npm run typecheck`, `npm run build -- --webpack` and `git diff --check` passed.
- No local blocker in 3.5 or 3.6. Precise commercial allocations and Europe market activation remain pending. Detailed template designs, founder catalogue editing and full regression remain in 3.8, 3.15 and 3.16 respectively.
