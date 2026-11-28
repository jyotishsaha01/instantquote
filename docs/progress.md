# InstantQuote progress

## 28 November 2026 · Phase 0

| Work | Status | Evidence and approval |
| --- | --- | --- |
| Amended planning baseline and traceability | Done for handoff | Founder directed documentation changes under conditional approval. [Scope amendment](sources/scope-amendment-v1.1.md) · [Decision D08](decisions/D08-scope-amendment.md) · [Cost impact](cost-impact.md) |
| P0-01 Research | Done for handoff | Completed the authorized public benchmark of five tools and recorded the fictional scenario, browser observations, source types, access gaps and hypothesis. ₹0 spent. Founder acceptance pending. [Benchmark](research/P0-01-competitor-benchmark.md) |
| P0-02 Demand | Not started | Requires founder approval of the task and any direct outreach. Target 10–15 approved interviews and seek five explicit willingness-to-pay commitments. |
| P0-03 Decisions and Phase 0 exit | Not started | Depends on P0-02 handoff and founder review of D01–D08, business evidence and budget. All subsequent phases await their gates. |

Research establishes public and demo evidence only. The common fixture, actual email delivery, authenticated publishing and broader mobile compatibility remain unverified. Product acceptance tests await implementation. The handoff changes documentation only and carries no migration or production rollback. Review the scope decisions in D08 before approving design.

### Founder-authorized prototype exception

The founder accepted P0-01 as preliminary research with the evidence gaps above. P0-02 demand validation remains open as a parallel business activity. The local prototype is a separate, limited implementation exception for founder review. Its guided setup, pricing, quote publication, iframe and enquiry flows use fictional data and browser-local storage. No production requirement, phase gate or future work package was closed by the prototype.

### Milestone 2 local foundation

The founder approved the two-table foundation after the visual prototype checkpoint `e6d19fa`. Implemented local authentication, persistent businesses and private logos for the F01–F05 foundation. Verified eight unit tests, seven integration scenarios using two fictional businesses, TypeScript checks, the application build and a browser walkthrough. Quote and enquiry data remain simulated. Production release and the next milestone await separate approval.

### P2-02A · Workspace role enforcement and tenant security

28 November 2026. Implemented and verified locally for founder review. The founder authorized local prototype development on personal equipment and accounts. D03 clearance remains pending and must be reviewed before commercial deployment, public launch or monetization. [D03 decision](decisions/D03-local-development-gate.md)

Workspace owners and admins can edit business settings and logos. Members can view them and continue guided setup in the simulated quote workflow. Authorization uses workspace membership rows. RLS applies to direct profile access and private logo downloads. The server-only logo change checks the role and previous logo path at the write. Membership assignment and invitations remain a separate task.

Applied migration `20261128120000` to the isolated local Supabase CLI 3.4.0 stack. The command below passed four role and security scenarios and six affected regressions. `npm run typecheck`, `npm run build` and `git diff --check` passed. The earlier `9fdade5` evidence remains applicable to unchanged password recovery and pricing unit tests. Cost was ₹0. [Requirement evidence register](requirements-traceability.md#evidence-and-approval-register)

```sh
node --env-file=.env.local --test --test-name-pattern='workspace role enforcement|foundation works against two isolated fictional accounts' --test-skip-pattern='password recovery' tests/foundation.integration.mjs
```

Recommended next task after founder review is workspace invitations and owner-managed membership changes.
