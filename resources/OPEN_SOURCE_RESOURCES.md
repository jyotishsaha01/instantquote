# Open-source reference resources

Development acceleration only. InstantQuote requirements, architecture, UX, security and roadmap remain authoritative. Do not replace completed features.

| Repository | Potential reusable functionality | Upstream licence declaration |
| --- | --- | --- |
| [invoify](https://github.com/al1abb/invoify) | PDF layout, branding and document templates | MIT |
| [quotation-management-system](https://github.com/henlenw/quotation-management-system) | Quote management and calculation references | MIT |
| [formkitcn](https://github.com/Johuniq/formkitcn) | Visual builder, custom fields and preview | MIT |
| [survey-library](https://github.com/surveyjs/survey-library) | Dynamic forms, conditional logic and calculation references | MIT (Form Library only) |

Survey Creator, PDF Generator and Dashboard are separately licensed products: https://surveyjs.io/faq/licensing. Do not add paid packages.

Keep upstream clones outside the production repo. Before copying any code, pin the upstream revision, verify the actual file licence and all required dependency licences, preserve copyright and licence notices, and check compatibility and security. Prefer native implementation if reuse adds complexity. Never use arbitrary evaluation or client totals for pricing.

Phase 5.10: no external code or dependencies reused. Existing PDF, pricing and form implementations remain unchanged.
