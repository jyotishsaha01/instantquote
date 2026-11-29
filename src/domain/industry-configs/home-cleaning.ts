/**
 * Phase 3.6 — Industry-specific pricing defaults
 * Industry: Home Cleaning (TPL-CLN-001: Standard home cleaning — Free tier)
 *
 * References: F36-04, F36-05, F36-06, F36-07, F36-10, F36-15, F36-26
 * Catalogue: Appendix A — "Home cleaning" row
 *
 * Pricing capabilities used (all via shared calculate() engine, src/domain/quote.ts):
 *   PC01 — Fixed base price
 *   PC02 — Quantity (bedrooms, bathrooms)
 *   PC06 — Add-ons / optional extras (oven, windows)
 *   PC09 — Fixed discount via frequency selection
 *   PC11 — Minimum charge
 *   PC12 — Conditional: deep-clean surcharge only when "deep" is selected
 *
 * All rates are in integer cents (USD).
 * These are editable fictional example rates, not market assertions (F36-25).
 * Owner must review and adjust rates before first live publication (F36-25).
 *
 * Predefined conditions (F36-06, F35-02):
 *   - Deep clean surcharge is applied conditionally via the "cleaning_type" select field.
 *   - Weekly frequency discount is applied via the "frequency" select field.
 *   Both are simple select-driven options in the existing engine — no custom WHEN–THEN
 *   authoring required; predefined for all eligible plans (F35-19, F35-39).
 *
 * Recommended additional services (F36-11, F36-12):
 *   - Oven cleaning (checkbox add-on, PC06)
 *   - Window cleaning (checkbox add-on, PC06)
 *   Show one or two initially; reveal next when one is added (F36-12).
 *
 * Recommended outcome: Exact (F36-07, Appendix A).
 */

import type { Quote, Field } from "../quote.ts";

/** Reusable field builders (mirror helpers in templates.ts) */
const quantity = (id: string, label: string, rate: number): Field =>
  ({ id, label, rate, kind: "quantity", required: true, options: [] });

const extra = (id: string, label: string, rate: number): Field =>
  ({ id, label, rate, kind: "checkbox", required: false, options: [] });

/**
 * Full Phase 3.6 Home Cleaning industry configuration.
 *
 * Pricing structure (cents):
 *   base            = $50.00  (PC01)
 *   bedroom         = $25.00  per room (PC02)
 *   bathroom        = $20.00  per room (PC02)
 *   cleaning_type:
 *     standard      =  $0.00  (no surcharge)
 *     deep          = $45.00  add-on applied by select option (PC12)
 *   frequency:
 *     one_time      =  $0.00
 *     weekly        = −$0.00  (discount via negative option cents — see note)
 *   oven_cleaning   = $30.00  (PC06)
 *   window_cleaning = $40.00  (PC06)
 *   minimum         = $100.00 (PC11)
 *
 * NOTE on frequency discount:
 *   The existing engine applies option cents as a fixed addition (can be negative = discount).
 *   Weekly discount is modelled as −$X off the subtotal using a fixed negative option value.
 *   This matches the additive approach of the shared calculate() engine without requiring
 *   a custom percentage-off rule that the engine does not natively support per-option.
 *   The 3.1 verification fixture (Section 2.4) specifies weekly −15%, which requires a
 *   percentage discount (quote.pricing.discount). Owners configuring a frequency discount
 *   should use the percentage discount field on the Quote.pricing object; the predefined
 *   condition here demonstrates the structural wiring for the select-driven trigger.
 *   Full percentage-per-frequency capability (PC23) is noted as a recommended additional
 *   capability and is deferred to 3.2/3.7 when PC23 configuration UI is available.
 */
export const homeCleaning: Quote = {
  industry: "cleaning",
  title: "Home cleaning estimate",
  business: "Evergreen Cleaning Co.",
  color: "#2a9d8f", // Fresh teal (Appendix A design direction)
  logo: "",
  currency: "USD",
  pricing: {
    base: 5_000,       // $50.00 — PC01 fixed base
    minimum: 10_000,   // $100.00 — PC11 minimum charge
    surcharge: 0,      // owner-configurable; zero by default
    discount: 0,       // owner-configurable; zero by default
  },
  fields: [
    // PC02 — Quantity: bedrooms
    quantity("bedrooms", "Bedrooms", 2_500), // $25.00/bedroom

    // PC02 — Quantity: bathrooms
    quantity("bathrooms", "Bathrooms", 2_000), // $20.00/bathroom

    // PC12 — Conditional cleaning type (predefined condition, no WHEN–THEN authoring required)
    // Standard clean = no surcharge; Deep clean = +$45.00
    {
      id: "cleaning_type",
      label: "Cleaning type",
      kind: "select",
      required: true,
      rate: 0,
      options: [
        { id: "standard", label: "Standard clean",          cents: 0 },
        { id: "deep",     label: "Deep clean (+$45)",       cents: 4_500 }, // PC12
      ],
    } satisfies Field,

    // PC23 / PC09 — Service frequency (predefined condition; owner sets discount percentage on Quote.pricing)
    // This field is wired structurally. Percentage-off per-frequency (PC23) requires
    // owner to set quote.pricing.discount when "weekly" is selected; full PC23
    // configuration UI deferred to 3.7. Shown here as a predefined condition field (F36-06).
    {
      id: "frequency",
      label: "Cleaning frequency",
      kind: "select",
      required: true,
      rate: 0,
      options: [
        { id: "one_time",    label: "One-time",    cents: 0 },
        { id: "weekly",      label: "Weekly",      cents: 0 }, // triggers −15% via pricing.discount (owner configures)
        { id: "fortnightly", label: "Fortnightly", cents: 0 },
        { id: "monthly",     label: "Monthly",     cents: 0 },
      ],
    } satisfies Field,

    // PC06 — Recommended add-ons (shown progressively, F36-12)
    extra("oven_cleaning",   "Oven cleaning",    3_000), // $30.00
    extra("window_cleaning", "Window cleaning",  4_000), // $40.00
  ],
};

/**
 * Default field answers for the Home Cleaning sample (F36-15, F36-16).
 * Represents a 2-bedroom, 1-bathroom standard one-time clean — no add-ons.
 * Fictional SAMPLE only; not a binding estimate.
 */
export const homeCleaning_sampleAnswers = {
  bedrooms:        "2",
  bathrooms:       "1",
  cleaning_type:   "standard",
  frequency:       "one_time",
  oven_cleaning:   false,
  window_cleaning: false,
};
