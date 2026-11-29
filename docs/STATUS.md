# InstantQuote implementation status

## Active phase

Phase 3.1 is the only active development priority. Use [Section 2 of the Phase 3 Implementation Addendum](../resources/product/InstantQuote_Phase_3_Implementation_Addendum.md#2-stage-31--shared-universal-pricing-engine). Later-phase work is paused at [Phase 5.10, `aff144a`](https://github.com/jyotishsaha01/instantquote/blob/aff144a23f65fcaf6dafe6aa7c354c275b069514/docs/STATUS.md), which retains the prior task queue and evidence.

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

**Current · 3.1 Shared Universal Pricing Engine.** Implementation and focused local verification are complete. Awaiting founder review.

**Next · 3.2 Versioned Pricing Capability Library.** Begin only after explicit approval.

## Stage 3.1 progress

| Requirements | Result |
| --- | --- |
| F31-01–08, F31-11, F31-14–15, F31-20 · PC01–19 | Shared pricing uses the original calculation for legacy publications and a versioned selling configuration for new rules. Verified quantities, packages, conditions, whole-volume tiers, seasonal dates, discounts, deposits and exact, range and manual outcomes. The preview and submission use the same calculation. |
| F31-09–10, F31-27–31 · PC20 | Ten currencies, owner-controlled regional suggestions, named included, added and fixed taxes, taxable charge scopes and optional tips. Multiple percentage taxes share the taxable net base. The deposit uses the tax-inclusive total before tips. Range allowance is added before tax. |
| F31-12–18 | Validated published inputs are recalculated server-side. Scoped replay, stale-version, currency-precision and immutable issued-history checks passed. Range and manual enquiries cannot issue automatically or reuse an estimate as a firm price. |
| F31-22–26 | Existing template pricing, eligible recommendations, searchable controls and owner-selected outcomes. Full capability and premium entitlement work remains in 3.2. Richer builder, conditions and template catalogue remain in their approved stages. |

## Latest checks and blockers

- F31-19/F31-21 · 23 focused unit tests passed, including the cleaning and wedding golden fixtures. Slowest of 200 bounded local calculations was 0.27 ms. Run `node --test tests/universal-pricing.test.ts tests/pricing.test.ts tests/business-profile.test.ts tests/manual-quotation.test.ts tests/quotation-revision.test.ts tests/quotation-email-template.test.ts tests/conversion-report.test.ts`.
- 48 focused integration tests passed. Run `node --conditions=react-server --env-file=.env.local --test --test-name-pattern='^(Phase 3.1 trusted, versioned pricing on published forms|versioned quote forms and publication|published quote enquiries|business workspace management)$' tests/foundation.integration.mjs`.
- Chrome at 1180 px and 360 px verified regional suggestions, progressive owner configuration, autosave, publication and matching preview and server totals. `npm run typecheck`, `npm run build -- --webpack` and `git diff --check` passed. Migrations `20261129070438` and `20261129072126` applied locally without a reset.
- No local implementation blockers. Exact free and premium capability allocations and existing production release gates remain open.
