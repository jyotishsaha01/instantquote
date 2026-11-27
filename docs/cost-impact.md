# InstantQuote cost and delivery impact

**28 November 2026 · Planning estimates in INR.** These ranges allocate effort and operating costs for founder review. They use no provider commitments. The founder supplies the labor in the base scenario. Externally purchased labor, taxes and legal/provider charges need separate quotes.

## Development effort

| Increment beyond v1.0 | Target | Solo effort | Cost driver |
| --- | --- | ---: | --- |
| Popup trigger, accessible dialog and embed QA | V0.2 | 2–4 days | Cross-site browser tests, focus, fallback and payload budget. |
| Quote issuance, history and private sharing | V0.3 | 4–7 days | Access checks, token lifecycle and concurrent revisions. |
| PDF rendering and verification | V0.3 | 2–4 days | Layout, accessible text, storage vs on-demand rendering. Former growth work. |
| Acceptance and evidence | V0.3 | 3–5 days | Exact revision binding, stable terms, timestamps, expiry and replay. |
| Manual booking workflow | V0.3 | 2–4 days | State changes, notifications, audit and confirmation. |
| Full-funnel analytics | V0.3 | 2–4 days | Deduplication, denominators and privacy review. |
| Follow-ups and custom email | V1.0 | 4–7 days | Outbox scheduling, templates, suppression, sender setup and support. Former growth work. |
| QR | V1.0 | 1–2 days | Generate locally and validate destination and scan. Former growth work. |
| Service area | V1.0 | 2–4 days | Owner-entered postcode rules and US/UK normalization. Geocoding requires its own decision. Former growth work. |
| WordPress connector and submission | V1.0 | 3–6 days | Compatibility, policy review and packaging. Excludes external review elapsed time. Former growth work. |
| Expanded threat model, recovery QA and release regression | V0.3/V1.0 | 3–6 days | Acceptance and booking races, link privacy, project isolation and production rehearsal. |
| **Total incremental effort through V1.0** | | **28–53 days** | Includes work moved from growth into commercial launch. |
| Agency, advanced rules and additional templates | V1.1 | 10–19 days | Agency 5–9, advanced rules 3–6, template expansion 2–4. |
| Calendar, Wix, localization, domains, webhooks, experiments, deposits and white-label | V2.0 | Size separately | Partner review, legal requirements and integration-specific support constrain estimates. |

Adding the staged 28–53 days to v1.0's indicative 33–57 gives **61–110 founder working days** as a provisional arithmetic envelope if the original estimate covered baseline work through paid launch only. The original estimate did not itemize work. Phase 1 must remove overlaps and estimate dependencies before assigning dates. Founder time has an opportunity cost equal to days × the founder's chosen internal rate.

## Spend envelope

| Prototype/validation allocation | Cap |
| --- | ---: |
| Local, synthetic prototype and no-account public research | ₹0 planned cash |
| Founder-approved validation incidentals | Up to ₹1,500 |
| Founder-approved contingency | Up to ₹3,500 |
| **Total maximum** | **₹5,000** |

P0-01 spent ₹0. The above allocations grant no spending approval.

| Early fixed monthly allocation | Lean planning allowance | Cost boundary |
| --- | ---: | --- |
| Web runtime and scheduled jobs | ₹600–1,100 | One application deployment with a bounded worker. |
| Managed PostgreSQL, auth and base recovery | ₹1,700–2,500 | Verify backups, restore, region and staging costs. |
| Transactional and follow-up email base | ₹300–800 | Volume and sender reputation drive higher costs. |
| Storage and transfer base | ₹100–300 | Tenant logos and quote artifacts. Prefer on-demand PDF where reproducible. |
| Monitoring and error alerts | ₹0–400 | Basic uptime, delivery failures and operational logs. |
| Domain and DNS amortized | ₹100–200 | Founder approves D01 before purchase. |
| **Fixed subtotal** | **₹2,800–5,300** | Leaves ₹700–3,200 against the ₹6,000 target before any unquoted fixed costs. |

Mail overages, storage/egress, billing fees, higher backup or staging tiers, security/legal reviews, taxes and founder support time are separate. A stressed planning case of ₹5,300 fixed plus ₹1,500 for incremental recovery or staging would total ₹6,800 per month before volume charges. A funded launch budget or founder-approved rephasing would be required.

Price the selected stack in Phase 1 with explicit quote/PDF volumes, email per lead, retries, regions, backup costs and usage alerts. At the historical assumed contribution of about ₹1,188 per subscriber, ₹6,000 fixed implies six active subscribers. If automated mail, storage and support add ₹200 variable cost per subscriber, the illustrative contribution falls to ₹988 and the requirement rises to seven. Maintain the ₹6,000 fixed-cost target independently of any break-even model.

## Trade-offs for review

- Retain accessible on-demand PDFs, short follow-up sequences, owner-configured postcode rules and an accessible on-click popup as the small implementation candidates. They preserve the listed capabilities without a renderer service, marketing platform, geocoding service or extra popup product.
- F25 directory review can move the commercial date regardless of engineering effort. Keep the supported inline embed available throughout. Any change to the V1.0 F25 listing gate needs founder approval.
- Email automation brings recurrent support and deliverability work. Price measurable sending limits and suppression up front. Keep provider sandboxes and transactional notices in test coverage.
- Preserve security, historical integrity, consent and audit controls if estimates increase. Founder review can rephase scope or approve more resources.
