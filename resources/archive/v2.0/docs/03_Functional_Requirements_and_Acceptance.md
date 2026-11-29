# 03 | Master Functional Requirements & Acceptance Criteria

Version 2.0 • Planning baseline • All implementation status unverified. IDs are stable; tests use `TC-<requirement ID>-<sequence>` and evidence links. P0 = before full public commercial launch, not before prototype; P1 = growth, P2 = later. Mixed-release requirements are implemented in the earliest phase only for their relevant subset. The following is a detailed working backlog derived from F01–F40, Phase 0.7 and PESR; new implementation details are proposed and must be finalized in Phase 1.

## 1. Requirement catalog
### M01 — Marketing website
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M01-R01 | Marketing pages | P0 / 0.4 | — | Homepage/pricing/help/legal accessible on mobile; honest pricing and CTA |
| M01-R02 | Industry landing pages | P0 / 0.4 | F06 | Unique useful content + actual demo; canonical sitemap; no duplicate doorway pages |
| M01-R03 | Documentation | P0 / 0.4 | — | Install, configure, limits, cancellation and troubleshoot tested by novice |

### M02 — Template marketplace
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M02-R01 | Template catalog | P0 / 0.2 | F06 | Search industry/name; free/premium filters; empty states; only approved version listed |
| M02-R02 | Public demo | P0 / 0.3 | F09 | All released templates interactive without signup; no real leads or payment |
| M02-R03 | Premium preview | P0 / 0.3 | F21 | Owner can customize and save draft free; server blocks premium publish until eligible |
| M02-R04 | Library target | P0 / 0.4 | F06 | 60 validated configurations across 25+ industries target; each passes 04 checklist; exception requires approval |

### M03 — Free business tools
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M03-R01 | Free quote and pricing tools | P0 / 0.4 | F08 | Standalone tools work anonymously; test fixtures; clear demo vs live |
| M03-R02 | Margin and hourly calculators | P0 / 0.4 | — | Margin=(price−cost)/price; zero price error; hourly calculator handles valid inputs |
| M03-R03 | QR tool | P0 / 0.4 | F26 | Generate scannable link; do not accept unsafe URL scheme |

### M04 — Organic growth
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M04-R01 | SEO and acquisition attribution | P0 / 0.4 | — | Track source at signup without sensitive URLs; report unknown source; consent-aware |
| M04-R02 | Onboarding emails | P0 / 0.4 | F19 | Transactional onboarding; marketing permissions separate; no duplicates |
| M04-R03 | Referrals/reviews | P1 / 1.1 | — | Opt-in, genuine testimonials, disclose rewards; no fake reviews |
| M04-R04 | Agency and marketplace growth | P1 / 1.1 | F31/F33 | Agency workspace trial and marketplace policy review; no auto claims of approval |

### M05 — Account management
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M05-R01 | Authentication | P0 / 0.1 | F01 | Register/verify/login/logout/reset; expired and invalid token blocked; rate limit |
| M05-R02 | Business profile/workspace | P0 / 0.1 | F02 | Edit company, locale, timezone, contact/currency; persist; workspace ID server-derived |
| M05-R03 | Membership roles | P0 / 0.1 | F03 | Owner/admin/member boundaries explicit; no client-controlled role; two-tenant deny tests |

### M06 — Business dashboard
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M06-R01 | Guided onboarding | P0 / 0.1–0.2 | F02/F06 | Resume wizard; select template, brand, configure/test/publish; clear next step |
| M06-R02 | Dashboard | P0 / 0.1–0.3 | F20/F24 | Real counts scoped to workspace; empty/loading/error states; no fictional live figures |

### M07 — Branding studio
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M07-R01 | Asset upload | P0 / 0.1 | F04 | Type/size validation, safe re-encode, workspace paths; reject oversized/malicious file |
| M07-R02 | Brand configuration | P0 / 0.1 | F05 | Logo, name, cover, colours, font, CTA/layout editable; contrast and mobile preview; no arbitrary HTML/CSS |
| M07-R03 | Design tokens | P0 / 0.1 | F05 | Shared components render diverse themes; free templates equal visual quality; no per-tenant code |

