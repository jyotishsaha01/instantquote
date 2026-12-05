# Phase 3 test evidence

## Scope and verdict

Local verification on `milestone-2/foundation`, starting from `a7ee000`. Founder sign-off is pending. Phase 4 has not started.

The two Phase 3 implementation addendums contain **654 distinct functional IDs**. A count of requirement table rows matching `^\| (F\d+-\d+) \|` yielded 598 in the main addendum and 56 in the 3.8.1 addendum. The latter contains 50 `F381` IDs and six `F38-45–50` search IDs. The ranges below account for all 654. A grouped result verifies the paths named in the evidence column. It does not mark each individual statement as independently tested.

## Consolidated results

| Check | Actual result |
|---|---|
| `npm test` | 217 passed, 0 failed, 0 skipped. Independent fixtures cover PC01–32, all 35 industries and 70 official templates, rounding in USD/JPY/KWD, tax, deposits, tips, thresholds and combined rules. |
| `npm run build -- --webpack`, `npm run typecheck` | Optimized Next.js build and TypeScript passed. |
| `npm run start`, `npm run test:integration` | 157 passed, 0 failed, 0 skipped. Production build served on loopback with isolated Supabase and Mailpit. Local Founder artwork migration applied. |
| Subscription boundaries | Free/Starter/Growth/Agency private templates 3/25/50/100, services 10/30/100/300, packages 2/10/30/75 and previous restorable versions 5/15/30/50. Exercised the last legal slot and rejected the extra concurrent attempt in each plan. Previous-version checks exclude the current version. Tested existing copies, deletion, restore and downgrade preservation. Growth and Agency blocks are 10 packages at USD 2 monthly. A request grants no capacity. Synthetic grants and cancellation exercise enforcement with preserved records. |
| Browser checks | Native macOS Chrome 158, Edge 158 and Firefox 161 rendered and passed keyboard focus smoke checks at 320, 768 and 1440 px. Chrome passed 27 route and viewport combinations, including workspace screens. Edge and Firefox each passed 15 public combinations. Safari 27 desktop opened the gallery and wedding sample. Safari automation required a browser permission and was not run. |
| Catalogue visibility and access | Chrome showed all 70 unique gallery cards and opened all 70 public previews at 320 px. Each preview decoded the expected image. The authenticated gallery and setup links reuse the same release catalogue. An individual founder visual quality review remains open. |
| Accessibility and local performance | axe-core 4.11.1 reported zero violations on the 320 px landing, public gallery and wedding preview for the checked WCAG A/AA tags. Keyboard focus and horizontal overflow were checked on sampled routes. Local LCP was 36–56 ms, with observed CLS 0. Chrome recorded interaction durations of 16 ms on sampled flows. These are loopback samples, not real-user p75 INP or a WCAG conformance assessment. The slowest bounded engine case was 33.61 ms in this run, below 200 ms. |
| Founder Studio browser flow | Chrome at 1440 and 390 px exercised MFA, synthetic industry creation, a quantity discount with independently entered below/at/above expectations, an entitlement draft, artwork upload and preview, a template and an independent scenario, duplication, activation, retirement and restoration. Synthetic catalogue entries and artwork stayed private. APIs verified authorization and immutable release history. |

## Coverage by requirement group

| Requirement IDs | Classification | Evidence and gaps |
|---|---|---|
| F31-01–31 · F32-01–32 | PARTIAL | Universal and advanced pricing fixtures verify PC01–32 and price projection. Synthetic commercial policies verify paid capability enforcement. Final market and per-industry plan allocations remain blocked by approval. |
| F33-01–40 · F34-01–53 | PARTIAL | `quote-fields`, `dynamic-builder` and the signup/sample integration cases verify core no-code fields, validation and anonymous handoff. Real-user onboarding and complete device coverage remain unverified. Customer file upload and address lookup are deferred under the addendum. |
| F35-01–48 · F36-01–36 · F37-01–30 | PARTIAL | `quote-conditions`, `industry-catalogue` and `pricing-lifecycle` plus integration cases verify rules, industry defaults, pause/re-enable and safe changes. Full cross-device authoring and all individual configuration paths lack independent evidence. |
| F38-01–44 · F381-01–50 | PARTIAL | `template-catalogue`, `trade-catalogue`, HTTP integration and the Chrome catalogue pass verify 70 price/asset/preview paths across 35 industries. Full individual design quality review and native device validation remain unverified. |
| F38-45–50 · F39-01–28 · F310-01–38 | PARTIAL | Search ranking, regional synonyms and typos pass. API tests cover private templates, library reuse, copies, the four plan boundaries and all add-on states available locally. Billing lifecycle is deferred. Broader native-device use of these editors remains unverified. |
| F311-01–38 · F312-01–40 | PARTIAL | Preview and Studio integration verifies shared pricing, PDF/email samples, authorization, calculation isolation and required mismatch blocking. Publication recalculates required checks automatically. Optional findings stay private and nonblocking. Downgrade treatment for a formerly required scenario needing edits remains a policy decision. |
| F313-01–32 · F314-01–38 | PARTIAL | Local integration and earlier Chrome evidence verify autosave, bounded retry, offline recovery, revision conflicts, version history/restoration, pause/resume and customer price reconfirmation. Real-world network, concurrent editing across physical devices and external embed behavior remain open. |
| F315-01–40 | PARTIAL | Founder flow and integration exercise MFA, immutable changes, sandbox template creation, search metadata, discount, entitlements, rollback and artwork upload. Studio insights use existing aggregate funnel events. Dedicated abandonment and capability-exploration analytics are MISSING. Expanded live markets await commercial approval. |

