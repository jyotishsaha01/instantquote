# InstantQuote scope amendment v1.1

**28 November 2026 · Phase 0.2, point 6 · Founder direction with conditional planning approval.** This amendment accompanies the original Master Blueprint and Codex Implementation Guide v1.0. Those files remain the historical baseline. This record governs changed product scope and release targets for planning. The founder authorized the documentation update and P0-01 only. Phase 1 design and each later task require approval.

## Revised product scope

InstantQuote is a universal, no-code quotation and sales conversion automation SaaS for service businesses. It covers website visitor → estimate → lead → issued quotation → follow-up → acceptance → booking request → manual confirmation and conversion reporting. One responsive, tenant-isolated platform serves businesses and agencies. Industry differences belong in editable templates, rules and branding. The product boundary excludes a full CRM, ERP, accounting, employee management, per-customer development and a mandatory AI API.

Retain F01–F40, R01–R13, N01–N10 and T01–T09. Add F41–F47 for popup embedding, quotation management, sharing individual quotations, digital acceptance, manual booking workflow, full-funnel measurement and additional templates. The [requirements matrix](../../../docs/requirements-traceability.md) records the acceptance criteria and planned evidence.

## Changes to the v1.0 baseline

| v1.0 position | Amended planning target and impact |
| --- | --- |
| Hosted page and inline iframe first, with lead snapshots as the principal sales record | V0.2 adds an opt-in popup presentation of the same form. V0.3 adds owner-managed issued quotations with immutable revisions and revocable recipient links. Public form and QR links remain distinct from a private quotation link. |
| No appointment is promised. Scheduling is outside MVP. | V0.3 supports a booking request and explicit owner confirmation. Confirmation records the owner's decision. Availability, calendar sync and automatic allocation remain V2.0 or outside the scope. |
| Owner marks a lead won. | V0.3 records acceptance and booking events independently from an owner-marked win. Define when the product reports each event and how it counts conversions. Preserve the existing F24 measures. |
| F27 PDF is P1 backlog. | Target V0.3. Generate from the issued snapshot and prove that a later edit cannot alter the historical PDF content. |
| F25 WordPress, F26 QR, F29 follow-ups, F30 coverage and F32 email templates are P1 backlog. | Target V1.0 alongside F21–F23. A compatible iframe is already F17. F25's listing, compatibility and credits-consent criteria still apply. External review could delay the target. Founder approval is required for any rephasing. |
| F28 advanced logic and F31 agency accounts are P1 backlog. | Target V1.1, plus additional templates under F47. The existing three editable templates and basic R12 rules remain earlier scope. |
| F33–F40 are P2 backlog. | V2.0 targets Wix, domains, languages, external webhooks and optional CRM integration, calendar, deposits and advanced white-label. F38 experiments remain conditional in V2.0 as a planning assumption because the founder did not specify a milestone for them. |
| All 22 work packages and phase exits refer to the former release split. | Retain the eight phases, original IDs and minimum exits. Add 13 work packages. Phase 4 proves pre-beta security and basic analytics. Phase 5 verifies the expanded beta journey before recruiting. Phase 6 adds the promoted commercial capabilities before release review. |
| Blueprint describes managed services and table candidates. | Phase 1 reviews access, retention, immutable revisions, acceptance, booking, audit and costs before selecting a physical model. No schema is approved here. |

The [decision register](../../../docs/decisions/D08-scope-amendment.md) records the open decisions and approval dependencies. The [implementation plan](../../../docs/implementation-plan.md) records the release map and budget assumptions.