### M08 — No-code form builder
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M08-R01 | Dynamic fields | P0 / 0.2 | F07 | Text/number/dropdown/radio/multiselect/checkbox/date/email/phone/slider/postcode; required, bounds, ordering |
| M08-R02 | No-code reorder and dependencies | P0 / 0.2 | F07/F28 | Drag and keyboard reorder; dependency cycles rejected; hidden fields excluded from calculations |
| M08-R03 | Autosave | P0 / 0.2 | F11 | Refresh restores confirmed draft; stale revision 409; save failures visible; no silent overwrites |
| M08-R04 | Live preview | P0 / 0.2 | F09 | Desktop/mobile preview updates without altering published form; sample data only |

### M09 — Universal pricing engine
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M09-R01 | Fixed pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Base $100 gives $100 |
| M09-R02 | Quantity pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 3 units × $25 = $75 |
| M09-R03 | Hourly pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 2.5 hours × $80 = $200; supported increment enforced |
| M09-R04 | Area pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 50 sq ft × $2 = $100; units explicit |
| M09-R05 | Package pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Select one $1499 package; no duplicate package charge |
| M09-R06 | Optional add-ons | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $30 + $40 selected = $70; deselected zero |
| M09-R07 | Fixed surcharge | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $100 + $50 = $150 |
| M09-R08 | Percentage surcharge | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $100 + 20% = $120 |
| M09-R09 | Fixed discount | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $100 − $30 = $70; clamp at zero |
| M09-R10 | Percentage discount | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $100 − 15% = $85 |
| M09-R11 | Minimum charge | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | $95 becomes $100; $165 unchanged |
| M09-R12 | Conditional pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | SUV add $30 only if selected; hidden answer excluded |
| M09-R13 | Tiered pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Whole-volume tiers: 1–9 × $10, 10+ × $8; 9=$90, 10=$80 |
| M09-R14 | Price range | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Configured low $200, high $250; reject inverted range |
| M09-R15 | Duration pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 3 days × $50 = $150; explicit duration unit |
| M09-R16 | Distance pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 12 owner/customer-entered miles × $2 = $24; no route API |
| M09-R17 | Seasonal pricing | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Configured in-range date adds rate; use workspace timezone; boundary tests |
| M09-R18 | Deposit estimate | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | 25% of $1499 = $374.75; no collection |
| M09-R19 | Manual fallback | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | Unknown condition requests manual estimate; no invented total |
| M09-R20 | Currency and tax configuration | P0 / 0.2–0.4 | F08/F10/F13/F14/F28 | USD/GBP/EUR/AUD initial; owner-configured tax display, no FX or tax advice |

### M10 — Testing and publishing
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M10-R01 | Configuration validation | P0 / 0.2 | F12 | Reject missing refs, unsupported rules, bad numbers, cycles before publish |
| M10-R02 | Pricing testing studio | P0 / 0.2 | F08/F12 | Owner expected vs computed fixtures with breakdown; failed required tests block publish |
| M10-R03 | Version/publish/rollback | P0 / 0.2 | F15 | Atomic pointer to immutable version; existing quotes unchanged; rollback republishes; cache refresh tested |

### M11 — Public quote experience
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M11-R01 | Public quote renderer | P0 / 0.2 | F16 | Exact/range/manual mode; no account; responsive; accessible; unavailable page safe |
| M11-R02 | Contact and lead submit | P0 / 0.2 | F18 | Explicit notice, server recompute, duplicate request one lead; stale version reconfirm; no booking guarantee |
| M11-R03 | Customer confirmation | P0 / 0.2 | F18/F19 | Only show success after persistence; no false sent/booked status |

### M12 — Website integration
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M12-R01 | Hosted and inline embed | P0 / 0.2 | F16/F17 | Stable URL and responsive iframe; title; preview and copy; public config only; no owner session |
| M12-R02 | Popup and QR | P0 / 0.3 | F17/F26 | Keyboard focus/escape and scoped script; QR scans correct URL; link fallback |
| M12-R03 | Integration diagnostics | P0 / 0.3 | F17 | Report verified widget/config/lead/email checks separately; unknown never green; test submissions labelled |
| M12-R04 | WordPress connector | P0 / 0.4 | F25 | Gutenberg and Elementor compatible; safe shortcode/block; no forced credit; documented submission; external approval pending |

