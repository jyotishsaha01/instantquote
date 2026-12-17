import type { SupabaseTestHarness, SyntheticPlanTier } from "../../clients/supabase-test-harness.ts";

export interface OfficialTemplateFixtureSpec {
  readonly id: string;
  readonly industry: string;
  readonly tier: "Free" | "Starter" | "Growth";
  readonly slug: string;
  readonly outcome: "exact" | "range" | "manual";
  readonly answers: Readonly<Record<string, string | boolean>>;
  readonly expectedTotalCents: number | null;
  readonly expectedUpperCents: number | null;
  readonly expectedDepositCents: number | null;
}

/**
 * Seeds `pricing_capability_policies` and appends a `workspace_pricing_assignments` row
 * directly against the tables read by `public.workspace_pricing_policy()`.
 * Kept local to Batch J so P01–P21 shared harness files remain untouched.
 */
export function assignWorkspacePlan(
  harness: SupabaseTestHarness,
  workspaceId: string,
  planKey: SyntheticPlanTier,
  industryKey = "home-cleaning",
): void {
  if (!/^[a-f0-9-]{36}$/iu.test(workspaceId)) {
    throw new Error(`Invalid workspace UUID: ${workspaceId}`);
  }
  if (!/^[a-z0-9-]+$/u.test(industryKey)) {
    throw new Error(`Invalid industry key: ${industryKey}`);
  }
  const caps = Array.from({ length: 32 }, (_, idx) => `'PC${String(idx + 1).padStart(2, "0")}'`).join(",");
  const premium = planKey !== "free";
  const allowCompositions = planKey === "agency";
  harness.queryScalar(`
    insert into public.pricing_capability_policies
      (industry_key, plan_key, version, premium, allow_compositions, allowed_capabilities, decision_reference)
    values ('${industryKey}', '${planKey}', 1, ${premium}, ${allowCompositions}, array[${caps}], 'QA Batch J policy')
    on conflict (industry_key, plan_key, version) do update
      set premium = excluded.premium,
          allow_compositions = excluded.allow_compositions,
          allowed_capabilities = excluded.allowed_capabilities;
    insert into public.workspace_pricing_assignments (workspace_id, industry_key, plan_key, decision_reference)
    values ('${workspaceId}', '${industryKey}', '${planKey}', 'QA Batch J assignment');
  `);
}