| Phase 3.16 IDs | Classification | Evidence and gaps |
|---|---|---|
| F316-01–02 · F316-27–29 | VERIFIED WORKING | Counted unique IDs, mapped cumulative case evidence, reran complete suites, recorded actual commands, defects and limitations. |
| F316-03 · F316-05 | PARTIAL | Local API journey covers anonymous sample, verified handoff, publishing, enquiry and formal quotation. Some plan/role journey combinations and the external CMS gate remain unverified. |
| F316-04 | UNVERIFIED | No unaided participant study. Sample time, publication time, value understanding and completion-rate targets remain open. |
| F316-06–09 | VERIFIED WORKING | Independent fixtures in `universal-pricing`, `pricing-library`, `pricing-studio` and `product-configuration`. PC33–40 are DEFERRED. |
| F316-10 | PARTIAL | Every official sample has independent pricing and decoded artwork evidence. Founder visual review and native-device work remain open. |
| F316-11–13 · F316-18–19 | VERIFIED WORKING | Local plan and quota boundaries, separate accounts, workspace/data/API/storage isolation, revoked access, role enforcement, forged requests and public-content projections. Commercial billing and actual customer use are outside this local result. |
| F316-14 | BLOCKED | Supported market localization and synthetic EUR cases passed. European launch-country approval is outstanding. |
| F316-15–17 | PARTIAL | Actual desktop browser smoke and responsive software viewports passed as recorded above. Windows, Android, iOS, iPadOS and complete Safari interaction coverage are UNVERIFIED. Manual accessibility review remains open. |
| F316-20–24 | VERIFIED WORKING | Local draft, publishing and customer integration cases cover retry/recovery, stale and concurrent edits, immutable snapshots, stable links, restoration and unchanged issued quotes. The full external embed gate is DEFERRED to Phase 4. |
| F316-25 | PARTIAL | Local deterministic pricing, loopback page timings and autosave delay evidence exist. Production p75, real-device INP and scale remain UNVERIFIED. |
| F316-26 | VERIFIED WORKING | Full synthetic Founder Studio scenario in Chrome plus server authorization and rollback tests. |
| F316-30 | PARTIAL | Work synchronized to the authorized branch. Mandatory outstanding evidence prevents technical sign-off. |

## Defects and outstanding work

| Severity | Finding and disposition |
|---|---|
| High | FND-006 stale identical PUT no longer acknowledges an obsolete revision. Reverified HTTP 409, valid initial save and lost-response recovery. No open high-severity defect was confirmed in this local run. |
| Medium | FND-002 reproduced previously and rechecked at 320 px. Chrome showed no page overflow on sampled workspace routes. F315 artwork upload gap closed with authenticated scaling, provenance, per-environment selection and release-bound public access. Founder-only advanced pricing now checks the live MFA session before granting access. |
| Medium | F312 publication keeps the approved requirements intact. Valid unusual pricing can publish, required scenarios rerun server-side, and invalid drafts or mismatches still block. Obsolete-input messages give a recovery path. A commercial decision is still needed for dropped plan access to required scenarios. |
| Low | FND-004 and FND-005 verified through the real failed sign-in form and direct landing links. Test drift corrected for the 6+4 trade artwork review grouping, original catalogue IDs after search metadata, approved disabled dependencies, updated landing CTA and unchanged publication as a no-op. |
| Open | Independent Gemini QA, real-user onboarding, complete device/browser and accessibility evidence, individual founder visual review, commercial country/entitlement and downgrade decisions. Billing lifecycle and external embedding are approved later-phase gates. |

Start the next review with native Safari/iOS, Windows and Android testing, manual accessibility and the independent customer-journey retest. Reassess the classifications after those results and founder decisions.