### M13 — Quotation management
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M13-R01 | Quote record and manual estimate | P0 / 0.3 | F14/F18 | Unique ref, immutable amount/line items and version; manual quote authored by owner; edit creates new revision |
| M13-R02 | PDF quotation | P0 / 0.3 | F27 | Matches saved snapshot; branded and readable; no third-party fetch of arbitrary URLs |
| M13-R03 | Accept/reject and expiry | P0 / 0.3 | F27 | Expiring unguessable token; one valid decision; revocation/replay tests; quote status not booking |
| M13-R04 | Quote validity | P0 / 0.3 | — | Workspace timezone and expiry displayed; expired acceptance blocked; owner can issue revised quote |

### M14 — Lightweight lead management
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M14-R01 | Lead list and status | P0 / 0.2 | F20 | New/contacted/won/lost; filter/search/notes; access scoped; status audit |
| M14-R02 | Export and portability | P0 / 0.2 | F20 | Tenant-only CSV; escape formula injection; basic export not paywalled |
| M14-R03 | Lead history | P0 / 0.3 | F20 | Timeline of quote/decision/notifications, without full CRM features |
| M14-R04 | Guided CSV migration | P1 / 1.1 | — | Import preview, schema validation, duplicate handling, explicit confirmation; tenant-only, no silent overwrite |

### M15 — Sales automation
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M15-R01 | Email outbox | P0 / 0.2 | F19 | Persist first; retry with backoff/idempotency; show delivery state; do not log contact data |
| M15-R02 | Follow-up automation | P0 / 0.3 | F29 | Owner enables sequence; configurable schedule, legal basis, unsubscribe; stop on accepted/rejected/expired/won/lost/opt-out |
| M15-R03 | Email templates | P0 / 0.3 | F32 | Safe escaped placeholders, preview, verified sender; deliverability checks |

### M16 — Booking and integrations
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M16-R01 | Booking request | P0 / 0.3 | — | Preferred date/time + timezone; owner confirms manually; no live availability claim |
| M16-R02 | Service area validation | P1 / 1.1 | F30 | Owner-defined postcode/coverage; unsupported area manual fallback |
| M16-R03 | Calendar integration | P1 / 1.1 | F37 | Explicit consent/OAuth; timezone/conflict/revoke handling; no double booking |
| M16-R04 | CRM/webhook connector | P2 / 2.0 | F36 | Signed events, scoped secret, retries/dedup, user opt-in |
| M16-R05 | Deposits | P2 / 2.0 | F39 | Separate legal/payment review; no funds collected until approved |

### M17 — Analytics and ROI
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M17-R01 | Conversion events | P0 / 0.3 | F24 | Unique views/estimates/leads/wins defined; dedup; test traffic excluded; no PII in analytics |
| M17-R02 | ROI view | P0 / 0.3 | F24 | Owner-reported won values labelled estimated revenue; ratio not causal profit; zero denominators handled |
| M17-R03 | Acquisition and template metrics | P0 / 0.4/1.1 | F38 | Source→signup→publish→paid tracked; template usage P1; experiments P2 |

### M18 — Subscriptions
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M18-R01 | Plan entitlement and limits | P0 / 0.4 | F21 | Server enforces features/publish/limits; test free/paid/downgrade; premium draft retained |
| M18-R02 | Checkout and reconciliation | P0 / 0.4 | F21 | Sandbox checkout; signed raw webhooks; duplicates/out-of-order reconciled; no card storage |
| M18-R03 | Billing lifecycle | P0 / 0.4 | F21 | Monthly/annual, cancellation, upgrade, refund, past due; clear next renewal and grace |
| M18-R04 | Non-disruptive quota policy | P0 / 0.4 | F21 | Alerts 70/90/100; controlled grace; estimator/fallback contact; never discard accepted lead |

