# InstantQuote resource index

[InstantQuote Master Knowledge v2.2](product/InstantQuote_Master_Knowledge_v2.2.md) is the product baseline. The approved [Phase 1 Architecture Addendum](product/InstantQuote_Phase_1_Architecture_Addendum.md) supplements it. PESR stands for Product Excellence & Strategic Enhancement Register. The [decision and conflict log](CHANGELOG.md) records how to apply earlier decisions in this repository.

[Phase 2 Implementation Addendum, revision 1.1](product/InstantQuote_Phase_2_Implementation_Addendum.md) governs the active foundation stages. Read only the authorized stage and its applicable acceptance conditions.

## Reading order for a development task

1. Follow the shared [engineering and token efficiency policy](../AGENTS.md). Codex, [Gemini](../GEMINI.md), Claude and other agents use the same policy and evidence.
2. Read [implementation status](../docs/STATUS.md) and the assigned task. Use the [existing plan](../docs/implementation-plan.md) when task dependencies need clarification.
3. Use the [module map](requirements/MODULE_MAP.md) to open only the applicable requirements, PESR entries, and acceptance criteria. Check the [traceability register](../docs/requirements-traceability.md) for existing verification.
4. Consult historical material when a task needs an original specification, legacy ID, decision rationale or prior evidence.

## Where to find each subject

| Subject | Location |
| --- | --- |
| Current product and commercial decisions | [Latest decisions](product/InstantQuote_Master_Knowledge_v2.2.md#latest-decisions-and-conflict-resolution) |
| Functional requirements and acceptance | [M01–M20 catalog](product/InstantQuote_Master_Knowledge_v2.2.md#1-requirement-catalog) and [module map](requirements/MODULE_MAP.md) |
| Strategic enhancements | [PESR-001–009](product/InstantQuote_Master_Knowledge_v2.2.md#original-pesr-001009-verbatim-baseline-status-superseded-by-latest-decisions), [009 legal and financial extension](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-009-extension--mandatory-legal-and-financial-readiness), and [PESR-010–016](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-010--email-automation-and-cost-optimization) |
| Architecture and data contracts | [Phase 1 Architecture Addendum](product/InstantQuote_Phase_1_Architecture_Addendum.md), with implemented scope in [status](../docs/STATUS.md) |
| Industry templates and quality | [Template catalog](product/InstantQuote_Master_Knowledge_v2.2.md#1-catalogue) and [release checklist](product/InstantQuote_Master_Knowledge_v2.2.md#4-release-checklist-all-templates-free-and-premium) |
| Business strategy | [Commercial baseline](product/InstantQuote_Master_Knowledge_v2.2.md#9-commercial-baseline), [validation and investment](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-012--organic-commercial-validation-and-revenue-based-investment), and [launch and organic growth](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-016--product-launch-and-organic-growth-engine) |
| Security, privacy and legal | [M20](product/InstantQuote_Master_Knowledge_v2.2.md#m20--security-and-reliability), [FS/LD/QP requirements](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-009-extension--mandatory-legal-and-financial-readiness), and [continuity controls](product/InstantQuote_Master_Knowledge_v2.2.md#pesr-015--business-risk-security-and-continuity) |
| AI instructions and handoff | [AGENTS.md](../AGENTS.md), [GEMINI.md](../GEMINI.md), [CLAUDE.md](../CLAUDE.md), [status](../docs/STATUS.md) and [work log](../docs/progress.md) |
| Version history and supporting records | [Changelog](CHANGELOG.md), [source archive](archive/README.md), [decisions](../docs/decisions/) and [research evidence](../docs/research/) |

## Authority and change control

- Follow direct founder decisions for task scope, development authority, spending and release approvals. Apply explicit Phase 1 decisions to their named scope, including P1.8-C01/C02. Preserve all v2.2 requirements and acceptance criteria outside those decisions, including F41–F47. Use `STATUS.md` for current implementation evidence.
- Treat older prompts and copies of status files as historical. Use the live status and test evidence for implementation facts. Distinguish proposed settings and commercial targets from approved requirements and permissions.
- Record material conflicts in the [changelog](CHANGELOG.md) or a linked decision. Preserve the original IDs and qualify them by version or PESR group when needed. Escalate only when a conflict affects the current task or an applicable approval gate.
- For a new approved requirement, update the current master at its canonical location and add its existing or newly assigned ID, acceptance criteria, and status. Record the approval, date, affected IDs and evidence in the changelog or a linked decision under [docs/decisions](../docs/decisions/). Keep module and traceability entries as pointers. Archive the superseded version when adopting a new master.
