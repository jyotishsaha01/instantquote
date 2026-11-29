# InstantQuote progress

## 28 November 2026 · Phase 0

| Work | Status | Evidence and approval |
| --- | --- | --- |
| Amended planning baseline and traceability | Done for handoff | Founder directed documentation changes under conditional approval. [Scope amendment](../resources/archive/v1/scope-amendment-v1.1.md) · [Decision D08](decisions/D08-scope-amendment.md) · [Cost impact](cost-impact.md) |
| P0-01 Research | Done for handoff | Completed the authorized public benchmark of five tools and recorded the fictional scenario, browser observations, source types, access gaps and hypothesis. ₹0 spent. Founder acceptance pending. [Benchmark](research/P0-01-competitor-benchmark.md) |
| P0-02 Demand | Not started | Requires founder approval of the task and any direct outreach. Target 10–15 approved interviews and seek five explicit willingness-to-pay commitments. |
| P0-03 Decisions and Phase 0 exit | Not started | Depends on P0-02 handoff and founder review of the open decisions, business evidence and budget. Approved development proceeds in parallel. |

Research establishes public and demo evidence only. The common fixture, actual email delivery, authenticated publishing and broader mobile compatibility remain unverified. Product acceptance tests await implementation. The handoff changes documentation only and carries no migration or production rollback. Review the scope decisions in D08 before approving design.

### Founder-authorized prototype exception

The founder accepted P0-01 as preliminary research with the evidence gaps above. P0-02 demand validation remains open as a parallel business activity. The local prototype is a separate, limited implementation exception for founder review. Its guided setup, pricing, quote publication, iframe and enquiry flows use fictional data and browser-local storage. No production requirement, phase gate or future work package was closed by the prototype.

### Milestone 2 local foundation

The founder approved the two-table foundation after the visual prototype checkpoint `e6d19fa`. Implemented local authentication, persistent businesses and private logos for the F01–F05 foundation. Verified eight unit tests, seven integration scenarios using two fictional businesses, TypeScript checks, the application build and a browser walkthrough. Quote and enquiry data remain simulated. Production release and the next milestone await separate approval.

### P2-02A · Workspace role enforcement and tenant security

28 November 2026. Implemented and verified locally for founder review.

Workspace owners and admins can edit business settings and logos. Members can view them and continue guided setup in the simulated quote workflow. Authorization uses workspace membership rows. RLS applies to direct profile access and private logo downloads. The server-only logo change checks the role and previous logo path at the write. Membership assignment and invitations remain a separate task.

Applied migration `20261128120000` to the isolated local Supabase CLI 3.4.0 stack. The command below passed four role and security scenarios and six affected regressions. `npm run typecheck`, `npm run build` and `git diff --check` passed. The earlier `9fdade5` evidence remains applicable to unchanged password recovery and pricing unit tests. Cost was ₹0. [Requirement evidence register](requirements-traceability.md#evidence-and-approval-register)

```sh
node --env-file=.env.local --test --test-name-pattern='workspace role enforcement|foundation works against two isolated fictional accounts' --test-skip-pattern='password recovery' tests/foundation.integration.mjs
```

Recommended next task after founder review is workspace invitations and owner-managed membership changes.

### P2-02B · Workspace invitations and owner-managed role changes

28 November 2026. Implemented locally for founder review under M05-R03, M20-R01, M20-R02 and PESR-008 QE10. Owners can invite admins and members, revoke pending invitations, change existing roles and remove members from Team. A recipient joins with the invited verified email and can switch between their workspaces. Invitations expire after seven days and store only a token hash. PostgreSQL serializes team writes and keeps at least one owner.

Applied migration `20261128143000` to local Supabase. `npm run test:integration` passed 16 cases, including five new invitation and team cases. The fresh local build passed `npm run build` and a Chrome walkthrough of desktop invitation, mobile sign-in and acceptance, role changes and removal. Mailpit captures invitation email locally, with a copyable link when mail is unavailable. Cost was ₹0. Production email delivery remains open.

Recommended next task is workspace-scoped quote draft persistence with revision protection (M08-R03).