### M19 — Founder administration
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M19-R01 | Admin template studio | P0 / 0.2 | F22/F06 | Create/duplicate/version/test/categorize/publish config without code; audit; reject invalid |
| M19-R02 | Admin operations | P0 / 0.4 | F22 | Separate privileged MFA; scoped account/billing/health; audit; no silent impersonation |
| M19-R03 | Usage and expenditure | P0 / 0.4 | F23 | Per-workspace counters, cost estimate labelled, 70/90/100 alerts; provider controls; reconcile usage |
| M19-R04 | Agency administration | P1 / 1.1 | F31/F40 | Client workspaces/permissions, centralized billing; advanced white-label later |

### M20 — Security and reliability
| Requirement | Capability | Priority / release | v1 alias | Minimum acceptance |
| --- | --- | --- | --- | --- |
| M20-R01 | Tenant isolation | P0 / 0.1 | F03/F23 | RLS plus server authorization for all private rows/assets; composite FK; negative read/write tests |
| M20-R02 | Secure inputs and sessions | P0 / All | F01/F23 | Strict validation, safe uploads, rate limits, CSRF where needed, CSP, secrets and dependency checks |
| M20-R03 | Privacy and retention | P0 / 0.2–0.4 | F23 | Notice, minimization, export/delete, consent/suppression, retention policy; no real PII until approved |
| M20-R04 | Backup and recovery | P0 / 0.4 | F23 | Daily backups target; restore drill RPO 24h/RTO 8h; rollback runbook |
| M20-R05 | Monitoring and CI | P0 / All | F23 | Errors, outbox, health, lint/types/tests/lockfile, no PII logs; alerts tested |
| M20-R06 | Future localization/domains | P2 / 2.0 | F34/F35 | Verified domains/TLS/routing isolation; locale validation and owner translations |

## 2. Pricing contract and golden cases
Normalize values (strict schema, bounded decimal values and explicit units); evaluate applicability and package/tier/season selection; base + quantities + add-ons + fixed surcharges; sum percentage surcharges on defined subtotal (nonrecursive); fixed discount then percentage discounts (defined sequential order, nonnegative floor); minimum; explicitly configured tax (inclusive/exclusive displayed, tax handling spec finalized in Phase 1); round half-up once at final minor-unit boundary, reconcile displayed lines; deposit estimate separately; range/manual mode explicit. Never use eval or arbitrary formulas. Decimal or fixed-point money, not binary float. Each config and result stores engine/version and currency; server never trusts client totals. Reject invalid rates, overflow, NaN, negative amounts, unknown fields, cyclic conditions and stale published version. One-time idempotency with payload mismatch protection.

Golden cleaning fixture: base $50, bedroom $25, bathroom $20, oven $30, windows $40, deep +50%, weekly −15%, min $100. 1/1=$100; 3/2=$165; oven=$195; deep=$247.50; weekly=$140.25; all extras+deep+weekly=$299.63 (235×1.5×0.85). Wedding benchmark: signature $1499, 2 extra hours ×$150, album $200 = $1999; deposit 25%=$499.75. Verify each M09 rule, combinations, threshold, fractional values, rounding and changed version. Test range and manual mode separately.

## 3. Non-functional requirements (retain N01–N10)
| ID | Target | Evidence required |
| --- | --- | --- |
| N01 | 100% defined golden pricing tests | Unit fixtures, server recompute, stale/tamper cases |
| N02 | Local calculation <200ms; LCP ≤2.5s / INP ≤200ms p75; widget JS <100KB compressed where practical | Lab mobile and post-launch field data; representative load and measured JS budget |
| N03 | WCAG 2.2 AA target; 320px no horizontal scroll | Automated + keyboard, focus, screen reader, contrast/manual checks |
| N04 | Zero cross-tenant data exposure | Two-tenant API/RLS/storage tests, admin authorization audit |
| N05 | 99.9% availability target | Monitor public quote, lead persistence, outbox failure recovery; no contractual SLA yet |
| N06 | Daily backup, RPO ≤24h, RTO ≤8h | Restore drill with actual provider and backup policy |
| N07 | Abuse resistance | Rate limits, CAPTCHA if needed, request caps, CSP, input/output escaping, dependency scan, secret rotation |
| N08 | Privacy by design | Retention/deletion/export, DPA, separate consent, regional review, redacted logs |
| N09 | Maintainability | Strict TypeScript, lint, lockfiles, CI, schema migrations and rollback |
| N10 | Browser and integration compatibility | Chromium, Firefox, WebKit + actual Safari/iOS/Android checks; WordPress/Wix/etc verified on supported plans |

