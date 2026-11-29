# InstantQuote implementation status

## Active phase

Phase 3.6 Home Cleaning is the active checkpoint. Use [Section 7 of the Phase 3 Implementation Addendum, Revision 1.0](../resources/product/InstantQuote_Phase_3_Implementation_Addendum.md#7-stage-36--industry-specific-pricing-defaults) and the Home Cleaning row in Appendix A. Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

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

**Current · 3.6 Industry-Specific Pricing Defaults.** Home Cleaning `TPL-CLN-001` is implemented and verified locally. Founder authorized completion of the remaining Phase 3.6 industries.

**Next · 3.7 Configurable Pricing Capabilities.** Await approval after Phase 3.6.

## Stage 3.6 progress

- F36-04–10, F36-15–17, F36-22–26 · Versioned Home Cleaning defaults use the shared pricing and form schema in the sample and workspace builder. The template includes bedroom and bathroom counts, cleaning type and frequency, oven and window add-ons, conditional oven details and a weekly-only discount. The recommended outcome is an exact estimate. The local publishing check requires pricing review and keeps prior snapshots unchanged.

## Latest checks and blockers

- 16 focused unit tests passed with `node --test tests/home-cleaning.test.ts tests/quote-conditions.test.ts tests/dynamic-builder.test.ts`. The three independent Home Cleaning totals are $100.00, $240.00 and $212.50.
- Nine local integration checks passed with `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(Phase 3.6 Home Cleaning template|Phase 3.5 conditions, plans and immutable outcomes|Phase 3.4 dynamic builder, sample handoff and Agency access)$' tests/foundation.integration.mjs`. Verified tenant isolation, invalid and hidden answer rejection, publishing, sample handoff regressions and unchanged live pricing after a draft edit.
- At 320 px in Chrome the anonymous sample started at $120.00, recalculated as expected, and cleared hidden oven details. `npm run typecheck`, `npm run build -- --webpack` and `git diff --check` passed.
- No blocker for Home Cleaning. Wider Phase 3.6 coverage and exact commercial allocations remain open. Full regression remains scheduled for 3.16.