export const OFFICIAL_TEMPLATE_MATRIX: readonly OfficialTemplateFixtureSpec[] = [
  {
    "id": "TPL-CLN-001",
    "industry": "Home cleaning",
    "tier": "Free",
    "slug": "standard-home-cleaning-cln-001",
    "outcome": "exact",
    "answers": {
      "bedrooms": "2",
      "bathrooms": "1",
      "cleaning_type": "standard",
      "frequency": "one_time",
      "oven_cleaning": false,
      "window_cleaning": false
    },
    "expectedTotalCents": 12000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CLN-002",
    "industry": "Home cleaning",
    "tier": "Growth",
    "slug": "deep-and-recurring-cleaning-cln-002",
    "outcome": "exact",
    "answers": {
      "bedrooms": "2",
      "bathrooms": "1",
      "cleaning_type": "deep",
      "frequency": "weekly",
      "oven_cleaning": false,
      "window_cleaning": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 16150,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-AUT-001",
    "industry": "Car detailing",
    "tier": "Free",
    "slug": "car-detailing-estimate-aut-001",
    "outcome": "exact",
    "answers": {
      "vehicles": "1",
      "vehicle": "car",
      "package": "standard",
      "interior": false
    },
    "expectedTotalCents": 8900,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-AUT-002",
    "industry": "Car detailing",
    "tier": "Growth",
    "slug": "premium-interior-and-exterior-detailing-aut-002",
    "outcome": "exact",
    "answers": {
      "vehicles": "1",
      "vehicle": "car",
      "package": "standard",
      "interior": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 13900,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PW-001",
    "industry": "Pressure washing",
    "tier": "Free",
    "slug": "driveway-washing-estimate-pw-001",
    "outcome": "exact",
    "answers": {
      "area": "350",
      "surface": "concrete",
      "treatment": false
    },
    "expectedTotalCents": 18750,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PW-002",
    "industry": "Pressure washing",
    "tier": "Growth",
    "slug": "exterior-and-patio-washing-bundle-pw-002",
    "outcome": "exact",
    "answers": {
      "area": "350",
      "surface": "concrete",
      "treatment": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 21750,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-COM-001",
    "industry": "Commercial cleaning",
    "tier": "Free",
    "slug": "office-cleaning-estimate-com-001",
    "outcome": "range",
    "answers": {
      "area": "900",
      "frequency": "once",
      "meeting-rooms": "0",
      "sanitising": false
    },
    "expectedTotalCents": 18300,
    "expectedUpperCents": 23300,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-COM-002",
    "industry": "Commercial cleaning",
    "tier": "Growth",
    "slug": "commercial-cleaning-contract-com-002",
    "outcome": "range",
    "answers": {
      "area": "900",
      "frequency": "once",
      "meeting-rooms": "0",
      "sanitising": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 22300,
    "expectedUpperCents": 29800,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CRP-001",
    "industry": "Carpet cleaning",
    "tier": "Free",
    "slug": "carpet-cleaning-estimate-crp-001",
    "outcome": "exact",
    "answers": {
      "rooms": "2",
      "material": "synthetic",
      "stairs": "0",
      "stains": false
    },
    "expectedTotalCents": 10500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CRP-002",
    "industry": "Carpet cleaning",
    "tier": "Growth",
    "slug": "carpet-and-upholstery-packages-crp-002",
    "outcome": "exact",
    "answers": {
      "rooms": "2",
      "material": "synthetic",
      "stairs": "0",
      "stains": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 12500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WIN-001",
    "industry": "Window cleaning",
    "tier": "Free",
    "slug": "residential-window-cleaning-estimate-win-001",
    "outcome": "exact",
    "answers": {
      "windows": "10",
      "access": "ground",
      "panes": "standard",
      "screens": false
    },
    "expectedTotalCents": 11000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WIN-002",
    "industry": "Window cleaning",
    "tier": "Growth",
    "slug": "multi-storey-window-cleaning-win-002",
    "outcome": "exact",
    "answers": {
      "windows": "10",
      "access": "ground",
      "panes": "standard",
      "screens": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 14000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MOVC-001",
    "industry": "Move-in/out cleaning",
    "tier": "Starter",
    "slug": "move-out-cleaning-estimate-movc-001",
    "outcome": "range",
    "answers": {
      "rooms": "3",
      "condition": "empty",
      "area": "950",
      "appliances": false
    },
    "expectedTotalCents": 23000,
    "expectedUpperCents": 31000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MOVC-002",
    "industry": "Move-in/out cleaning",
    "tier": "Growth",
    "slug": "end-of-tenancy-deep-clean-movc-002",
    "outcome": "range",
    "answers": {
      "rooms": "3",
      "condition": "empty",
      "area": "950",
      "appliances": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 26500,
    "expectedUpperCents": 36500,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WASH-001",
    "industry": "Car washing",
    "tier": "Free",
    "slug": "mobile-car-wash-estimate-wash-001",
    "outcome": "exact",
    "answers": {
      "vehicles": "1",
      "wash": "exterior",
      "frequency": "once",
      "wax": false
    },
    "expectedTotalCents": 5000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WASH-002",
    "industry": "Car washing",
    "tier": "Growth",
    "slug": "fleet-wash-estimate-wash-002",
    "outcome": "exact",
    "answers": {
      "vehicles": "1",
      "wash": "exterior",
      "frequency": "once",
      "wax": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 7000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CER-001",
    "industry": "Ceramic coating",
    "tier": "Starter",
    "slug": "ceramic-coating-estimate-cer-001",
    "outcome": "range",
    "answers": {
      "vehicle": "compact",
      "coating": "basic",
      "prep": false
    },
    "expectedTotalCents": 16000,
    "expectedUpperCents": 28000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CER-002",
    "industry": "Ceramic coating",
    "tier": "Growth",
    "slug": "multi-stage-coating-and-protection-cer-002",
    "outcome": "range",
    "answers": {
      "vehicle": "compact",
      "coating": "basic",
      "prep": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 21000,
    "expectedUpperCents": 36000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-LAND-001",
    "industry": "Landscaping",
    "tier": "Free",
    "slug": "garden-maintenance-estimate-land-001",
    "outcome": "range",
    "answers": {
      "area": "900",
      "labour": "2",
      "materials": "supplied",
      "waste": false
    },
    "expectedTotalCents": 26700,
    "expectedUpperCents": 35700,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-LAND-002",
    "industry": "Landscaping",
    "tier": "Growth",
    "slug": "landscape-project-estimate-land-002",
    "outcome": "range",
    "answers": {
      "area": "900",
      "labour": "2",
      "materials": "supplied",
      "waste": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 31700,
    "expectedUpperCents": 45700,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-LAWN-001",
    "industry": "Lawn care",
    "tier": "Free",
    "slug": "lawn-mowing-estimate-lawn-001",
    "outcome": "exact",
    "answers": {
      "area": "900",
      "frequency": "once",
      "height": "maintained",
      "edging": false
    },
    "expectedTotalCents": 5200,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-LAWN-002",
    "industry": "Lawn care",
    "tier": "Growth",
    "slug": "seasonal-lawn-care-plan-lawn-002",
    "outcome": "exact",
    "answers": {
      "area": "900",
      "frequency": "once",
      "height": "maintained",
      "edging": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 7500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PEST-001",
    "industry": "Pest control",
    "tier": "Starter",
    "slug": "pest-inspection-enquiry-pest-001",
    "outcome": "manual",
    "answers": {
      "pest": "insects",
      "area": "900",
      "frequency": "once",
      "urgent": false
    },
    "expectedTotalCents": null,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PEST-002",
    "industry": "Pest control",
    "tier": "Growth",
    "slug": "recurring-treatment-estimate-pest-002",
    "outcome": "range",
    "answers": {
      "pest": "insects",
      "area": "900",
      "frequency": "once",
      "urgent": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 12500,
    "expectedUpperCents": 19000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PAINT-001",
    "industry": "Painting",
    "tier": "Free",
    "slug": "room-painting-estimate-paint-001",
    "outcome": "range",
    "answers": {
      "area": "250",
      "coats": "two",
      "finish": "standard",
      "prep": false
    },
    "expectedTotalCents": 29250,
    "expectedUpperCents": 37750,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PAINT-002",
    "industry": "Painting",
    "tier": "Growth",
    "slug": "whole-home-paint-estimate-paint-002",
    "outcome": "range",
    "answers": {
      "area": "250",
      "coats": "two",
      "finish": "standard",
      "prep": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 34750,
    "expectedUpperCents": 47250,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FLOOR-001",
    "industry": "Flooring",
    "tier": "Free",
    "slug": "flooring-area-estimate-floor-001",
    "outcome": "range",
    "answers": {
      "area": "200",
      "material": "laminate",
      "waste": "standard",
      "removal": false
    },
    "expectedTotalCents": 122000,
    "expectedUpperCents": 142000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FLOOR-002",
    "industry": "Flooring",
    "tier": "Growth",
    "slug": "floor-removal-and-installation-floor-002",
    "outcome": "range",
    "answers": {
      "area": "200",
      "material": "laminate",
      "waste": "standard",
      "removal": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 128500,
    "expectedUpperCents": 153500,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FENCE-001",
    "industry": "Fencing",
    "tier": "Starter",
    "slug": "fence-installation-estimate-fence-001",
    "outcome": "range",
    "answers": {
      "length": "30",
      "material": "timber",
      "gates": "0",
      "removal": false
    },
    "expectedTotalCents": 87000,
    "expectedUpperCents": 103000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FENCE-002",
    "industry": "Fencing",
    "tier": "Growth",
    "slug": "fence-replacement-and-gates-fence-002",
    "outcome": "range",
    "answers": {
      "length": "30",
      "material": "timber",
      "gates": "0",
      "removal": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 94000,
    "expectedUpperCents": 116000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-HAND-001",
    "industry": "Handyman",
    "tier": "Free",
    "slug": "hourly-handyman-estimate-hand-001",
    "outcome": "exact",
    "answers": {
      "hours": "2",
      "task": "general",
      "materials": "supplied",
      "removal": false
    },
    "expectedTotalCents": 17000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-HAND-002",
    "industry": "Handyman",
    "tier": "Growth",
    "slug": "multi-task-repair-estimate-hand-002",
    "outcome": "exact",
    "answers": {
      "hours": "2",
      "task": "general",
      "materials": "supplied",
      "removal": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 21500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EVT-001",
    "industry": "Photography",
    "tier": "Free",
    "slug": "photography-package-estimate-evt-001",
    "outcome": "exact",
    "answers": {
      "package": "wedding",
      "wedding-album": false,
      "wedding-film": false,
      "wedding-hours": "0",
      "date": ""
    },
    "expectedTotalCents": 149900,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EVT-002",
    "industry": "Photography",
    "tier": "Growth",
    "slug": "wedding-photography-evt-002",
    "outcome": "exact",
    "answers": {
      "package": "wedding",
      "date": "",
      "wedding-hours": "0",
      "wedding-film": false,
      "wedding-drone": false,
      "wedding-album": false,
      "wedding-pre-session": false,
      "wedding-express": false
    },
    "expectedTotalCents": 149900,
    "expectedUpperCents": null,
    "expectedDepositCents": 37475
  },
  {
    "id": "TPL-VID-001",
    "industry": "Videography",
    "tier": "Starter",
    "slug": "event-filming-estimate-vid-001",
    "outcome": "range",
    "answers": {
      "hours": "3",
      "crew": "0",
      "deliverable": "highlight",
      "date": "",
      "subtitles": false
    },
    "expectedTotalCents": 52000,
    "expectedUpperCents": 64000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-VID-002",
    "industry": "Videography",
    "tier": "Growth",
    "slug": "commercial-video-production-vid-002",
    "outcome": "range",
    "answers": {
      "hours": "3",
      "crew": "0",
      "deliverable": "highlight",
      "date": "",
      "subtitles": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 63000,
    "expectedUpperCents": 81000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CAT-001",
    "industry": "Catering",
    "tier": "Free",
    "slug": "per-guest-catering-estimate-cat-001",
    "outcome": "exact",
    "answers": {
      "guests": "20",
      "menu": "buffet",
      "staff": "0",
      "rentals": false
    },
    "expectedTotalCents": 59000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CAT-002",
    "industry": "Catering",
    "tier": "Growth",
    "slug": "wedding-catering-package-cat-002",
    "outcome": "exact",
    "answers": {
      "guests": "20",
      "menu": "buffet",
      "staff": "0",
      "rentals": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 67000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EVENT-001",
    "industry": "Event planning",
    "tier": "Starter",
    "slug": "event-coordination-estimate-event-001",
    "outcome": "range",
    "answers": {
      "guests": "40",
      "package": "coordination",
      "hours": "0",
      "date": "",
      "vendors": false
    },
    "expectedTotalCents": 45000,
    "expectedUpperCents": 65000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EVENT-002",
    "industry": "Event planning",
    "tier": "Growth",
    "slug": "full-event-planning-event-002",
    "outcome": "range",
    "answers": {
      "guests": "40",
      "package": "coordination",
      "hours": "0",
      "date": "",
      "vendors": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 60000,
    "expectedUpperCents": 85000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WEB-001",
    "industry": "Web design",
    "tier": "Free",
    "slug": "small-website-estimate-web-001",
    "outcome": "range",
    "answers": {
      "pages": "4",
      "design": "existing",
      "revisions": "0",
      "integrations": false
    },
    "expectedTotalCents": 60000,
    "expectedUpperCents": 78000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-WEB-002",
    "industry": "Web design",
    "tier": "Growth",
    "slug": "e-commerce-website-estimate-web-002",
    "outcome": "range",
    "answers": {
      "pages": "4",
      "design": "existing",
      "revisions": "0",
      "integrations": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 82000,
    "expectedUpperCents": 107000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-GRAPH-001",
    "industry": "Graphic design",
    "tier": "Free",
    "slug": "logo-design-estimate-graph-001",
    "outcome": "exact",
    "answers": {
      "deliverables": "standard",
      "concepts": "0",
      "revisions": "0",
      "rush": false
    },
    "expectedTotalCents": 24000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-GRAPH-002",
    "industry": "Graphic design",
    "tier": "Growth",
    "slug": "brand-identity-package-graph-002",
    "outcome": "exact",
    "answers": {
      "deliverables": "standard",
      "concepts": "0",
      "revisions": "0",
      "rush": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 42000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MKT-001",
    "industry": "Digital marketing",
    "tier": "Starter",
    "slug": "campaign-setup-estimate-mkt-001",
    "outcome": "range",
    "answers": {
      "channel": "search",
      "months": "1",
      "package": "setup",
      "tracking": false
    },
    "expectedTotalCents": 44000,
    "expectedUpperCents": 56000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MKT-002",
    "industry": "Digital marketing",
    "tier": "Growth",
    "slug": "monthly-marketing-retainer-mkt-002",
    "outcome": "range",
    "answers": {
      "channel": "search",
      "months": "1",
      "package": "setup",
      "tracking": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 58000,
    "expectedUpperCents": 76000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CONS-001",
    "industry": "Consulting",
    "tier": "Free",
    "slug": "consultation-estimate-cons-001",
    "outcome": "exact",
    "answers": {
      "hours": "1",
      "service": "call",
      "follow-ups": "0",
      "report": false
    },
    "expectedTotalCents": 15500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-CONS-002",
    "industry": "Consulting",
    "tier": "Growth",
    "slug": "project-advisory-estimate-cons-002",
    "outcome": "exact",
    "answers": {
      "hours": "1",
      "service": "call",
      "follow-ups": "0",
      "report": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 22500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EQ-001",
    "industry": "Equipment rental",
    "tier": "Free",
    "slug": "daily-equipment-rental-estimate-eq-001",
    "outcome": "exact",
    "answers": {
      "equipment": "standard",
      "days": "2",
      "collection": "",
      "delivery": false
    },
    "expectedTotalCents": 15000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-EQ-002",
    "industry": "Equipment rental",
    "tier": "Growth",
    "slug": "multi-equipment-rental-eq-002",
    "outcome": "exact",
    "answers": {
      "equipment": "standard",
      "days": "2",
      "collection": "",
      "delivery": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 18500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FURN-001",
    "industry": "Furniture/party rental",
    "tier": "Starter",
    "slug": "furniture-rental-estimate-furn-001",
    "outcome": "exact",
    "answers": {
      "items": "4",
      "days": "1",
      "furniture": "seating",
      "setup": false
    },
    "expectedTotalCents": 12500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-FURN-002",
    "industry": "Furniture/party rental",
    "tier": "Growth",
    "slug": "event-rental-bundle-furn-002",
    "outcome": "exact",
    "answers": {
      "items": "4",
      "days": "1",
      "furniture": "seating",
      "setup": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 17000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MOVE-001",
    "industry": "Moving services",
    "tier": "Free",
    "slug": "local-moving-estimate-move-001",
    "outcome": "range",
    "answers": {
      "hours": "3",
      "distance": "15",
      "rooms": "3",
      "packing": false
    },
    "expectedTotalCents": 36500,
    "expectedUpperCents": 46500,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-MOVE-002",
    "industry": "Moving services",
    "tier": "Growth",
    "slug": "multi-room-moving-estimate-move-002",
    "outcome": "range",
    "answers": {
      "hours": "3",
      "distance": "15",
      "rooms": "3",
      "packing": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 44000,
    "expectedUpperCents": 58000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-DEL-001",
    "industry": "Delivery/courier",
    "tier": "Starter",
    "slug": "local-delivery-estimate-del-001",
    "outcome": "exact",
    "answers": {
      "distance": "10",
      "weight": "5",
      "stops": "0",
      "priority": false
    },
    "expectedTotalCents": 4500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-DEL-002",
    "industry": "Delivery/courier",
    "tier": "Growth",
    "slug": "multi-stop-courier-estimate-del-002",
    "outcome": "exact",
    "answers": {
      "distance": "10",
      "weight": "5",
      "stops": "0",
      "priority": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 6000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PRINT-001",
    "industry": "Printing",
    "tier": "Starter",
    "slug": "standard-print-estimate-print-001",
    "outcome": "exact",
    "answers": {
      "copies": "100",
      "paper": "standard",
      "colour": "mono",
      "finishing": false
    },
    "expectedTotalCents": 6900,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PRINT-002",
    "industry": "Printing",
    "tier": "Growth",
    "slug": "bulk-print-production-print-002",
    "outcome": "exact",
    "answers": {
      "copies": "100",
      "paper": "standard",
      "colour": "mono",
      "finishing": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 9200,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PET-001",
    "industry": "Pet grooming",
    "tier": "Free",
    "slug": "pet-grooming-estimate-pet-001",
    "outcome": "exact",
    "answers": {
      "pets": "1",
      "size": "small",
      "coat": "maintained",
      "nails": false
    },
    "expectedTotalCents": 5800,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PET-002",
    "industry": "Pet grooming",
    "tier": "Growth",
    "slug": "multi-pet-grooming-package-pet-002",
    "outcome": "exact",
    "answers": {
      "pets": "1",
      "size": "small",
      "coat": "maintained",
      "nails": false,
      "template-scope": "standard",
      "template-extra": false
    },
    "expectedTotalCents": 8400,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-JUNK-001",
    "industry": "Junk removal",
    "tier": "Free",
    "slug": "household-junk-removal-junk-001",
    "outcome": "exact",
    "answers": {
      "method": "load",
      "load-size": "half",
      "additional-item": false,
      "access": "clear"
    },
    "expectedTotalCents": 16000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-JUNK-002",
    "industry": "Junk removal",
    "tier": "Growth",
    "slug": "commercial-junk-removal-junk-002",
    "outcome": "exact",
    "answers": {
      "scope": "itemized",
      "desks": "4",
      "cabinets": "2",
      "labour": "2",
      "handling": "included",
      "access": "clear"
    },
    "expectedTotalCents": 31000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-HVAC-001",
    "industry": "HVAC",
    "tier": "Free",
    "slug": "ac-servicing-estimate-hvac-001",
    "outcome": "exact",
    "answers": {
      "scope": "known",
      "unit-type": "split",
      "units": "2",
      "service": "routine",
      "filter": false,
      "frequency": "once",
      "preferred-date": ""
    },
    "expectedTotalCents": 16000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-HVAC-002",
    "industry": "HVAC",
    "tier": "Growth",
    "slug": "hvac-installation-estimate-hvac-002",
    "outcome": "range",
    "answers": {
      "scope": "estimate",
      "system": "split",
      "capacity": "standard",
      "units": "2",
      "installation": "new",
      "complexity": "standard",
      "accessories": false
    },
    "expectedTotalCents": 220000,
    "expectedUpperCents": 280000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PLUMB-001",
    "industry": "Plumbing",
    "tier": "Free",
    "slug": "plumbing-service-estimate-plumb-001",
    "outcome": "exact",
    "answers": {
      "scope": "known",
      "task": "fixture",
      "fixtures": "2",
      "visit": "included",
      "supply": false
    },
    "expectedTotalCents": 14000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-PLUMB-002",
    "industry": "Plumbing",
    "tier": "Growth",
    "slug": "plumbing-installation-estimate-plumb-002",
    "outcome": "exact",
    "answers": {
      "scope": "known",
      "fixture": "sink",
      "fixtures": "2",
      "supplier": "business",
      "material": "none",
      "length": "0",
      "labour": "3",
      "removal": false,
      "access": "clear"
    },
    "expectedTotalCents": 42000,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-ELEC-001",
    "industry": "Electrical services",
    "tier": "Free",
    "slug": "electrical-service-estimate-elec-001",
    "outcome": "exact",
    "answers": {
      "scope": "known",
      "task": "light",
      "fittings": "3",
      "visit": "included",
      "removal": false,
      "access": "clear"
    },
    "expectedTotalCents": 13500,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-ELEC-002",
    "industry": "Electrical services",
    "tier": "Growth",
    "slug": "electrical-installation-estimate-elec-002",
    "outcome": "range",
    "answers": {
      "scope": "estimated",
      "system": "lighting",
      "fixtures": "6",
      "additional-fixtures": "0",
      "labour": "4",
      "materials": "included",
      "removal": false,
      "access": "clear"
    },
    "expectedTotalCents": 54000,
    "expectedUpperCents": 66000,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-ROOF-001",
    "industry": "Roofing",
    "tier": "Free",
    "slug": "roof-repair-enquiry-roof-001",
    "outcome": "manual",
    "answers": {
      "roof-type": "shingle",
      "problem": "leak",
      "approx-area": "",
      "storeys": "one",
      "urgency": "planned",
      "inspection": false
    },
    "expectedTotalCents": null,
    "expectedUpperCents": null,
    "expectedDepositCents": null
  },
  {
    "id": "TPL-ROOF-002",
    "industry": "Roofing",
    "tier": "Growth",
    "slug": "roof-replacement-estimate-roof-002",
    "outcome": "range",
    "answers": {
      "scope": "budget",
      "area": "10",
      "material": "standard",
      "removal": false,
      "access": "clear"
    },
    "expectedTotalCents": 480000,
    "expectedUpperCents": 580000,
    "expectedDepositCents": null
  }
];