## 4. Test matrix and sign-off
- Unit: all 20 pricing capabilities, schemas, conditions, entitlements, token expiry; integration: DB/RLS/storage, outbox, signed webhook, quotas; E2E: signup → template → brand → rules → publish → embed → lead → PDF → accept → owner confirms → win → analytics → billing.
- Negative: cross-tenant UUID tampering, unauthorized admin, spoofed webhook, duplicate/concurrent submit, revision conflict, stale quote, malformed inputs, unsafe uploads, expired acceptance, quota exhaust, email outage, billing downgrade. Accessibility, browser/mobile, load and restore evidence mandatory.
- Integration matrix: WordPress block/Elementor, Wix, Squarespace, Webflow, custom HTML, Shopify where supported; social links and hosted fallback for no website. Record platform plan, permissions, embed method, mobile result, live update, successful test lead, email state. Never imply universal support or marketplace approval.
- Usability targets: understand product 30s; registration form <1m (email delivery excluded); template selection <1m; basic branding <2m; basic pricing <3m; simple first publish <5m overall; embed <2m when site accessible; update <1m; ≥80% of test participants independently onboard. Time estimates for simple scenarios; test with real users. Zero saved-work loss in recovery, no mandatory calls.
- V1 launch: P0 tests passed with evidence; no unresolved critical/high-risk release blockers; validated library quality; beta feedback resolved; safe provider checkout; privacy, legal and bank review; restore drill; verified production operating budget; SEO/tools; WordPress connector submitted and approval documented; if missing marketplace approval obtain explicit exception; signed founder go/no-go. Do not equate planning completion with test passes.

## 5. Test evidence format
Requirement ID / test ID / environment and commit / scenario / expected / actual / status (Not run, Pass, Fail, Blocked) / log or screenshot / defect / reviewer / date. A claim of pass requires execution; screenshot of static UI is not proof of backend behavior. No production PII or secrets in test evidence.

## 6. Legacy traceability crosswalk
| v1 ID | Canonical target |
| --- | --- |
| F01 | M05-R01 |
| F02 | M05-R02, M06-R01 |
| F03 | M05-R03, M20-R01 |
| F04 | M07-R01 |
| F05 | M07-R02–R03 |
| F06 | M02-R01–R04, M19-R01 |
| F07 | M08-R01–R02 |
| F08 | M09-R01–R20, M10-R02 |
| F09 | M08-R04, M02-R02 |
| F10 | M09-R20 |
| F11 | M08-R03 |
| F12 | M10-R01 |
| F13 | M09-R11 |
| F14 | M09-R14/R19, M13-R01 |
| F15 | M10-R03 |
| F16 | M11-R01, M12-R01 |
| F17 | M12-R01–R03 |
| F18 | M11-R02–R03 |
| F19 | M15-R01 |
| F20 | M14-R01–R03 |
| F21 | M18-R01–R04 |
| F22 | M19-R01–R03 |
| F23 | M20-R01–R05 |
| F24 | M17-R01–R02 |
| F25 | M12-R04 |
| F26 | M12-R02, M03-R03 |
| F27 | M13-R02 |
| F28 | M08-R02, M09-R12 |
| F29 | M15-R02 |
| F30 | M16-R02 |
| F31 | M19-R04 |
| F32 | M15-R03 |
| F33 | M04-R04 (Wix) |
| F34 | M20-R06 |
| F35 | M20-R06 |
| F36 | M16-R04 |
| F37 | M16-R03 |
| F38 | M17-R03 |
| F39 | M16-R05 |
| F40 | M19-R04 (advanced white-label later) |
