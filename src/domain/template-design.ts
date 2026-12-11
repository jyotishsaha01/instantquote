import { quoteLayouts } from "./quote-experience.ts";

const templatePhotos = [
  "wedding-colonnade", "eleanor-lucas-wedding", "clearstone-patio", "standard-home", "deep-home", "standard-detail", "premium-detail",
  "driveway-wash", "portrait-studio", "office-cleaning", "contract-cleaning", "website-studio", "commerce-studio",
  "carpet-refresh", "carpet-upholstery", "residential-glass", "high-access-glass", "moveout-reset", "tenancy-handover",
  "mobile-car-wash", "fleet-depot-wash", "ceramic-coating-studio", "multi-stage-coating", "garden-maintenance", "landscape-project",
  "lawn-mowing", "seasonal-lawn-care", "pest-inspection", "recurring-pest-treatment", "room-painting", "whole-home-painting",
  "oak-floor-surfaces", "subfloor-to-finish", "cedar-fence-install", "fence-and-gate", "hourly-handyman", "multi-task-repairs",
  "event-film-crew", "commercial-film-set", "per-guest-catering", "wedding-reception-catering", "event-day-coordination", "full-event-staging",
  "logo-design-worktable", "brand-identity-system", "campaign-operations",
  "retainer-studio", "consultation-desk", "advisory-workshop",
  "equipment-hire-yard", "equipment-hire-fleet", "furniture-hire-showroom", "event-hire-installation", "local-moving-crew", "room-by-room-moving",
  "local-courier-dispatch", "multi-stop-courier", "print-stock-proof", "bulk-print-production", "pet-grooming-salon", "multi-pet-grooming",
  "household-junk", "commercial-clearance", "ac-service", "hvac-installation", "plumbing-service", "plumbing-installation",
  "electrical-service", "electrical-installation", "roof-repair-review", "roof-replacement",
] as const;
export const templateArtwork = ["cleaning", "auto", "property", "events", "studio", "logistics", "pets", ...templatePhotos] as const;

export type StudioArtwork = `studio-${"sandbox" | "live"}-${string}`;
export function studioArtwork(value: unknown): value is StudioArtwork {
  return typeof value === "string" && /^studio-(sandbox|live)-[a-f0-9]{32}$/.test(value);
}
export function isTemplatePhoto(artwork: TemplateDesign["artwork"]): artwork is typeof templatePhotos[number] | StudioArtwork {
  return studioArtwork(artwork) || templatePhotos.some((photo) => photo === artwork);
}
export const templateFrames = ["panel", "split", "editorial", "ledger", "bold", "portfolio", "showcase"] as const;
export type TemplateDesign = {
  templateId: string;
  revision: number;
  artwork: typeof templateArtwork[number] | StudioArtwork;
  frame: typeof templateFrames[number];
  layout: keyof typeof quoteLayouts;
  accent: string;
};

export function templateDesign(value: unknown): value is TemplateDesign {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { templateId, revision, artwork, frame, layout, accent } = value as Record<string, unknown>;
  return Object.keys(value).length === 6 && typeof templateId === "string" && /^TPL-[A-Z0-9]{1,16}-[0-9]{3,6}$/.test(templateId)
    && typeof revision === "number" && Number.isSafeInteger(revision) && revision > 0
    && (studioArtwork(artwork) || templateArtwork.some((entry) => entry === artwork)) && templateFrames.some((entry) => entry === frame)
    && typeof layout === "string" && Object.hasOwn(quoteLayouts, layout)
    && typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent);
}

export function sameDesign(first?: TemplateDesign, second?: TemplateDesign) {
  return first === second || Boolean(first && second && first.templateId === second.templateId &&
    first.revision === second.revision && first.artwork === second.artwork &&
    first.frame === second.frame && first.layout === second.layout && first.accent === second.accent);
}
