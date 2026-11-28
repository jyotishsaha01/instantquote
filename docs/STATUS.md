# InstantQuote implementation status

**28 November 2026.** Phase 0 strategic planning is finalized. The [v2.2 resource index](../resources/README.md) provides the task-level reading paths. This status records verified implementation separately from approved planning.

| Work | State | Evidence |
| --- | --- | --- |
| Phase 0 research | Preliminary competitor work accepted. Customer demand validation remains open. | [P0-01 benchmark and evidence gaps](research/P0-01-competitor-benchmark.md) |
| Local prototype | Complete as a demonstration. | Browser-local quotation builder, hosted quote, embed and enquiry flows. |
| Local foundation | Complete and verified locally at `9fdade5`. | Verified auth, persistent workspace profiles, branding and private logos. Recorded eight unit tests, seven integration scenarios, typecheck, build and browser walkthrough. |
| P2-02A workspace role enforcement | Complete and verified locally at `f12d637`. | Owner/admin/member enforcement and tenant isolation. Recorded four security cases and six affected regressions, typecheck and build. |
| P2-02B invitations and owner-managed roles | Complete and verified locally at `ce96517`. | Local migration `20261128143000`. Five new integration cases and eleven regressions passed. Typecheck, build and desktop-to-mobile Chrome flow passed. Includes owner-only changes, one-use acceptance, immediate removal and concurrent last-owner protection. |
| Knowledge integration | v2.2 master, archive, module map and shared AI instructions adopted. | [Documentation decisions](../resources/CHANGELOG.md). At integration, the application tree, migrations and tests matched the P2-02B verification commit. |
| P3-02 workspace quote drafts | Complete for the approved draft-persistence task. Verified locally. | M08-R03, M20-R01/R02, PESR MA10 and BC12. Migration `20261128160000` adds one private draft per workspace. `npm run test:integration` passed five new cases and sixteen regressions. `npm test` passed eight unit tests. Typecheck, build and Chrome save, refresh, conflict recovery and failed-save retry passed. [Integration evidence](../tests/foundation.integration.mjs) |
| P3-03 versioned quote publishing | Complete for the approved publishing task. Verified locally. | Migration `20261128180000` preserves existing drafts and adds independent forms and immutable versions. M10-R01/R03, M20-R01, PESR CD07, MA10 and BC12. `npm run test:integration` passed five new cases and twenty-one regressions, including concurrent publication, configured form quotas, archive/restore and tenant isolation. `npm test` passed eight unit tests. Typecheck, build and Chrome hosted/mobile/embed flow passed. |
| P4-02 published quotation enquiries | Complete for enquiry capture, snapshots and queued notification events. Verified locally. | Migration `20261128200000`. M11-R02/R03, M20-R01/R02, QP03/QP07/QP09, BC07/BC12 and EA02. `npm run test:integration` passed six new cases and twenty-six regressions. Eight unit tests, TypeScript and the build passed. Chrome passed mobile stale-quote review, lost-response retry, embed submission and the private inbox. |
| Workspace time zones | Country-based selection and workspace-local timestamps verified locally. | M05-R02, GM04/GM05/GM06/GM30/GM31/GM34. Migration `20261128203000` validates saved zones and captures the zone on new quotation versions. `npm test` passed 11 tests and `npm run test:integration` passed 33 scenarios. Type checking, build, mobile onboarding, settings persistence and timestamp display passed. |
| P4-02 enquiry notification delivery | Local worker, retries and inbox delivery status complete and verified. | Migration `20261128210000`. M15-R01 and PESR-010 EA02/EA04 with local coverage of EA06–EA08. `npm run test:integration` passed 38 scenarios including five new notification cases. `npm test` passed 11 tests. Type checking, build, Supabase security advisors and the mobile Chrome receipt-to-Mailpit flow passed. |

[Detailed progress](progress.md) · [Requirement-to-test evidence](requirements-traceability.md#evidence-and-approval-register)

## Next bounded task

**P4-03 persistent enquiry management** after founder approval. Persist owner and admin follow-up status and notes, with workspace-scoped search and status history. See M14-R01 in the [module map](../resources/requirements/MODULE_MAP.md).

## Open work

- Hosted and embedded quotations persist enquiries with consent, the exact quote version, validated answers and a server-calculated estimate. Owners and admins can review these in the private workspace inbox. Follow-up status and notes remain part of the sample workflow.
- Earlier quotation versions without a recorded time zone display in the current workspace zone. Future invoice issuance must capture the saved workspace time zone alongside its UTC issuance timestamp and use the shared formatter for display.
- Run `npm run notifications:worker` alongside the local app to capture workspace notifications in Mailpit. Production email provider approval, bounce handling and delivery quotas remain open. Use fictional data until the approved real-data gates are met.
- Publishing enforces a configured workspace active-form limit atomically. Plan assignments and billing integration await approved subscription entitlements. Local workspaces with no configured limit can publish multiple forms.
- Invitation delivery uses local Mailpit. Provider eligibility, production email, release verification, and commercial and real-data gates remain open.
- [Open documentation decisions and conflicts](../resources/CHANGELOG.md) supplement the existing [implementation plan](implementation-plan.md). Customer demand validation can continue alongside approved development.
